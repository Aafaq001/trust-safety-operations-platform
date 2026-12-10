"""Tests for the report assignment business rules."""

import copy
import hashlib
import sys
import unittest
from pathlib import Path
from unittest import mock

# The project uses a src layout and is not packaged yet, so make the package
# importable when tests run from the repository root.
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from trust_safety.services import assignment_service  # noqa: E402
from trust_safety.services.assignment_service import (  # noqa: E402
    AssignmentError,
    ModeratorNotFoundError,
    ReportNotFoundError,
    assign_report,
)

SEED_DIR = Path(__file__).resolve().parents[1] / "data" / "seed"


class AssignmentTestCase(unittest.TestCase):
    """Shared fixtures: one pending report and one active moderator."""

    def setUp(self):
        self.report = {
            "id": 5001,
            "reporter_id": 1002,
            "reported_user_id": 1001,
            "category": "harassment",
            "description": "Test report.",
            "severity": "medium",
            "status": "pending",
            "created_at": "2026-09-05T12:30:00Z",
        }
        self.moderator = {
            "id": 2001,
            "username": "mod_sarah",
            "display_name": "Sarah Khan",
            "email": "sarah.khan@example.com",
            "role": "moderator",
            "is_active": True,
            "created_at": "2026-08-01T09:00:00Z",
        }

    def assign(self, reports, moderators, report_id=5001, moderator_id=2001):
        with (
            mock.patch.object(
                assignment_service, "load_reports", return_value=reports
            ),
            mock.patch.object(
                assignment_service, "load_moderators", return_value=moderators
            ),
        ):
            return assign_report(report_id, moderator_id)

    def assert_rejected(self, exception, reports, moderators, **ids):
        before = copy.deepcopy(reports)
        with self.assertRaises(exception):
            self.assign(reports, moderators, **ids)
        self.assertEqual(reports, before)


class SuccessfulAssignmentTests(AssignmentTestCase):
    def test_pending_report_can_be_assigned_to_active_moderator(self):
        result = self.assign([self.report], [self.moderator])
        self.assertEqual(result["assigned_moderator_id"], 2001)
        self.assertEqual(result["status"], "under_review")

    def test_returns_the_updated_report_object(self):
        result = self.assign([self.report], [self.moderator])
        self.assertIs(result, self.report)


class InvalidReportTests(AssignmentTestCase):
    def test_unknown_report_id_raises(self):
        with self.assertRaises(ReportNotFoundError):
            self.assign([self.report], [self.moderator], report_id=9999)

    def test_resolved_report_raises(self):
        self.report["status"] = "resolved"
        self.assert_rejected(AssignmentError, [self.report], [self.moderator])

    def test_dismissed_report_raises(self):
        self.report["status"] = "dismissed"
        self.assert_rejected(AssignmentError, [self.report], [self.moderator])

    def test_under_review_report_raises(self):
        self.report["status"] = "under_review"
        self.assert_rejected(AssignmentError, [self.report], [self.moderator])

    def test_already_assigned_report_raises(self):
        self.report["status"] = "under_review"
        self.report["assigned_moderator_id"] = 2002
        self.assert_rejected(AssignmentError, [self.report], [self.moderator])

    def test_unexpected_status_raises(self):
        self.report["status"] = "archived"
        self.assert_rejected(AssignmentError, [self.report], [self.moderator])


class InvalidModeratorTests(AssignmentTestCase):
    def test_unknown_moderator_id_raises(self):
        with self.assertRaises(ModeratorNotFoundError):
            self.assign([self.report], [self.moderator], moderator_id=9999)

    def test_inactive_moderator_raises(self):
        self.moderator["is_active"] = False
        self.assert_rejected(AssignmentError, [self.report], [self.moderator])


class WorkflowTests(AssignmentTestCase):
    def test_repeated_assignment_in_same_dataset_is_rejected(self):
        second_moderator = dict(self.moderator, id=2005, username="mod_lena")
        with (
            mock.patch.object(
                assignment_service, "load_reports", return_value=[self.report]
            ),
            mock.patch.object(
                assignment_service,
                "load_moderators",
                return_value=[self.moderator, second_moderator],
            ),
        ):
            assign_report(5001, 2001)
            with self.assertRaises(AssignmentError):
                assign_report(5001, 2005)
        self.assertEqual(self.report["assigned_moderator_id"], 2001)


class SeedFileIntegrityTests(unittest.TestCase):
    def seed_digests(self):
        return {
            name: hashlib.sha256((SEED_DIR / name).read_bytes()).hexdigest()
            for name in ("users.json", "reports.json", "moderators.json")
        }

    def test_seed_files_unchanged_after_successful_assignment(self):
        before = self.seed_digests()
        updated = assign_report(5001, 2001)
        self.assertEqual(updated["assigned_moderator_id"], 2001)
        self.assertEqual(updated["status"], "under_review")
        self.assertEqual(self.seed_digests(), before)

    def test_seed_files_unchanged_after_rejected_assignment(self):
        # 2004 (mod_omar) is inactive in the seed data.
        before = self.seed_digests()
        with self.assertRaises(AssignmentError):
            assign_report(5001, 2004)
        self.assertEqual(self.seed_digests(), before)


if __name__ == "__main__":
    unittest.main()
