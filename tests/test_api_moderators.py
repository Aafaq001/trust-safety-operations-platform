"""Integration tests for the read-only moderators API."""

import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from api_support import ApiTestCase  # noqa: E402

MODERATOR_FIELDS = {
    "id",
    "username",
    "display_name",
    "email",
    "role",
    "is_active",
    "created_at",
}
SEEDED_MODERATOR_IDS = [2001, 2002, 2003, 2004, 2005]


class ModeratorsApiTests(ApiTestCase):
    def test_list_moderators_returns_all_seeded_moderators(self):
        response = self.client.get("/api/v1/moderators")

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual([item["id"] for item in body], SEEDED_MODERATOR_IDS)
        for item in body:
            self.assertEqual(set(item.keys()), MODERATOR_FIELDS)

    def test_inactive_moderator_is_included_in_the_list(self):
        body = self.client.get("/api/v1/moderators").json()
        by_id = {item["id"]: item for item in body}

        self.assertIn(2004, by_id)
        self.assertIs(by_id[2004]["is_active"], False)
        self.assertEqual(by_id[2004]["username"], "mod_omar")

    def test_retrieve_existing_moderator(self):
        response = self.client.get("/api/v1/moderators/2001")

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(set(body.keys()), MODERATOR_FIELDS)
        self.assertEqual(body["id"], 2001)
        self.assertEqual(body["username"], "mod_sarah")
        self.assertEqual(body["display_name"], "Sarah Khan")
        self.assertEqual(body["email"], "sarah.khan@example.com")
        self.assertEqual(body["role"], "moderator")
        self.assertIs(body["is_active"], True)
        self.assertEqual(
            datetime.fromisoformat(body["created_at"]),
            datetime(2026, 8, 1, 9, 0, tzinfo=timezone.utc),
        )

    def test_retrieve_inactive_moderator_by_id(self):
        response = self.client.get("/api/v1/moderators/2004")
        self.assertEqual(response.status_code, 200)
        self.assertIs(response.json()["is_active"], False)

    def test_missing_moderator_returns_404(self):
        response = self.client.get("/api/v1/moderators/999999")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["detail"], "Moderator not found")
