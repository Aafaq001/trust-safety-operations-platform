"""Tests for the database-backed moderation decision rules."""

from repository_support import (
    RepositoryTestCase,
    moderator,
    report,
    seed_digests,
    user,
)

from trust_safety.db.models import Report
from trust_safety.seed_importer import import_seed_data
from trust_safety.services.assignment_service import assign_report
from trust_safety.services.decision_service import (
    DecisionError,
    ModeratorNotFoundError,
    ReportNotFoundError,
    make_decision,
)

VALID_REASON = "Multiple confirmed harassment reports within 30 days."


class DecisionTestCase(RepositoryTestCase):
    """One under_review report assigned to moderator 2001."""

    def setUp(self):
        super().setUp()
        self.session.add_all(
            [
                user(1001, "user_alpha"),
                user(1002, "user_beta"),
                moderator(2001, "mod_sarah"),
                moderator(2002, "mod_daniel"),
                moderator(2004, "mod_omar", is_active=False),
                moderator(2005, "mod_lena"),
            ]
        )
        self.session.flush()
        self.session.add(
            report(
                5001,
                reporter_id=1002,
                reported_user_id=1001,
                status="under_review",
                assigned_moderator_id=2001,
            )
        )
        self.session.commit()

    def decide(
        self,
        report_id=5001,
        moderator_id=2001,
        decision="warning",
        reason=VALID_REASON,
    ):
        return make_decision(
            self.session, report_id, moderator_id, decision, reason
        )

    def stored_report(self, report_id=5001):
        self.session.expire_all()
        return self.session.get(Report, report_id)

    def set_stored_status(self, status):
        self.session.get(Report, 5001).status = status
        self.session.flush()


class SuccessfulDecisionTests(DecisionTestCase):
    def test_warning_resolves_report(self):
        result = self.decide(decision="warning")
        self.assertEqual(result.status, "resolved")

    def test_suspension_resolves_report(self):
        result = self.decide(decision="suspension")
        self.assertEqual(result.status, "resolved")

    def test_ban_resolves_report(self):
        result = self.decide(decision="ban")
        self.assertEqual(result.status, "resolved")

    def test_dismissal_dismisses_report(self):
        result = self.decide(decision="dismissal")
        self.assertEqual(result.status, "dismissed")

    def test_returns_the_updated_orm_report(self):
        result = self.decide()
        self.assertIsInstance(result, Report)
        self.assertIs(result, self.session.get(Report, 5001))

    def test_assigned_moderator_remains_unchanged(self):
        result = self.decide()
        self.assertEqual(result.assigned_moderator_id, 2001)

    def test_only_status_changes(self):
        before = self.stored_report()
        snapshot = (
            before.reporter_id,
            before.reported_user_id,
            before.category,
            before.description,
            before.severity,
            before.assigned_moderator_id,
            before.created_at,
        )
        self.decide(decision="ban")
        after = self.stored_report()
        self.assertEqual(after.status, "resolved")
        self.assertEqual(
            (
                after.reporter_id,
                after.reported_user_id,
                after.category,
                after.description,
                after.severity,
                after.assigned_moderator_id,
                after.created_at,
            ),
            snapshot,
        )

    def test_committed_decision_is_visible_to_a_new_session(self):
        self.decide(decision="ban")
        self.session.commit()

        fresh = self.open_session()
        self.assertEqual(fresh.get(Report, 5001).status, "resolved")

    def test_rollback_restores_the_original_status(self):
        self.decide(decision="ban")
        self.session.rollback()

        fresh = self.open_session()
        self.assertEqual(fresh.get(Report, 5001).status, "under_review")


class ReportValidationTests(DecisionTestCase):
    def test_unknown_report_id_raises(self):
        with self.assertRaises(ReportNotFoundError):
            self.decide(report_id=9999)

    def test_pending_report_is_rejected(self):
        self.set_stored_status("pending")
        with self.assertRaises(DecisionError):
            self.decide()
        self.assertEqual(self.stored_report().status, "pending")

    def test_resolved_report_is_rejected(self):
        self.set_stored_status("resolved")
        with self.assertRaises(DecisionError):
            self.decide()

    def test_dismissed_report_is_rejected(self):
        self.set_stored_status("dismissed")
        with self.assertRaises(DecisionError):
            self.decide()

    def test_report_assigned_to_another_moderator_is_rejected(self):
        self.session.get(Report, 5001).assigned_moderator_id = 2002
        self.session.flush()
        with self.assertRaises(DecisionError):
            self.decide()
        self.assertEqual(self.stored_report().status, "under_review")

    def test_unassigned_report_is_rejected(self):
        self.session.get(Report, 5001).assigned_moderator_id = None
        self.session.flush()
        with self.assertRaises(DecisionError):
            self.decide()


class ModeratorValidationTests(DecisionTestCase):
    def test_unknown_moderator_id_raises(self):
        with self.assertRaises(ModeratorNotFoundError):
            self.decide(moderator_id=9999)

    def test_inactive_moderator_is_rejected(self):
        with self.assertRaises(DecisionError):
            self.decide(moderator_id=2004)
        self.assertEqual(self.stored_report().status, "under_review")


class DecisionInputTests(DecisionTestCase):
    def test_unsupported_decision_is_rejected(self):
        with self.assertRaises(DecisionError):
            self.decide(decision="delete")
        self.assertEqual(self.stored_report().status, "under_review")

    def test_empty_reason_is_rejected(self):
        with self.assertRaises(DecisionError):
            self.decide(reason="")

    def test_whitespace_only_reason_is_rejected(self):
        with self.assertRaises(DecisionError):
            self.decide(reason="   ")


class WorkflowTests(DecisionTestCase):
    def test_assign_then_decide_moves_report_through_workflow(self):
        self.session.add(report(5002, reporter_id=1001, reported_user_id=1002))
        self.session.flush()

        assign_report(self.session, 5002, 2001)
        result = self.decide(report_id=5002, decision="ban")
        self.assertEqual(result.status, "resolved")

    def test_second_decision_on_closed_report_is_rejected(self):
        self.decide(decision="warning")
        with self.assertRaises(DecisionError):
            self.decide(decision="ban")


class SeedFileIntegrityTests(RepositoryTestCase):
    def test_seed_files_unchanged_after_successful_decision(self):
        before = seed_digests()
        import_seed_data(self.session)
        assign_report(self.session, 5001, 2001)
        result = make_decision(
            self.session, 5001, 2001, "ban", "Confirmed coordinated abuse."
        )
        self.assertEqual(result.status, "resolved")
        self.assertEqual(seed_digests(), before)

    def test_seed_files_unchanged_after_rejected_decision(self):
        # Seed report 5003 is under_review but unassigned, so it is rejected.
        before = seed_digests()
        import_seed_data(self.session)
        with self.assertRaises(DecisionError):
            make_decision(
                self.session, 5003, 2001, "ban", "Must never be recorded."
            )
        self.assertEqual(seed_digests(), before)
