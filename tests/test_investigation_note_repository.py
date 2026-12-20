"""Tests for the investigation note repository."""

from datetime import datetime, timezone
from unittest.mock import patch

from sqlalchemy import func, select

from repository_support import (
    RepositoryTestCase,
    add_base_records,
    investigation_note,
    report,
)

import trust_safety.repositories.investigation_note_repository as note_repository
from trust_safety.db.models import InvestigationNote
from trust_safety.repositories.investigation_note_repository import (
    create_investigation_note,
    get_note_by_id,
    get_notes_for_report,
    list_notes,
)


def note_count(session):
    return session.scalar(
        select(func.count()).select_from(InvestigationNote)
    )


class InvestigationNoteRepositoryTests(RepositoryTestCase):
    def setUp(self):
        super().setUp()
        add_base_records(self.session)
        self.session.add_all([report(5001), report(5002)])
        self.session.flush()

    def test_create_note_flushes_and_returns_orm_object(self):
        created = create_investigation_note(
            self.session, investigation_note()
        )
        self.assertEqual(created.id, 1)
        self.assertEqual(created.report_id, 5001)
        self.assertEqual(get_note_by_id(self.session, 1).content, created.content)

    def test_database_assigns_sequential_ids(self):
        first = create_investigation_note(self.session, investigation_note())
        second = create_investigation_note(self.session, investigation_note())
        self.assertEqual((first.id, second.id), (1, 2))

    def test_get_note_by_id_returns_none_when_absent(self):
        self.assertIsNone(get_note_by_id(self.session, 9999))

    def test_get_notes_for_report_filters_by_report(self):
        create_investigation_note(self.session, investigation_note(report_id=5001))
        create_investigation_note(self.session, investigation_note(report_id=5002))
        create_investigation_note(self.session, investigation_note(report_id=5001))
        self.assertEqual(
            [
                stored.id
                for stored in get_notes_for_report(self.session, 5001)
            ],
            [1, 3],
        )

    def test_get_notes_for_report_returns_empty_list_when_none(self):
        self.assertEqual(get_notes_for_report(self.session, 5001), [])

    def test_get_notes_for_report_orders_oldest_first(self):
        later = datetime(2026, 9, 1, 9, 0, tzinfo=timezone.utc)
        create_investigation_note(
            self.session, investigation_note(created_at=later)
        )
        create_investigation_note(self.session, investigation_note())
        self.assertEqual(
            [
                stored.id
                for stored in get_notes_for_report(self.session, 5001)
            ],
            [2, 1],
        )

    def test_equal_timestamps_are_ordered_by_id(self):
        create_investigation_note(self.session, investigation_note())
        create_investigation_note(self.session, investigation_note())
        create_investigation_note(self.session, investigation_note())
        self.assertEqual(
            [
                stored.id
                for stored in get_notes_for_report(self.session, 5001)
            ],
            [1, 2, 3],
        )

    def test_list_notes_orders_oldest_first_across_reports(self):
        later = datetime(2026, 9, 1, 9, 0, tzinfo=timezone.utc)
        create_investigation_note(
            self.session,
            investigation_note(report_id=5001, created_at=later),
        )
        create_investigation_note(
            self.session, investigation_note(report_id=5002)
        )
        self.assertEqual(
            [stored.id for stored in list_notes(self.session)], [2, 1]
        )

    def test_invalid_report_reference_is_rejected_by_database(self):
        self.assert_flush_rejected(investigation_note(report_id=9999))

    def test_invalid_moderator_reference_is_rejected_by_database(self):
        self.assert_flush_rejected(investigation_note(moderator_id=9999))

    def test_repository_functions_do_not_commit_or_close_caller_session(self):
        with patch.object(
            self.session,
            "commit",
            side_effect=AssertionError("repository must not commit"),
        ), patch.object(
            self.session,
            "close",
            side_effect=AssertionError("repository must not close"),
        ):
            created = create_investigation_note(
                self.session, investigation_note()
            )
            self.assertIs(get_note_by_id(self.session, created.id), created)
            self.assertEqual(
                [stored.id for stored in get_notes_for_report(self.session, 5001)],
                [created.id],
            )
            self.assertEqual(
                [stored.id for stored in list_notes(self.session)],
                [created.id],
            )
            self.assertTrue(self.session.in_transaction())

    def test_flush_does_not_commit_and_rollback_removes_the_new_note(self):
        create_investigation_note(self.session, investigation_note())
        self.assertTrue(self.session.in_transaction())

        self.session.rollback()

        fresh = self.open_session()
        self.assertEqual(note_count(fresh), 0)

    def test_committed_note_is_visible_to_a_new_session(self):
        created = create_investigation_note(
            self.session, investigation_note(content="Persisted note.")
        )
        self.session.commit()

        fresh = self.open_session()
        stored = get_note_by_id(fresh, created.id)
        self.assertEqual(stored.content, "Persisted note.")

    def test_existing_note_remains_unchanged_after_new_note(self):
        first = create_investigation_note(self.session, investigation_note())
        snapshot = (
            first.id,
            first.report_id,
            first.moderator_id,
            first.content,
            first.created_at,
        )

        create_investigation_note(
            self.session, investigation_note(content="A second note.")
        )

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

    def test_repository_exposes_no_update_or_delete_functions(self):
        public_names = [
            name
            for name in dir(note_repository)
            if not name.startswith("_")
        ]
        forbidden = [
            name
            for name in public_names
            if name.startswith(("update_", "delete_"))
        ]
        self.assertEqual(forbidden, [])
