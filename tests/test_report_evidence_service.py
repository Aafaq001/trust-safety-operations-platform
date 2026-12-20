"""Tests for the database-backed report evidence service."""

from unittest.mock import patch

from sqlalchemy import func, select

from repository_support import (
    RepositoryTestCase,
    moderator,
    report,
    user,
)

import trust_safety.services.report_evidence_service as evidence_service
from trust_safety.db.models import ReportEvidence
from trust_safety.services.report_evidence_service import (
    EvidenceModeratorNotFoundError,
    EvidenceReportNotFoundError,
    InvalidReportEvidenceError,
    create_report_evidence,
    get_evidence_for_report,
)

VALID_REFERENCE = "https://example.invalid/evidence/123"
VALID_DESCRIPTION = "Fictional evidence reference."


def evidence_count(session):
    return session.scalar(
        select(func.count()).select_from(ReportEvidence)
    )


class ReportEvidenceTestCase(RepositoryTestCase):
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
            "evidence_type": "url",
            "reference": VALID_REFERENCE,
            "description": VALID_DESCRIPTION,
        }
        values.update(overrides)
        return create_report_evidence(self.session, **values)

    def assert_rejected(self, exception, **overrides):
        count_before = evidence_count(self.session)
        with self.assertRaises(exception):
            self.create(**overrides)
        self.assertEqual(evidence_count(self.session), count_before)
        self.assertEqual(list(self.session.new), [])
        self.assertEqual(list(self.session.dirty), [])


class SuccessfulEvidenceCreationTests(ReportEvidenceTestCase):
    def test_creates_valid_evidence_with_expected_fields(self):
        result = self.create()
        self.assertIsInstance(result, ReportEvidence)
        self.assertIsNotNone(result.id)
        self.assertEqual(result.report_id, 5001)
        self.assertEqual(result.submitted_by_moderator_id, 2001)
        self.assertEqual(result.evidence_type, "url")
        self.assertEqual(result.reference, VALID_REFERENCE)
        self.assertEqual(result.description, VALID_DESCRIPTION)

    def test_all_supported_evidence_types_are_accepted(self):
        for evidence_type in (
            "url",
            "text_reference",
            "external_reference",
        ):
            with self.subTest(evidence_type=evidence_type):
                result = self.create(
                    evidence_type=evidence_type,
                    reference=f"reference-{evidence_type}",
                )
                self.assertEqual(result.evidence_type, evidence_type)

    def test_timestamp_is_timezone_aware_utc(self):
        result = self.create()
        self.assertIsNotNone(result.created_at.tzinfo)
        self.assertEqual(result.created_at.utcoffset().total_seconds(), 0)

    def test_database_assigns_sequential_ids(self):
        first = self.create()
        second = self.create(reference="https://example.invalid/evidence/2")
        self.assertEqual((first.id, second.id), (1, 2))

    def test_multiple_evidence_records_can_be_added_to_one_report(self):
        created = [
            self.create(reference=f"https://example.invalid/evidence/{i}")
            for i in range(3)
        ]
        stored = get_evidence_for_report(self.session, 5001)
        self.assertEqual(
            [item.id for item in stored], [item.id for item in created]
        )

    def test_reference_and_description_are_stored_verbatim(self):
        reference = "  <script>literal-reference</script>\n"
        description = "  <b>Literal</b> description.\n"
        result = self.create(
            reference=reference, description=description
        )
        self.assertEqual(result.reference, reference)
        self.assertEqual(result.description, description)

    def test_evidence_is_scoped_to_the_requested_report(self):
        created = self.create(report_id=5002)
        self.assertEqual(
            [
                item.id
                for item in get_evidence_for_report(self.session, 5002)
            ],
            [created.id],
        )
        self.assertEqual(get_evidence_for_report(self.session, 5001), [])

    def test_existing_report_without_evidence_returns_empty_list(self):
        self.assertEqual(get_evidence_for_report(self.session, 5001), [])

    def test_missing_report_raises_for_list_evidence(self):
        with self.assertRaises(EvidenceReportNotFoundError):
            get_evidence_for_report(self.session, 9999)


class EvidenceValidationTests(ReportEvidenceTestCase):
    def test_missing_report_raises(self):
        self.assert_rejected(
            EvidenceReportNotFoundError, report_id=9999
        )

    def test_missing_moderator_raises(self):
        self.assert_rejected(
            EvidenceModeratorNotFoundError, moderator_id=9999
        )

    def test_inactive_moderator_raises(self):
        self.assert_rejected(
            InvalidReportEvidenceError, moderator_id=2004
        )

    def test_unsupported_evidence_type_raises(self):
        self.assert_rejected(
            InvalidReportEvidenceError, evidence_type="image_upload"
        )

    def test_empty_evidence_type_raises(self):
        self.assert_rejected(
            InvalidReportEvidenceError, evidence_type=""
        )

    def test_empty_reference_raises(self):
        self.assert_rejected(
            InvalidReportEvidenceError, reference=""
        )

    def test_whitespace_only_reference_raises(self):
        self.assert_rejected(
            InvalidReportEvidenceError, reference=" \t\n "
        )

    def test_empty_description_raises(self):
        self.assert_rejected(
            InvalidReportEvidenceError, description=""
        )

    def test_whitespace_only_description_raises(self):
        self.assert_rejected(
            InvalidReportEvidenceError, description="   "
        )

    def test_boolean_report_id_raises(self):
        self.assert_rejected(
            InvalidReportEvidenceError, report_id=True
        )

    def test_boolean_moderator_id_raises(self):
        self.assert_rejected(
            InvalidReportEvidenceError, moderator_id=False
        )

    def test_non_integer_report_id_raises(self):
        self.assert_rejected(
            InvalidReportEvidenceError, report_id="5001"
        )

    def test_non_integer_moderator_id_raises(self):
        self.assert_rejected(
            InvalidReportEvidenceError, moderator_id="2001"
        )

    def test_non_string_evidence_type_raises(self):
        self.assert_rejected(
            InvalidReportEvidenceError, evidence_type=None
        )

    def test_non_string_reference_raises(self):
        self.assert_rejected(
            InvalidReportEvidenceError, reference=None
        )

    def test_non_string_description_raises(self):
        self.assert_rejected(
            InvalidReportEvidenceError, description=123
        )

    def test_validation_failures_leave_no_stored_or_pending_evidence(self):
        failures = (
            (
                EvidenceReportNotFoundError,
                {"report_id": 9999},
                "unknown report",
            ),
            (
                EvidenceModeratorNotFoundError,
                {"moderator_id": 9999},
                "unknown moderator",
            ),
            (
                InvalidReportEvidenceError,
                {"moderator_id": 2004},
                "inactive moderator",
            ),
            (
                InvalidReportEvidenceError,
                {"evidence_type": "file"},
                "unsupported type",
            ),
            (
                InvalidReportEvidenceError,
                {"reference": "   "},
                "blank reference",
            ),
            (
                InvalidReportEvidenceError,
                {"description": "   "},
                "blank description",
            ),
        )
        for exception, overrides, label in failures:
            with self.subTest(case=label):
                count_before = evidence_count(self.session)
                with self.assertRaises(exception):
                    self.create(**overrides)
                self.assertEqual(list(self.session.new), [])
                self.session.flush()
                self.assertEqual(evidence_count(self.session), count_before)
        self.session.commit()
        fresh = self.open_session()
        self.assertEqual(evidence_count(fresh), 0)


class EvidenceTransactionOwnershipTests(ReportEvidenceTestCase):
    def test_rollback_removes_the_newly_created_evidence(self):
        self.create()
        self.session.rollback()

        fresh = self.open_session()
        self.assertEqual(evidence_count(fresh), 0)

    def test_committed_evidence_is_visible_to_a_new_session(self):
        result = self.create()
        self.session.commit()

        fresh = self.open_session()
        stored = fresh.get(ReportEvidence, result.id)
        self.assertEqual(stored.reference, VALID_REFERENCE)
        self.assertEqual(
            [
                item.id
                for item in get_evidence_for_report(fresh, 5001)
            ],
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
                [
                    item.id
                    for item in get_evidence_for_report(self.session, 5001)
                ],
                [created.id],
            )
            self.assertTrue(self.session.in_transaction())


class EvidenceAppendOnlyTests(ReportEvidenceTestCase):
    def test_existing_evidence_remains_unchanged_after_new_evidence(self):
        first = self.create()
        snapshot = (
            first.id,
            first.report_id,
            first.submitted_by_moderator_id,
            first.evidence_type,
            first.reference,
            first.description,
            first.created_at,
        )

        self.create(reference="https://example.invalid/evidence/456")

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

    def test_rejected_operation_does_not_touch_existing_records(self):
        existing = self.create()
        self.assert_rejected(
            InvalidReportEvidenceError, reference="   "
        )
        self.assertEqual(evidence_count(self.session), 1)
        self.assertEqual(
            self.session.get(ReportEvidence, existing.id).reference,
            VALID_REFERENCE,
        )

    def test_service_exposes_no_update_or_delete_functions(self):
        public_names = [
            name
            for name in dir(evidence_service)
            if not name.startswith("_")
        ]
        forbidden = [
            name
            for name in public_names
            if name.startswith(("update_", "delete_", "edit_", "remove_"))
        ]
        self.assertEqual(forbidden, [])
