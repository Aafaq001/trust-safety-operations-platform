"""Tests for the database-backed investigation note service."""

from unittest.mock import patch

from sqlalchemy import func, select

from repository_support import (
    RepositoryTestCase,
    moderator,
    report,
    user,
)

import trust_safety.services.investigation_note_service as note_service
from trust_safety.db.models import InvestigationNote
from trust_safety.services.investigation_note_service import (
    InvalidInvestigationNoteError,
    NoteModeratorNotFoundError,
    NoteReportNotFoundError,
    create_investigation_note,
    get_notes_for_report,
)

VALID_CONTENT = "Observed coordinated promotional replies across reports."


def note_count(session):
    return session.scalar(
        select(func.count()).select_from(InvestigationNote)
    )


class InvestigationNoteTestCase(RepositoryTestCase):
    """Two users, two active moderators, one inactive moderator, two reports."""

    def setUp(self):
        super().setUp()
        self.session.add_all(
            [
                user(1001, "user_alpha"),
                user(1002, "user_beta"),
                moderator(2001, "mod_sarah"),
                moderator(2002, "mod_daniel"),
                moderator(2004, "mod_omar", is_active=False),
            ]
        )
        self.session.flush()
        self.session.add_all([report(5001), report(5002)])
        self.session.commit()

    def create(self, **overrides):
        values = {
            "report_id": 5001,
            "moderator_id": 2001,
            "content": VALID_CONTENT,
        }
        values.update(overrides)
        return create_investigation_note(self.session, **values)

    def assert_rejected(self, exception, **overrides):
        count_before = note_count(self.session)
        with self.assertRaises(exception):
            self.create(**overrides)
        self.assertEqual(note_count(self.session), count_before)
        self.assertEqual(list(self.session.new), [])
        self.assertEqual(list(self.session.dirty), [])


class SuccessfulNoteCreationTests(InvestigationNoteTestCase):
    def test_creates_valid_note_with_expected_fields(self):
        result = self.create()
        self.assertIsInstance(result, InvestigationNote)
        self.assertIsNotNone(result.id)
        self.assertEqual(result.report_id, 5001)
        self.assertEqual(result.moderator_id, 2001)
        self.assertEqual(result.content, VALID_CONTENT)

    def test_timestamp_is_timezone_aware_utc(self):
        result = self.create()
        self.assertIsNotNone(result.created_at.tzinfo)
        self.assertEqual(result.created_at.utcoffset().total_seconds(), 0)

    def test_database_assigns_sequential_ids(self):
        first = self.create()
        second = self.create(content="A second note.")
        self.assertEqual((first.id, second.id), (1, 2))

    def test_multiple_notes_can_be_added_to_one_report(self):
        created = [
            self.create(content=f"Note {index}") for index in range(3)
        ]
        stored = get_notes_for_report(self.session, 5001)
        self.assertEqual([note.id for note in stored], [n.id for n in created])
        self.assertEqual([note.content for note in stored], [
            "Note 0",
            "Note 1",
            "Note 2",
        ])

    def test_content_is_stored_verbatim(self):
        content = "  <b>Literal</b> internal note.\n"
        result = self.create(content=content)
        self.assertEqual(result.content, content)

    def test_notes_are_scoped_to_the_requested_report(self):
        created = self.create(report_id=5002)
        self.assertEqual(
            [note.id for note in get_notes_for_report(self.session, 5002)],
            [created.id],
        )
        self.assertEqual(get_notes_for_report(self.session, 5001), [])

    def test_existing_report_without_notes_returns_empty_list(self):
        self.assertEqual(get_notes_for_report(self.session, 5001), [])

    def test_missing_report_raises_for_list_notes(self):
        with self.assertRaises(NoteReportNotFoundError):
            get_notes_for_report(self.session, 9999)


class NoteValidationTests(InvestigationNoteTestCase):
    def test_missing_report_raises(self):
        self.assert_rejected(NoteReportNotFoundError, report_id=9999)

    def test_missing_moderator_raises(self):
        self.assert_rejected(NoteModeratorNotFoundError, moderator_id=9999)

    def test_inactive_moderator_raises(self):
        self.assert_rejected(
            InvalidInvestigationNoteError, moderator_id=2004
        )

    def test_empty_content_raises(self):
        self.assert_rejected(InvalidInvestigationNoteError, content="")

    def test_whitespace_only_content_raises(self):
        self.assert_rejected(
            InvalidInvestigationNoteError, content=" \t\n "
        )

    def test_boolean_report_id_raises(self):
        self.assert_rejected(InvalidInvestigationNoteError, report_id=True)

    def test_boolean_moderator_id_raises(self):
        self.assert_rejected(
            InvalidInvestigationNoteError, moderator_id=False
        )

    def test_non_integer_report_id_raises(self):
        self.assert_rejected(
            InvalidInvestigationNoteError, report_id="5001"
        )

    def test_non_integer_moderator_id_raises(self):
        self.assert_rejected(
            InvalidInvestigationNoteError, moderator_id="2001"
        )

    def test_non_string_content_raises(self):
        self.assert_rejected(InvalidInvestigationNoteError, content=None)

    def test_validation_failures_leave_no_stored_or_pending_note(self):
        failures = (
            (
                NoteReportNotFoundError,
                {"report_id": 9999},
                "unknown report",
            ),
            (
                NoteModeratorNotFoundError,
                {"moderator_id": 9999},
                "unknown moderator",
            ),
            (
                InvalidInvestigationNoteError,
                {"moderator_id": 2004},
                "inactive moderator",
            ),
            (
                InvalidInvestigationNoteError,
                {"content": "   "},
                "blank content",
            ),
        )
        for exception, overrides, label in failures:
            with self.subTest(case=label):
                count_before = note_count(self.session)
                with self.assertRaises(exception):
                    self.create(**overrides)
                self.assertEqual(list(self.session.new), [])
                self.session.flush()
                self.assertEqual(note_count(self.session), count_before)
        self.session.commit()
        fresh = self.open_session()
        self.assertEqual(note_count(fresh), 0)


class NoteTransactionOwnershipTests(InvestigationNoteTestCase):
    def test_rollback_removes_the_newly_created_note(self):
        self.create()
        self.session.rollback()

        fresh = self.open_session()
        self.assertEqual(note_count(fresh), 0)

    def test_committed_note_is_visible_to_a_new_session(self):
        result = self.create()
        self.session.commit()

        fresh = self.open_session()
        stored = fresh.get(InvestigationNote, result.id)
        self.assertEqual(stored.content, VALID_CONTENT)
        self.assertEqual(
            [note.id for note in get_notes_for_report(fresh, 5001)],
            [result.id],
        )

    def test_service_functions_do_not_commit_or_close_caller_session(self):
        with patch.object(
            self.session,
            "commit",
            side_effect=AssertionError("service must not commit"),
        ), patch.object(
            self.session,
            "close",
            side_effect=AssertionError("service must not close"),
        ):
            created = self.create()
            self.assertEqual(
                [note.id for note in get_notes_for_report(self.session, 5001)],
                [created.id],
            )
            self.assertTrue(self.session.in_transaction())


class NoteAppendOnlyTests(InvestigationNoteTestCase):
    def test_existing_notes_remain_unchanged_after_new_note(self):
        first = self.create()
        snapshot = (
            first.id,
            first.report_id,
            first.moderator_id,
            first.content,
            first.created_at,
        )

        self.create(content="Another note.")

        self.session.expire_all()
        stored = self.session.get(InvestigationNote, first.id)
        self.assertEqual(note_count(self.session), 2)
        self.assertEqual(
            (
                stored.id,
                stored.report_id,
                stored.moderator_id,
                stored.content,
                stored.created_at,
            ),
            snapshot,
        )

    def test_rejected_operation_does_not_touch_existing_records(self):
        existing = self.create()
        self.assert_rejected(
            InvalidInvestigationNoteError, content="   "
        )
        self.assertEqual(note_count(self.session), 1)
        self.assertEqual(
            self.session.get(InvestigationNote, existing.id).content,
            VALID_CONTENT,
        )

    def test_service_exposes_no_update_or_delete_functions(self):
        public_names = [
            name
            for name in dir(note_service)
            if not name.startswith("_")
        ]
        forbidden = [
            name
            for name in public_names
            if name.startswith(("update_", "delete_", "edit_", "remove_"))
        ]
        self.assertEqual(forbidden, [])
