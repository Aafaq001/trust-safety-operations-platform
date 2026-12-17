"""Integrity tests for the Sprint 0 seed data."""

import json
import unittest
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
USERS = json.loads((ROOT / "data" / "seed" / "users.json").read_text(encoding="utf-8"))
REPORTS = json.loads((ROOT / "data" / "seed" / "reports.json").read_text(encoding="utf-8"))

ACCOUNT_STATUSES = {"active", "suspended", "banned"}
CATEGORIES = {"harassment", "spam", "hate_speech", "sexual_content", "fraud", "impersonation"}
SEVERITIES = {"low", "medium", "high", "critical"}
REPORT_STATUSES = {"pending", "under_review", "resolved", "dismissed"}


class SeedDataTests(unittest.TestCase):
    def test_minimum_volume(self):
        self.assertGreaterEqual(len(USERS), 10, "Sprint 0 requires at least 10 users")
        self.assertGreaterEqual(len(REPORTS), 15, "Sprint 0 requires at least 15 reports")

    def test_user_ids_and_usernames_unique(self):
        user_ids = [user["id"] for user in USERS]
        usernames = [user["username"] for user in USERS]
        self.assertEqual(len(user_ids), len(set(user_ids)), "duplicate user IDs")
        self.assertEqual(len(usernames), len(set(usernames)), "duplicate usernames")

    def test_user_fields_valid(self):
        for user in USERS:
            with self.subTest(user=user["id"]):
                self.assertIn(user["account_status"], ACCOUNT_STATUSES)
                self.assertGreaterEqual(user["warnings_count"], 0)
                self.assertGreaterEqual(user["bans_count"], 0)
                self.assertTrue(user["username"].strip())

    def test_is_banned_matches_status(self):
        for user in USERS:
            with self.subTest(user=user["id"]):
                self.assertEqual(user["is_banned"], user["account_status"] == "banned")

    def test_report_ids_unique(self):
        report_ids = [report["id"] for report in REPORTS]
        self.assertEqual(len(report_ids), len(set(report_ids)), "duplicate report IDs")

    def test_report_references_exist(self):
        user_ids = {user["id"] for user in USERS}
        for report in REPORTS:
            with self.subTest(report=report["id"]):
                self.assertIn(report["reporter_id"], user_ids)
                self.assertIn(report["reported_user_id"], user_ids)

    def test_no_self_reports(self):
        for report in REPORTS:
            with self.subTest(report=report["id"]):
                self.assertNotEqual(report["reporter_id"], report["reported_user_id"])

    def test_report_enums_and_text(self):
        for report in REPORTS:
            with self.subTest(report=report["id"]):
                self.assertIn(report["category"], CATEGORIES)
                self.assertIn(report["severity"], SEVERITIES)
                self.assertIn(report["status"], REPORT_STATUSES)
                self.assertTrue(report["description"].strip())

    def test_all_enum_values_covered(self):
        categories = {report["category"] for report in REPORTS}
        severities = {report["severity"] for report in REPORTS}
        statuses = {report["status"] for report in REPORTS}
        account_statuses = {user["account_status"] for user in USERS}

        for category in sorted(CATEGORIES):
            with self.subTest(category=category):
                self.assertIn(category, categories, "dataset must exercise every category")
        for severity in sorted(SEVERITIES):
            with self.subTest(severity=severity):
                self.assertIn(severity, severities, "dataset must exercise every severity")
        for status in sorted(REPORT_STATUSES):
            with self.subTest(status=status):
                self.assertIn(status, statuses, "dataset must exercise every report status")
        for status in sorted(ACCOUNT_STATUSES):
            with self.subTest(account_status=status):
                self.assertIn(status, account_statuses, "dataset must exercise every account status")

    def test_required_scenarios_present(self):
        reports_against = Counter(report["reported_user_id"] for report in REPORTS)
        categories_against = defaultdict(set)
        for report in REPORTS:
            categories_against[report["reported_user_id"]].add(report["category"])

        self.assertTrue(
            any(count > 1 for count in reports_against.values()),
            "expected a user with multiple reports",
        )
        self.assertTrue(
            any(len(categories) > 1 for categories in categories_against.values()),
            "expected a user reported under multiple categories",
        )
        self.assertTrue(
            any(user["warnings_count"] >= 3 for user in USERS),
            "expected a user with several warnings",
        )
        self.assertTrue(
            any(user["bans_count"] > 0 for user in USERS),
            "expected a user with a ban history",
        )
        self.assertTrue(
            any(user["id"] not in reports_against for user in USERS),
            "expected at least one user who has never been reported",
        )
        self.assertTrue(
            {"pending", "resolved"} <= {report["status"] for report in REPORTS},
            "expected both pending and resolved reports",
        )

    def test_seed_moderators_contain_no_password_data(self):
        moderators = json.loads(
            (ROOT / "data" / "seed" / "moderators.json").read_text(
                encoding="utf-8"
            )
        )
        for record in moderators:
            with self.subTest(moderator=record.get("id")):
                for field in record:
                    self.assertNotIn("password", field.lower())
                    self.assertNotIn("secret", field.lower())


if __name__ == "__main__":
    unittest.main()
