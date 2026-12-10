"""Integration tests for the complete moderation workflow.

The real service functions are exercised end to end; only the data-loading
boundary is patched so that assignment, decision and action-history services
operate on the same in-memory collections.
"""

import contextlib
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
    get_actions_for_user,
    record_moderation_action,
)
from trust_safety.services.assignment_service import assign_report  # noqa: E402
from trust_safety.services.decision_service import make_decision  # noqa: E402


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


if __name__ == "__main__":
    unittest.main()
