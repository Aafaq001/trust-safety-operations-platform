"""Tests for the JSON-backed data loading and retrieval layer."""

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
    get_reports_for_user,
    get_user_by_id,
    load_moderators,
    load_reports,
    load_users,
)


class LoadingTests(unittest.TestCase):
    def test_load_users_returns_seed_users(self):
        users = load_users()
        self.assertEqual(len(users), 13)
        self.assertTrue(all(isinstance(user, dict) for user in users))

    def test_load_reports_returns_seed_reports(self):
        reports = load_reports()
        self.assertEqual(len(reports), 16)
        self.assertTrue(all(isinstance(report, dict) for report in reports))

    def test_load_moderators_returns_seed_moderators(self):
        moderators = load_moderators()
        self.assertGreaterEqual(len(moderators), 4)
        self.assertTrue(all(isinstance(moderator, dict) for moderator in moderators))
        self.assertEqual(len({m["id"] for m in moderators}), len(moderators))
        self.assertEqual(len({m["username"] for m in moderators}), len(moderators))
        self.assertEqual(len({m["email"] for m in moderators}), len(moderators))
        self.assertTrue(any(not m["is_active"] for m in moderators))
        self.assertEqual(
            {m["role"] for m in moderators},
            {"moderator", "senior_moderator", "administrator"},
        )


class RetrievalTests(unittest.TestCase):
    def test_get_user_by_id_returns_existing_user(self):
        user = get_user_by_id(1001)
        self.assertIsNotNone(user)
        self.assertEqual(user["username"], "user_alpha")

    def test_get_user_by_id_returns_none_for_unknown_id(self):
        self.assertIsNone(get_user_by_id(9999))

    def test_get_report_by_id_returns_existing_report(self):
        report = get_report_by_id(5001)
        self.assertIsNotNone(report)
        self.assertEqual(report["reported_user_id"], 1001)

    def test_get_report_by_id_returns_none_for_unknown_id(self):
        self.assertIsNone(get_report_by_id(9999))


class ReportsForUserTests(unittest.TestCase):
    def test_finds_reports_where_user_is_reporter(self):
        reports = get_reports_for_user(1004)
        report_ids = {report["id"] for report in reports}
        self.assertEqual(report_ids, {5003, 5008})
        self.assertTrue(all(r["reporter_id"] == 1004 for r in reports))

    def test_finds_reports_where_user_is_reported(self):
        reports = get_reports_for_user(1003)
        self.assertEqual(len(reports), 4)
        self.assertTrue(all(r["reported_user_id"] == 1003 for r in reports))

    def test_finds_reports_in_both_directions(self):
        reports = get_reports_for_user(1001)
        report_ids = {report["id"] for report in reports}
        # 5001: 1001 was reported; 5006 and 5013: 1001 was the reporter.
        self.assertEqual(report_ids, {5001, 5006, 5013})

    def test_user_with_no_associated_reports_returns_empty_list(self):
        self.assertEqual(get_reports_for_user(1013), [])

    def test_unknown_user_returns_empty_list(self):
        self.assertEqual(get_reports_for_user(9999), [])


class LoadFailureTests(unittest.TestCase):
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

    def test_invalid_utf8_raises(self):
        with tempfile.TemporaryDirectory() as tmp:
            # 0xFF is never valid in UTF-8.
            (Path(tmp) / "users.json").write_bytes(b'[{"id": 1, "username": "bad\xff"}]')
            with self.assertRaises(DataLoadError) as ctx:
                load_users(tmp)
        self.assertIn("not valid UTF-8", str(ctx.exception))

    def test_missing_moderators_file_raises(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(DataLoadError) as ctx:
                load_moderators(tmp)
        self.assertIn("moderators.json", str(ctx.exception))
        self.assertIn("not found", str(ctx.exception))

    def test_malformed_moderators_json_raises(self):
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "moderators.json").write_text("[{broken", encoding="utf-8")
            with self.assertRaises(DataLoadError) as ctx:
                load_moderators(tmp)
        self.assertIn("not valid JSON", str(ctx.exception))

    def test_moderators_invalid_structure_raises(self):
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "moderators.json").write_text('{"id": 2001}', encoding="utf-8")
            with self.assertRaises(DataLoadError) as ctx:
                load_moderators(tmp)
        self.assertIn("array of objects", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
