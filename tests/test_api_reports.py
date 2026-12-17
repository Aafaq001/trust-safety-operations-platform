"""Integration tests for the read-only reports API."""

import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from api_support import ApiTestCase  # noqa: E402
from trust_safety.data_loader import (  # noqa: E402
    get_report_by_id,
    load_reports,
)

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
SEEDED_REPORT_IDS = sorted(report["id"] for report in load_reports())
VALID_STATUSES = ("pending", "under_review", "resolved", "dismissed")


class ReportsApiTests(ApiTestCase):
    def test_list_reports_returns_all_seeded_reports(self):
        response = self.client.get("/api/v1/reports")

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(len(body), 16)
        self.assertEqual(
            [item["id"] for item in body], SEEDED_REPORT_IDS
        )
        for item in body:
            self.assertEqual(set(item.keys()), REPORT_FIELDS)

    def test_reports_are_ordered_by_id(self):
        ids = [item["id"] for item in self.client.get("/api/v1/reports").json()]
        self.assertEqual(ids, sorted(ids))

    def test_retrieve_existing_report(self):
        response = self.client.get("/api/v1/reports/5001")

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(set(body.keys()), REPORT_FIELDS)
        self.assertEqual(body["id"], 5001)
        self.assertEqual(body["reporter_id"], 1002)
        self.assertEqual(body["reported_user_id"], 1001)
        self.assertEqual(body["category"], "harassment")
        self.assertEqual(
            body["description"],
            "Repeated abusive messages in chat after being asked to stop.",
        )
        self.assertEqual(body["severity"], "medium")
        self.assertEqual(body["status"], "pending")
        self.assertIsNone(body["assigned_moderator_id"])
        self.assertEqual(
            datetime.fromisoformat(body["created_at"]),
            datetime(2026, 9, 5, 12, 30, tzinfo=timezone.utc),
        )

    def test_retrieved_report_matches_seed_source(self):
        expected = get_report_by_id(5001)
        body = self.client.get("/api/v1/reports/5001").json()

        for field in ("id", "reporter_id", "reported_user_id", "category",
                      "description", "severity", "status"):
            self.assertEqual(body[field], expected[field], field)
        self.assertEqual(
            datetime.fromisoformat(body["created_at"]),
            datetime.fromisoformat(expected["created_at"]),
        )
        self.assertIsNone(body["assigned_moderator_id"])
        self.assertIsNone(expected.get("assigned_moderator_id"))

    def test_missing_report_returns_404(self):
        response = self.client.get("/api/v1/reports/999999")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["detail"], "Report not found")

    def test_filter_by_each_valid_status(self):
        all_reports = load_reports()
        for status in VALID_STATUSES:
            with self.subTest(status=status):
                expected_ids = sorted(
                    report["id"]
                    for report in all_reports
                    if report["status"] == status
                )
                response = self.client.get(
                    "/api/v1/reports", params={"status": status}
                )
                self.assertEqual(response.status_code, 200)
                body = response.json()
                self.assertEqual([item["id"] for item in body], expected_ids)
                self.assertTrue(
                    all(item["status"] == status for item in body)
                )
                self.assertTrue(body)

    def test_invalid_status_returns_422(self):
        for invalid in ("archived", "PENDING", "open"):
            with self.subTest(status=invalid):
                response = self.client.get(
                    "/api/v1/reports", params={"status": invalid}
                )
                self.assertEqual(response.status_code, 422)

    def test_missing_status_returns_all_reports(self):
        without_filter = self.client.get("/api/v1/reports").json()
        empty_param = self.client.get("/api/v1/reports", params={}).json()
        self.assertEqual(
            [item["id"] for item in without_filter], SEEDED_REPORT_IDS
        )
        self.assertEqual(empty_param, without_filter)
