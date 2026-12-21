"""HTTP integration tests for case management and event history."""

import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import func, select  # noqa: E402

from api_support import ACTIVE_MODERATOR_ID, ApiTestCase  # noqa: E402
from repository_support import investigation_case  # noqa: E402
from trust_safety.api.dependencies import (  # noqa: E402
    INVALID_TOKEN_DETAIL,
    NOT_AUTHENTICATED_DETAIL,
)
from trust_safety.auth.token import create_access_token  # noqa: E402
from trust_safety.db.models import CaseEvent, CaseReport  # noqa: E402
from trust_safety.repositories import (  # noqa: E402
    case_event_repository,
    investigation_case_repository,
)

CASES_URL = "/api/v1/cases"
CASE_FIELDS = {
    "id",
    "title",
    "description",
    "status",
    "priority",
    "assigned_moderator_id",
    "created_by_moderator_id",
    "created_at",
    "updated_at",
}
ASSOCIATION_FIELDS = {
    "id",
    "case_id",
    "report_id",
    "added_by_moderator_id",
    "added_at",
}
EVENT_FIELDS = {
    "id",
    "case_id",
    "moderator_id",
    "event_type",
    "details",
    "created_at",
}
VALID_CASE = {
    "title": "Coordinated account abuse investigation",
    "description": "Related synthetic reports require investigation.",
    "priority": "high",
}
VALID_ASSIGNMENT = {"target_moderator_id": 2001}


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def case_url(case_id):
    return f"/api/v1/cases/{case_id}"


def events_url(case_id):
    return f"/api/v1/cases/{case_id}/events"


class CaseApiTestCase(ApiTestCase):
    def create_case(self, body=None, client=None):
        return (client or self.client).post(
            CASES_URL, json=dict(VALID_CASE if body is None else body)
        )

    def create_case_body(self, **overrides):
        body = {"title": "Case " + str(len(overrides)), "priority": "normal"}
        body.update(overrides)
        response = self.create_case(body=body)
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def add_report(self, case_id, report_id=5001, client=None):
        return (client or self.client).post(
            f"{case_url(case_id)}/reports", json={"report_id": report_id}
        )

    def add_report_body(self, case_id, report_id=5001):
        response = self.add_report(case_id, report_id)
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def assign(self, case_id, target=2001, client=None):
        return (client or self.client).patch(
            f"{case_url(case_id)}/assignment",
            json={"target_moderator_id": target},
        )

    def unassign(self, case_id, client=None):
        return (client or self.client).delete(
            f"{case_url(case_id)}/assignment"
        )

    def set_status(self, case_id, value, client=None):
        return (client or self.client).patch(
            f"{case_url(case_id)}/status", json={"status": value}
        )

    def set_priority(self, case_id, value, client=None):
        return (client or self.client).patch(
            f"{case_url(case_id)}/priority", json={"priority": value}
        )

    def get_json(self, path):
        response = self.client.get(path)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def fresh_case(self, case_id):
        fresh = self.open_session()
        return investigation_case_repository.get_case_by_id(fresh, case_id)

    def events(self, case_id):
        fresh = self.open_session()
        return case_event_repository.get_events_for_case(fresh, case_id)

    def event_types(self, case_id):
        return [event.event_type for event in self.events(case_id)]

    def case_count(self):
        fresh = self.open_session()
        return fresh.scalar(
            select(func.count()).select_from(
                investigation_case_repository.InvestigationCase
            )
        )

    def event_count(self):
        fresh = self.open_session()
        return fresh.scalar(select(func.count()).select_from(CaseEvent))

    def association_count(self):
        fresh = self.open_session()
        return fresh.scalar(select(func.count()).select_from(CaseReport))

    def insert_case(self, status="open", priority="normal", **overrides):
        case = investigation_case(
            status=status,
            priority=priority,
            created_by_moderator_id=ACTIVE_MODERATOR_ID,
            **overrides,
        )
        self.session.add(case)
        self.session.commit()
        return case.id


class CaseAuthenticationTests(CaseApiTestCase):
    OPERATIONS = [
        ("POST", CASES_URL, VALID_CASE),
        ("GET", CASES_URL, None),
        ("GET", "/api/v1/cases/6001", None),
        ("POST", "/api/v1/cases/6001/reports", {"report_id": 5001}),
        ("PATCH", "/api/v1/cases/6001/assignment", VALID_ASSIGNMENT),
        ("DELETE", "/api/v1/cases/6001/assignment", None),
        ("PATCH", "/api/v1/cases/6001/status", {"status": "investigating"}),
        ("PATCH", "/api/v1/cases/6001/priority", {"priority": "high"}),
        ("GET", "/api/v1/cases/6001/events", None),
    ]

    def test_every_case_endpoint_rejects_missing_token(self):
        for method, path, body in self.OPERATIONS:
            with self.subTest(method=method, path=path):
                response = self.anonymous_client.request(
                    method, path, json=body
                )
                self.assertEqual(response.status_code, 401, response.text)
                self.assertEqual(
                    response.json(), {"detail": NOT_AUTHENTICATED_DETAIL}
                )

    def test_malformed_invalid_and_expired_tokens_are_rejected(self):
        tokens = {
            "malformed": "not-a-real-jwt",
            "nonexistent moderator": create_access_token(999999),
            "expired": create_access_token(
                ACTIVE_MODERATOR_ID, expires_delta=timedelta(seconds=-1)
            ),
        }
        for path in (CASES_URL, "/api/v1/cases/6001/events"):
            for label, token in tokens.items():
                with self.subTest(path=path, token=label):
                    response = self.anonymous_client.get(
                        path, headers=bearer(token)
                    )
                    self.assertEqual(
                        response.status_code, 401, response.text
                    )
                    self.assertEqual(
                        response.json(), {"detail": INVALID_TOKEN_DETAIL}
                    )

    def test_authenticated_case_requests_succeed(self):
        self.assertEqual(self.client.get(CASES_URL).status_code, 200)
        self.assertEqual(self.create_case().status_code, 201)


class CaseCreationApiTests(CaseApiTestCase):
    def test_create_case_with_defaults(self):
        response = self.create_case(body={"title": "Minimal case"})

        self.assertEqual(response.status_code, 201, response.text)
        case = response.json()
        self.assertEqual(set(case), CASE_FIELDS)
        self.assertEqual(case["title"], "Minimal case")
        self.assertIsNone(case["description"])
        self.assertEqual(case["status"], "open")
        self.assertEqual(case["priority"], "normal")
        self.assertIsNone(case["assigned_moderator_id"])
        self.assertEqual(
            case["created_by_moderator_id"], ACTIVE_MODERATOR_ID
        )
        for field in ("created_at", "updated_at"):
            parsed = datetime.fromisoformat(case[field])
            self.assertEqual(parsed.utcoffset().total_seconds(), 0)

    def test_create_case_with_description_and_priority(self):
        response = self.create_case()

        self.assertEqual(response.status_code, 201, response.text)
        case = response.json()
        self.assertEqual(case["description"], VALID_CASE["description"])
        self.assertEqual(case["priority"], "high")

    def test_null_description_is_accepted(self):
        response = self.create_case(
            body={"title": "Case with null description", "description": None}
        )
        self.assertEqual(response.status_code, 201, response.text)
        self.assertIsNone(response.json()["description"])

    def test_creator_comes_from_the_authenticated_moderator(self):
        response = self.create_case(
            body={"title": "Created by another moderator"},
            client=self.client_for(2002),
        )
        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(response.json()["created_by_moderator_id"], 2002)

    def test_client_cannot_supply_creator_status_assignment_or_event_fields(self):
        for field, value in (
            ("created_by_moderator_id", 2002),
            ("status", "investigating"),
            ("assigned_moderator_id", 2002),
            ("id", 9999),
            ("created_at", "2020-01-01T00:00:00Z"),
            ("updated_at", "2020-01-01T00:00:00Z"),
        ):
            with self.subTest(field=field):
                response = self.create_case(
                    body={"title": "Invalid case", field: value}
                )
                self.assertEqual(response.status_code, 422, response.text)
        self.assertEqual(self.case_count(), 0)

    def test_invalid_title_description_and_priority_return_422(self):
        bodies = [
            {},
            {"title": ""},
            {"title": "   "},
            {"title": "Case", "description": ""},
            {"title": "Case", "description": "   "},
            {"title": "Case", "priority": "urgent"},
        ]
        for body in bodies:
            with self.subTest(body=body):
                self.assertEqual(
                    self.create_case(body=body).status_code, 422
                )
        self.assertEqual(self.case_count(), 0)

    def test_list_cases_returns_newest_first(self):
        ids = [
            self.create_case_body(title=f"Case {index}")["id"]
            for index in range(3)
        ]

        cases = self.get_json(CASES_URL)
        self.assertEqual([case["id"] for case in cases], sorted(ids, reverse=True))

    def test_retrieve_existing_and_missing_case(self):
        created = self.create_case_body()

        self.assertEqual(
            self.get_json(case_url(created["id"])), created
        )
        response = self.client.get("/api/v1/cases/9999")
        self.assertEqual(response.status_code, 404, response.text)


class CaseReportAssociationApiTests(CaseApiTestCase):
    def test_add_report_returns_association_and_one_event(self):
        case = self.create_case_body()

        response = self.add_report(case["id"], 5001)

        self.assertEqual(response.status_code, 201, response.text)
        association = response.json()
        self.assertEqual(set(association), ASSOCIATION_FIELDS)
        self.assertEqual(association["case_id"], case["id"])
        self.assertEqual(association["report_id"], 5001)
        self.assertEqual(
            association["added_by_moderator_id"], ACTIVE_MODERATOR_ID
        )
        parsed = datetime.fromisoformat(association["added_at"])
        self.assertEqual(parsed.utcoffset().total_seconds(), 0)

        events = self.events(case["id"])
        added = [event for event in events if event.event_type == "report_added"]
        self.assertEqual(len(added), 1)
        self.assertEqual(added[0].details, {"report_id": 5001})
        self.assertEqual(added[0].moderator_id, ACTIVE_MODERATOR_ID)

    def test_actor_comes_from_the_authenticated_moderator(self):
        case = self.create_case_body()
        response = self.add_report(case["id"], client=self.client_for(2002))
        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(response.json()["added_by_moderator_id"], 2002)

    def test_missing_case_or_report_returns_404(self):
        missing_case = self.add_report(9999, 5001)
        self.assertEqual(missing_case.status_code, 404, missing_case.text)

        case = self.create_case_body()
        missing_report = self.add_report(case["id"], 9999)
        self.assertEqual(missing_report.status_code, 404, missing_report.text)
        self.assertEqual(self.association_count(), 0)

    def test_duplicate_association_to_same_case_returns_409_without_event(self):
        case = self.create_case_body()
        self.add_report_body(case["id"], 5001)
        before = len(self.events(case["id"]))

        response = self.add_report(case["id"], 5001)

        self.assertEqual(response.status_code, 409, response.text)
        self.assertEqual(len(self.events(case["id"])), before)
        self.assertEqual(self.association_count(), 1)

    def test_association_to_another_case_returns_409(self):
        first = self.create_case_body()
        second = self.create_case_body()
        self.add_report_body(first["id"], 5001)

        response = self.add_report(second["id"], 5001)

        self.assertEqual(response.status_code, 409, response.text)
        self.assertEqual(self.association_count(), 1)

    def test_association_does_not_change_report_status_or_assignment(self):
        report_before = self.get_json("/api/v1/reports/5001")
        case = self.create_case_body()

        self.add_report_body(case["id"], 5001)

        self.assertEqual(
            self.get_json("/api/v1/reports/5001"), report_before
        )

    def test_client_cannot_supply_actor_case_or_timestamp_fields(self):
        for index, (field, value) in enumerate(
            (
                ("added_by_moderator_id", 2002),
                ("case_id", 9999),
                ("added_at", "2020-01-01T00:00:00Z"),
                ("id", 9999),
            )
        ):
            with self.subTest(field=field):
                case = self.create_case_body(title=f"Case {field}")
                response = self.client.post(
                    f"{case_url(case['id'])}/reports",
                    json={"report_id": 5001 + index, field: value},
                )
                self.assertEqual(response.status_code, 422, response.text)
        self.assertEqual(self.association_count(), 0)

    def test_invalid_report_id_values_return_422(self):
        case = self.create_case_body()
        for value in (0, -1, True, "5001"):
            with self.subTest(value=value):
                response = self.client.post(
                    f"{case_url(case['id'])}/reports",
                    json={"report_id": value},
                )
                self.assertEqual(response.status_code, 422, response.text)
        self.assertEqual(self.association_count(), 0)


class CaseAssignmentApiTests(CaseApiTestCase):
    def test_regular_moderator_assigns_unassigned_case_to_self(self):
        case = self.create_case_body()

        response = self.assign(case["id"], 2001)

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["assigned_moderator_id"], 2001)
        events = [
            event
            for event in self.events(case["id"])
            if event.event_type == "case_assigned"
        ]
        self.assertEqual(len(events), 1)
        self.assertEqual(
            events[0].details,
            {
                "previous_assigned_moderator_id": None,
                "assigned_moderator_id": 2001,
            },
        )

    def test_regular_moderator_cannot_assign_to_another_moderator(self):
        case = self.create_case_body()
        before = self.fresh_case(case["id"]).assigned_moderator_id

        response = self.assign(case["id"], 2002)

        self.assertEqual(response.status_code, 403, response.text)
        self.assertEqual(
            self.fresh_case(case["id"]).assigned_moderator_id, before
        )
        self.assertNotIn("case_assigned", self.event_types(case["id"]))

    def test_regular_moderator_cannot_take_over_another_moderators_case(self):
        case = self.create_case_body()
        assigned = self.assign(case["id"], 2002, client=self.client_for(2002))
        self.assertEqual(assigned.status_code, 200, assigned.text)

        response = self.assign(case["id"], 2001)

        self.assertEqual(response.status_code, 403, response.text)
        self.assertEqual(
            self.fresh_case(case["id"]).assigned_moderator_id, 2002
        )

    def test_regular_moderator_unassigns_own_case(self):
        case = self.create_case_body()
        self.assign(case["id"], 2001)

        response = self.unassign(case["id"])

        self.assertEqual(response.status_code, 200, response.text)
        self.assertIsNone(response.json()["assigned_moderator_id"])
        self.assertIn("case_unassigned", self.event_types(case["id"]))

    def test_regular_moderator_cannot_unassign_another_moderators_case(self):
        case = self.create_case_body()
        self.assign(case["id"], 2002, client=self.client_for(2002))

        response = self.unassign(case["id"])

        self.assertEqual(response.status_code, 403, response.text)
        self.assertEqual(
            self.fresh_case(case["id"]).assigned_moderator_id, 2002
        )

    def test_senior_moderator_assigns_across_and_reassigns(self):
        case = self.create_case_body()
        senior = self.client_for(2002)

        assigned = self.assign(case["id"], 2005, client=senior)
        self.assertEqual(assigned.status_code, 200, assigned.text)
        self.assertEqual(assigned.json()["assigned_moderator_id"], 2005)

        reassigned = self.assign(case["id"], 2001, client=senior)
        self.assertEqual(reassigned.status_code, 200, reassigned.text)
        self.assertEqual(reassigned.json()["assigned_moderator_id"], 2001)

    def test_administrator_can_assign_and_unassign(self):
        case = self.create_case_body()
        admin = self.client_for(2003)

        assigned = self.assign(case["id"], 2005, client=admin)
        self.assertEqual(assigned.status_code, 200, assigned.text)
        self.assertEqual(assigned.json()["assigned_moderator_id"], 2005)

        unassigned = self.unassign(case["id"], client=admin)
        self.assertEqual(unassigned.status_code, 200, unassigned.text)
        self.assertIsNone(unassigned.json()["assigned_moderator_id"])

    def test_missing_target_moderator_returns_404(self):
        case = self.create_case_body()
        response = self.assign(case["id"], 9999)
        self.assertEqual(response.status_code, 404, response.text)

    def test_inactive_target_moderator_returns_409(self):
        case = self.create_case_body()
        response = self.assign(case["id"], 2004)
        self.assertEqual(response.status_code, 409, response.text)

    def test_inactive_authenticated_actor_is_rejected(self):
        case = self.create_case_body()
        response = self.assign(
            case["id"], 2001, client=self.client_for(2004)
        )
        self.assertEqual(response.status_code, 403, response.text)
        self.assertIsNone(self.fresh_case(case["id"]).assigned_moderator_id)

    def test_noop_assignment_and_unassignment_create_no_events(self):
        case = self.create_case_body()
        self.assign(case["id"], 2001)
        after_assign = len(self.events(case["id"]))

        self.assertEqual(self.assign(case["id"], 2001).status_code, 200)
        self.assertEqual(len(self.events(case["id"])), after_assign)

        self.unassign(case["id"])
        after_unassign = len(self.events(case["id"]))
        self.assertEqual(self.unassign(case["id"]).status_code, 200)
        self.assertEqual(len(self.events(case["id"])), after_unassign)

    def test_assignment_does_not_change_report_status(self):
        case = self.create_case_body()
        self.add_report_body(case["id"], 5001)
        before = self.get_json("/api/v1/reports/5001")

        self.assign(case["id"], 2001)

        self.assertEqual(self.get_json("/api/v1/reports/5001"), before)

    def test_missing_case_and_invalid_target_values(self):
        missing = self.assign(9999, 2001)
        self.assertEqual(missing.status_code, 404, missing.text)

        case = self.create_case_body()
        for value in (0, -1, True, "2001", 2001.5):
            with self.subTest(value=value):
                response = self.client.patch(
                    f"{case_url(case['id'])}/assignment",
                    json={"target_moderator_id": value},
                )
                self.assertEqual(response.status_code, 422, response.text)

    def test_client_cannot_supply_actor_moderator_id(self):
        case = self.create_case_body()
        response = self.client.patch(
            f"{case_url(case['id'])}/assignment",
            json={"target_moderator_id": 2001, "actor_moderator_id": 2002},
        )
        self.assertEqual(response.status_code, 422, response.text)
        self.assertIsNone(self.fresh_case(case["id"]).assigned_moderator_id)


class CaseStatusApiTests(CaseApiTestCase):
    PERMITTED = [
        ("open", "investigating"),
        ("investigating", "pending_review"),
        ("investigating", "resolved"),
        ("pending_review", "investigating"),
        ("pending_review", "resolved"),
        ("resolved", "investigating"),
        ("resolved", "closed"),
        ("closed", "investigating"),
    ]
    REJECTED = [
        ("open", "pending_review"),
        ("open", "resolved"),
        ("open", "closed"),
        ("investigating", "open"),
        ("investigating", "closed"),
        ("pending_review", "open"),
        ("pending_review", "closed"),
        ("resolved", "open"),
        ("resolved", "pending_review"),
        ("closed", "open"),
        ("closed", "pending_review"),
        ("closed", "resolved"),
    ]

    def test_every_permitted_transition_succeeds(self):
        for index, (start, target) in enumerate(self.PERMITTED):
            with self.subTest(start=start, target=target):
                case_id = self.insert_case(status=start)
                self.add_report_body(case_id, 5001 + index)

                response = self.set_status(case_id, target)

                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(response.json()["status"], target)
                self.assertEqual(
                    self.fresh_case(case_id).status, target
                )

    def test_every_forbidden_transition_returns_409(self):
        for start, target in self.REJECTED:
            with self.subTest(start=start, target=target):
                case_id = self.insert_case(status=start)

                response = self.set_status(case_id, target)

                self.assertEqual(response.status_code, 409, response.text)
                self.assertEqual(self.fresh_case(case_id).status, start)

    def test_resolve_and_close_without_reports_return_409(self):
        investigating = self.insert_case(status="investigating")
        resolved = self.insert_case(status="resolved")

        self.assertEqual(
            self.set_status(investigating, "resolved").status_code, 409
        )
        self.assertEqual(
            self.set_status(resolved, "closed").status_code, 409
        )

    def test_reopening_closed_case_returns_it_to_investigating(self):
        case = self.create_case_body()
        self.add_report_body(case["id"], 5001)
        self.assertEqual(
            self.set_status(case["id"], "investigating").status_code, 200
        )
        self.assertEqual(
            self.set_status(case["id"], "resolved").status_code, 200
        )
        self.assertEqual(
            self.set_status(case["id"], "closed").status_code, 200
        )

        response = self.set_status(case["id"], "investigating")

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["status"], "investigating")

    def test_same_status_is_a_noop_without_an_event(self):
        for status_value in (
            "open",
            "investigating",
            "pending_review",
            "resolved",
            "closed",
        ):
            with self.subTest(status=status_value):
                case_id = self.insert_case(status=status_value)
                before = len(self.events(case_id))

                response = self.set_status(case_id, status_value)

                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(len(self.events(case_id)), before)

    def test_status_change_creates_correct_event(self):
        case = self.create_case_body()
        self.add_report_body(case["id"], 5001)

        self.set_status(case["id"], "investigating")

        events = [
            event
            for event in self.events(case["id"])
            if event.event_type == "status_changed"
        ]
        self.assertEqual(len(events), 1)
        self.assertEqual(
            events[0].details,
            {"previous_status": "open", "new_status": "investigating"},
        )
        self.assertEqual(events[0].moderator_id, ACTIVE_MODERATOR_ID)

    def test_status_update_does_not_change_report_or_action_history(self):
        report_before = self.get_json("/api/v1/reports/5001")
        actions_before = self.get_json(
            "/api/v1/users/1001/moderation-actions"
        )
        case = self.create_case_body()
        self.add_report_body(case["id"], 5001)

        self.set_status(case["id"], "investigating")

        self.assertEqual(
            self.get_json("/api/v1/reports/5001"), report_before
        )
        self.assertEqual(
            self.get_json("/api/v1/users/1001/moderation-actions"),
            actions_before,
        )

    def test_invalid_status_and_missing_case(self):
        case = self.create_case_body()
        self.assertEqual(
            self.set_status(case["id"], "archived").status_code, 422
        )
        self.assertEqual(
            self.set_status(9999, "investigating").status_code, 404
        )

    def test_client_cannot_supply_actor_or_extra_fields(self):
        case = self.create_case_body()
        response = self.client.patch(
            f"{case_url(case['id'])}/status",
            json={"status": "investigating", "actor_moderator_id": 2002},
        )
        self.assertEqual(response.status_code, 422, response.text)


class CasePriorityApiTests(CaseApiTestCase):
    def test_every_valid_priority_is_accepted(self):
        case = self.create_case_body(priority="normal")
        for priority in ("low", "high", "critical"):
            with self.subTest(priority=priority):
                response = self.set_priority(case["id"], priority)
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(response.json()["priority"], priority)
                self.assertEqual(
                    self.fresh_case(case["id"]).priority, priority
                )

    def test_invalid_priority_returns_422(self):
        case = self.create_case_body()
        response = self.set_priority(case["id"], "urgent")
        self.assertEqual(response.status_code, 422, response.text)

    def test_same_priority_is_a_noop_without_an_event(self):
        case_id = self.insert_case(priority="normal")
        before = len(self.events(case_id))

        response = self.set_priority(case_id, "normal")

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(len(self.events(case_id)), before)

    def test_priority_change_creates_correct_event(self):
        case = self.create_case_body(priority="normal")

        self.set_priority(case["id"], "critical")

        events = [
            event
            for event in self.events(case["id"])
            if event.event_type == "priority_changed"
        ]
        self.assertEqual(len(events), 1)
        self.assertEqual(
            events[0].details,
            {"previous_priority": "normal", "new_priority": "critical"},
        )
        self.assertEqual(events[0].moderator_id, ACTIVE_MODERATOR_ID)

    def test_missing_case_and_client_actor_field(self):
        self.assertEqual(self.set_priority(9999, "high").status_code, 404)
        case = self.create_case_body()
        response = self.client.patch(
            f"{case_url(case['id'])}/priority",
            json={"priority": "high", "actor_moderator_id": 2002},
        )
        self.assertEqual(response.status_code, 422, response.text)


class CaseEventApiTests(CaseApiTestCase):
    def test_event_history_is_chronological_and_complete(self):
        case = self.create_case_body(priority="normal")
        self.add_report_body(case["id"], 5001)
        self.assign(case["id"], 2001)
        self.set_status(case["id"], "investigating")
        self.set_priority(case["id"], "critical")

        events = self.get_json(events_url(case["id"]))

        self.assertEqual(
            [event["event_type"] for event in events],
            [
                "case_created",
                "report_added",
                "case_assigned",
                "status_changed",
                "priority_changed",
            ],
        )
        for event in events:
            self.assertEqual(set(event), EVENT_FIELDS)
            self.assertEqual(event["case_id"], case["id"])
            self.assertEqual(event["moderator_id"], ACTIVE_MODERATOR_ID)
            self.assertIsInstance(event["details"], dict)
            parsed = datetime.fromisoformat(event["created_at"])
            self.assertEqual(parsed.utcoffset().total_seconds(), 0)
        timestamps = [event["created_at"] for event in events]
        self.assertEqual(timestamps, sorted(timestamps))

    def test_event_details_serialize_as_objects(self):
        case = self.create_case_body(
            title="Event details case", priority="normal"
        )
        self.add_report_body(case["id"], 5001)
        self.assign(case["id"], 2001)
        self.set_status(case["id"], "investigating")

        events = self.get_json(events_url(case["id"]))
        details = {event["event_type"]: event["details"] for event in events}

        self.assertEqual(
            details["case_created"],
            {
                "title": "Event details case",
                "status": "open",
                "priority": "normal",
            },
        )
        self.assertEqual(details["report_added"], {"report_id": 5001})
        self.assertEqual(
            details["case_assigned"],
            {
                "previous_assigned_moderator_id": None,
                "assigned_moderator_id": 2001,
            },
        )

    def test_existing_case_without_events_returns_empty_list(self):
        case_id = self.insert_case()
        self.assertEqual(self.get_json(events_url(case_id)), [])

    def test_missing_case_returns_404(self):
        response = self.client.get("/api/v1/cases/9999/events")
        self.assertEqual(response.status_code, 404, response.text)

    def test_event_history_is_read_only_through_the_api(self):
        case = self.create_case_body()
        for method in ("post", "patch", "delete"):
            with self.subTest(method=method):
                response = self.client.request(
                    method.upper(), events_url(case["id"]), json={}
                )
                self.assertEqual(response.status_code, 405, response.text)


class CaseIntegrationAndTransactionTests(CaseApiTestCase):
    def test_complete_workflow_and_fresh_session_visibility(self):
        case = self.create_case().json()
        self.add_report_body(case["id"], 5001)
        self.assign(case["id"], 2001)
        self.set_status(case["id"], "investigating")
        self.set_priority(case["id"], "critical")

        fetched = self.get_json(case_url(case["id"]))
        self.assertEqual(fetched["status"], "investigating")
        self.assertEqual(fetched["priority"], "critical")
        self.assertEqual(fetched["assigned_moderator_id"], 2001)

        fresh = self.open_session()
        stored = investigation_case_repository.get_case_by_id(
            fresh, case["id"]
        )
        self.assertEqual(stored.status, "investigating")
        self.assertEqual(stored.priority, "critical")
        self.assertEqual(stored.assigned_moderator_id, 2001)
        self.assertEqual(
            [event.event_type for event in case_event_repository.get_events_for_case(
                fresh, case["id"]
            )],
            [
                "case_created",
                "report_added",
                "case_assigned",
                "status_changed",
                "priority_changed",
            ],
        )

    def test_failed_operation_leaves_no_partial_mutation_or_event(self):
        case = self.create_case_body()
        before_events = len(self.events(case["id"]))
        before_status = self.fresh_case(case["id"]).status

        response = self.set_status(case["id"], "resolved")

        self.assertEqual(response.status_code, 409, response.text)
        self.assertEqual(self.fresh_case(case["id"]).status, before_status)
        self.assertEqual(len(self.events(case["id"])), before_events)

    def test_event_failure_rolls_back_case_creation(self):
        failing_client = TestClient(
            self.app,
            headers=self.auth_headers,
            raise_server_exceptions=False,
        )
        self.addCleanup(failing_client.close)

        with mock.patch.object(
            case_event_repository,
            "create_case_event",
            side_effect=RuntimeError("simulated event failure"),
        ):
            response = failing_client.post(CASES_URL, json=VALID_CASE)

        self.assertEqual(response.status_code, 500, response.text)
        self.assertNotIn("simulated event failure", response.text)
        self.assertEqual(self.case_count(), 0)
        self.assertEqual(self.event_count(), 0)

    def test_event_failure_rolls_back_report_association(self):
        case = self.create_case_body()
        before_events = len(self.events(case["id"]))
        failing_client = TestClient(
            self.app,
            headers=self.auth_headers,
            raise_server_exceptions=False,
        )
        self.addCleanup(failing_client.close)

        with mock.patch.object(
            case_event_repository,
            "create_case_event",
            side_effect=RuntimeError("simulated event failure"),
        ):
            response = failing_client.post(
                f"{case_url(case['id'])}/reports", json={"report_id": 5001}
            )

        self.assertEqual(response.status_code, 500, response.text)
        self.assertEqual(self.association_count(), 0)
        self.assertEqual(len(self.events(case["id"])), before_events)

    def test_existing_endpoints_still_work(self):
        self.assertEqual(
            self.client.get("/health").json(), {"status": "ok"}
        )
        self.assertEqual(
            self.client.get("/api/v1/reports/5001").status_code, 200
        )
        response = self.client.post(
            "/api/v1/reports/5009/moderation",
            json={
                "decision": "warning",
                "reason": "Regression check on the existing workflow.",
            },
        )
        self.assertEqual(response.status_code, 200, response.text)

    def test_openapi_contract_contains_case_endpoints_and_schemas(self):
        schema = self.client.get("/openapi.json").json()
        paths = schema["paths"]
        for path in (
            CASES_URL,
            "/api/v1/cases/{case_id}",
            "/api/v1/cases/{case_id}/reports",
            "/api/v1/cases/{case_id}/assignment",
            "/api/v1/cases/{case_id}/status",
            "/api/v1/cases/{case_id}/priority",
            "/api/v1/cases/{case_id}/events",
        ):
            with self.subTest(path=path):
                self.assertIn(path, paths)

        operation = paths["/api/v1/cases/{case_id}/assignment"]["patch"]
        self.assertEqual(operation["security"], [{"HTTPBearer": []}])
        self.assertEqual(
            operation["requestBody"]["content"]["application/json"]["schema"],
            {"$ref": "#/components/schemas/CaseAssignmentUpdate"},
        )

        components = schema["components"]["schemas"]
        for name in (
            "InvestigationCaseCreate",
            "InvestigationCaseRead",
            "CaseReportCreate",
            "CaseReportRead",
            "CaseAssignmentUpdate",
            "CaseStatusUpdate",
            "CasePriorityUpdate",
            "CaseEventRead",
        ):
            self.assertIn(name, components)
        self.assertFalse(
            components["CaseAssignmentUpdate"]["additionalProperties"]
        )
        target_schema = components["CaseAssignmentUpdate"]["properties"][
            "target_moderator_id"
        ]
        self.assertEqual(target_schema["exclusiveMinimum"], 0)
        self.assertEqual(
            set(components["CaseEventRead"]["properties"]["details"]),
            {"type", "additionalProperties", "title"},
        )
