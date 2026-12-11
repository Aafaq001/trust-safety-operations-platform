"""Tests for the database-backed report assignment rules."""

from repository_support import (
    RepositoryTestCase,
    moderator,
    report,
    seed_digests,
    user,
)

from trust_safety.db.models import Report
from trust_safety.seed_importer import import_seed_data
from trust_safety.services.assignment_service import (
    AssignmentError,
    ModeratorNotFoundError,
    ReportNotFoundError,
    assign_report,
)


class AssignmentTestCase(RepositoryTestCase):
    """One pending report plus active and inactive moderators."""

    def setUp(self):
        super().setUp()
        self.session.add_all(
            [
                user(1001, "user_alpha"),
                user(1002, "user_beta"),
                moderator(2001, "mod_sarah"),
                moderator(2005, "mod_lena"),
                moderator(2004, "mod_omar", is_active=False),
            ]
        )
        self.session.flush()
        self.session.add(
            report(5001, reporter_id=1002, reported_user_id=1001)
        )
        self.session.commit()

    def assign(self, report_id=5001, moderator_id=2001):
        return assign_report(self.session, report_id, moderator_id)

    def stored_report(self):
        self.session.expire_all()
        return self.session.get(Report, 5001)

    def set_stored_status(self, status):
        self.session.get(Report, 5001).status = status
        self.session.flush()


class SuccessfulAssignmentTests(AssignmentTestCase):
    def test_pending_report_can_be_assigned_to_active_moderator(self):
        result = self.assign()
        self.assertEqual(result.assigned_moderator_id, 2001)
        self.assertEqual(result.status, "under_review")

    def test_returns_the_updated_orm_report(self):
        result = self.assign()
        self.assertIsInstance(result, Report)
        self.assertIs(result, self.session.get(Report, 5001))

    def test_repeated_assignment_in_same_session_is_rejected(self):
        self.assign(5001, 2001)
        with self.assertRaises(AssignmentError):
            self.assign(5001, 2005)
        self.assertEqual(self.stored_report().assigned_moderator_id, 2001)

    def test_committed_assignment_is_visible_to_a_new_session(self):
        self.assign()
        self.session.commit()

        fresh = self.open_session()
        stored = fresh.get(Report, 5001)
        self.assertEqual(stored.assigned_moderator_id, 2001)
        self.assertEqual(stored.status, "under_review")

    def test_rollback_restores_the_original_report_state(self):
        self.assign()
        self.session.rollback()

        fresh = self.open_session()
        stored = fresh.get(Report, 5001)
        self.assertIsNone(stored.assigned_moderator_id)
        self.assertEqual(stored.status, "pending")


class InvalidReportTests(AssignmentTestCase):
    def test_unknown_report_id_raises(self):
        with self.assertRaises(ReportNotFoundError):
            self.assign(report_id=9999)

    def test_resolved_report_raises(self):
        self.set_stored_status("resolved")
        with self.assertRaises(AssignmentError):
            self.assign()
        self.assertEqual(self.stored_report().status, "resolved")

    def test_dismissed_report_raises(self):
        self.set_stored_status("dismissed")
        with self.assertRaises(AssignmentError):
            self.assign()
        self.assertEqual(self.stored_report().status, "dismissed")

    def test_under_review_report_raises(self):
        self.set_stored_status("under_review")
        with self.assertRaises(AssignmentError):
            self.assign()
        self.assertIsNone(self.stored_report().assigned_moderator_id)

    def test_already_assigned_report_raises(self):
        self.set_stored_status("under_review")
        stored = self.session.get(Report, 5001)
        stored.assigned_moderator_id = 2005
        self.session.flush()

        with self.assertRaises(AssignmentError):
            self.assign()
        self.assertEqual(self.stored_report().assigned_moderator_id, 2005)

    def test_unexpected_status_raises(self):
        self.session.get(Report, 5001).status = "archived"
        self.session.autoflush = False
        with self.assertRaises(AssignmentError):
            self.assign()


class InvalidModeratorTests(AssignmentTestCase):
    def test_unknown_moderator_id_raises(self):
        with self.assertRaises(ModeratorNotFoundError):
            self.assign(moderator_id=9999)

    def test_inactive_moderator_raises(self):
        with self.assertRaises(AssignmentError):
            self.assign(moderator_id=2004)
        stored = self.stored_report()
        self.assertIsNone(stored.assigned_moderator_id)
        self.assertEqual(stored.status, "pending")


class SeedFileIntegrityTests(RepositoryTestCase):
    def test_seed_files_unchanged_after_successful_assignment(self):
        before = seed_digests()
        import_seed_data(self.session)
        updated = assign_report(self.session, 5001, 2001)
        self.assertEqual(updated.assigned_moderator_id, 2001)
        self.assertEqual(seed_digests(), before)

    def test_seed_files_unchanged_after_rejected_assignment(self):
        before = seed_digests()
        import_seed_data(self.session)
        with self.assertRaises(AssignmentError):
            assign_report(self.session, 5001, 2004)  # mod_omar is inactive
        self.assertEqual(seed_digests(), before)
