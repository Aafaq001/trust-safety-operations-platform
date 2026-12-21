"""Part 6 cross-feature tests: case management and moderation together."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from case_regression_support import case_url  # noqa: E402
from workflow_integration_support import (  # noqa: E402
    WorkflowTestCase,
    report_url,
    user_actions_url,
)


class CaseAndModerationIntegrationTests(WorkflowTestCase):
    def test_investigation_followed_by_moderation_keeps_case_state_independent(self):
        self.assertEqual(self.moderation_actions_snapshot(), [])
        case = self.create_case(
            body={
                "title": "Investigation before moderation",
                "description": "Case investigates a report before enforcement.",
                "priority": "normal",
            }
        )
        case_id = case["id"]
        self.assertEqual(self.add_report(case_id, 5001).status_code, 201)
        self.create_note(
            5001,
            body={"content": "Pattern documented before moderation."},
        )
        self.create_evidence(5001)
        assigned = self.assign(case_id, 2001)
        self.assertEqual(assigned.status_code, 200, assigned.text)

        report_before = self.fresh_report_state(5001)
        self.assertEqual(report_before["status"], "pending")
        self.assertIsNone(report_before["assigned_moderator_id"])
        api_report_before = self.get_ok(f"/api/v1/reports/{report_before['id']}")
        self.assertEqual(api_report_before["status"], "pending")
        self.assertIsNone(api_report_before["assigned_moderator_id"])

        case_before = self.fresh_case_state(case_id)
        events_before = self.fresh_event_records(case_id)
        associations_before = self.association_snapshot(case_id)
        notes_before = self.notes_snapshot(5001)
        evidence_before = self.evidence_snapshot(5001)
        self.assert_event_timeline(
            events_before,
            case_id,
            [
                (
                    "case_created",
                    2001,
                    {
                        "title": "Investigation before moderation",
                        "status": "open",
                        "priority": "normal",
                    },
                ),
                ("report_added", 2001, {"report_id": 5001}),
                (
                    "case_assigned",
                    2001,
                    {
                        "previous_assigned_moderator_id": None,
                        "assigned_moderator_id": 2001,
                    },
                ),
            ],
        )

        response = self.moderate(
            5001,
            "warning",
            "Confirmed policy violation after investigation.",
        )
        self.assertEqual(response.status_code, 200, response.text)
        payload = response.json()
        self.assertEqual(payload["report"]["id"], 5001)
        self.assertEqual(payload["report"]["status"], "resolved")
        self.assertEqual(payload["report"]["assigned_moderator_id"], 2001)
        self.assertEqual(payload["action"]["user_id"], report_before["reported_user_id"])
        self.assertEqual(payload["action"]["moderator_id"], 2001)
        self.assertEqual(payload["action"]["report_id"], 5001)
        self.assertEqual(payload["action"]["action"], "warning")
        self.assertEqual(
            payload["action"]["reason"],
            "Confirmed policy violation after investigation.",
        )

        self.assertEqual(self.get_ok(report_url(5001)), payload["report"])
        report_after = self.fresh_report_state(5001)
        self.assertEqual(report_after["status"], "resolved")
        self.assertEqual(report_after["assigned_moderator_id"], 2001)
        for field in (
            "id",
            "reporter_id",
            "reported_user_id",
            "category",
            "description",
            "severity",
            "created_at",
        ):
            self.assertEqual(report_after[field], report_before[field])

        self.assertEqual(self.fresh_case_state(case_id), case_before)
        self.assertEqual(self.fresh_event_records(case_id), events_before)
        self.assertEqual(self.association_snapshot(case_id), associations_before)
        self.assertEqual(self.notes_snapshot(5001), notes_before)
        self.assertEqual(self.evidence_snapshot(5001), evidence_before)

        api_case = self.get_ok(case_url(case_id))
        self.assertEqual(api_case["status"], "open")
        self.assertEqual(api_case["priority"], "normal")
        self.assertEqual(api_case["assigned_moderator_id"], 2001)
        api_events = self.get_ok(f"{case_url(case_id)}/events")
        self.assertEqual(
            [event["id"] for event in api_events],
            [event["id"] for event in events_before],
        )
        self.assertEqual(
            [event["event_type"] for event in api_events],
            ["case_created", "report_added", "case_assigned"],
        )

        actions = self.moderation_actions_snapshot(
            report_before["reported_user_id"]
        )
        self.assertEqual(len(actions), 1)
        self.assertEqual(actions[0]["id"], payload["action"]["id"])
        self.assertEqual(actions[0]["user_id"], report_before["reported_user_id"])
        self.assertEqual(actions[0]["moderator_id"], 2001)
        self.assertEqual(actions[0]["report_id"], 5001)
        self.assertEqual(actions[0]["action"], "warning")
        self.assert_utc(actions[0]["created_at"])
        self.assertEqual(
            self.get_ok(user_actions_url(report_before["reported_user_id"])),
            [payload["action"]],
        )
        self.assertEqual(self.moderation_actions_snapshot(), actions)

    def test_moderation_followed_by_investigation_preserves_existing_history(self):
        self.assertEqual(self.moderation_actions_snapshot(), [])
        client_2005 = self.client_for(2005)
        response = self.moderate(
            5004,
            "dismissal",
            "No policy violation found after review.",
            client=client_2005,
        )
        self.assertEqual(response.status_code, 200, response.text)
        payload = response.json()
        reported_user_id = payload["report"]["reported_user_id"]
        self.assertEqual(payload["report"]["id"], 5004)
        self.assertEqual(payload["report"]["status"], "dismissed")
        self.assertEqual(payload["report"]["assigned_moderator_id"], 2005)
        self.assertEqual(payload["action"]["user_id"], reported_user_id)
        self.assertEqual(payload["action"]["moderator_id"], 2005)
        self.assertEqual(payload["action"]["report_id"], 5004)
        self.assertEqual(payload["action"]["action"], "dismissal")

        report_before_case = self.fresh_report_state(5004)
        self.assertEqual(report_before_case["status"], "dismissed")
        self.assertEqual(report_before_case["assigned_moderator_id"], 2005)
        actions_before_case = self.moderation_actions_snapshot(reported_user_id)
        self.assertEqual(len(actions_before_case), 1)
        self.assertEqual(actions_before_case[0]["id"], payload["action"]["id"])
        api_actions_before_case = self.get_ok(
            user_actions_url(reported_user_id)
        )
        self.assertEqual(api_actions_before_case, [payload["action"]])

        case = self.create_case(
            body={
                "title": "Investigation after moderation",
                "description": "Case created for an already moderated report.",
                "priority": "normal",
            }
        )
        case_id = case["id"]
        association = self.add_report(case_id, 5004)
        self.assertEqual(association.status_code, 201, association.text)
        note = self.create_note(
            5004,
            body={"content": "Post-moderation case note."},
        )
        evidence = self.create_evidence(5004)

        report_after_case = self.fresh_report_state(5004)
        self.assertEqual(report_after_case, report_before_case)
        actions_after_case = self.moderation_actions_snapshot(reported_user_id)
        self.assertEqual(actions_after_case, actions_before_case)
        self.assertEqual(
            self.get_ok(user_actions_url(reported_user_id)),
            api_actions_before_case,
        )
        self.assertEqual(len(self.moderation_actions_snapshot()), 1)

        api_report = self.get_ok(report_url(5004))
        self.assertEqual(api_report, payload["report"])
        api_case = self.get_ok(case_url(case_id))
        self.assertEqual(api_case["status"], "open")
        self.assertEqual(api_case["priority"], "normal")
        self.assertIsNone(api_case["assigned_moderator_id"])

        associations = self.association_snapshot(case_id)
        self.assertEqual(
            [row["report_id"] for row in associations], [5004]
        )
        notes = self.notes_snapshot(5004)
        self.assertEqual(
            [(row["id"], row["report_id"], row["content"]) for row in notes],
            [(note["id"], 5004, "Post-moderation case note.")],
        )
        evidence_records = self.evidence_snapshot(5004)
        self.assertEqual(
            [
                (row["id"], row["report_id"], row["submitted_by_moderator_id"])
                for row in evidence_records
            ],
            [(evidence["id"], 5004, 2001)],
        )
        events = self.fresh_event_records(case_id)
        self.assert_event_timeline(
            events,
            case_id,
            [
                (
                    "case_created",
                    2001,
                    {
                        "title": "Investigation after moderation",
                        "status": "open",
                        "priority": "normal",
                    },
                ),
                ("report_added", 2001, {"report_id": 5004}),
            ],
        )

    def test_two_reports_in_one_case_keep_distinct_moderation_outcomes(self):
        self.assertEqual(self.moderation_actions_snapshot(), [])
        client_2005 = self.client_for(2005)
        case = self.create_case(
            body={
                "title": "Multiple moderation outcomes",
                "description": "Two reports reach different decisions.",
                "priority": "normal",
            }
        )
        case_id = case["id"]
        self.assertEqual(self.add_report(case_id, 5001).status_code, 201)
        self.assertEqual(self.add_report(case_id, 5004).status_code, 201)
        note_5001 = self.create_note(
            5001, body={"content": "Note for report 5001."}
        )
        evidence_5001 = self.create_evidence(5001)
        note_5004 = self.create_note(
            5004, body={"content": "Note for report 5004."}
        )
        evidence_5004 = self.create_evidence(
            5004,
            body={
                "evidence_type": "url",
                "reference": "https://evidence.invalid/report/5004",
                "description": "Reference for report 5004.",
            },
        )
        assigned = self.assign(case_id, 2001)
        self.assertEqual(assigned.status_code, 200, assigned.text)

        report_5001_before = self.fresh_report_state(5001)
        report_5004_before = self.fresh_report_state(5004)
        self.assertEqual(report_5001_before["status"], "pending")
        self.assertEqual(report_5004_before["status"], "pending")
        case_before = self.fresh_case_state(case_id)
        events_before = self.fresh_event_records(case_id)
        associations_before = self.association_snapshot(case_id)
        notes_5001_before = self.notes_snapshot(5001)
        evidence_5001_before = self.evidence_snapshot(5001)
        notes_5004_before = self.notes_snapshot(5004)
        evidence_5004_before = self.evidence_snapshot(5004)
        self.assertEqual(
            [row["report_id"] for row in associations_before],
            [5001, 5004],
        )
        self.assertEqual(notes_5001_before[0]["id"], note_5001["id"])
        self.assertEqual(evidence_5001_before[0]["id"], evidence_5001["id"])
        self.assertEqual(notes_5004_before[0]["id"], note_5004["id"])
        self.assertEqual(evidence_5004_before[0]["id"], evidence_5004["id"])
        self.assert_event_timeline(
            events_before,
            case_id,
            [
                (
                    "case_created",
                    2001,
                    {
                        "title": "Multiple moderation outcomes",
                        "status": "open",
                        "priority": "normal",
                    },
                ),
                ("report_added", 2001, {"report_id": 5001}),
                ("report_added", 2001, {"report_id": 5004}),
                (
                    "case_assigned",
                    2001,
                    {
                        "previous_assigned_moderator_id": None,
                        "assigned_moderator_id": 2001,
                    },
                ),
            ],
        )

        suspension = self.moderate(
            5001,
            "suspension",
            "Temporary suspension issued for report 5001.",
        )
        self.assertEqual(suspension.status_code, 200, suspension.text)
        suspension_payload = suspension.json()
        self.assertEqual(suspension_payload["report"]["status"], "resolved")
        self.assertEqual(
            suspension_payload["report"]["assigned_moderator_id"], 2001
        )
        self.assertEqual(suspension_payload["action"]["action"], "suspension")
        self.assertEqual(suspension_payload["action"]["moderator_id"], 2001)
        self.assertEqual(suspension_payload["action"]["report_id"], 5001)

        dismissal = self.moderate(
            5004,
            "dismissal",
            "Report 5004 dismissed on review.",
            client=client_2005,
        )
        self.assertEqual(dismissal.status_code, 200, dismissal.text)
        dismissal_payload = dismissal.json()
        self.assertEqual(dismissal_payload["report"]["status"], "dismissed")
        self.assertEqual(
            dismissal_payload["report"]["assigned_moderator_id"], 2005
        )
        self.assertEqual(dismissal_payload["action"]["action"], "dismissal")
        self.assertEqual(dismissal_payload["action"]["moderator_id"], 2005)
        self.assertEqual(dismissal_payload["action"]["report_id"], 5004)

        self.assertEqual(
            self.fresh_case_state(case_id),
            case_before,
        )
        self.assertEqual(self.fresh_event_records(case_id), events_before)
        self.assertEqual(self.association_snapshot(case_id), associations_before)
        self.assertEqual(self.notes_snapshot(5001), notes_5001_before)
        self.assertEqual(self.evidence_snapshot(5001), evidence_5001_before)
        self.assertEqual(self.notes_snapshot(5004), notes_5004_before)
        self.assertEqual(self.evidence_snapshot(5004), evidence_5004_before)
        api_case = self.get_ok(case_url(case_id))
        self.assertEqual(api_case["status"], "open")
        self.assertEqual(api_case["priority"], "normal")
        self.assertEqual(api_case["assigned_moderator_id"], 2001)
        api_events = self.get_ok(f"{case_url(case_id)}/events")
        self.assertEqual(
            [event["id"] for event in api_events],
            [event["id"] for event in events_before],
        )
        self.assertEqual(
            [event["event_type"] for event in api_events],
            ["case_created", "report_added", "report_added", "case_assigned"],
        )

        report_5001_after = self.fresh_report_state(5001)
        report_5004_after = self.fresh_report_state(5004)
        self.assertEqual(report_5001_after["status"], "resolved")
        self.assertEqual(report_5001_after["assigned_moderator_id"], 2001)
        self.assertEqual(report_5004_after["status"], "dismissed")
        self.assertEqual(report_5004_after["assigned_moderator_id"], 2005)
        self.assertEqual(
            report_5001_after["reported_user_id"],
            report_5001_before["reported_user_id"],
        )
        self.assertEqual(
            report_5004_after["reported_user_id"],
            report_5004_before["reported_user_id"],
        )
        self.assertEqual(
            report_5001_after["reported_user_id"],
            suspension_payload["action"]["user_id"],
        )
        self.assertEqual(
            report_5004_after["reported_user_id"],
            dismissal_payload["action"]["user_id"],
        )
        self.assertEqual(self.get_ok(report_url(5001)), suspension_payload["report"])
        self.assertEqual(self.get_ok(report_url(5004)), dismissal_payload["report"])

        actions_5001 = self.moderation_actions_snapshot(
            report_5001_after["reported_user_id"]
        )
        actions_5004 = self.moderation_actions_snapshot(
            report_5004_after["reported_user_id"]
        )
        self.assertEqual(len(actions_5001), 1)
        self.assertEqual(len(actions_5004), 1)
        self.assertEqual(actions_5001[0]["id"], suspension_payload["action"]["id"])
        self.assertEqual(actions_5004[0]["id"], dismissal_payload["action"]["id"])
        self.assertEqual(actions_5001[0]["action"], "suspension")
        self.assertEqual(actions_5004[0]["action"], "dismissal")
        self.assert_utc(actions_5001[0]["created_at"])
        self.assert_utc(actions_5004[0]["created_at"])
        self.assertEqual(
            self.get_ok(
                user_actions_url(report_5001_after["reported_user_id"])
            ),
            [suspension_payload["action"]],
        )
        self.assertEqual(
            self.get_ok(
                user_actions_url(report_5004_after["reported_user_id"])
            ),
            [dismissal_payload["action"]],
        )
        self.assertEqual(len(self.moderation_actions_snapshot()), 2)
        self.assertEqual(
            set(
                action["id"]
                for action in self.moderation_actions_snapshot()
            ),
            {
                suspension_payload["action"]["id"],
                dismissal_payload["action"]["id"],
            },
        )
