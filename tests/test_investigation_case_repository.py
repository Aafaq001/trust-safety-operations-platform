"""Tests for the investigation case repository."""

from datetime import datetime, timedelta, timezone
import unittest
from unittest.mock import patch

from sqlalchemy import func, select

from repository_support import (
    CREATED_AT,
    RepositoryTestCase,
    add_base_records,
    investigation_case,
    moderator,
)

import trust_safety.repositories.investigation_case_repository as case_repo
from trust_safety.db.models import InvestigationCase
from trust_safety.repositories.investigation_case_repository import (
    create_case,
    get_case_by_id,
    get_cases,
    update_case,
)

LATER = CREATED_AT + timedelta(days=1)


def case_count(session):
    return session.scalar(
        select(func.count()).select_from(InvestigationCase)
    )


class InvestigationCaseRepositoryTests(RepositoryTestCase):
    def setUp(self):
        super().setUp()
        add_base_records(self.session)
        self.session.add(moderator(2002, "mod_kevin"))
        self.session.flush()

    def test_create_case_flushes_and_returns_orm_object(self):
        created = create_case(self.session, investigation_case())
        self.assertIsInstance(created, InvestigationCase)
        self.assertEqual(created.id, 1)
        self.assertEqual(created.title, "Coordinated suspicious account activity")
        self.assertEqual(created.status, "open")
        self.assertEqual(created.priority, "normal")
        self.assertIsNone(created.assigned_moderator_id)
        self.assertEqual(created.created_by_moderator_id, 2001)
        self.assertEqual(created.created_at, CREATED_AT)
        self.assertEqual(created.updated_at, CREATED_AT)
        self.assertIs(get_case_by_id(self.session, 1), created)

    def test_database_assigns_sequential_ids(self):
        first = create_case(self.session, investigation_case())
        second = create_case(self.session, investigation_case())
        self.assertEqual((first.id, second.id), (1, 2))

    def test_get_case_by_id_returns_none_when_absent(self):
        self.assertIsNone(get_case_by_id(self.session, 9999))

    def test_get_cases_returns_empty_list_when_none(self):
        self.assertEqual(get_cases(self.session), [])

    def test_get_cases_orders_newest_first_then_id_descending(self):
        create_case(
            self.session,
            investigation_case(
                case_id=6001, title="same timestamp lower id",
                created_at=CREATED_AT,
            ),
        )
        create_case(
            self.session,
            investigation_case(
                case_id=6002, title="same timestamp higher id",
                created_at=CREATED_AT,
            ),
        )
        create_case(
            self.session,
            investigation_case(
                case_id=6003, title="newest", created_at=LATER
            ),
        )
        older = CREATED_AT - timedelta(days=1)
        create_case(
            self.session,
            investigation_case(
                case_id=6004, title="oldest", created_at=older
            ),
        )
        self.assertEqual(
            [case.id for case in get_cases(self.session)],
            [6003, 6002, 6001, 6004],
        )

    def test_update_case_flushes_changed_fields(self):
        created = create_case(self.session, investigation_case())
        changed_at = LATER
        created.assigned_moderator_id = 2002
        created.status = "investigating"
        created.priority = "high"
        created.updated_at = changed_at

        updated = update_case(self.session, created)

        self.assertIs(updated, created)
        self.session.expire_all()
        stored = get_case_by_id(self.session, created.id)
        self.assertEqual(stored.assigned_moderator_id, 2002)
        self.assertEqual(stored.status, "investigating")
        self.assertEqual(stored.priority, "high")
        self.assertEqual(stored.updated_at, changed_at)
        self.assertEqual(stored.created_at, CREATED_AT)

    def test_invalid_creator_foreign_key_is_rejected(self):
        self.assert_flush_rejected(
            investigation_case(created_by_moderator_id=9999)
        )

    def test_invalid_assigned_moderator_foreign_key_is_rejected(self):
        self.assert_flush_rejected(
            investigation_case(assigned_moderator_id=9999)
        )

    def test_repository_functions_never_commit_rollback_or_close(self):
        with patch.object(
            self.session,
            "commit",
            side_effect=AssertionError("repository must not commit"),
        ), patch.object(
            self.session,
            "rollback",
            side_effect=AssertionError("repository must not rollback"),
        ), patch.object(
            self.session,
            "close",
            side_effect=AssertionError("repository must not close"),
        ):
            created = create_case(self.session, investigation_case())
            self.assertIs(get_case_by_id(self.session, created.id), created)
            self.assertEqual(
                [case.id for case in get_cases(self.session)], [created.id]
            )
            created.priority = "high"
            update_case(self.session, created)
            self.assertTrue(self.session.in_transaction())

    def test_rollback_removes_created_case_and_reverts_update(self):
        created = create_case(self.session, investigation_case())
        self.session.commit()
        created.priority = "critical"
        update_case(self.session, created)
        self.assertTrue(self.session.in_transaction())

        self.session.rollback()

        fresh = self.open_session()
        stored = get_case_by_id(fresh, created.id)
        self.assertEqual(stored.priority, "normal")
        self.assertEqual(stored.updated_at, CREATED_AT)

    def test_rollback_removes_new_case(self):
        create_case(self.session, investigation_case())
        self.session.rollback()

        fresh = self.open_session()
        self.assertEqual(case_count(fresh), 0)

    def test_committed_case_is_visible_to_a_new_session(self):
        created = create_case(
            self.session, investigation_case(title="Persisted case")
        )
        self.session.commit()

        fresh = self.open_session()
        stored = get_case_by_id(fresh, created.id)
        self.assertEqual(stored.title, "Persisted case")
        self.assertEqual(stored.created_at, CREATED_AT)


if __name__ == "__main__":
    unittest.main()
