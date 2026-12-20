"""Tests for the report evidence repository."""

from datetime import datetime, timezone
from unittest.mock import patch

from sqlalchemy import func, select

from repository_support import (
    RepositoryTestCase,
    add_base_records,
    report,
    report_evidence,
)

import trust_safety.repositories.report_evidence_repository as evidence_repository
from trust_safety.db.models import ReportEvidence
from trust_safety.repositories.report_evidence_repository import (
    create_report_evidence,
    get_evidence_by_id,
    get_evidence_for_report,
    list_evidence,
)


def evidence_count(session):
    return session.scalar(
        select(func.count()).select_from(ReportEvidence)
    )


class ReportEvidenceRepositoryTests(RepositoryTestCase):
    def setUp(self):
        super().setUp()
        add_base_records(self.session)
        self.session.add_all([report(5001), report(5002)])
        self.session.flush()

    def test_create_evidence_flushes_and_returns_orm_object(self):
        created = create_report_evidence(
            self.session, report_evidence()
        )
        self.assertEqual(created.id, 1)
        self.assertEqual(created.report_id, 5001)
        self.assertEqual(
            get_evidence_by_id(self.session, 1).reference, created.reference
        )

    def test_database_assigns_sequential_ids(self):
        first = create_report_evidence(self.session, report_evidence())
        second = create_report_evidence(self.session, report_evidence())
        self.assertEqual((first.id, second.id), (1, 2))

    def test_get_evidence_by_id_returns_none_when_absent(self):
        self.assertIsNone(get_evidence_by_id(self.session, 9999))

    def test_get_evidence_for_report_filters_by_report(self):
        create_report_evidence(
            self.session, report_evidence(report_id=5001, reference="ref-a")
        )
        create_report_evidence(
            self.session, report_evidence(report_id=5002, reference="ref-b")
        )
        create_report_evidence(
            self.session, report_evidence(report_id=5001, reference="ref-c")
        )
        self.assertEqual(
            [
                stored.id
                for stored in get_evidence_for_report(self.session, 5001)
            ],
            [1, 3],
        )

    def test_get_evidence_for_report_returns_empty_list_when_none(self):
        self.assertEqual(get_evidence_for_report(self.session, 5001), [])

    def test_get_evidence_for_report_orders_oldest_first(self):
        later = datetime(2026, 9, 1, 9, 0, tzinfo=timezone.utc)
        create_report_evidence(
            self.session, report_evidence(created_at=later)
        )
        create_report_evidence(self.session, report_evidence())
        self.assertEqual(
            [
                stored.id
                for stored in get_evidence_for_report(self.session, 5001)
            ],
            [2, 1],
        )

    def test_equal_timestamps_are_ordered_by_id(self):
        create_report_evidence(self.session, report_evidence())
        create_report_evidence(self.session, report_evidence())
        create_report_evidence(self.session, report_evidence())
        self.assertEqual(
            [
                stored.id
                for stored in get_evidence_for_report(self.session, 5001)
            ],
            [1, 2, 3],
        )

    def test_list_evidence_orders_oldest_first_across_reports(self):
        later = datetime(2026, 9, 1, 9, 0, tzinfo=timezone.utc)
        create_report_evidence(
            self.session,
            report_evidence(report_id=5001, created_at=later),
        )
        create_report_evidence(
            self.session, report_evidence(report_id=5002)
        )
        self.assertEqual(
            [stored.id for stored in list_evidence(self.session)], [2, 1]
        )

    def test_invalid_report_reference_is_rejected_by_database(self):
        self.assert_flush_rejected(report_evidence(report_id=9999))

    def test_invalid_moderator_reference_is_rejected_by_database(self):
        self.assert_flush_rejected(
            report_evidence(submitted_by_moderator_id=9999)
        )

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
            created = create_report_evidence(
                self.session, report_evidence()
            )
            self.assertIs(
                get_evidence_by_id(self.session, created.id), created
            )
            self.assertEqual(
                [
                    stored.id
                    for stored in get_evidence_for_report(self.session, 5001)
                ],
                [created.id],
            )
            self.assertEqual(
                [stored.id for stored in list_evidence(self.session)],
                [created.id],
            )
            self.assertTrue(self.session.in_transaction())

    def test_flush_does_not_commit_and_rollback_removes_the_new_evidence(self):
        create_report_evidence(self.session, report_evidence())
        self.assertTrue(self.session.in_transaction())

        self.session.rollback()

        fresh = self.open_session()
        self.assertEqual(evidence_count(fresh), 0)

    def test_committed_evidence_is_visible_to_a_new_session(self):
        created = create_report_evidence(
            self.session,
            report_evidence(reference="https://example.invalid/evidence/9"),
        )
        self.session.commit()

        fresh = self.open_session()
        stored = get_evidence_by_id(fresh, created.id)
        self.assertEqual(
            stored.reference, "https://example.invalid/evidence/9"
        )

    def test_existing_evidence_remains_unchanged_after_new_evidence(self):
        first = create_report_evidence(self.session, report_evidence())
        snapshot = (
            first.id,
            first.report_id,
            first.submitted_by_moderator_id,
            first.evidence_type,
            first.reference,
            first.description,
            first.created_at,
        )

        create_report_evidence(
            self.session, report_evidence(reference="https://example.invalid/2")
        )

        self.session.expire_all()
        stored = self.session.get(ReportEvidence, first.id)
        self.assertEqual(evidence_count(self.session), 2)
        self.assertEqual(
            (
                stored.id,
                stored.report_id,
                stored.submitted_by_moderator_id,
                stored.evidence_type,
                stored.reference,
                stored.description,
                stored.created_at,
            ),
            snapshot,
        )

    def test_repository_exposes_no_update_or_delete_functions(self):
        public_names = [
            name
            for name in dir(evidence_repository)
            if not name.startswith("_")
        ]
        forbidden = [
            name
            for name in public_names
            if name.startswith(("update_", "delete_"))
        ]
        self.assertEqual(forbidden, [])
