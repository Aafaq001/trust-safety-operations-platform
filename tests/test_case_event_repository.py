"""Tests for the case event repository."""

from datetime import timedelta
import unittest
from unittest.mock import patch

from sqlalchemy import func, select

from repository_support import (
    CREATED_AT,
    RepositoryTestCase,
    add_base_records,
    case_event,
    investigation_case,
    moderator,
)

import trust_safety.repositories.case_event_repository as event_repo
from trust_safety.db.models import CaseEvent
from trust_safety.repositories.case_event_repository import (
    create_case_event,
    get_events_for_case,
)

LATER = CREATED_AT + timedelta(hours=2)
DETAILS = {"previous_status": "open", "new_status": "investigating"}


def event_count(session):
    return session.scalar(select(func.count()).select_from(CaseEvent))


class CaseEventRepositoryTests(RepositoryTestCase):
    def setUp(self):
        super().setUp()
        add_base_records(self.session)
        self.session.add(moderator(2002, "mod_kevin"))
        self.session.flush()
        self.session.add_all(
            [
                investigation_case(case_id=6001, title="Case one"),
                investigation_case(case_id=6002, title="Case two"),
            ]
        )
        self.session.commit()

    def test_create_case_event_flushes_and_returns_orm_object(self):
        created = create_case_event(
            self.session,
            case_event(case_id=6001, details=DETAILS),
        )
        self.assertIsInstance(created, CaseEvent)
        self.assertEqual(created.id, 1)
        self.assertEqual(created.case_id, 6001)
        self.assertEqual(created.moderator_id, 2001)
        self.assertEqual(created.event_type, "status_changed")
        self.assertEqual(created.details, DETAILS)
        self.assertEqual(created.created_at, CREATED_AT)

    def test_database_assigns_sequential_ids(self):
        first = create_case_event(
            self.session, case_event(case_id=6001, details=DETAILS)
        )
        second = create_case_event(
            self.session, case_event(case_id=6001, details=DETAILS)
        )
        self.assertEqual((first.id, second.id), (1, 2))

    def test_json_object_details_round_trip(self):
        details = {
            "previous_priority": "normal",
            "new_priority": "high",
            "metadata": {"source": "test", "values": [1, 2, 3]},
        }
        created = create_case_event(
            self.session,
            case_event(
                case_id=6001,
                event_type="priority_changed",
                details=details,
            ),
        )
        self.session.commit()

        fresh = self.open_session()
        stored = fresh.get(CaseEvent, created.id)
        self.assertIsInstance(stored.details, dict)
        self.assertEqual(stored.details, details)

    def test_get_events_for_case_filters_by_case(self):
        first = create_case_event(
            self.session, case_event(case_id=6001, details=DETAILS)
        )
        create_case_event(
            self.session, case_event(case_id=6002, details=DETAILS)
        )
        second = create_case_event(
            self.session, case_event(case_id=6001, details=DETAILS)
        )
        self.assertEqual(
            [event.id for event in get_events_for_case(self.session, 6001)],
            [first.id, second.id],
        )
        self.assertEqual(
            [event.id for event in get_events_for_case(self.session, 6002)],
            [2],
        )

    def test_get_events_for_case_returns_empty_list_when_none(self):
        self.assertEqual(get_events_for_case(self.session, 6001), [])

    def test_get_events_for_case_orders_by_created_at_then_id(self):
        later = create_case_event(
            self.session,
            case_event(
                case_id=6001,
                event_type="priority_changed",
                details={"previous_priority": "normal", "new_priority": "high"},
                created_at=LATER,
            ),
        )
        earlier_low_id = create_case_event(
            self.session,
            case_event(case_id=6001, details=DETAILS),
        )
        earlier_high_id = create_case_event(
            self.session,
            case_event(case_id=6001, details=DETAILS),
        )
        self.assertEqual(
            [event.id for event in get_events_for_case(self.session, 6001)],
            [earlier_low_id.id, earlier_high_id.id, later.id],
        )

    def test_invalid_foreign_keys_are_rejected(self):
        self.assert_flush_rejected(
            case_event(case_id=9999, details=DETAILS)
        )
        self.assert_flush_rejected(
            case_event(case_id=6001, moderator_id=9999, details=DETAILS)
        )

    def test_invalid_event_type_is_rejected_by_database(self):
        self.assert_flush_rejected(
            case_event(case_id=6001, event_type="assignment_changed")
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
            created = create_case_event(
                self.session, case_event(case_id=6001, details=DETAILS)
            )
            self.assertEqual(
                [
                    event.id
                    for event in get_events_for_case(self.session, 6001)
                ],
                [created.id],
            )
            self.assertTrue(self.session.in_transaction())

    def test_rollback_removes_new_event(self):
        create_case_event(
            self.session, case_event(case_id=6001, details=DETAILS)
        )
        self.session.rollback()

        fresh = self.open_session()
        self.assertEqual(event_count(fresh), 0)

    def test_committed_event_is_visible_to_a_new_session(self):
        created = create_case_event(
            self.session, case_event(case_id=6001, details=DETAILS)
        )
        self.session.commit()

        fresh = self.open_session()
        stored = fresh.get(CaseEvent, created.id)
        self.assertEqual(stored.case_id, 6001)
        self.assertEqual(stored.moderator_id, 2001)
        self.assertEqual(stored.event_type, "status_changed")
        self.assertEqual(stored.details, DETAILS)
        self.assertEqual(stored.created_at, CREATED_AT)

    def test_repository_exposes_no_update_or_delete_functions(self):
        public_names = [
            name for name in dir(event_repo) if not name.startswith("_")
        ]
        forbidden = [
            name
            for name in public_names
            if name.startswith(("update_", "delete_", "edit_", "remove_"))
        ]
        self.assertEqual(forbidden, [])


if __name__ == "__main__":
    unittest.main()
