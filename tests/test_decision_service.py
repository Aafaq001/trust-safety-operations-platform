"""Tests for the moderation decision business rules."""

import copy
import hashlib
import sys
import unittest
from pathlib import Path
from unittest import mock

# The project uses a src layout and is not packaged yet, so make the package
# importable when tests run from the repository root.
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from trust_safety.data_loader import load_moderators, load_reports  # noqa: E402
from trust_safety.services import assignment_service, decision_service  # noqa: E402
from trust_safety.services.assignment_service import assign_report  # noqa: E402
from trust_safety.services.decision_service import (  # noqa: E402
    DecisionError,
    ModeratorNotFoundError,
    ReportNotFoundError,
    make_decision,
)

SEED_DIR = Path(__file__).resolve().parents[1] / "data" / "seed"

VALID_REASON = "Multiple confirmed harassment reports within 30 days."


class DecisionTestCase(unittest.TestCase):
    """Shared fixtures: one under_review report assigned to an active moderator."""

    def setUp(self):
        self.report = {
            "id": 5001,
            "reporter_id": 1002,
            "reported_user_id": 1001,
            "category": "harassment",
            "description": "Test report.",
            "severity": "medium",
            "status": "under_review",
            "assigned_moderator_id": 2001,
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

    def decide(
        self,
        reports,
        moderators,
        report_id=5001,
        moderator_id=2001,
        decision="warning",
        reason=VALID_REASON,
    ):
        with (
            mock.patch.object(
                decision_service, "load_reports", return_value=reports
            ),
            mock.patch.object(
                decision_service, "load_moderators", return_value=moderators
            ),
        ):
            return make_decision(report_id, moderator_id, decision, reason)

    def assert_rejected(self, exception, reports, moderators, **kwargs):
        before = copy.deepcopy(reports)
        with self.assertRaises(exception):
            self.decide(reports, moderators, **kwargs)
        self.assertEqual(reports, before)


class SuccessfulDecisionTests(DecisionTestCase):
    def test_warning_resolves_report(self):
        result = self.decide([self.report], [self.moderator], decision="warning")
        self.assertEqual(result["status"], "resolved")

    def test_suspension_resolves_report(self):
        result = self.decide([self.report], [self.moderator], decision="suspension")
        self.assertEqual(result["status"], "resolved")

    def test_ban_resolves_report(self):
        result = self.decide([self.report], [self.moderator], decision="ban")
        self.assertEqual(result["status"], "resolved")

    def test_dismissal_dismisses_report(self):
        result = self.decide([self.report], [self.moderator], decision="dismissal")
        self.assertEqual(result["status"], "dismissed")

    def test_returns_the_updated_report_object(self):
        result = self.decide([self.report], [self.moderator])
        self.assertIs(result, self.report)

    def test_assigned_moderator_remains_unchanged(self):
        result = self.decide([self.report], [self.moderator])
        self.assertEqual(result["assigned_moderator_id"], 2001)

    def test_only_status_field_changes(self):
        before = copy.deepcopy(self.report)
        result = self.decide([self.report], [self.moderator], decision="ban")
        self.assertEqual(set(result), set(before))
        for key in before:
            if key == "status":
                continue
            self.assertEqual(result[key], before[key])


class ReportValidationTests(DecisionTestCase):
    def test_unknown_report_id_raises(self):
        with self.assertRaises(ReportNotFoundError):
            self.decide([self.report], [self.moderator], report_id=9999)

    def test_pending_report_is_rejected(self):
        self.report["status"] = "pending"
        self.assert_rejected(DecisionError, [self.report], [self.moderator])

    def test_resolved_report_is_rejected(self):
        self.report["status"] = "resolved"
        self.assert_rejected(DecisionError, [self.report], [self.moderator])

    def test_dismissed_report_is_rejected(self):
        self.report["status"] = "dismissed"
        self.assert_rejected(DecisionError, [self.report], [self.moderator])

    def test_report_assigned_to_another_moderator_is_rejected(self):
        self.report["assigned_moderator_id"] = 2002
        self.assert_rejected(DecisionError, [self.report], [self.moderator])

    def test_unassigned_report_is_rejected(self):
        self.report.pop("assigned_moderator_id")
        self.assert_rejected(DecisionError, [self.report], [self.moderator])


class ModeratorValidationTests(DecisionTestCase):
    def test_unknown_moderator_id_raises(self):
        with self.assertRaises(ModeratorNotFoundError):
            self.decide([self.report], [self.moderator], moderator_id=9999)

    def test_inactive_moderator_is_rejected(self):
        self.moderator["is_active"] = False
        self.assert_rejected(DecisionError, [self.report], [self.moderator])


class DecisionInputTests(DecisionTestCase):
    def test_unsupported_decision_is_rejected(self):
        self.assert_rejected(
            DecisionError, [self.report], [self.moderator], decision="delete"
        )

    def test_empty_reason_is_rejected(self):
        self.assert_rejected(
            DecisionError, [self.report], [self.moderator], reason=""
        )

    def test_whitespace_only_reason_is_rejected(self):
        self.assert_rejected(
            DecisionError, [self.report], [self.moderator], reason="   "
        )


class WorkflowTests(DecisionTestCase):
    def test_assign_then_decide_moves_report_through_workflow(self):
        pending = dict(self.report, status="pending")
        pending.pop("assigned_moderator_id")
        with (
            mock.patch.object(
                assignment_service, "load_reports", return_value=[pending]
            ),
            mock.patch.object(
                assignment_service, "load_moderators", return_value=[self.moderator]
            ),
        ):
            assign_report(5001, 2001)
        self.assertEqual(pending["status"], "under_review")

        result = self.decide([pending], [self.moderator], decision="ban")
        self.assertEqual(result["status"], "resolved")

    def test_second_decision_on_closed_report_is_rejected(self):
        reports = [dict(self.report, status="resolved")]
        self.assert_rejected(DecisionError, reports, [self.moderator])


class SeedFileIntegrityTests(unittest.TestCase):
    def seed_digests(self):
        return {
            name: hashlib.sha256((SEED_DIR / name).read_bytes()).hexdigest()
            for name in ("users.json", "reports.json", "moderators.json")
        }

    def test_seed_files_unchanged_after_rejected_decision(self):
        # Seed report 5003 is under_review but unassigned, so it is rejected.
        before = self.seed_digests()
        with self.assertRaises(DecisionError):
            make_decision(5003, 2001, "ban", "Real seed data must stay untouched.")
        self.assertEqual(self.seed_digests(), before)

    def test_seed_files_unchanged_after_successful_decision(self):
        reports = load_reports()
        moderators = load_moderators()
        report = next(item for item in reports if item.get("id") == 5001)
        report["assigned_moderator_id"] = 2001
        report["status"] = "under_review"

        before = self.seed_digests()
        with (
            mock.patch.object(
                decision_service, "load_reports", return_value=reports
            ),
            mock.patch.object(
                decision_service, "load_moderators", return_value=moderators
            ),
        ):
            result = make_decision(
                5001, 2001, "ban", "Confirmed coordinated abuse in live rooms."
            )
        self.assertEqual(result["status"], "resolved")
        self.assertEqual(self.seed_digests(), before)


if __name__ == "__main__":
    unittest.main()
