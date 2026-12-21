"""Part 6 end-to-end HTTP workflows for investigation cases."""

import sys
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402
from sqlalchemy.exc import IntegrityError  # noqa: E402

from case_regression_support import (  # noqa: E402
    VALID_EVIDENCE,
    VALID_NOTE,
    case_url,
)
from repository_support import (  # noqa: E402
    case_event,
    case_report,
    investigation_case,
)
from workflow_integration_support import (  # noqa: E402
    WorkflowTestCase,
    evidence_url,
    notes_url,
    report_url,
)
from trust_safety.repositories import case_event_repository  # noqa: E402


class CompleteCaseLifecycleTests(WorkflowTestCase):
    def test_complete_lifecycle_persists_state_events_and_artifacts(self):
        case = self.create_case(
            body={
                "title": "Complete lifecycle case",
                "description": "End-to-end investigation workflow.",
                "priority": "normal",
            }
        )
        case_id = case["id"]
        self.assertEqual(case["status"], "open")
        self.assertEqual(case["priority"], "normal")
        self.assertIsNone(case["assigned_moderator_id"])
        self.assertEqual(case["created_by_moderator_id"], 2001)

        association_response = self.add_report(case_id, 5001)
        self.assertEqual(
            association_response.status_code, 201, association_response.text
        )
        association = association_response.json()
        self.assertEqual(association["case_id"], case_id)
        self.assertEqual(association["report_id"], 5001)
        self.assertEqual(association["added_by_moderator_id"], 2001)

        note = self.create_note(5001)
        evidence = self.create_evidence(5001)

        assigned = self.assign(case_id, 2001)
        self.assertEqual(assigned.status_code, 200, assigned.text)
        self.assertEqual(assigned.json()["assigned_moderator_id"], 2001)

        investigating = self.set_status(case_id, "investigating")
        self.assertEqual(investigating.status_code, 200, investigating.text)
        self.assertEqual(investigating.json()["status"], "investigating")

        high = self.set_priority(case_id, "high")
        self.assertEqual(high.status_code, 200, high.text)
        self.assertEqual(high.json()["priority"], "high")

        persisted_case = self.fresh_case_state(case_id)
        self.assertEqual(persisted_case["title"], "Complete lifecycle case")
        self.assertEqual(
            persisted_case["description"], "End-to-end investigation workflow."
        )
        self.assertEqual(persisted_case["status"], "investigating")
        self.assertEqual(persisted_case["priority"], "high")
        self.assertEqual(persisted_case["assigned_moderator_id"], 2001)
        self.assertEqual(persisted_case["created_by_moderator_id"], 2001)
        self.assert_utc(persisted_case["created_at"])
        self.assert_utc(persisted_case["updated_at"])
        self.assertLessEqual(
            persisted_case["created_at"], persisted_case["updated_at"]
        )

        associations = self.association_snapshot(case_id)
        self.assertEqual(
            [row["report_id"] for row in associations], [5001]
        )
        self.assertEqual(associations[0]["added_by_moderator_id"], 2001)
        self.assert_utc(associations[0]["added_at"])

        persisted_notes = self.notes_snapshot(5001)
        self.assertEqual(len(persisted_notes), 1)
        self.assertEqual(persisted_notes[0]["id"], note["id"])
        self.assertEqual(persisted_notes[0]["moderator_id"], 2001)
        self.assertEqual(persisted_notes[0]["content"], VALID_NOTE["content"])
        self.assert_utc(persisted_notes[0]["created_at"])

        persisted_evidence = self.evidence_snapshot(5001)
        self.assertEqual(len(persisted_evidence), 1)
        self.assertEqual(persisted_evidence[0]["id"], evidence["id"])
        self.assertEqual(
            persisted_evidence[0]["submitted_by_moderator_id"], 2001
        )
        self.assertEqual(
            persisted_evidence[0]["reference"], VALID_EVIDENCE["reference"]
        )
        self.assert_utc(persisted_evidence[0]["created_at"])

        events = self.fresh_event_records(case_id)
        self.assert_event_timeline(
            events,
            case_id,
            [
                (
                    "case_created",
                    2001,
                    {
                        "title": "Complete lifecycle case",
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
                (
                    "status_changed",
                    2001,
                    {
                        "previous_status": "open",
                        "new_status": "investigating",
                    },
                ),
                (
                    "priority_changed",
                    2001,
                    {
                        "previous_priority": "normal",
                        "new_priority": "high",
                    },
                ),
            ],
        )

        report = self.fresh_report_state(5001)
        self.assertEqual(report["status"], "pending")
        self.assertIsNone(report["assigned_moderator_id"])
        self.assertEqual(self.moderation_actions_snapshot(), [])

        api_case = self.get_json(case_url(case_id))
        self.assertEqual(api_case["status"], "investigating")
        self.assertEqual(api_case["priority"], "high")
        self.assertEqual(api_case["assigned_moderator_id"], 2001)

        api_report = self.get_ok(report_url(5001))
        self.assertEqual(api_report["status"], "pending")
        self.assertIsNone(api_report["assigned_moderator_id"])

        api_events = self.get_json(f"{case_url(case_id)}/events")
        self.assertEqual(
            [event["id"] for event in api_events],
            [event["id"] for event in events],
        )
        self.assertEqual(
            [event["event_type"] for event in api_events],
            [
                "case_created",
                "report_added",
                "case_assigned",
                "status_changed",
                "priority_changed",
            ],
        )

        self.assertEqual(self.get_json(notes_url(5001)), [note])
        self.assertEqual(self.get_json(f"/api/v1/notes/{note['id']}"), note)
        self.assertEqual(self.get_json(evidence_url(5001)), [evidence])
        self.assertEqual(
            self.get_json(f"/api/v1/evidence/{evidence['id']}"), evidence
        )

        self.assertEqual(self.fresh_case_state(case_id), persisted_case)
        self.assertEqual(self.fresh_event_records(case_id), events)

        events_before_noops = self.fresh_event_records(case_id)
        case_before_noops = self.fresh_case_state(case_id)
        self.assertEqual(self.assign(case_id, 2001).status_code, 200)
        self.assertEqual(self.set_status(case_id, "investigating").status_code, 200)
        self.assertEqual(self.set_priority(case_id, "high").status_code, 200)
        self.assertEqual(self.fresh_case_state(case_id), case_before_noops)
        self.assertEqual(
            self.fresh_event_records(case_id), events_before_noops
        )


class CaseStatusLifecycleTests(WorkflowTestCase):
    def test_review_resolution_transitions_and_invalid_transition(self):
        case = self.create_case(
            body={
                "title": "Review lifecycle case",
                "description": "Status transition workflow.",
                "priority": "normal",
            }
        )
        case_id = case["id"]
        self.assertEqual(self.add_report(case_id, 5001).status_code, 201)

        for status in (
            "investigating",
            "pending_review",
            "investigating",
            "resolved",
            "closed",
        ):
            response = self.set_status(case_id, status)
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.json()["status"], status)

        persisted_case = self.fresh_case_state(case_id)
        self.assertEqual(persisted_case["status"], "closed")
        self.assertEqual(persisted_case["priority"], "normal")
        self.assertIsNone(persisted_case["assigned_moderator_id"])
        self.assert_utc(persisted_case["created_at"])
        self.assert_utc(persisted_case["updated_at"])

        events = self.fresh_event_records(case_id)
        self.assert_event_timeline(
            events,
            case_id,
            [
                (
                    "case_created",
                    2001,
                    {
                        "title": "Review lifecycle case",
                        "status": "open",
                        "priority": "normal",
                    },
                ),
                ("report_added", 2001, {"report_id": 5001}),
                (
                    "status_changed",
                    2001,
                    {
                        "previous_status": "open",
                        "new_status": "investigating",
                    },
                ),
                (
                    "status_changed",
                    2001,
                    {
                        "previous_status": "investigating",
                        "new_status": "pending_review",
                    },
                ),
                (
                    "status_changed",
                    2001,
                    {
                        "previous_status": "pending_review",
                        "new_status": "investigating",
                    },
                ),
                (
                    "status_changed",
                    2001,
                    {
                        "previous_status": "investigating",
                        "new_status": "resolved",
                    },
                ),
                (
                    "status_changed",
                    2001,
                    {
                        "previous_status": "resolved",
                        "new_status": "closed",
                    },
                ),
            ],
        )

        invalid = self.set_status(case_id, "open")
        self.assertEqual(invalid.status_code, 409, invalid.text)
        self.assertEqual(self.fresh_case_state(case_id), persisted_case)
        self.assertEqual(self.fresh_event_records(case_id), events)

        noop = self.set_status(case_id, "closed")
        self.assertEqual(noop.status_code, 200, noop.text)
        self.assertEqual(self.fresh_case_state(case_id), persisted_case)
        self.assertEqual(self.fresh_event_records(case_id), events)

        report = self.fresh_report_state(5001)
        self.assertEqual(report["status"], "pending")
        self.assertIsNone(report["assigned_moderator_id"])
        self.assertEqual(self.moderation_actions_snapshot(), [])

        api_case = self.get_json(case_url(case_id))
        self.assertEqual(api_case["status"], "closed")
        self.assertEqual(
            [event["event_type"] for event in self.get_json(
                f"{case_url(case_id)}/events"
            )],
            [event["event_type"] for event in events],
        )


class MultipleReportAssociationTests(WorkflowTestCase):
    def test_multiple_reports_and_conflicts_preserve_uniqueness(self):
        case_a = self.create_case(body={"title": "Case A"})
        case_b = self.create_case(body={"title": "Case B"})
        reports_before = {
            report_id: self.fresh_report_state(report_id)
            for report_id in (5001, 5004)
        }

        first = self.add_report(case_a["id"], 5001)
        self.assertEqual(first.status_code, 201, first.text)
        second = self.add_report(case_a["id"], 5004)
        self.assertEqual(second.status_code, 201, second.text)

        associations_a = self.association_snapshot(case_a["id"])
        self.assertEqual(
            [row["report_id"] for row in associations_a], [5001, 5004]
        )
        self.assertEqual(self.association_snapshot(case_b["id"]), [])

        events_a = self.fresh_event_records(case_a["id"])
        events_b = self.fresh_event_records(case_b["id"])
        state_a = self.fresh_case_state(case_a["id"])
        state_b = self.fresh_case_state(case_b["id"])

        duplicate = self.add_report(case_a["id"], 5001)
        self.assertEqual(duplicate.status_code, 409, duplicate.text)
        cross_case = self.add_report(case_b["id"], 5001)
        self.assertEqual(cross_case.status_code, 409, cross_case.text)

        self.assertEqual(self.association_snapshot(case_a["id"]), associations_a)
        self.assertEqual(self.association_snapshot(case_b["id"]), [])
        self.assertEqual(self.fresh_case_state(case_a["id"]), state_a)
        self.assertEqual(self.fresh_case_state(case_b["id"]), state_b)
        self.assertEqual(self.fresh_event_records(case_a["id"]), events_a)
        self.assertEqual(self.fresh_event_records(case_b["id"]), events_b)

        with self.Session() as fresh:
            fresh.add(
                case_report(
                    case_id=case_b["id"],
                    report_id=5001,
                    added_by_moderator_id=2001,
                    added_at=datetime.now(timezone.utc),
                )
            )
            with self.assertRaises(IntegrityError):
                fresh.commit()
            fresh.rollback()
            self.assertEqual(
                fresh.execute(text("SELECT 1")).scalar_one(), 1
            )

        self.assert_event_timeline(
            events_a,
            case_a["id"],
            [
                (
                    "case_created",
                    2001,
                    {
                        "title": "Case A",
                        "status": "open",
                        "priority": "normal",
                    },
                ),
                ("report_added", 2001, {"report_id": 5001}),
                ("report_added", 2001, {"report_id": 5004}),
            ],
        )
        self.assert_event_timeline(
            events_b,
            case_b["id"],
            [
                (
                    "case_created",
                    2001,
                    {
                        "title": "Case B",
                        "status": "open",
                        "priority": "normal",
                    },
                )
            ],
        )

        for report_id, before in reports_before.items():
            self.assertEqual(self.fresh_report_state(report_id), before)
        self.assertEqual(self.moderation_actions_snapshot(), [])
        self.assertEqual(
            self.get_json(f"{case_url(case_a['id'])}/events")[0]["event_type"],
            "case_created",
        )

        self.assertEqual(self.set_priority(case_a["id"], "normal").status_code, 200)
        self.assertEqual(self.fresh_event_records(case_a["id"]), events_a)
        self.assertEqual(self.fresh_case_state(case_a["id"]), state_a)


class CaseOwnershipRoleTests(WorkflowTestCase):
    def test_multiple_cases_retain_assignees_and_role_attribution(self):
        client_2001 = self.client_for(2001)
        client_2005 = self.client_for(2005)
        client_2002 = self.client_for(2002)
        client_2003 = self.client_for(2003)
        reports_before = {
            report_id: self.fresh_report_state(report_id)
            for report_id in (5001, 5004)
        }

        case_a = self.create_case(
            client=client_2001, body={"title": "Ownership case A"}
        )
        case_b = self.create_case(
            client=client_2005, body={"title": "Ownership case B"}
        )
        self.assertEqual(case_a["created_by_moderator_id"], 2001)
        self.assertEqual(case_b["created_by_moderator_id"], 2005)

        assigned_a = self.assign(case_a["id"], 2001, client=client_2001)
        self.assertEqual(assigned_a.status_code, 200, assigned_a.text)
        assigned_b = self.assign(case_b["id"], 2005, client=client_2005)
        self.assertEqual(assigned_b.status_code, 200, assigned_b.text)

        state_a = self.fresh_case_state(case_a["id"])
        state_b = self.fresh_case_state(case_b["id"])
        events_a = self.fresh_event_records(case_a["id"])
        events_b = self.fresh_event_records(case_b["id"])

        takeover_a = self.assign(case_a["id"], 2005, client=client_2005)
        self.assertEqual(takeover_a.status_code, 403, takeover_a.text)
        takeover_b = self.assign(case_b["id"], 2001, client=client_2001)
        self.assertEqual(takeover_b.status_code, 403, takeover_b.text)

        self.assertEqual(self.fresh_case_state(case_a["id"]), state_a)
        self.assertEqual(self.fresh_case_state(case_b["id"]), state_b)
        self.assertEqual(self.fresh_event_records(case_a["id"]), events_a)
        self.assertEqual(self.fresh_event_records(case_b["id"]), events_b)

        senior_reassign = self.assign(
            case_a["id"], 2005, client=client_2002
        )
        self.assertEqual(senior_reassign.status_code, 200, senior_reassign.text)
        self.assertEqual(
            senior_reassign.json()["assigned_moderator_id"], 2005
        )
        admin_reassign = self.assign(
            case_b["id"], 2001, client=client_2003
        )
        self.assertEqual(admin_reassign.status_code, 200, admin_reassign.text)
        self.assertEqual(
            admin_reassign.json()["assigned_moderator_id"], 2001
        )

        final_state_a = self.fresh_case_state(case_a["id"])
        final_state_b = self.fresh_case_state(case_b["id"])
        final_events_a = self.fresh_event_records(case_a["id"])
        final_events_b = self.fresh_event_records(case_b["id"])
        self.assertEqual(final_state_a["assigned_moderator_id"], 2005)
        self.assertEqual(final_state_b["assigned_moderator_id"], 2001)
        self.assertEqual(final_state_a["created_by_moderator_id"], 2001)
        self.assertEqual(final_state_b["created_by_moderator_id"], 2005)
        self.assert_event_timeline(
            final_events_a,
            case_a["id"],
            [
                (
                    "case_created",
                    2001,
                    {
                        "title": "Ownership case A",
                        "status": "open",
                        "priority": "normal",
                    },
                ),
                (
                    "case_assigned",
                    2001,
                    {
                        "previous_assigned_moderator_id": None,
                        "assigned_moderator_id": 2001,
                    },
                ),
                (
                    "case_assigned",
                    2002,
                    {
                        "previous_assigned_moderator_id": 2001,
                        "assigned_moderator_id": 2005,
                    },
                ),
            ],
        )
        self.assert_event_timeline(
            final_events_b,
            case_b["id"],
            [
                (
                    "case_created",
                    2005,
                    {
                        "title": "Ownership case B",
                        "status": "open",
                        "priority": "normal",
                    },
                ),
                (
                    "case_assigned",
                    2005,
                    {
                        "previous_assigned_moderator_id": None,
                        "assigned_moderator_id": 2005,
                    },
                ),
                (
                    "case_assigned",
                    2003,
                    {
                        "previous_assigned_moderator_id": 2005,
                        "assigned_moderator_id": 2001,
                    },
                ),
            ],
        )

        noop_a = self.assign(case_a["id"], 2005, client=client_2002)
        self.assertEqual(noop_a.status_code, 200, noop_a.text)
        noop_b = self.assign(case_b["id"], 2001, client=client_2003)
        self.assertEqual(noop_b.status_code, 200, noop_b.text)
        self.assertEqual(self.fresh_case_state(case_a["id"]), final_state_a)
        self.assertEqual(self.fresh_case_state(case_b["id"]), final_state_b)
        self.assertEqual(
            self.fresh_event_records(case_a["id"]), final_events_a
        )
        self.assertEqual(
            self.fresh_event_records(case_b["id"]), final_events_b
        )

        for report_id, before in reports_before.items():
            self.assertEqual(self.fresh_report_state(report_id), before)
        self.assertEqual(self.moderation_actions_snapshot(), [])
        self.assertEqual(
            self.get_ok(f"{case_url(case_a['id'])}", client=client_2002)[
                "assigned_moderator_id"
            ],
            2005,
        )
        self.assertEqual(
            self.get_ok(f"{case_url(case_b['id'])}", client=client_2003)[
                "assigned_moderator_id"
            ],
            2001,
        )


class FailedWorkflowRecoveryTests(WorkflowTestCase):
    def failing_client(self):
        client = TestClient(
            self.app,
            headers=self.auth_headers,
            raise_server_exceptions=False,
        )
        self.addCleanup(client.close)
        return client

    def test_failed_request_preserves_committed_work_and_recovers(self):
        case = self.create_case(body={"title": "Recovery case"})
        case_id = case["id"]
        self.assertEqual(self.add_report(case_id, 5001).status_code, 201)
        note = self.create_note(5001)
        evidence = self.create_evidence(5001)

        case_before = self.fresh_case_state(case_id)
        events_before = self.fresh_event_records(case_id)
        associations_before = self.association_snapshot(case_id)
        notes_before = self.notes_snapshot(5001)
        evidence_before = self.evidence_snapshot(5001)
        report_before = self.fresh_report_state(5001)
        self.assertEqual(len(events_before), 2)
        self.assertEqual(len(notes_before), 1)
        self.assertEqual(notes_before[0]["id"], note["id"])
        self.assertEqual(len(evidence_before), 1)
        self.assertEqual(evidence_before[0]["id"], evidence["id"])

        failing = self.failing_client()
        sentinel = "simulated workflow failure"
        with mock.patch.object(
            case_event_repository,
            "create_case_event",
            side_effect=RuntimeError(sentinel),
        ):
            response = failing.patch(
                f"{case_url(case_id)}/status",
                json={"status": "investigating"},
            )
        self.assert_generic_500(response, sentinel)

        self.assertEqual(self.fresh_case_state(case_id), case_before)
        self.assertEqual(self.fresh_event_records(case_id), events_before)
        self.assertEqual(self.association_snapshot(case_id), associations_before)
        self.assertEqual(self.notes_snapshot(5001), notes_before)
        self.assertEqual(self.evidence_snapshot(5001), evidence_before)
        self.assertEqual(self.fresh_report_state(5001), report_before)
        self.assertEqual(self.fresh_case_state(case_id)["status"], "open")
        self.assertEqual(self.moderation_actions_snapshot(), [])

        recovered = self.set_status(case_id, "investigating")
        self.assertEqual(recovered.status_code, 200, recovered.text)
        self.assertEqual(recovered.json()["status"], "investigating")

        recovered_case = self.fresh_case_state(case_id)
        self.assertEqual(recovered_case["status"], "investigating")
        recovered_events = self.fresh_event_records(case_id)
        self.assertEqual(recovered_events[: len(events_before)], events_before)
        self.assertEqual(len(recovered_events), len(events_before) + 1)
        self.assert_event_timeline(
            recovered_events,
            case_id,
            [
                (
                    "case_created",
                    2001,
                    {
                        "title": "Recovery case",
                        "status": "open",
                        "priority": "normal",
                    },
                ),
                ("report_added", 2001, {"report_id": 5001}),
                (
                    "status_changed",
                    2001,
                    {
                        "previous_status": "open",
                        "new_status": "investigating",
                    },
                ),
            ],
        )

        noop = self.set_status(case_id, "investigating")
        self.assertEqual(noop.status_code, 200, noop.text)
        self.assertEqual(self.fresh_case_state(case_id), recovered_case)
        self.assertEqual(self.fresh_event_records(case_id), recovered_events)
        self.assertEqual(
            self.get_ok(f"{case_url(case_id)}/events")[-1]["event_type"],
            "status_changed",
        )


class SQLiteCaseConstraintTests(WorkflowTestCase):
    def assert_integrity_rejected(self, instance):
        with self.Session() as fresh:
            fresh.add(instance)
            with self.assertRaises(IntegrityError):
                fresh.commit()
            fresh.rollback()
            self.assertEqual(
                fresh.execute(text("SELECT 1")).scalar_one(), 1
            )

    def test_case_tables_enforce_foreign_keys_unique_and_check_constraints(self):
        case = self.create_case(body={"title": "Constraint case"})
        other_case = self.create_case(body={"title": "Other constraint case"})
        self.assertEqual(self.add_report(case["id"], 5001).status_code, 201)
        now = datetime.now(timezone.utc)

        rejected = (
            (
                "case report missing case",
                case_report(
                    case_id=999999,
                    report_id=5004,
                    added_by_moderator_id=2001,
                    added_at=now,
                ),
            ),
            (
                "case report missing report",
                case_report(
                    case_id=case["id"],
                    report_id=999999,
                    added_by_moderator_id=2001,
                    added_at=now,
                ),
            ),
            (
                "case report missing moderator",
                case_report(
                    case_id=case["id"],
                    report_id=5004,
                    added_by_moderator_id=999999,
                    added_at=now,
                ),
            ),
            (
                "duplicate report association",
                case_report(
                    case_id=other_case["id"],
                    report_id=5001,
                    added_by_moderator_id=2001,
                    added_at=now,
                ),
            ),
            (
                "case event missing case",
                case_event(
                    case_id=999999,
                    moderator_id=2001,
                    event_type="report_added",
                    details={"report_id": 5004},
                    created_at=now,
                ),
            ),
            (
                "case event missing moderator",
                case_event(
                    case_id=case["id"],
                    moderator_id=999999,
                    event_type="report_added",
                    details={"report_id": 5004},
                    created_at=now,
                ),
            ),
            (
                "case event invalid type",
                case_event(
                    case_id=case["id"],
                    moderator_id=2001,
                    event_type="assignment_changed",
                    details={
                        "previous_assigned_moderator_id": None,
                        "assigned_moderator_id": 2001,
                    },
                    created_at=now,
                ),
            ),
            (
                "case invalid status",
                investigation_case(
                    created_by_moderator_id=2001,
                    status="archived",
                    created_at=now,
                    updated_at=now,
                ),
            ),
            (
                "case invalid priority",
                investigation_case(
                    created_by_moderator_id=2001,
                    priority="urgent",
                    created_at=now,
                    updated_at=now,
                ),
            ),
        )
        for label, instance in rejected:
            with self.subTest(constraint=label):
                self.assert_integrity_rejected(instance)

        self.assertEqual(
            [
                row["report_id"]
                for row in self.association_snapshot(case["id"])
            ],
            [5001],
        )
        self.assertEqual(self.association_snapshot(other_case["id"]), [])
        self.assertEqual(len(self.fresh_event_records(case["id"])), 2)
        self.assertEqual(len(self.fresh_event_records(other_case["id"])), 1)
        self.assertEqual(self.fresh_report_state(5001)["status"], "pending")
        self.assertIsNone(
            self.fresh_report_state(5001)["assigned_moderator_id"]
        )
        self.assertEqual(self.moderation_actions_snapshot(), [])
        self.assertEqual(
            self.get_json(f"{case_url(case['id'])}")["status"], "open"
        )
