"""Integration tests for the read-only moderation history API."""

import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from api_support import ApiTestCase  # noqa: E402
from repository_support import moderation_action  # noqa: E402

ACTION_FIELDS = {
    "id",
    "user_id",
    "moderator_id",
    "report_id",
    "action",
    "reason",
    "created_at",
}


class ModerationHistoryApiTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.session.add_all(
            [
                moderation_action(
                    action_id=3,
                    user_id=1001,
                    moderator_id=2001,
                    report_id=None,
                    action="ban",
                    reason="Second confirmed violation.",
                    created_at=datetime(
                        2026, 1, 3, 10, 0, tzinfo=timezone.utc
                    ),
                ),
                moderation_action(
                    action_id=2,
                    user_id=1003,
                    moderator_id=2002,
                    report_id=None,
                    action="dismissal",
                    reason="No violation found.",
                    created_at=datetime(
                        2026, 1, 2, 10, 0, tzinfo=timezone.utc
                    ),
                ),
                moderation_action(
                    action_id=1,
                    user_id=1001,
                    moderator_id=2001,
                    report_id=5001,
                    action="warning",
                    reason="First confirmed violation.",
                    created_at=datetime(
                        2026, 1, 1, 10, 0, tzinfo=timezone.utc
                    ),
                ),
            ]
        )
        self.session.commit()

    def test_retrieve_actions_for_existing_user(self):
        response = self.client.get("/api/v1/users/1001/moderation-actions")

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual([item["id"] for item in body], [1, 3])
        for item in body:
            self.assertEqual(set(item.keys()), ACTION_FIELDS)

        first = body[0]
        self.assertEqual(first["user_id"], 1001)
        self.assertEqual(first["moderator_id"], 2001)
        self.assertEqual(first["report_id"], 5001)
        self.assertEqual(first["action"], "warning")
        self.assertEqual(first["reason"], "First confirmed violation.")
        created_at = datetime.fromisoformat(first["created_at"])
        self.assertEqual(
            created_at, datetime(2026, 1, 1, 10, 0, tzinfo=timezone.utc)
        )
        self.assertEqual(created_at.utcoffset().total_seconds(), 0)

        second = body[1]
        self.assertEqual(second["action"], "ban")
        self.assertIsNone(second["report_id"])

    def test_actions_are_ordered_oldest_first(self):
        body = self.client.get("/api/v1/users/1001/moderation-actions").json()
        timestamps = [datetime.fromisoformat(item["created_at"]) for item in body]
        self.assertEqual(timestamps, sorted(timestamps))

    def test_user_without_actions_receives_empty_array(self):
        response = self.client.get("/api/v1/users/1002/moderation-actions")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])

    def test_missing_user_returns_404(self):
        response = self.client.get(
            "/api/v1/users/999999/moderation-actions"
        )
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["detail"], "User not found")

    def test_actions_belonging_to_another_user_are_not_exposed(self):
        user_1001 = self.client.get(
            "/api/v1/users/1001/moderation-actions"
        ).json()
        user_1003 = self.client.get(
            "/api/v1/users/1003/moderation-actions"
        ).json()

        self.assertEqual([item["id"] for item in user_1001], [1, 3])
        self.assertEqual([item["id"] for item in user_1003], [2])
        self.assertTrue(all(item["user_id"] == 1001 for item in user_1001))
        self.assertEqual(user_1003[0]["action"], "dismissal")
