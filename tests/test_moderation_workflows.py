"""Integration tests for the complete moderation workflow.

The real service functions are exercised end to end; only the data-loading
boundary is patched so that assignment, decision and action-history services
operate on the same in-memory collections.
"""

import contextlib
import copy
import hashlib
import sys
import unittest
from datetime import datetime
from pathlib import Path
from unittest import mock

# The project uses a src layout and is not packaged yet, so make the package
# importable when tests run from the repository root.
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from trust_safety.data_loader import (  # noqa: E402
    load_moderators,
    load_reports,
    load_users,
)
from trust_safety.services import (  # noqa: E402
    action_history_service,
    assignment_service,
    decision_service,
)
from trust_safety.services.action_history_service import (  # noqa: E402
    InvalidModerationActionError,
    get_actions_for_user,
    record_moderation_action,
)
from trust_safety.services.assignment_service import (  # noqa: E402
    AssignmentError,
    assign_report,
)
from trust_safety.services.decision_service import (  # noqa: E402
    DecisionError,
    make_decision,
)

SEED_DIR = Path(__file__).resolve().parents[1] / "data" / "seed"


@contextlib.contextmanager
def services_on(users, reports, moderators):
    """Point every service's loader references at shared in-memory data."""
    with (
        mock.patch.object(
            assignment_service, "load_reports", return_value=reports
        ),
        mock.patch.object(
            assignment_service, "load_moderators", return_value=moderators
        ),
        mock.patch.object(
            decision_service, "load_reports", return_value=reports
        ),
        mock.patch.object(
            decision_service, "load_moderators", return_value=moderators
        ),
        mock.patch.object(
            action_history_service, "load_users", return_value=users
        ),
        mock.patch.object(
            action_history_service, "load_reports", return_value=reports
        ),
        mock.patch.object(
            action_history_service, "load_moderators", return_value=moderators
        ),
    ):
        yield


class WorkflowTestCase(unittest.TestCase):
    """Fresh seed-derived collections for every test."""

    def setUp(self):
        self.users = load_users()
        self.reports = load_reports()
        self.moderators = load_moderators()
        self.actions = []

    def services(self):
        return services_on(self.users, self.reports, self.moderators)

    def report(self, report_id):
        return next(item for item in self.reports if item["id"] == report_id)


class SuccessfulWorkflowTests(WorkflowTestCase):
    def test_complete_workflow_assign_decide_record_and_read_history(self):
        reason = "Coordinated abuse confirmed across multiple live rooms."
        with self.services():
            updated = assign_report(5001, 2001)
            self.assertEqual(updated["status"], "under_review")

            decided = make_decision(5001, 2001, "ban", reason)
            self.assertEqual(decided["status"], "resolved")

            action = record_moderation_action(
                self.actions, 1001, 2001, "ban", reason, report_id=5001
            )
            history = get_actions_for_user(self.actions, 1001)

        self.assertEqual(action["user_id"], 1001)
        self.assertEqual(action["moderator_id"], 2001)
        self.assertEqual(action["report_id"], 5001)
        self.assertEqual(action["action"], "ban")
        self.assertEqual(action["reason"], reason)
        self.assertEqual(action["id"], 1)
        self.assertIsNotNone(datetime.fromisoformat(action["created_at"]).utcoffset())
        self.assertEqual([item["id"] for item in history], [1])

    def test_dismissal_workflow_reaches_dismissed_status(self):
        reason = "Context shows no policy violation."
        with self.services():
            assign_report(5004, 2002)
            decided = make_decision(5004, 2002, "dismissal", reason)
            self.assertEqual(decided["status"], "dismissed")

            action = record_moderation_action(
                self.actions, 1003, 2002, "dismissal", reason, report_id=5004
            )
            history = get_actions_for_user(self.actions, 1003)

        self.assertEqual(action["action"], "dismissal")
        self.assertEqual([item["id"] for item in history], [action["id"]])


class FailurePathTests(WorkflowTestCase):
    def test_failed_assignment_stops_the_workflow(self):
        report = self.report(5001)
        before = copy.deepcopy(report)
        with self.services():
            with self.assertRaises(AssignmentError):
                assign_report(5001, 2004)  # mod_omar is inactive
            self.assertEqual(report, before)

            with self.assertRaises(DecisionError):
                make_decision(5001, 2004, "ban", "Must never be recorded.")
        self.assertEqual(self.actions, [])

    def test_failed_decision_prevents_action_recording(self):
        with self.services():
            assign_report(5001, 2001)
            report_before = copy.deepcopy(self.report(5001))

            with self.assertRaises(DecisionError):
                make_decision(5001, 2005, "ban", "Decision by wrong moderator.")

            self.assertEqual(self.report(5001), report_before)
        self.assertEqual(self.actions, [])

    def test_invalid_action_recording_leaves_workflow_state_intact(self):
        with self.services():
            assign_report(5001, 2001)
            make_decision(5001, 2001, "ban", "Confirmed abuse.")
            record_moderation_action(
                self.actions, 1001, 2001, "ban", "Confirmed abuse.", report_id=5001
            )
            snapshot = copy.deepcopy(self.actions)

            with self.assertRaises(InvalidModerationActionError):
                record_moderation_action(
                    self.actions, 1001, 2001, "delete", "Unsupported.", report_id=5001
                )

            self.assertEqual(self.actions, snapshot)
            self.assertEqual(self.report(5001)["status"], "resolved")


class MultiUserTests(WorkflowTestCase):
    def run_two_user_workflows(self):
        with self.services():
            assign_report(5001, 2001)  # reported user 1001
            make_decision(5001, 2001, "warning", "First violation.")
            record_moderation_action(
                self.actions, 1001, 2001, "warning", "First violation.", report_id=5001
            )

            assign_report(5004, 2002)  # reported user 1003
            make_decision(5004, 2002, "dismissal", "No violation found.")
            record_moderation_action(
                self.actions, 1003, 2002, "dismissal", "No violation found.",
                report_id=5004,
            )

            record_moderation_action(
                self.actions, 1001, 2001, "warning", "Second violation.",
            )

    def test_each_report_is_processed_independently(self):
        self.run_two_user_workflows()
        self.assertEqual(self.report(5001)["status"], "resolved")
        self.assertEqual(self.report(5004)["status"], "dismissed")

    def test_history_is_filtered_per_user_and_oldest_first(self):
        self.run_two_user_workflows()
        before = copy.deepcopy(self.actions)

        history_1001 = get_actions_for_user(self.actions, 1001)
        history_1003 = get_actions_for_user(self.actions, 1003)

        self.assertEqual([item["id"] for item in history_1001], [1, 3])
        self.assertEqual([item["id"] for item in history_1003], [2])
        self.assertEqual(self.actions, before)


class IdGenerationWorkflowTests(WorkflowTestCase):
    def test_new_ids_continue_from_existing_records(self):
        self.actions.append(
            {
                "id": 5,
                "user_id": 1002,
                "moderator_id": 2002,
                "report_id": None,
                "action": "warning",
                "reason": "Earlier action.",
                "created_at": "2026-01-01T10:00:00+00:00",
            }
        )
        existing = copy.deepcopy(self.actions[0])

        with self.services():
            assign_report(5001, 2001)
            make_decision(5001, 2001, "suspension", "Confirmed abuse.")
            first = record_moderation_action(
                self.actions, 1001, 2001, "suspension", "Confirmed abuse.",
                report_id=5001,
            )
            second = record_moderation_action(
                self.actions, 1001, 2001, "reinstatement", "Appeal approved.",
            )

        self.assertEqual(first["id"], 6)
        self.assertEqual(second["id"], 7)
        self.assertEqual(self.actions[0], existing)
        self.assertEqual(len({item["id"] for item in self.actions}), 3)


class SeedFileIntegrityTests(unittest.TestCase):
    def seed_digests(self):
        return {
            name: hashlib.sha256((SEED_DIR / name).read_bytes()).hexdigest()
            for name in ("users.json", "reports.json", "moderators.json")
        }

    def test_complete_workflow_leaves_seed_files_byte_identical(self):
        users = load_users()
        reports = load_reports()
        moderators = load_moderators()
        actions = []
        before = self.seed_digests()

        with services_on(users, reports, moderators):
            assign_report(5001, 2001)
            make_decision(5001, 2001, "ban", "Confirmed abuse.")
            record_moderation_action(
                actions, 1001, 2001, "ban", "Confirmed abuse.", report_id=5001
            )

        self.assertEqual(self.seed_digests(), before)
        self.assertEqual(len(actions), 1)


if __name__ == "__main__":
    unittest.main()
