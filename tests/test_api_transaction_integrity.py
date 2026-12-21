"""Part 5 transaction-integrity tests for investigation and case APIs.

The API layer owns the request-level transaction: a successful mutation
commits once, a failed mutation commits nothing, and a repository or event
failure leaves no partial state.
"""

import sys
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import select  # noqa: E402

from case_regression_support import (  # noqa: E402
    CASES_URL,
    EVIDENCE_URL,
    NOTES_URL,
    VALID_CASE,
    VALID_EVIDENCE,
    VALID_NOTE,
    SecurityRegressionTestCase,
    case_url,
)
from trust_safety.db.models import CaseReport, InvestigationCase  # noqa: E402
from trust_safety.repositories import (  # noqa: E402
    case_event_repository,
    case_report_repository,
    investigation_case_repository,
    investigation_note_repository,
    report_evidence_repository,
)


class TransactionIntegrityTests(SecurityRegressionTestCase):
    def failing_client(self):
        client = TestClient(
            self.app,
            headers=self.auth_headers,
            raise_server_exceptions=False,
        )
        self.addCleanup(client.close)
        return client

    def snapshot(self, case_id):
        with self.Session() as fresh:
            stored = fresh.get(InvestigationCase, case_id)
            return {
                "status": stored.status,
                "priority": stored.priority,
                "assigned_moderator_id": stored.assigned_moderator_id,
                "updated_at": stored.updated_at,
            }

    def measured_commit_count(self, callback):
        calls = []
        real_commit = self.Session.class_.commit

        def counting_commit(session, *args, **kwargs):
            calls.append(session)
            return real_commit(session, *args, **kwargs)

        with mock.patch.object(
            self.Session.class_, "commit", counting_commit
        ):
            response = callback()
        return len(calls), response

    def test_successful_writes_commit_once_and_reads_never_commit(self):
        count, response = self.measured_commit_count(
            lambda: self.client.post(CASES_URL, json=VALID_CASE)
        )
        self.assertEqual((count, response.status_code), (1, 201), response.text)
        case_id = response.json()["id"]

        count, response = self.measured_commit_count(
            lambda: self.client.post(
                f"{case_url(case_id)}/reports", json={"report_id": 5001}
            )
        )
        self.assertEqual((count, response.status_code), (1, 201), response.text)

        count, response = self.measured_commit_count(
            lambda: self.client.patch(
                f"{case_url(case_id)}/assignment",
                json={"target_moderator_id": 2001},
            )
        )
        self.assertEqual((count, response.status_code), (1, 200), response.text)

        count, response = self.measured_commit_count(
            lambda: self.client.patch(
                f"{case_url(case_id)}/status",
                json={"status": "investigating"},
            )
        )
        self.assertEqual((count, response.status_code), (1, 200), response.text)

        count, response = self.measured_commit_count(
            lambda: self.client.patch(
                f"{case_url(case_id)}/priority", json={"priority": "critical"}
            )
        )
        self.assertEqual((count, response.status_code), (1, 200), response.text)

        count, response = self.measured_commit_count(
            lambda: self.client.post(NOTES_URL, json=VALID_NOTE)
        )
        self.assertEqual((count, response.status_code), (1, 201), response.text)

        count, response = self.measured_commit_count(
            lambda: self.client.post(EVIDENCE_URL, json=VALID_EVIDENCE)
        )
        self.assertEqual((count, response.status_code), (1, 201), response.text)

        count, response = self.measured_commit_count(
            lambda: self.client.delete(f"{case_url(case_id)}/assignment")
        )
        self.assertEqual((count, response.status_code), (1, 200), response.text)

        read_requests = [
            lambda: self.client.get(CASES_URL),
            lambda: self.client.get(case_url(case_id)),
            lambda: self.client.get(f"{case_url(case_id)}/events"),
            lambda: self.client.get(NOTES_URL),
            lambda: self.client.get(EVIDENCE_URL),
        ]
        for request in read_requests:
            count, response = self.measured_commit_count(request)
            self.assertEqual((count, response.status_code), (0, 200))

    def test_failed_writes_never_commit(self):
        case = self.create_case()
        self.add_report(case["id"])

        requests = [
            lambda: self.client.post(
                CASES_URL, json={"title": "   "}
            ),
            lambda: self.client.patch(
                f"{case_url(case['id'])}/status",
                json={"status": "resolved"},
            ),
            lambda: self.client.post(
                f"{case_url(case['id'])}/reports", json={"report_id": 5001}
            ),
            lambda: self.client.patch(
                f"{case_url(case['id'])}/assignment",
                json={"target_moderator_id": 2004},
            ),
        ]
        expected = [422, 409, 409, 409]
        for request, status_code in zip(requests, expected):
            count, response = self.measured_commit_count(request)
            self.assertEqual(
                (count, response.status_code), (0, status_code), response.text
            )

    def test_event_failure_rolls_back_assign_unassign_status_and_priority(self):
        failing = self.failing_client()
        sentinel = "simulated event failure"

        assign_case = self.create_case()
        before = self.snapshot(assign_case["id"])
        events_before = self.event_count()
        with mock.patch.object(
            case_event_repository,
            "create_case_event",
            side_effect=RuntimeError(sentinel),
        ):
            response = failing.patch(
                f"{case_url(assign_case['id'])}/assignment",
                json={"target_moderator_id": 2001},
            )
        self.assert_generic_500(response, sentinel)
        self.assertEqual(self.snapshot(assign_case["id"]), before)
        self.assertEqual(self.event_count(), events_before)

        unassign_case = self.create_case()
        self.assertEqual(
            self.assign(unassign_case["id"]).status_code, 200
        )
        before = self.snapshot(unassign_case["id"])
        events_before = self.event_count()
        with mock.patch.object(
            case_event_repository,
            "create_case_event",
            side_effect=RuntimeError(sentinel),
        ):
            response = failing.delete(
                f"{case_url(unassign_case['id'])}/assignment"
            )
        self.assert_generic_500(response, sentinel)
        self.assertEqual(self.snapshot(unassign_case["id"]), before)
        self.assertEqual(self.event_count(), events_before)

        status_case = self.create_case()
        before = self.snapshot(status_case["id"])
        events_before = self.event_count()
        with mock.patch.object(
            case_event_repository,
            "create_case_event",
            side_effect=RuntimeError(sentinel),
        ):
            response = failing.patch(
                f"{case_url(status_case['id'])}/status",
                json={"status": "investigating"},
            )
        self.assert_generic_500(response, sentinel)
        self.assertEqual(self.snapshot(status_case["id"]), before)
        self.assertEqual(self.event_count(), events_before)

        priority_case = self.create_case()
        before = self.snapshot(priority_case["id"])
        events_before = self.event_count()
        with mock.patch.object(
            case_event_repository,
            "create_case_event",
            side_effect=RuntimeError(sentinel),
        ):
            response = failing.patch(
                f"{case_url(priority_case['id'])}/priority",
                json={"priority": "critical"},
            )
        self.assert_generic_500(response, sentinel)
        self.assertEqual(self.snapshot(priority_case["id"]), before)
        self.assertEqual(self.event_count(), events_before)

    def test_state_write_failure_leaves_no_event(self):
        failing = self.failing_client()
        sentinel = "simulated repository failure"

        with mock.patch.object(
            investigation_case_repository,
            "create_case",
            side_effect=RuntimeError(sentinel),
        ):
            response = failing.post(CASES_URL, json=VALID_CASE)
        self.assert_generic_500(response, sentinel)
        self.assertEqual(self.case_count(), 0)
        self.assertEqual(self.event_count(), 0)

        association_case = self.create_case()
        events_before = self.event_count()
        with mock.patch.object(
            case_report_repository,
            "create_case_report",
            side_effect=RuntimeError(sentinel),
        ):
            response = failing.post(
                f"{case_url(association_case['id'])}/reports",
                json={"report_id": 5001},
            )
        self.assert_generic_500(response, sentinel)
        self.assertEqual(self.association_count(), 0)
        self.assertEqual(self.event_count(), events_before)

        assign_case = self.create_case()
        before = self.snapshot(assign_case["id"])
        events_before = self.event_count()
        with mock.patch.object(
            investigation_case_repository,
            "update_case",
            side_effect=RuntimeError(sentinel),
        ):
            response = failing.patch(
                f"{case_url(assign_case['id'])}/assignment",
                json={"target_moderator_id": 2001},
            )
        self.assert_generic_500(response, sentinel)
        self.assertEqual(self.snapshot(assign_case["id"]), before)
        self.assertEqual(self.event_count(), events_before)

        unassign_case = self.create_case()
        self.assertEqual(self.assign(unassign_case["id"]).status_code, 200)
        before = self.snapshot(unassign_case["id"])
        events_before = self.event_count()
        with mock.patch.object(
            investigation_case_repository,
            "update_case",
            side_effect=RuntimeError(sentinel),
        ):
            response = failing.delete(
                f"{case_url(unassign_case['id'])}/assignment"
            )
        self.assert_generic_500(response, sentinel)
        self.assertEqual(self.snapshot(unassign_case["id"]), before)
        self.assertEqual(self.event_count(), events_before)

        status_case = self.create_case()
        before = self.snapshot(status_case["id"])
        events_before = self.event_count()
        with mock.patch.object(
            investigation_case_repository,
            "update_case",
            side_effect=RuntimeError(sentinel),
        ):
            response = failing.patch(
                f"{case_url(status_case['id'])}/status",
                json={"status": "investigating"},
            )
        self.assert_generic_500(response, sentinel)
        self.assertEqual(self.snapshot(status_case["id"]), before)
        self.assertEqual(self.event_count(), events_before)

        priority_case = self.create_case()
        before = self.snapshot(priority_case["id"])
        events_before = self.event_count()
        with mock.patch.object(
            investigation_case_repository,
            "update_case",
            side_effect=RuntimeError(sentinel),
        ):
            response = failing.patch(
                f"{case_url(priority_case['id'])}/priority",
                json={"priority": "critical"},
            )
        self.assert_generic_500(response, sentinel)
        self.assertEqual(self.snapshot(priority_case["id"]), before)
        self.assertEqual(self.event_count(), events_before)

        with mock.patch.object(
            investigation_note_repository,
            "create_investigation_note",
            side_effect=RuntimeError(sentinel),
        ):
            response = failing.post(NOTES_URL, json=VALID_NOTE)
        self.assert_generic_500(response, sentinel)
        self.assertEqual(self.note_count(), 0)

        with mock.patch.object(
            report_evidence_repository,
            "create_report_evidence",
            side_effect=RuntimeError(sentinel),
        ):
            response = failing.post(EVIDENCE_URL, json=VALID_EVIDENCE)
        self.assert_generic_500(response, sentinel)
        self.assertEqual(self.evidence_count(), 0)

    def test_unique_violation_at_api_is_generic_and_leaves_no_event(self):
        first = self.create_case()
        second = self.create_case()
        self.assertEqual(self.add_report(first["id"]).status_code, 201)
        events_before = self.event_count()
        failing = self.failing_client()

        with mock.patch.object(
            case_report_repository,
            "get_case_report_by_report_id",
            return_value=None,
        ):
            response = failing.post(
                f"{case_url(second['id'])}/reports",
                json={"report_id": 5001},
            )

        self.assert_generic_500(response, "UNIQUE constraint failed")
        self.assertEqual(self.association_count(), 1)
        self.assertEqual(self.event_count(), events_before)

        with self.Session() as fresh:
            association = fresh.scalar(select(CaseReport))
            self.assertEqual(association.case_id, first["id"])
        self.assertEqual(
            [event.event_type for event in self.events_for(second["id"])],
            ["case_created"],
        )

        self.assertEqual(
            self.client.post(CASES_URL, json=VALID_CASE).status_code, 201
        )
        self.assertEqual(self.client.get(CASES_URL).status_code, 200)

    def test_failed_request_does_not_poison_the_next_request(self):
        failing = self.failing_client()
        with mock.patch.object(
            case_event_repository,
            "create_case_event",
            side_effect=RuntimeError("simulated event failure"),
        ):
            response = failing.post(CASES_URL, json=VALID_CASE)
        self.assertEqual(response.status_code, 500, response.text)

        recovered = self.client.post(CASES_URL, json=VALID_CASE)
        self.assertEqual(recovered.status_code, 201, recovered.text)
        self.assertEqual(self.case_count(), 1)
        self.assertEqual(self.event_count(), 1)
        self.assertEqual(
            [case["id"] for case in self.client.get(CASES_URL).json()],
            [recovered.json()["id"]],
        )
