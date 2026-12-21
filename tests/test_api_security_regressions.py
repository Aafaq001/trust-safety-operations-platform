"""Part 5 security regression tests for investigation and case APIs.

These tests exercise identity, mass-assignment, input-validation,
evidence-safety, and error-disclosure boundaries through the real FastAPI
application, real services, and a temporary SQLite database.
"""

import socket
import sys
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import select  # noqa: E402

from api_support import (  # noqa: E402
    ACTIVE_MODERATOR_ID,
    INACTIVE_MODERATOR_ID,
    bearer_headers,
)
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
from repository_support import moderator  # noqa: E402
from trust_safety.api.dependencies import (  # noqa: E402
    INACTIVE_MODERATOR_DETAIL,
    INVALID_TOKEN_DETAIL,
)
from trust_safety.auth.token import create_access_token  # noqa: E402
from trust_safety.db.models import (  # noqa: E402
    CaseReport,
    InvestigationCase,
    ReportEvidence,
)
from trust_safety.repositories import moderator_repository  # noqa: E402
from trust_safety.services import (  # noqa: E402
    case_management_service,
    investigation_note_service,
    report_evidence_service,
)


class StaleIdentityTests(SecurityRegressionTestCase):
    def test_deleted_moderator_token_is_rejected_on_new_endpoints(self):
        self.session.add(moderator(2999, "mod_temp"))
        self.session.commit()
        headers = bearer_headers(2999, token=create_access_token(2999))

        allowed = self.anonymous_client.get(CASES_URL, headers=headers)
        self.assertEqual(allowed.status_code, 200, allowed.text)

        fresh = self.open_session()
        stored = moderator_repository.get_moderator_by_id(fresh, 2999)
        fresh.delete(stored)
        fresh.commit()

        rejected = self.anonymous_client.get(CASES_URL, headers=headers)
        self.assertEqual(rejected.status_code, 401, rejected.text)
        self.assertEqual(rejected.json(), {"detail": INVALID_TOKEN_DETAIL})

        note = self.anonymous_client.post(
            NOTES_URL, json=VALID_NOTE, headers=headers
        )
        self.assertEqual(note.status_code, 401, note.text)
        self.assertEqual(note.json(), {"detail": INVALID_TOKEN_DETAIL})
        self.assertEqual(self.note_count(), 0)

    def test_deactivated_moderator_token_is_forbidden_on_new_endpoints(self):
        headers = bearer_headers(2002)
        self.assertEqual(
            self.anonymous_client.get(CASES_URL, headers=headers).status_code,
            200,
        )

        fresh = self.open_session()
        stored = moderator_repository.get_moderator_by_id(fresh, 2002)
        stored.is_active = False
        fresh.commit()

        read = self.anonymous_client.get(CASES_URL, headers=headers)
        self.assertEqual(read.status_code, 403, read.text)
        self.assertEqual(read.json(), {"detail": INACTIVE_MODERATOR_DETAIL})

        write = self.anonymous_client.post(
            CASES_URL, json=VALID_CASE, headers=headers
        )
        self.assertEqual(write.status_code, 403, write.text)
        self.assertEqual(write.json(), {"detail": INACTIVE_MODERATOR_DETAIL})
        self.assertEqual(self.case_count(), 0)

    def test_inactive_actor_is_forbidden_on_every_new_operation(self):
        operations = [
            ("POST", CASES_URL, VALID_CASE),
            ("GET", CASES_URL, None),
            ("GET", case_url(6001), None),
            ("POST", f"{case_url(6001)}/reports", {"report_id": 5001}),
            (
                "PATCH",
                f"{case_url(6001)}/assignment",
                {"target_moderator_id": 2001},
            ),
            ("DELETE", f"{case_url(6001)}/assignment", None),
            (
                "PATCH",
                f"{case_url(6001)}/status",
                {"status": "investigating"},
            ),
            (
                "PATCH",
                f"{case_url(6001)}/priority",
                {"priority": "high"},
            ),
            ("GET", f"{case_url(6001)}/events", None),
            ("POST", NOTES_URL, VALID_NOTE),
            ("GET", NOTES_URL, None),
            ("GET", "/api/v1/notes/9001", None),
            ("POST", EVIDENCE_URL, VALID_EVIDENCE),
            ("GET", EVIDENCE_URL, None),
            ("GET", "/api/v1/evidence/9001", None),
        ]
        client = self.client_for(INACTIVE_MODERATOR_ID)

        for method, path, body in operations:
            with self.subTest(method=method, path=path):
                response = client.request(method, path, json=body)
                self.assertEqual(response.status_code, 403, response.text)
                self.assertEqual(
                    response.json(), {"detail": INACTIVE_MODERATOR_DETAIL}
                )

        self.assertEqual(self.case_count(), 0)
        self.assertEqual(self.association_count(), 0)
        self.assertEqual(self.event_count(), 0)
        self.assertEqual(self.note_count(), 0)
        self.assertEqual(self.evidence_count(), 0)


class IdentityClaimTests(SecurityRegressionTestCase):
    def test_query_and_header_claims_do_not_change_creation_actors(self):
        headers = self.impersonation_headers()

        case = self.create_case(
            params={"created_by_moderator_id": 2002},
            headers=headers,
        )
        self.assertEqual(case["created_by_moderator_id"], ACTIVE_MODERATOR_ID)

        note = self.client.post(
            NOTES_URL,
            json=VALID_NOTE,
            params={"moderator_id": 2002},
            headers=headers,
        )
        self.assertEqual(note.status_code, 201, note.text)
        self.assertEqual(note.json()["moderator_id"], ACTIVE_MODERATOR_ID)

        evidence = self.client.post(
            EVIDENCE_URL,
            json=VALID_EVIDENCE,
            params={"submitted_by_moderator_id": 2002},
            headers=headers,
        )
        self.assertEqual(evidence.status_code, 201, evidence.text)
        self.assertEqual(
            evidence.json()["submitted_by_moderator_id"], ACTIVE_MODERATOR_ID
        )

    def test_query_and_header_claims_cannot_elevate_assignment(self):
        case = self.create_case()
        headers = self.impersonation_headers()

        denied = self.assign(
            case["id"],
            target=2002,
            params={"actor_moderator_id": 2002},
            headers=headers,
        )
        self.assertEqual(denied.status_code, 403, denied.text)
        fresh = self.open_session()
        stored = fresh.get(InvestigationCase, case["id"])
        self.assertIsNone(stored.assigned_moderator_id)

        allowed = self.assign(
            case["id"],
            target=2001,
            params={"actor_moderator_id": 2002},
            headers=headers,
        )
        self.assertEqual(allowed.status_code, 200, allowed.text)
        self.assertEqual(allowed.json()["assigned_moderator_id"], 2001)

    def test_event_attribution_uses_the_authenticated_moderator(self):
        headers = self.impersonation_headers()
        params = {"actor_moderator_id": 2002, "moderator_id": 2002}

        case = self.create_case(params=params, headers=headers)
        association = self.client.post(
            f"{case_url(case['id'])}/reports",
            json={"report_id": 5001},
            params=params,
            headers=headers,
        )
        self.assertEqual(association.status_code, 201, association.text)
        self.assertEqual(
            self.assign(case["id"], 2001, params=params, headers=headers).status_code,
            200,
        )
        self.assertEqual(
            self.set_status(
                case["id"], "investigating", params=params, headers=headers
            ).status_code,
            200,
        )
        self.assertEqual(
            self.set_priority(
                case["id"], "critical", params=params, headers=headers
            ).status_code,
            200,
        )
        self.assertEqual(
            self.unassign(case["id"], params=params, headers=headers).status_code,
            200,
        )

        events = self.events_for(case["id"])
        self.assertEqual(
            [event.event_type for event in events],
            [
                "case_created",
                "report_added",
                "case_assigned",
                "status_changed",
                "priority_changed",
                "case_unassigned",
            ],
        )
        self.assertEqual({event.moderator_id for event in events}, {2001})

        fresh = self.open_session()
        stored = fresh.get(InvestigationCase, case["id"])
        self.assertEqual(stored.created_by_moderator_id, 2001)
        association = fresh.scalar(
            select(CaseReport).where(CaseReport.case_id == case["id"])
        )
        self.assertEqual(association.added_by_moderator_id, 2001)


class TargetAuthorizationTests(SecurityRegressionTestCase):
    def test_inactive_and_missing_targets_are_rejected_for_every_role(self):
        for actor_id in (2001, 2002, 2003, 2005):
            client = self.client_for(actor_id)
            inactive_case = self.create_case()
            with self.subTest(actor_id=actor_id, target="inactive"):
                response = self.assign(
                    inactive_case["id"], 2004, client=client
                )
                self.assertEqual(response.status_code, 409, response.text)

            missing_case = self.create_case()
            with self.subTest(actor_id=actor_id, target="missing"):
                response = self.assign(
                    missing_case["id"], 9999, client=client
                )
                self.assertEqual(response.status_code, 404, response.text)

        fresh = self.open_session()
        for case_id in (
            inactive_case["id"],
            missing_case["id"],
        ):
            self.assertIsNone(fresh.get(InvestigationCase, case_id).assigned_moderator_id)


class MassAssignmentTests(SecurityRegressionTestCase):
    CASE_FIELDS = (
        "id",
        "created_by",
        "created_by_moderator_id",
        "assigned_moderator_id",
        "status",
        "event_type",
        "event_details",
        "created_at",
        "updated_at",
        "actor_moderator_id",
        "moderator_id",
    )
    ASSOCIATION_FIELDS = (
        "id",
        "case_id",
        "added_by_moderator_id",
        "added_at",
        "created_at",
        "updated_at",
        "event_type",
        "event_details",
        "actor_moderator_id",
    )
    ASSIGNMENT_FIELDS = (
        "id",
        "assigned_moderator_id",
        "created_at",
        "updated_at",
        "event_type",
        "event_details",
        "actor_moderator_id",
    )
    STATUS_FIELDS = (
        "id",
        "new_status",
        "created_at",
        "updated_at",
        "event_type",
        "event_details",
        "actor_moderator_id",
    )
    PRIORITY_FIELDS = (
        "id",
        "new_priority",
        "created_at",
        "updated_at",
        "event_type",
        "event_details",
        "actor_moderator_id",
    )
    NOTE_FIELDS = (
        "id",
        "report_id",
        "moderator_id",
        "created_at",
        "event_type",
        "event_details",
        "actor_moderator_id",
    )
    EVIDENCE_FIELDS = (
        "id",
        "report_id",
        "moderator_id",
        "submitted_by_moderator_id",
        "created_at",
        "event_type",
        "event_details",
        "actor_moderator_id",
    )

    def test_case_creation_rejects_server_managed_fields(self):
        for field in self.CASE_FIELDS:
            with self.subTest(field=field):
                response = self.client.post(
                    CASES_URL, json={**VALID_CASE, field: 2002}
                )
                self.assertEqual(response.status_code, 422, response.text)
        self.assertEqual(self.case_count(), 0)
        self.assertEqual(self.event_count(), 0)

    def test_report_association_rejects_server_managed_fields(self):
        case = self.create_case()
        for field in self.ASSOCIATION_FIELDS:
            with self.subTest(field=field):
                response = self.client.post(
                    f"{case_url(case['id'])}/reports",
                    json={"report_id": 5001, field: 2002},
                )
                self.assertEqual(response.status_code, 422, response.text)
        self.assertEqual(self.association_count(), 0)
        self.assertEqual(self.event_count(), 1)

    def test_assignment_rejects_server_managed_fields(self):
        case = self.create_case()
        for field in self.ASSIGNMENT_FIELDS:
            with self.subTest(field=field):
                response = self.client.patch(
                    f"{case_url(case['id'])}/assignment",
                    json={"target_moderator_id": 2001, field: 2002},
                )
                self.assertEqual(response.status_code, 422, response.text)
        fresh = self.open_session()
        self.assertIsNone(
            fresh.get(InvestigationCase, case["id"]).assigned_moderator_id
        )
        self.assertEqual(self.event_count(), 1)

    def test_status_and_priority_reject_server_managed_fields(self):
        case = self.create_case()
        for field in self.STATUS_FIELDS:
            with self.subTest(endpoint="status", field=field):
                response = self.client.patch(
                    f"{case_url(case['id'])}/status",
                    json={"status": "investigating", field: 2002},
                )
                self.assertEqual(response.status_code, 422, response.text)
        for field in self.PRIORITY_FIELDS:
            with self.subTest(endpoint="priority", field=field):
                response = self.client.patch(
                    f"{case_url(case['id'])}/priority",
                    json={"priority": "high", field: 2002},
                )
                self.assertEqual(response.status_code, 422, response.text)

        fresh = self.open_session()
        stored = fresh.get(InvestigationCase, case["id"])
        self.assertEqual(stored.status, "open")
        self.assertEqual(stored.priority, VALID_CASE["priority"])
        self.assertEqual(self.event_count(), 1)

    def test_note_and_evidence_creation_reject_server_managed_fields(self):
        for field in self.NOTE_FIELDS:
            with self.subTest(endpoint="note", field=field):
                response = self.client.post(
                    NOTES_URL, json={**VALID_NOTE, field: 2002}
                )
                self.assertEqual(response.status_code, 422, response.text)
        for field in self.EVIDENCE_FIELDS:
            with self.subTest(endpoint="evidence", field=field):
                response = self.client.post(
                    EVIDENCE_URL, json={**VALID_EVIDENCE, field: 2002}
                )
                self.assertEqual(response.status_code, 422, response.text)
        self.assertEqual(self.note_count(), 0)
        self.assertEqual(self.evidence_count(), 0)


class PathAndTypeValidationTests(SecurityRegressionTestCase):
    def test_zero_and_negative_path_ids_return_404_without_side_effects(self):
        for bad_id in (0, -1, -999):
            case_requests = [
                ("GET", case_url(bad_id), None),
                ("GET", f"{case_url(bad_id)}/events", None),
                ("POST", f"{case_url(bad_id)}/reports", {"report_id": 5001}),
                (
                    "PATCH",
                    f"{case_url(bad_id)}/assignment",
                    {"target_moderator_id": 2001},
                ),
                ("DELETE", f"{case_url(bad_id)}/assignment", None),
                (
                    "PATCH",
                    f"{case_url(bad_id)}/status",
                    {"status": "investigating"},
                ),
                (
                    "PATCH",
                    f"{case_url(bad_id)}/priority",
                    {"priority": "high"},
                ),
            ]
            for method, path, body in case_requests:
                with self.subTest(bad_id=bad_id, method=method, path=path):
                    response = self.client.request(method, path, json=body)
                    self.assertEqual(response.status_code, 404, response.text)

            report_requests = [
                ("GET", f"/api/v1/reports/{bad_id}/notes", None),
                ("GET", f"/api/v1/reports/{bad_id}/evidence", None),
                ("POST", f"/api/v1/reports/{bad_id}/notes", VALID_NOTE),
                ("POST", f"/api/v1/reports/{bad_id}/evidence", VALID_EVIDENCE),
                ("GET", f"/api/v1/notes/{bad_id}", None),
                ("GET", f"/api/v1/evidence/{bad_id}", None),
            ]
            for method, path, body in report_requests:
                with self.subTest(bad_id=bad_id, method=method, path=path):
                    response = self.client.request(method, path, json=body)
                    self.assertEqual(response.status_code, 404, response.text)

        self.assertEqual(self.case_count(), 0)
        self.assertEqual(self.association_count(), 0)
        self.assertEqual(self.event_count(), 0)
        self.assertEqual(self.note_count(), 0)
        self.assertEqual(self.evidence_count(), 0)
        self.assertEqual(self.get_json("/api/v1/reports/5001")["status"], "pending")

    def test_nested_and_wrong_scalar_types_return_422(self):
        for body in (
            {"title": ["Case"]},
            {"title": "Case", "description": {"text": "Nested"}},
            {"title": "Case", "priority": 1},
            {"title": {"text": "Nested"}},
        ):
            with self.subTest(endpoint="case", body=body):
                response = self.client.post(CASES_URL, json=body)
                self.assertEqual(response.status_code, 422, response.text)

        for body in (
            {"content": {"text": "Nested"}},
            {"content": ["Note"]},
        ):
            with self.subTest(endpoint="note", body=body):
                response = self.client.post(NOTES_URL, json=body)
                self.assertEqual(response.status_code, 422, response.text)

        for body in (
            {**VALID_EVIDENCE, "evidence_type": ["url"]},
            {**VALID_EVIDENCE, "reference": {"url": "x"}},
            {**VALID_EVIDENCE, "description": ["Description"]},
        ):
            with self.subTest(endpoint="evidence", body=body):
                response = self.client.post(EVIDENCE_URL, json=body)
                self.assertEqual(response.status_code, 422, response.text)

        case = self.create_case()
        for body in (
            {"report_id": [5001]},
            {"report_id": {"id": 5001}},
            {"report_id": "5001"},
            {"report_id": 5001.0},
        ):
            with self.subTest(endpoint="association", body=body):
                response = self.client.post(
                    f"{case_url(case['id'])}/reports", json=body
                )
                self.assertEqual(response.status_code, 422, response.text)

        for body in (
            {"target_moderator_id": [2001]},
            {"target_moderator_id": {"id": 2001}},
            {"target_moderator_id": "2001"},
        ):
            with self.subTest(endpoint="assignment", body=body):
                response = self.client.patch(
                    f"{case_url(case['id'])}/assignment", json=body
                )
                self.assertEqual(response.status_code, 422, response.text)

        for body in (
            {"status": ["investigating"]},
            {"status": {"value": "investigating"}},
        ):
            with self.subTest(endpoint="status", body=body):
                response = self.client.patch(
                    f"{case_url(case['id'])}/status", json=body
                )
                self.assertEqual(response.status_code, 422, response.text)

        for body in (
            {"priority": ["high"]},
            {"priority": {"value": "high"}},
        ):
            with self.subTest(endpoint="priority", body=body):
                response = self.client.patch(
                    f"{case_url(case['id'])}/priority", json=body
                )
                self.assertEqual(response.status_code, 422, response.text)

        self.assertEqual(self.case_count(), 1)
        self.assertEqual(self.association_count(), 0)
        self.assertEqual(self.event_count(), 1)
        self.assertEqual(self.note_count(), 0)
        self.assertEqual(self.evidence_count(), 0)
        fresh = self.open_session()
        stored = fresh.get(InvestigationCase, case["id"])
        self.assertEqual(stored.status, "open")
        self.assertEqual(stored.priority, VALID_CASE["priority"])
        self.assertIsNone(stored.assigned_moderator_id)


class EvidenceSafetyTests(SecurityRegressionTestCase):
    def test_url_evidence_makes_no_outbound_connection(self):
        reference = "https://unresolvable.invalid/evidence?token=not-a-real-token"
        failure = AssertionError("outbound network access attempted")

        with mock.patch(
            "socket.create_connection", side_effect=failure
        ), mock.patch(
            "socket.getaddrinfo", side_effect=failure
        ):
            response = self.client.post(
                EVIDENCE_URL,
                json={
                    **VALID_EVIDENCE,
                    "evidence_type": "url",
                    "reference": reference,
                },
            )

        self.assertEqual(response.status_code, 201, response.text)
        fresh = self.open_session()
        stored = fresh.scalar(
            select(ReportEvidence).where(
                ReportEvidence.reference == reference
            )
        )
        self.assertIsNotNone(stored)
        self.assertEqual(stored.reference, reference)

    def test_evidence_text_is_returned_as_json_not_html(self):
        reference = "<script>alert('synthetic')</script>"
        response = self.client.post(
            EVIDENCE_URL,
            json={
                **VALID_EVIDENCE,
                "evidence_type": "text_reference",
                "reference": reference,
            },
        )

        self.assertEqual(response.status_code, 201, response.text)
        self.assertTrue(
            response.headers["content-type"].startswith("application/json")
        )
        self.assertEqual(response.json()["reference"], reference)

        fetched = self.client.get(f"/api/v1/evidence/{response.json()['id']}")
        self.assertEqual(fetched.status_code, 200, fetched.text)
        self.assertTrue(
            fetched.headers["content-type"].startswith("application/json")
        )
        self.assertEqual(fetched.json()["reference"], reference)


class ErrorDisclosureTests(SecurityRegressionTestCase):
    OPERATIONS = [
        (
            "POST",
            CASES_URL,
            VALID_CASE,
            case_management_service,
            "create_case",
        ),
        ("GET", CASES_URL, None, case_management_service, "get_cases"),
        (
            "GET",
            case_url(6001),
            None,
            case_management_service,
            "get_case",
        ),
        (
            "POST",
            f"{case_url(6001)}/reports",
            {"report_id": 5001},
            case_management_service,
            "add_report_to_case",
        ),
        (
            "PATCH",
            f"{case_url(6001)}/assignment",
            {"target_moderator_id": 2001},
            case_management_service,
            "assign_case",
        ),
        (
            "DELETE",
            f"{case_url(6001)}/assignment",
            None,
            case_management_service,
            "unassign_case",
        ),
        (
            "PATCH",
            f"{case_url(6001)}/status",
            {"status": "investigating"},
            case_management_service,
            "update_case_status",
        ),
        (
            "PATCH",
            f"{case_url(6001)}/priority",
            {"priority": "high"},
            case_management_service,
            "update_case_priority",
        ),
        (
            "GET",
            f"{case_url(6001)}/events",
            None,
            case_management_service,
            "get_case_events",
        ),
        (
            "POST",
            NOTES_URL,
            VALID_NOTE,
            investigation_note_service,
            "create_investigation_note",
        ),
        (
            "GET",
            NOTES_URL,
            None,
            investigation_note_service,
            "get_notes_for_report",
        ),
        (
            "GET",
            "/api/v1/notes/9001",
            None,
            investigation_note_service,
            "get_investigation_note",
        ),
        (
            "POST",
            EVIDENCE_URL,
            VALID_EVIDENCE,
            report_evidence_service,
            "create_report_evidence",
        ),
        (
            "GET",
            EVIDENCE_URL,
            None,
            report_evidence_service,
            "get_evidence_for_report",
        ),
        (
            "GET",
            "/api/v1/evidence/9001",
            None,
            report_evidence_service,
            "get_report_evidence",
        ),
    ]

    def test_unexpected_failures_return_generic_500_without_internals(self):
        sentinel = "internal-detail-sentinel-with-secret-and-sql"
        for method, path, body, module, function_name in self.OPERATIONS:
            with self.subTest(method=method, path=path):
                with mock.patch.object(
                    module,
                    function_name,
                    side_effect=RuntimeError(sentinel),
                ), TestClient(
                    self.app,
                    headers=self.auth_headers,
                    raise_server_exceptions=False,
                ) as client:
                    response = client.request(method, path, json=body)
                self.assert_generic_500(response, sentinel)

    def test_association_conflict_does_not_leak_internal_state(self):
        case = self.create_case()
        self.assertEqual(self.add_report(case["id"]).status_code, 201)
        response = self.add_report(case["id"])
        self.assertEqual(response.status_code, 409, response.text)
        self.assertNotIn("Traceback", response.text)
        self.assertNotIn("sqlite", response.text)
        self.assertNotIn(".py", response.text)
