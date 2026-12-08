"""Tests for the JSON-backed data loading layer."""

import sys
import tempfile
import unittest
from pathlib import Path

# The project uses a src layout and is not packaged yet, so make the package
# importable when tests run from the repository root.
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from trust_safety.data_loader import (  # noqa: E402
    DataLoadError,
    get_report_by_id,
    get_reports_against_user,
    get_user_by_id,
    load_reports,
    load_users,
)


class SeedDataLoadTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.users = load_users()
        cls.reports = load_reports()

    def test_load_users_returns_seed_users(self):
        self.assertEqual(len(self.users), 12)
        for user in self.users:
            with self.subTest(user=user.get("id")):
                self.assertIsInstance(user, dict)

    def test_load_reports_returns_seed_reports(self):
        self.assertEqual(len(self.reports), 16)
        for report in self.reports:
            with self.subTest(report=report.get("id")):
                self.assertIsInstance(report, dict)

    def test_get_user_by_id_found(self):
        user = get_user_by_id(self.users, 1001)
        self.assertIsNotNone(user)
        self.assertEqual(user["username"], "user_alpha")

    def test_get_user_by_id_missing_returns_none(self):
        self.assertIsNone(get_user_by_id(self.users, 9999))

    def test_get_report_by_id_found(self):
        report = get_report_by_id(self.reports, 5001)
        self.assertIsNotNone(report)
        self.assertEqual(report["reported_user_id"], 1001)

    def test_get_report_by_id_missing_returns_none(self):
        self.assertIsNone(get_report_by_id(self.reports, 9999))

    def test_reports_against_repeat_offender(self):
        reports = get_reports_against_user(self.reports, 1003)
        self.assertEqual(len(reports), 4)
        self.assertTrue(all(r["reported_user_id"] == 1003 for r in reports))

    def test_reports_against_clean_user_is_empty(self):
        self.assertEqual(get_reports_against_user(self.reports, 1007), [])

    def test_reports_against_unknown_user_is_empty(self):
        self.assertEqual(get_reports_against_user(self.reports, 999999), [])


class DataLoadFailureTests(unittest.TestCase):
    def test_missing_users_file_raises(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(DataLoadError) as ctx:
                load_users(tmp)
        self.assertIn("users.json", str(ctx.exception))
        self.assertIn("not found", str(ctx.exception))

    def test_missing_reports_file_raises(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(DataLoadError) as ctx:
                load_reports(tmp)
        self.assertIn("reports.json", str(ctx.exception))

    def test_malformed_json_raises(self):
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "users.json").write_text("{ this is not json", encoding="utf-8")
            with self.assertRaises(DataLoadError) as ctx:
                load_users(tmp)
        self.assertIn("not valid JSON", str(ctx.exception))

    def test_json_object_instead_of_array_raises(self):
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "users.json").write_text('{"id": 1}', encoding="utf-8")
            with self.assertRaises(DataLoadError) as ctx:
                load_users(tmp)
        self.assertIn("array of objects", str(ctx.exception))

    def test_array_of_non_objects_raises(self):
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "users.json").write_text("[1, 2, 3]", encoding="utf-8")
            with self.assertRaises(DataLoadError) as ctx:
                load_users(tmp)
        self.assertIn("array of objects", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
