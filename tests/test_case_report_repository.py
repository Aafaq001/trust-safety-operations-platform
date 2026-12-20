"""Tests for the case-report association repository."""

from datetime import timedelta
import unittest
from unittest.mock import patch

from sqlalchemy import func, select

from repository_support import (
    CREATED_AT,
    RepositoryTestCase,
    add_base_records,
    case_report,
    investigation_case,
    moderator,
    report,
)

import trust_safety.repositories.case_report_repository as association_repo
from trust_safety.db.models import CaseReport
from trust_safety.repositories.case_report_repository import (
    create_case_report,
    get_case_report_by_report_id,
    get_reports_for_case,
)

LATER = CREATED_AT + timedelta(hours=1)


def association_count(session):
    return session.scalar(select(func.count()).select_from(CaseReport))


class CaseReportRepositoryTests(RepositoryTestCase):
    def setUp(self):
        super().setUp()
        add_base_records(self.session)
        self.session.add(moderator(2002, "mod_kevin"))
        self.session.flush()
        self.session.add_all([report(5001), report(5002), report(5003)])
        self.session.flush()
        self.session.add_all(
            [
                investigation_case(case_id=6001, title="Case one"),
                investigation_case(case_id=6002, title="Case two"),
            ]
        )
        self.session.commit()

    def test_create_case_report_flushes_and_returns_orm_object(self):
        created = create_case_report(self.session, case_report())
        self.assertIsInstance(created, CaseReport)
        self.assertEqual(created.id, 1)
        self.assertEqual(created.case_id, 6001)
        self.assertEqual(created.report_id, 5001)
        self.assertEqual(created.added_by_moderator_id, 2001)
        self.assertEqual(created.added_at, CREATED_AT)
        self.assertIs(
            get_case_report_by_report_id(self.session, 5001), created
        )

    def test_database_assigns_sequential_ids(self):
        first = create_case_report(
            self.session, case_report(report_id=5001)
        )
        second = create_case_report(
            self.session, case_report(report_id=5002)
        )
        self.assertEqual((first.id, second.id), (1, 2))

    def test_get_case_report_by_report_id_returns_none_when_absent(self):
        self.assertIsNone(
            get_case_report_by_report_id(self.session, 9999)
        )

    def test_get_reports_for_case_filters_by_case(self):
        first = create_case_report(
            self.session, case_report(case_id=6001, report_id=5001)
        )
        create_case_report(
            self.session, case_report(case_id=6002, report_id=5002)
        )
        second = create_case_report(
            self.session, case_report(case_id=6001, report_id=5003)
        )
        self.assertEqual(
            [
                stored.id
                for stored in get_reports_for_case(self.session, 6001)
            ],
            [first.id, second.id],
        )
        self.assertEqual(
            [
                stored.id
                for stored in get_reports_for_case(self.session, 6002)
            ],
            [2],
        )
        self.assertEqual(get_reports_for_case(self.session, 9999), [])

    def test_get_reports_for_case_orders_by_added_at_then_id(self):
        later = create_case_report(
            self.session,
            case_report(case_id=6001, report_id=5001, added_at=LATER),
        )
        earlier_low_id = create_case_report(
            self.session,
            case_report(case_id=6001, report_id=5002, added_at=CREATED_AT),
        )
        earlier_high_id = create_case_report(
            self.session,
            case_report(case_id=6001, report_id=5003, added_at=CREATED_AT),
        )
        self.assertEqual(
            [
                stored.id
                for stored in get_reports_for_case(self.session, 6001)
            ],
            [earlier_low_id.id, earlier_high_id.id, later.id],
        )

    def test_duplicate_report_is_rejected_in_same_or_other_case(self):
        create_case_report(self.session, case_report(report_id=5001))
        self.session.commit()
        with self.subTest(scope="same case"):
            self.assert_flush_rejected(case_report(report_id=5001))
        with self.subTest(scope="another case"):
            self.assert_flush_rejected(
                case_report(case_id=6002, report_id=5001)
            )
        fresh = self.open_session()
        self.assertEqual(association_count(fresh), 1)
        self.assertEqual(
            get_case_report_by_report_id(fresh, 5001).case_id, 6001
        )

    def test_invalid_foreign_keys_are_rejected(self):
        self.assert_flush_rejected(case_report(case_id=9999))
        self.assert_flush_rejected(case_report(report_id=9999))
        self.assert_flush_rejected(case_report(added_by_moderator_id=9999))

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
            created = create_case_report(self.session, case_report())
            self.assertIs(
                get_case_report_by_report_id(self.session, 5001), created
            )
            self.assertEqual(
                [
                    stored.id
                    for stored in get_reports_for_case(self.session, 6001)
                ],
                [created.id],
            )
            self.assertTrue(self.session.in_transaction())

    def test_rollback_removes_new_association(self):
        create_case_report(self.session, case_report())
        self.session.rollback()

        fresh = self.open_session()
        self.assertEqual(association_count(fresh), 0)

    def test_committed_association_is_visible_to_a_new_session(self):
        created = create_case_report(self.session, case_report())
        self.session.commit()

        fresh = self.open_session()
        stored = fresh.get(CaseReport, created.id)
        self.assertEqual(stored.case_id, 6001)
        self.assertEqual(stored.report_id, 5001)
        self.assertEqual(stored.added_at, CREATED_AT)

    def test_repository_exposes_no_update_or_delete_functions(self):
        public_names = [
            name
            for name in dir(association_repo)
            if not name.startswith("_")
        ]
        forbidden = [
            name
            for name in public_names
            if name.startswith(("update_", "delete_", "edit_", "remove_"))
        ]
        self.assertEqual(forbidden, [])


if __name__ == "__main__":
    unittest.main()
