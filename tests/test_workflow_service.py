"""Tests for the atomic assign-decide-record moderation workflow."""

from unittest import mock

from sqlalchemy import select
from sqlalchemy.exc import InvalidRequestError

from repository_support import (
    RepositoryTestCase,
    moderator,
    report,
    table_counts,
    user,
)

from trust_safety.db.models import ModerationAction, Report
from trust_safety.seed_importer import import_seed_data
from trust_safety.services import workflow_service
from trust_safety.services.assignment_service import (
    AssignmentError,
    ModeratorNotFoundError,
    ReportNotFoundError,
)
from trust_safety.services.decision_service import DecisionError
from trust_safety.services.workflow_service import (
    ModerationWorkflowResult,
    process_report,
)

BAN_REASON = "Coordinated abuse confirmed across multiple live rooms."
DISMISSAL_REASON = "Context shows no policy violation."


class SeedWorkflowTestCase(RepositoryTestCase):
    """Temporary database seeded with the real seed data."""

    def setUp(self):
        super().setUp()
        import_seed_data(self.session)
        self.session.commit()

    def stored_report(self, session, report_id):
        return session.get(Report, report_id)

    def stored_actions(self, session):
        return session.scalars(select(ModerationAction)).all()


class SuccessfulWorkflowTests(SeedWorkflowTestCase):
    def test_ban_workflow_commits_report_and_action(self):
        session = self.open_session()

        result = process_report(session, 5001, 2001, "ban", BAN_REASON)

        self.assertEqual(result.report.status, "resolved")
        self.assertEqual(result.report.assigned_moderator_id, 2001)
        self.assertEqual(result.report.reported_user_id, 1001)

        action = result.action
        self.assertEqual(action.user_id, 1001)
        self.assertEqual(action.moderator_id, 2001)
        self.assertEqual(action.report_id, 5001)
        self.assertEqual(action.action, "ban")
        self.assertEqual(action.reason, BAN_REASON)
        self.assertIsNotNone(action.id)
        self.assertIsNotNone(action.created_at.tzinfo)
        self.assertEqual(action.created_at.utcoffset().total_seconds(), 0)
        self.assertEqual(table_counts(self.open_session())["moderation_actions"], 1)

    def test_dismissal_workflow_dismisses_report(self):
        session = self.open_session()

        result = process_report(session, 5004, 2002, "dismissal", DISMISSAL_REASON)

        self.assertEqual(result.report.status, "dismissed")
        self.assertEqual(result.report.assigned_moderator_id, 2002)
        self.assertEqual(result.action.user_id, 1003)
        self.assertEqual(result.action.action, "dismissal")
        self.assertEqual(result.action.report_id, 5004)
        self.assertEqual(result.action.reason, DISMISSAL_REASON)

    def test_result_exposes_the_report_and_action_orm_objects(self):
        session = self.open_session()

        result = process_report(session, 5001, 2001, "warning", BAN_REASON)

        self.assertIsInstance(result, ModerationWorkflowResult)
        self.assertIsInstance(result.report, Report)
        self.assertIsInstance(result.action, ModerationAction)
        self.assertEqual(result.report.status, "resolved")
        self.assertEqual(result.action.action, "warning")

    def test_committed_workflow_is_visible_to_a_fresh_session(self):
        session = self.open_session()
        result = process_report(session, 5001, 2001, "ban", BAN_REASON)

        fresh = self.open_session()
        stored_report = self.stored_report(fresh, 5001)
        stored_action = fresh.get(ModerationAction, result.action.id)

        self.assertEqual(stored_report.status, "resolved")
        self.assertEqual(stored_report.assigned_moderator_id, 2001)
        self.assertIsNotNone(stored_action)
        self.assertEqual(stored_action.report_id, 5001)
        self.assertEqual(stored_action.user_id, stored_report.reported_user_id)
        self.assertEqual(stored_action.moderator_id, 2001)


class FailureWorkflowTestCase(RepositoryTestCase):
    """Small pending database, no seed import, for validation failures."""

    def setUp(self):
        super().setUp()
        self.session.add_all(
            [
                user(1001, "user_alpha"),
                user(1002, "user_beta"),
                user(1003, "user_gamma"),
                moderator(2001, "mod_sarah"),
                moderator(2002, "mod_daniel"),
                moderator(2004, "mod_omar", is_active=False),
            ]
        )
        self.session.flush()
        self.session.add_all(
            [
                report(5001, reporter_id=1002, reported_user_id=1001),
                report(5002, reporter_id=1002, reported_user_id=1003),
                report(
                    5003,
                    reporter_id=1002,
                    reported_user_id=1003,
                    status="under_review",
                    assigned_moderator_id=2002,
                ),
            ]
        )
        self.session.commit()

    def assert_failed_without_changes(self, exception, **overrides):
        values = {
            "report_id": 5001,
            "moderator_id": 2001,
            "decision": "ban",
            "reason": BAN_REASON,
        }
        values.update(overrides)

        session = self.open_session()
        with self.assertRaises(exception):
            process_report(session, **values)

        self.assertTrue(session.is_active)
        self.assertFalse(session.in_transaction())

        fresh = self.open_session()
        stored = fresh.get(Report, values["report_id"])
        if stored is None:
            untouched = fresh.get(Report, 5001)
            self.assertEqual(untouched.status, "pending")
            self.assertIsNone(untouched.assigned_moderator_id)
        elif values["report_id"] == 5003:
            self.assertEqual(stored.status, "under_review")
            self.assertEqual(stored.assigned_moderator_id, 2002)
        else:
            self.assertEqual(stored.status, "pending")
            self.assertIsNone(stored.assigned_moderator_id)
        self.assertEqual(table_counts(fresh)["moderation_actions"], 0)


class ValidationFailureTests(FailureWorkflowTestCase):
    def test_unknown_report_id_raises(self):
        self.assert_failed_without_changes(ReportNotFoundError, report_id=9999)

    def test_unknown_moderator_id_raises(self):
        self.assert_failed_without_changes(ModeratorNotFoundError, moderator_id=9999)

    def test_inactive_moderator_raises(self):
        self.assert_failed_without_changes(AssignmentError, moderator_id=2004)

    def test_invalid_decision_raises(self):
        self.assert_failed_without_changes(DecisionError, decision="delete")

    def test_empty_reason_raises(self):
        self.assert_failed_without_changes(DecisionError, reason="")

    def test_already_assigned_report_raises(self):
        self.assert_failed_without_changes(AssignmentError, report_id=5003)


class AtomicRollbackTests(FailureWorkflowTestCase):
    def test_action_insertion_failure_rolls_back_everything(self):
        session = self.open_session()

        with mock.patch.object(
            workflow_service,
            "record_moderation_action",
            side_effect=RuntimeError("Simulated audit persistence failure"),
        ):
            with self.assertRaisesRegex(
                RuntimeError, "Simulated audit persistence failure"
            ):
                process_report(session, 5001, 2001, "ban", BAN_REASON)

        self.assertTrue(session.is_active)

        fresh = self.open_session()
        stored = fresh.get(Report, 5001)
        self.assertEqual(stored.status, "pending")
        self.assertIsNone(stored.assigned_moderator_id)
        self.assertEqual(table_counts(fresh)["moderation_actions"], 0)
        self.assertEqual(fresh.scalars(select(ModerationAction)).all(), [])


class SessionLifecycleTests(FailureWorkflowTestCase):
    def test_workflow_does_not_close_the_caller_session(self):
        session = self.open_session()

        process_report(session, 5001, 2001, "ban", BAN_REASON)

        self.assertTrue(session.is_active)
        self.assertEqual(session.get(Report, 5001).status, "resolved")

    def test_session_with_active_transaction_is_rejected(self):
        session = self.open_session()
        session.begin()

        with self.assertRaises(InvalidRequestError):
            process_report(session, 5001, 2001, "ban", BAN_REASON)

        self.assertTrue(session.is_active)
        session.rollback()

        fresh = self.open_session()
        stored = fresh.get(Report, 5001)
        self.assertEqual(stored.status, "pending")
        self.assertIsNone(stored.assigned_moderator_id)
        self.assertEqual(table_counts(fresh)["moderation_actions"], 0)
