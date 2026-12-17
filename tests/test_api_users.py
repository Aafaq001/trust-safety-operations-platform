"""Integration tests for the read-only users API."""

import os
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from fastapi.testclient import TestClient  # noqa: E402

from api_support import (  # noqa: E402
    TEST_JWT_SECRET,
    ApiTestCase,
    bearer_headers,
)
from repository_support import RepositoryTestCase, moderator  # noqa: E402
from trust_safety.api.app import create_app  # noqa: E402
from trust_safety.auth.token import JWT_SECRET_ENV  # noqa: E402

USER_FIELDS = {
    "id",
    "username",
    "country",
    "account_status",
    "warnings_count",
    "bans_count",
    "is_banned",
    "created_at",
}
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
SEEDED_USER_IDS = list(range(1001, 1014))


class UsersApiTests(ApiTestCase):
    def test_list_users_returns_all_seeded_users(self):
        response = self.client.get("/api/v1/users")

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(len(body), 13)
        self.assertEqual({user["id"] for user in body}, set(SEEDED_USER_IDS))
        for user in body:
            self.assertEqual(set(user.keys()), USER_FIELDS)

    def test_users_are_ordered_by_id(self):
        ids = [user["id"] for user in self.client.get("/api/v1/users").json()]
        self.assertEqual(ids, SEEDED_USER_IDS)
        self.assertEqual(ids, sorted(ids))

    def test_retrieve_existing_user(self):
        response = self.client.get("/api/v1/users/1001")

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(set(body.keys()), USER_FIELDS)
        self.assertEqual(body["id"], 1001)
        self.assertEqual(body["username"], "user_alpha")
        self.assertEqual(body["country"], "Pakistan")
        self.assertEqual(body["account_status"], "active")
        self.assertEqual(body["warnings_count"], 1)
        self.assertEqual(body["bans_count"], 0)
        self.assertIs(body["is_banned"], False)
        created_at = datetime.fromisoformat(body["created_at"])
        self.assertEqual(
            created_at, datetime(2026, 8, 1, 9, 0, tzinfo=timezone.utc)
        )
        self.assertEqual(created_at.utcoffset().total_seconds(), 0)

    def test_missing_user_returns_404(self):
        response = self.client.get("/api/v1/users/999999")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["detail"], "User not found")

    def test_user_reports_include_both_reporter_and_reported_roles(self):
        response = self.client.get("/api/v1/users/1001/reports")

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual([item["id"] for item in body], [5001, 5006, 5013])
        for item in body:
            self.assertEqual(set(item.keys()), REPORT_FIELDS)

        by_id = {item["id"]: item for item in body}
        self.assertEqual(by_id[5001]["reported_user_id"], 1001)
        self.assertEqual(by_id[5006]["reporter_id"], 1001)
        self.assertEqual(by_id[5013]["reporter_id"], 1001)
        self.assertTrue(
            any(item["reporter_id"] == 1001 for item in body)
            and any(item["reported_user_id"] == 1001 for item in body)
        )

    def test_existing_user_without_reports_returns_empty_array(self):
        response = self.client.get("/api/v1/users/1013/reports")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])

    def test_missing_user_reports_return_404(self):
        response = self.client.get("/api/v1/users/999999/reports")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["detail"], "User not found")


class EmptyDatabaseUsersTests(RepositoryTestCase):
    def setUp(self):
        super().setUp()
        patcher = mock.patch.dict(os.environ, {JWT_SECRET_ENV: TEST_JWT_SECRET})
        patcher.start()
        self.addCleanup(patcher.stop)
        self.session.add(moderator(2001, "mod_sarah"))
        self.session.commit()
        self.client = TestClient(
            create_app(self.Session), headers=bearer_headers(2001)
        )
        self.addCleanup(self.client.close)

    def test_list_users_returns_empty_array_when_no_users_exist(self):
        response = self.client.get("/api/v1/users")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])
