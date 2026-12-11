"""Integration tests for the complete database-backed moderation workflow.

The real service functions run against a temporary SQLite database seeded
through the importer; nothing is mocked.
"""

from repository_support import (
    RepositoryTestCase,
    moderation_action,
    seed_digests,
    table_counts,
)

from trust_safety.db.models import Report
from trust_safety.seed_importer import import_seed_data
from trust_safety.services.action_history_service import (
    InvalidModerationActionError,
    get_actions_for_user,
    record_moderation_action,
)
from trust_safety.services.assignment_service import (
    AssignmentError,
    assign_report,
)
from trust_safety.services.decision_service import DecisionError, make_decision


class WorkflowTestCase(RepositoryTestCase):
    """Fresh temporary database seeded with the real seed data."""

    def setUp(self):
        super().setUp()
        import_seed_data(self.session)

    def report_state(self, report_id):
        self.session.expire_all()
        stored = self.session.get(Report, report_id)
        return stored.status, stored.assigned_moderator_id

    def action_history_ids(self, user_id):
        return [item.id for item in get_actions_for_user(self.session, user_id)]


class SuccessfulWorkflowTests(WorkflowTestCase):
    def test_complete_workflow_assign_decide_record_and_read_history(self):
        reason = "Coordinated abuse confirmed across multiple live rooms."

        updated = assign_report(self.session, 5001, 2001)
        self.assertEqual(updated.status, "under_review")

        decided = make_decision(self.session, 5001, 2001, "ban", reason)
        self.assertEqual(decided.status, "resolved")

        action = record_moderation_action(
            self.session, 1001, 2001, "ban", reason, report_id=5001
        )
        history = get_actions_for_user(self.session, 1001)

        self.assertEqual(action.user_id, 1001)
        self.assertEqual(action.moderator_id, 2001)
        self.assertEqual(action.report_id, 5001)
        self.assertEqual(action.action, "ban")
        self.assertEqual(action.reason, reason)
        self.assertEqual(action.id, 1)
        self.assertIsNotNone(action.created_at.tzinfo)
        self.assertEqual([item.id for item in history], [1])

    def test_dismissal_workflow_reaches_dismissed_status(self):
        reason = "Context shows no policy violation."

        assign_report(self.session, 5004, 2002)
        decided = make_decision(self.session, 5004, 2002, "dismissal", reason)
        self.assertEqual(decided.status, "dismissed")

        action = record_moderation_action(
            self.session, 1003, 2002, "dismissal", reason, report_id=5004
        )
        self.assertEqual(action.action, "dismissal")
        self.assertEqual(
            self.action_history_ids(1003),
            [action.id],
        )


class FailurePathTests(WorkflowTestCase):
    def test_failed_assignment_stops_the_workflow(self):
        before = self.report_state(5001)

        with self.assertRaises(AssignmentError):
            assign_report(self.session, 5001, 2004)  # mod_omar is inactive
        self.assertEqual(self.report_state(5001), before)

        with self.assertRaises(DecisionError):
            make_decision(self.session, 5001, 2004, "ban", "Never recorded.")
        self.assertEqual(table_counts(self.session)["moderation_actions"], 0)

    def test_failed_decision_prevents_action_recording(self):
        assign_report(self.session, 5001, 2001)
        before = self.report_state(5001)

        with self.assertRaises(DecisionError):
            make_decision(self.session, 5001, 2005, "ban", "Wrong moderator.")

        self.assertEqual(self.report_state(5001), before)
        self.assertEqual(table_counts(self.session)["moderation_actions"], 0)

    def test_invalid_action_recording_leaves_workflow_state_intact(self):
        assign_report(self.session, 5001, 2001)
        make_decision(self.session, 5001, 2001, "ban", "Confirmed abuse.")
        record_moderation_action(
            self.session, 1001, 2001, "ban", "Confirmed abuse.", report_id=5001
        )

        with self.assertRaises(InvalidModerationActionError):
            record_moderation_action(
                self.session, 1001, 2001, "delete", "Unsupported.",
                report_id=5001,
            )

        self.assertEqual(table_counts(self.session)["moderation_actions"], 1)
        self.assertEqual(self.report_state(5001)[0], "resolved")


class MultiUserTests(WorkflowTestCase):
    def run_two_user_workflows(self):
        assign_report(self.session, 5001, 2001)  # reported user 1001
        make_decision(self.session, 5001, 2001, "warning", "First violation.")
        record_moderation_action(
            self.session, 1001, 2001, "warning", "First violation.",
            report_id=5001,
        )

        assign_report(self.session, 5004, 2002)  # reported user 1003
        make_decision(self.session, 5004, 2002, "dismissal", "No violation.")
        record_moderation_action(
            self.session, 1003, 2002, "dismissal", "No violation.",
            report_id=5004,
        )

        record_moderation_action(
            self.session, 1001, 2001, "warning", "Second violation."
        )

    def test_each_report_is_processed_independently(self):
        self.run_two_user_workflows()
        self.assertEqual(self.report_state(5001), ("resolved", 2001))
        self.assertEqual(self.report_state(5004), ("dismissed", 2002))

    def test_history_is_filtered_per_user_and_oldest_first(self):
        self.run_two_user_workflows()

        history_1001 = self.action_history_ids(1001)
        history_1003 = self.action_history_ids(1003)

        self.assertEqual(history_1001, [1, 3])
        self.assertEqual(history_1003, [2])
        self.assertEqual(
            [item.id for item in get_actions_for_user(self.session, 1001)],
            sorted(history_1001),
        )


class IdGenerationWorkflowTests(WorkflowTestCase):
    def test_new_ids_continue_from_existing_records(self):
        self.session.add(moderation_action(action_id=5, report_id=None))
        self.session.flush()

        assign_report(self.session, 5001, 2001)
        make_decision(self.session, 5001, 2001, "suspension", "Confirmed abuse.")
        first = record_moderation_action(
            self.session, 1001, 2001, "suspension", "Confirmed abuse.",
            report_id=5001,
        )
        second = record_moderation_action(
            self.session, 1001, 2001, "reinstatement", "Appeal approved."
        )

        self.assertEqual(first.id, 6)
        self.assertEqual(second.id, 7)
        self.assertEqual(table_counts(self.session)["moderation_actions"], 3)


class SeedFileIntegrityTests(RepositoryTestCase):
    def test_complete_workflow_leaves_seed_files_byte_identical(self):
        before = seed_digests()

        import_seed_data(self.session)
        assign_report(self.session, 5001, 2001)
        make_decision(self.session, 5001, 2001, "ban", "Confirmed abuse.")
        record_moderation_action(
            self.session, 1001, 2001, "ban", "Confirmed abuse.", report_id=5001
        )

        self.assertEqual(seed_digests(), before)
        self.assertEqual(table_counts(self.session)["moderation_actions"], 1)
