"""Integration tests for the moderation workflow write endpoint."""

import sys
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from fastapi.testclient import TestClient  # noqa: E402

from api_support import ApiTestCase  # noqa: E402

from trust_safety.db.models import Report  # noqa: E402
from trust_safety.repositories import (  # noqa: E402
    moderation_action_repository,
    report_repository,
)
from trust_safety.services import workflow_service  # noqa: E402

BAN_REASON = "Confirmed repeated harassment after prior warnings."
VALID_BAN = {
    "moderator_id": 2001,
    "decision": "ban",
    "reason": BAN_REASON,
}
DELETE_KEY = object()

REPORT_FIELDS = {
    "id",
    "reporter_id",
    "reported_user_id",
    "category",
    "description",
    "severity",
    "status",
    "assigned_moderator_id",
    "created_at",
}
ACTION_FIELDS = {
    "id",
    "user_id",
    "moderator_id",
    "report_id",
    "action",
    "reason",
    "created_at",
}


def moderation_url(report_id):
    return f"/api/v1/reports/{report_id}/moderation"


def payload(**overrides):
    body = dict(VALID_BAN)
    for key, value in overrides.items():
        if value is DELETE_KEY:
            body.pop(key, None)
        else:
            body[key] = value
    return body


class ModerationApiTestCase(ApiTestCase):
    def post_moderation(self, report_id, body, client=None):
        return (client or self.client).post(
            moderation_url(report_id), json=body
        )

    def get_json(self, path):
        response = self.client.get(path)
        self.assertEqual(response.status_code, 200, path)
        return response.json()

    def assert_workflow_left_no_trace(self, report_id, affected_user_id):
        fresh = self.open_session()
        self.assertEqual(
            moderation_action_repository.list_actions(fresh), []
        )
        self.assertEqual(
            self.get_json(f"/api/v1/users/{affected_user_id}/moderation-actions"),
            [],
        )


class SuccessfulModerationTests(ModerationApiTestCase):
    def test_ban_workflow_returns_final_report_and_action(self):
        before = self.get_json("/api/v1/reports/5001")

        response = self.post_moderation(5001, VALID_BAN)

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(set(body.keys()), {"report", "action"})

        report = body["report"]
        self.assertEqual(set(report.keys()), REPORT_FIELDS)
        self.assertEqual(report["id"], 5001)
        self.assertEqual(report["status"], "resolved")
        self.assertEqual(report["assigned_moderator_id"], 2001)
        self.assertEqual(
            report,
            {**before, "status": "resolved", "assigned_moderator_id": 2001},
        )

        action = body["action"]
        self.assertEqual(set(action.keys()), ACTION_FIELDS)
        self.assertEqual(action["user_id"], report["reported_user_id"])
        self.assertEqual(action["user_id"], 1001)
        self.assertEqual(action["moderator_id"], 2001)
        self.assertEqual(action["report_id"], 5001)
        self.assertEqual(action["action"], "ban")
        self.assertEqual(action["reason"], BAN_REASON)
        self.assertIsInstance(action["id"], int)
        self.assertGreater(action["id"], 0)

        created_at = datetime.fromisoformat(action["created_at"])
        self.assertIsNotNone(created_at.tzinfo)
        self.assertEqual(created_at.utcoffset().total_seconds(), 0)
        elapsed = (datetime.now(timezone.utc) - created_at).total_seconds()
        self.assertLess(abs(elapsed), 60)

    def test_successful_workflow_persists_for_fresh_http_requests(self):
        created = self.post_moderation(5001, VALID_BAN).json()

        report = self.get_json("/api/v1/reports/5001")
        actions = self.get_json("/api/v1/users/1001/moderation-actions")

        self.assertEqual(report, created["report"])
        self.assertEqual(actions, [created["action"]])

        fresh = self.open_session()
        stored_report = report_repository.get_report_by_id(fresh, 5001)
        self.assertEqual(stored_report.status, "resolved")
        self.assertEqual(stored_report.assigned_moderator_id, 2001)
        stored_actions = moderation_action_repository.get_actions_for_user(
            fresh, 1001
        )
        self.assertEqual(len(stored_actions), 1)
        self.assertEqual(stored_actions[0].id, created["action"]["id"])

    def test_moderating_an_already_resolved_report_returns_409(self):
        created = self.post_moderation(5001, VALID_BAN).json()

        response = self.post_moderation(
            5001, payload(moderator_id=2002, decision="warning")
        )

        self.assertEqual(response.status_code, 409)
        self.assertIn("already assigned", response.json()["detail"])
        self.assertEqual(
            self.get_json("/api/v1/reports/5001"), created["report"]
        )
        self.assertEqual(
            self.get_json("/api/v1/users/1001/moderation-actions"),
            [created["action"]],
        )


class OtherValidDecisionTests(ModerationApiTestCase):
    def assert_decision_outcome(
        self, report_id, moderator_id, decision, expected_status, user_id
    ):
        reason = f"Reason for {decision} decision."
        body = {
            "moderator_id": moderator_id,
            "decision": decision,
            "reason": reason,
        }

        response = self.post_moderation(report_id, body)

        self.assertEqual(response.status_code, 200, response.text)
        result = response.json()
        report = result["report"]
        self.assertEqual(report["id"], report_id)
        self.assertEqual(report["status"], expected_status)
        self.assertEqual(report["assigned_moderator_id"], moderator_id)

        action = result["action"]
        self.assertEqual(action["user_id"], user_id)
        self.assertEqual(action["moderator_id"], moderator_id)
        self.assertEqual(action["report_id"], report_id)
        self.assertEqual(action["action"], decision)
        self.assertEqual(action["reason"], reason)

        self.assertEqual(
            self.get_json(f"/api/v1/reports/{report_id}"), report
        )
        self.assertEqual(
            self.get_json(f"/api/v1/users/{user_id}/moderation-actions"),
            [action],
        )

    def test_warning_resolves_the_report(self):
        self.assert_decision_outcome(
            5001, 2001, "warning", "resolved", user_id=1001
        )

    def test_suspension_resolves_the_report(self):
        self.assert_decision_outcome(
            5004, 2002, "suspension", "resolved", user_id=1003
        )

    def test_dismissal_dismisses_the_report(self):
        self.assert_decision_outcome(
            5009, 2003, "dismissal", "dismissed", user_id=1006
        )


class RequestValidationTests(ModerationApiTestCase):
    def assert_validation_rejected(self, body):
        before = self.get_json("/api/v1/reports/5001")

        response = self.post_moderation(5001, body)

        self.assertEqual(response.status_code, 422, response.text)
        self.assertEqual(self.get_json("/api/v1/reports/5001"), before)
        self.assert_workflow_left_no_trace(5001, 1001)

    def test_missing_moderator_id_is_rejected(self):
        self.assert_validation_rejected(payload(moderator_id=DELETE_KEY))

    def test_missing_decision_is_rejected(self):
        self.assert_validation_rejected(payload(decision=DELETE_KEY))

    def test_missing_reason_is_rejected(self):
        self.assert_validation_rejected(payload(reason=DELETE_KEY))

    def test_reinstatement_is_not_a_supported_request_decision(self):
        self.assert_validation_rejected(payload(decision="reinstatement"))

    def test_unknown_decision_is_rejected(self):
        self.assert_validation_rejected(payload(decision="delete"))

    def test_empty_reason_is_rejected(self):
        self.assert_validation_rejected(payload(reason=""))

    def test_whitespace_only_reason_is_rejected(self):
        self.assert_validation_rejected(payload(reason="   \t\n  "))

    def test_zero_moderator_id_is_rejected(self):
        self.assert_validation_rejected(payload(moderator_id=0))

    def test_negative_moderator_id_is_rejected(self):
        self.assert_validation_rejected(payload(moderator_id=-1))

    def test_invalid_field_types_are_rejected(self):
        invalid_bodies = {
            "moderator_id not a number": payload(moderator_id="not-a-number"),
            "moderator_id null": payload(moderator_id=None),
            "decision not a string": payload(decision=123),
            "reason not a string": payload(reason=["not", "text"]),
            "reason null": payload(reason=None),
        }
        for label, body in invalid_bodies.items():
            with self.subTest(label):
                self.assert_validation_rejected(body)

    def test_client_cannot_supply_the_affected_user(self):
        self.assert_validation_rejected(payload(user_id=1003))

    def test_client_cannot_supply_a_separate_action(self):
        self.assert_validation_rejected(payload(action="warning"))

    def test_client_cannot_supply_audit_identity_or_timestamp(self):
        invalid_bodies = {
            "action id": payload(id=99),
            "created_at": payload(created_at="2026-01-01T00:00:00Z"),
            "moderator username": payload(moderator_username="mod_daniel"),
        }
        for label, body in invalid_bodies.items():
            with self.subTest(label):
                self.assert_validation_rejected(body)

    def test_malformed_json_body_is_rejected(self):
        response = self.client.post(
            moderation_url(5001),
            content="{not json",
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(response.status_code, 422)
        self.assert_workflow_left_no_trace(5001, 1001)

    def test_non_integer_report_id_is_rejected(self):
        response = self.post_moderation("not-a-number", VALID_BAN)
        self.assertEqual(response.status_code, 422)
        self.assertEqual(
            self.get_json("/api/v1/reports/5001")["status"], "pending"
        )
        self.assert_workflow_left_no_trace(5001, 1001)


class BusinessRuleFailureTests(ModerationApiTestCase):
    def assert_failure_leaves_no_trace(
        self,
        report_id,
        affected_user_id,
        body,
        expected_status,
        detail_fragment,
    ):
        before_report = self.get_json(f"/api/v1/reports/{report_id}")
        before_actions = self.get_json(
            f"/api/v1/users/{affected_user_id}/moderation-actions"
        )

        response = self.post_moderation(report_id, body)

        self.assertEqual(response.status_code, expected_status, response.text)
        detail = response.json()["detail"]
        self.assertIsInstance(detail, str)
        self.assertTrue(detail.strip())
        self.assertIn(detail_fragment, detail)
        self.assertEqual(
            self.get_json(f"/api/v1/reports/{report_id}"), before_report
        )
        self.assertEqual(
            self.get_json(
                f"/api/v1/users/{affected_user_id}/moderation-actions"
            ),
            before_actions,
        )
        self.assert_workflow_left_no_trace(report_id, affected_user_id)

    def test_unknown_report_returns_404(self):
        before = self.get_json("/api/v1/reports/5001")

        response = self.post_moderation(999999, VALID_BAN)

        self.assertEqual(response.status_code, 404)
        self.assertIn("Report 999999 does not exist.", response.json()["detail"])
        self.assertEqual(self.get_json("/api/v1/reports/5001"), before)
        self.assert_workflow_left_no_trace(5001, 1001)

    def test_unknown_moderator_returns_404(self):
        self.assert_failure_leaves_no_trace(
            5001,
            1001,
            payload(moderator_id=999999),
            expected_status=404,
            detail_fragment="Moderator 999999 does not exist.",
        )

    def test_inactive_moderator_returns_409(self):
        self.assert_failure_leaves_no_trace(
            5001,
            1001,
            payload(moderator_id=2004),
            expected_status=409,
            detail_fragment="inactive",
        )

    def test_already_assigned_report_returns_409(self):
        session = self.open_session()
        stored = report_repository.get_report_by_id(session, 5001)
        stored.assigned_moderator_id = 2001
        stored.status = "under_review"
        session.commit()

        self.assert_failure_leaves_no_trace(
            5001,
            1001,
            VALID_BAN,
            expected_status=409,
            detail_fragment="already assigned",
        )

    def test_under_review_report_returns_409(self):
        self.assert_failure_leaves_no_trace(
            5003,
            1003,
            VALID_BAN,
            expected_status=409,
            detail_fragment="under review",
        )

    def test_resolved_report_returns_409(self):
        self.assert_failure_leaves_no_trace(
            5002,
            1003,
            VALID_BAN,
            expected_status=409,
            detail_fragment="resolved",
        )

    def test_dismissed_report_returns_409(self):
        self.assert_failure_leaves_no_trace(
            5008,
            1006,
            VALID_BAN,
            expected_status=409,
            detail_fragment="dismissed",
        )


class ApiTransactionRollbackTests(ModerationApiTestCase):
    def test_audit_failure_returns_500_and_rolls_back_the_workflow(self):
        client = TestClient(self.app, raise_server_exceptions=False)
        self.addCleanup(client.close)

        with mock.patch.object(
            workflow_service,
            "record_moderation_action",
            side_effect=RuntimeError("Simulated audit persistence failure"),
        ):
            response = self.post_moderation(5001, VALID_BAN, client=client)

        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.text, "Internal Server Error")

        fresh = self.open_session()
        stored = fresh.get(Report, 5001)
        self.assertEqual(stored.status, "pending")
        self.assertIsNone(stored.assigned_moderator_id)
        self.assertEqual(
            moderation_action_repository.list_actions(fresh), []
        )

        self.assertEqual(
            self.get_json("/api/v1/reports/5001")["status"], "pending"
        )
        self.assertIsNone(
            self.get_json("/api/v1/reports/5001")["assigned_moderator_id"]
        )
        self.assertEqual(
            self.get_json("/api/v1/users/1001/moderation-actions"), []
        )

    def test_workflow_succeeds_after_a_rolled_back_request(self):
        failing_client = TestClient(self.app, raise_server_exceptions=False)
        self.addCleanup(failing_client.close)

        with mock.patch.object(
            workflow_service,
            "record_moderation_action",
            side_effect=RuntimeError("Simulated audit persistence failure"),
        ):
            failed = self.post_moderation(5001, VALID_BAN, client=failing_client)
        self.assertEqual(failed.status_code, 500)

        response = self.post_moderation(5001, VALID_BAN)

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["report"]["status"], "resolved")
        self.assertEqual(body["report"]["assigned_moderator_id"], 2001)
        self.assertEqual(body["action"]["report_id"], 5001)
        self.assertEqual(
            self.get_json("/api/v1/users/1001/moderation-actions"),
            [body["action"]],
        )
