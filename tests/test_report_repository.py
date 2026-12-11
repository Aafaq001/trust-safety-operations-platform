"""Tests for the report repository."""

from repository_support import (
    RepositoryTestCase,
    add_base_records,
    report,
    user,
)

from trust_safety.repositories.report_repository import (
    create_report,
    get_report_by_id,
    get_reports_by_status,
    get_reports_for_user,
    list_reports,
)


class ReportRepositoryTests(RepositoryTestCase):
    def setUp(self):
        super().setUp()
        add_base_records(self.session)

    def test_create_report_flushes_and_returns_orm_object(self):
        created = create_report(self.session, report())
        self.assertEqual(created.id, 5001)
        self.assertEqual(get_report_by_id(self.session, 5001).reporter_id, 1002)

    def test_get_report_by_id_returns_none_when_absent(self):
        self.assertIsNone(get_report_by_id(self.session, 9999))

    def test_list_reports_returns_all_ordered_by_id(self):
        create_report(self.session, report(5002))
        create_report(self.session, report(5001))
        self.assertEqual(
            [stored.id for stored in list_reports(self.session)],
            [5001, 5002],
        )

    def test_get_reports_for_user_matches_reporter(self):
        create_report(self.session, report(5001, reporter_id=1002))
        self.assertEqual(
            [stored.id for stored in get_reports_for_user(self.session, 1002)],
            [5001],
        )

    def test_get_reports_for_user_matches_reported_user(self):
        create_report(self.session, report(5001, reported_user_id=1001))
        self.assertEqual(
            [stored.id for stored in get_reports_for_user(self.session, 1001)],
            [5001],
        )

    def test_get_reports_for_user_returns_empty_list_when_none(self):
        self.session.add(user(1003, "user_gamma"))
        self.session.flush()
        create_report(self.session, report(5001, reporter_id=1002))
        self.assertEqual(get_reports_for_user(self.session, 1003), [])

    def test_get_reports_by_status_returns_only_matching_reports(self):
        create_report(self.session, report(5001, status="pending"))
        create_report(self.session, report(5002, status="resolved"))
        self.assertEqual(
            [stored.id for stored in get_reports_by_status(self.session, "pending")],
            [5001],
        )

    def test_invalid_user_reference_is_rejected_by_the_database(self):
        self.assert_flush_rejected(report(5001, reporter_id=9999))
