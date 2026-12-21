"""Shared helpers for Part 6 cross-layer HTTP integration tests."""

from case_regression_support import (
    VALID_EVIDENCE,
    VALID_NOTE,
    SecurityRegressionTestCase,
)
from trust_safety.repositories import (
    case_event_repository,
    case_report_repository,
    investigation_case_repository,
    investigation_note_repository,
    moderation_action_repository,
    report_evidence_repository,
    report_repository,
)


def report_url(report_id):
    return f"/api/v1/reports/{report_id}"


def notes_url(report_id):
    return f"/api/v1/reports/{report_id}/notes"


def evidence_url(report_id):
    return f"/api/v1/reports/{report_id}/evidence"


def moderation_url(report_id):
    return f"/api/v1/reports/{report_id}/moderation"


def user_actions_url(user_id):
    return f"/api/v1/users/{user_id}/moderation-actions"


class WorkflowTestCase(SecurityRegressionTestCase):
    """Workflow helpers over real HTTP, services, repositories and sessions."""

    def create_note(self, report_id=5001, body=None, client=None):
        response = (client or self.client).post(
            notes_url(report_id),
            json=dict(VALID_NOTE if body is None else body),
        )
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def create_evidence(self, report_id=5001, body=None, client=None):
        response = (client or self.client).post(
            evidence_url(report_id),
            json=dict(VALID_EVIDENCE if body is None else body),
        )
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def moderate(self, report_id, decision, reason, client=None):
        return (client or self.client).post(
            moderation_url(report_id),
            json={"decision": decision, "reason": reason},
        )

    def get_ok(self, path, client=None):
        response = (client or self.client).get(path)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def association_snapshot(self, case_id):
        with self.Session() as fresh:
            rows = case_report_repository.get_reports_for_case(fresh, case_id)
            return [
                {
                    "id": row.id,
                    "case_id": row.case_id,
                    "report_id": row.report_id,
                    "added_by_moderator_id": row.added_by_moderator_id,
                    "added_at": row.added_at,
                }
                for row in rows
            ]

    def fresh_case_state(self, case_id):
        with self.Session() as fresh:
            stored = investigation_case_repository.get_case_by_id(
                fresh, case_id
            )
            self.assertIsNotNone(stored)
            return {
                "id": stored.id,
                "title": stored.title,
                "description": stored.description,
                "status": stored.status,
                "priority": stored.priority,
                "assigned_moderator_id": stored.assigned_moderator_id,
                "created_by_moderator_id": stored.created_by_moderator_id,
                "created_at": stored.created_at,
                "updated_at": stored.updated_at,
            }

    def fresh_report_state(self, report_id):
        with self.Session() as fresh:
            stored = report_repository.get_report_by_id(fresh, report_id)
            self.assertIsNotNone(stored)
            return {
                "id": stored.id,
                "reporter_id": stored.reporter_id,
                "reported_user_id": stored.reported_user_id,
                "category": stored.category,
                "description": stored.description,
                "severity": stored.severity,
                "status": stored.status,
                "assigned_moderator_id": stored.assigned_moderator_id,
                "created_at": stored.created_at,
            }

    def fresh_event_records(self, case_id):
        with self.Session() as fresh:
            events = case_event_repository.get_events_for_case(fresh, case_id)
            return [
                {
                    "id": event.id,
                    "case_id": event.case_id,
                    "moderator_id": event.moderator_id,
                    "event_type": event.event_type,
                    "details": dict(event.details),
                    "created_at": event.created_at,
                }
                for event in events
            ]

    def notes_snapshot(self, report_id):
        with self.Session() as fresh:
            rows = investigation_note_repository.get_notes_for_report(
                fresh, report_id
            )
            return [
                {
                    "id": row.id,
                    "report_id": row.report_id,
                    "moderator_id": row.moderator_id,
                    "content": row.content,
                    "created_at": row.created_at,
                }
                for row in rows
            ]

    def evidence_snapshot(self, report_id):
        with self.Session() as fresh:
            rows = report_evidence_repository.get_evidence_for_report(
                fresh, report_id
            )
            return [
                {
                    "id": row.id,
                    "report_id": row.report_id,
                    "submitted_by_moderator_id": row.submitted_by_moderator_id,
                    "evidence_type": row.evidence_type,
                    "reference": row.reference,
                    "description": row.description,
                    "created_at": row.created_at,
                }
                for row in rows
            ]

    def moderation_actions_snapshot(self, user_id=None):
        with self.Session() as fresh:
            if user_id is None:
                rows = moderation_action_repository.list_actions(fresh)
            else:
                rows = moderation_action_repository.get_actions_for_user(
                    fresh, user_id
                )
            return [
                {
                    "id": row.id,
                    "user_id": row.user_id,
                    "moderator_id": row.moderator_id,
                    "report_id": row.report_id,
                    "action": row.action,
                    "reason": row.reason,
                    "created_at": row.created_at,
                }
                for row in rows
            ]

    def assert_utc(self, value):
        self.assertIsNotNone(value.tzinfo)
        self.assertEqual(value.utcoffset().total_seconds(), 0)

    def assert_event_timeline(self, events, case_id, expected):
        self.assertEqual(
            [
                (
                    event["event_type"],
                    event["case_id"],
                    event["moderator_id"],
                    event["details"],
                )
                for event in events
            ],
            [
                (event_type, case_id, moderator_id, details)
                for event_type, moderator_id, details in expected
            ],
        )
        event_ids = [event["id"] for event in events]
        self.assertEqual(event_ids, sorted(event_ids))
        self.assertEqual(len(event_ids), len(set(event_ids)))
        timestamps = [event["created_at"] for event in events]
        for timestamp in timestamps:
            self.assert_utc(timestamp)
        self.assertEqual(timestamps, sorted(timestamps))
