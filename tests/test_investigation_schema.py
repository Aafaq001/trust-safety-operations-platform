"""Schema tests for Sprint 6 investigation and case-management entities."""

import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from sqlalchemy import inspect, insert, select  # noqa: E402
from sqlalchemy.exc import IntegrityError, StatementError  # noqa: E402

from repository_support import (  # noqa: E402
    CREATED_AT,
    RepositoryTestCase,
    add_base_records,
    case_event,
    case_report,
    investigation_case,
    investigation_note,
    moderator,
    report,
    report_evidence,
)
from trust_safety.db.models import (  # noqa: E402
    CaseEvent,
    CaseReport,
    InvestigationCase,
    InvestigationNote,
    ReportEvidence,
)


class InvestigationSchemaTestCase(RepositoryTestCase):
    def setUp(self):
        super().setUp()
        add_base_records(self.session)
        self.session.add_all(
            [
                moderator(2002, "mod_daniel"),
                report(5001),
                report(
                    5002,
                    reporter_id=1001,
                    reported_user_id=1002,
                ),
            ]
        )
        self.session.commit()

    def add_record(self, instance):
        self.session.add(instance)
        self.session.commit()
        return instance

    def assert_naive_timestamp_rejected(self, instance):
        self.session.add(instance)
        with self.assertRaises(StatementError) as caught:
            self.session.flush()
        self.assertIsInstance(caught.exception.orig, ValueError)
        self.session.rollback()


class InvestigationSchemaObjectTests(RepositoryTestCase):
    def test_new_tables_have_expected_indexes(self):
        inspector = inspect(self.engine)
        expected = {
            "investigation_cases": {
                "ix_investigation_cases_assigned_moderator_id": [
                    "assigned_moderator_id"
                ],
            },
            "investigation_notes": {
                "ix_investigation_notes_report_id_created_at_id": [
                    "report_id",
                    "created_at",
                    "id",
                ],
            },
            "report_evidence": {
                "ix_report_evidence_report_id_created_at_id": [
                    "report_id",
                    "created_at",
                    "id",
                ],
            },
            "case_reports": {
                "ix_case_reports_case_id": ["case_id"],
            },
            "case_events": {
                "ix_case_events_case_id_created_at_id": [
                    "case_id",
                    "created_at",
                    "id",
                ],
            },
        }
        for table, indexes in expected.items():
            with self.subTest(table=table):
                actual = {
                    index["name"]: index["column_names"]
                    for index in inspector.get_indexes(table)
                }
                self.assertEqual(actual, indexes)

    def test_new_tables_have_named_foreign_keys(self):
        inspector = inspect(self.engine)
        expected = {
            "investigation_cases": {
                (
                    "fk_investigation_cases_assigned_moderator_id_moderators",
                    ("assigned_moderator_id",),
                    "moderators",
                ),
                (
                    "fk_investigation_cases_created_by_moderator_id_moderators",
                    ("created_by_moderator_id",),
                    "moderators",
                ),
            },
            "investigation_notes": {
                (
                    "fk_investigation_notes_report_id_reports",
                    ("report_id",),
                    "reports",
                ),
                (
                    "fk_investigation_notes_moderator_id_moderators",
                    ("moderator_id",),
                    "moderators",
                ),
            },
            "report_evidence": {
                (
                    "fk_report_evidence_report_id_reports",
                    ("report_id",),
                    "reports",
                ),
                (
                    "fk_report_evidence_submitted_by_moderator_id_moderators",
                    ("submitted_by_moderator_id",),
                    "moderators",
                ),
            },
            "case_reports": {
                (
                    "fk_case_reports_case_id_investigation_cases",
                    ("case_id",),
                    "investigation_cases",
                ),
                (
                    "fk_case_reports_report_id_reports",
                    ("report_id",),
                    "reports",
                ),
                (
                    "fk_case_reports_added_by_moderator_id_moderators",
                    ("added_by_moderator_id",),
                    "moderators",
                ),
            },
            "case_events": {
                (
                    "fk_case_events_case_id_investigation_cases",
                    ("case_id",),
                    "investigation_cases",
                ),
                (
                    "fk_case_events_moderator_id_moderators",
                    ("moderator_id",),
                    "moderators",
                ),
            },
        }
        for table, foreign_keys in expected.items():
            with self.subTest(table=table):
                actual = {
                    (
                        foreign_key["name"],
                        tuple(foreign_key["constrained_columns"]),
                        foreign_key["referred_table"],
                    )
                    for foreign_key in inspector.get_foreign_keys(table)
                }
                self.assertEqual(actual, foreign_keys)

    def test_case_reports_report_id_unique_constraint_is_named(self):
        constraints = inspect(self.engine).get_unique_constraints("case_reports")
        self.assertEqual(
            [
                (constraint["name"], constraint["column_names"])
                for constraint in constraints
            ],
            [("uq_case_reports_report_id", ["report_id"])],
        )


class InvestigationNoteSchemaTests(InvestigationSchemaTestCase):
    def test_valid_note_round_trips(self):
        added = self.add_record(
            investigation_note(report_id=5001, moderator_id=2002)
        )
        self.session.expire_all()
        stored = self.session.get(InvestigationNote, added.id)
        self.assertEqual(stored.report_id, 5001)
        self.assertEqual(stored.moderator_id, 2002)
        self.assertEqual(
            stored.content,
            "Pattern of suspicious activity observed in the report.",
        )
        self.assertEqual(stored.created_at, CREATED_AT)
        self.assertEqual(stored.created_at.tzinfo, timezone.utc)

    def test_multiple_notes_can_reference_one_report(self):
        self.add_record(investigation_note(moderator_id=2001))
        self.add_record(investigation_note(moderator_id=2002))
        notes = self.session.scalars(
            select(InvestigationNote).where(
                InvestigationNote.report_id == 5001
            )
        ).all()
        self.assertEqual(len(notes), 2)

    def test_blank_content_is_rejected(self):
        for value in ("", "   "):
            with self.subTest(value=repr(value)):
                self.assert_flush_rejected(investigation_note(content=value))

    def test_invalid_foreign_keys_are_rejected(self):
        with self.subTest(field="report_id"):
            self.assert_flush_rejected(investigation_note(report_id=9999))
        with self.subTest(field="moderator_id"):
            self.assert_flush_rejected(investigation_note(moderator_id=9999))

    def test_required_fields_reject_null(self):
        for field in ("report_id", "moderator_id", "content", "created_at"):
            with self.subTest(field=field):
                self.assert_flush_rejected(
                    investigation_note(**{field: None})
                )

    def test_naive_timestamp_is_rejected(self):
        self.assert_naive_timestamp_rejected(
            investigation_note(created_at=datetime(2026, 8, 1, 9, 0))
        )
        self.assertEqual(
            self.session.scalars(select(InvestigationNote)).all(), []
        )


class ReportEvidenceSchemaTests(InvestigationSchemaTestCase):
    def test_valid_evidence_round_trips(self):
        added = self.add_record(
            report_evidence(
                report_id=5001,
                submitted_by_moderator_id=2002,
                evidence_type="text_reference",
                reference="Fictional ticket 12345.",
                description="Supporting ticket reference.",
            )
        )
        self.session.expire_all()
        stored = self.session.get(ReportEvidence, added.id)
        self.assertEqual(stored.report_id, 5001)
        self.assertEqual(stored.submitted_by_moderator_id, 2002)
        self.assertEqual(stored.evidence_type, "text_reference")
        self.assertEqual(stored.reference, "Fictional ticket 12345.")
        self.assertEqual(stored.description, "Supporting ticket reference.")
        self.assertEqual(stored.created_at, CREATED_AT)

    def test_all_evidence_types_are_accepted_for_one_report(self):
        evidence_types = ("url", "text_reference", "external_reference")
        for evidence_type in evidence_types:
            self.add_record(report_evidence(evidence_type=evidence_type))
        stored = self.session.scalars(
            select(ReportEvidence).order_by(ReportEvidence.id)
        ).all()
        self.assertEqual(
            [row.evidence_type for row in stored], list(evidence_types)
        )

    def test_invalid_evidence_type_is_rejected(self):
        with self.subTest(value="unknown"):
            self.assert_flush_rejected(
                report_evidence(evidence_type="screenshot")
            )
        with self.subTest(value="blank"):
            self.assert_flush_rejected(report_evidence(evidence_type=""))

    def test_blank_reference_or_description_is_rejected(self):
        for field in ("reference", "description"):
            for value in ("", "   "):
                with self.subTest(field=field, value=repr(value)):
                    self.assert_flush_rejected(
                        report_evidence(**{field: value})
                    )

    def test_invalid_foreign_keys_are_rejected(self):
        with self.subTest(field="report_id"):
            self.assert_flush_rejected(report_evidence(report_id=9999))
        with self.subTest(field="submitted_by_moderator_id"):
            self.assert_flush_rejected(
                report_evidence(submitted_by_moderator_id=9999)
            )

    def test_required_fields_reject_null(self):
        for field in (
            "report_id",
            "submitted_by_moderator_id",
            "evidence_type",
            "reference",
            "description",
            "created_at",
        ):
            with self.subTest(field=field):
                self.assert_flush_rejected(report_evidence(**{field: None}))

    def test_naive_timestamp_is_rejected(self):
        self.assert_naive_timestamp_rejected(
            report_evidence(created_at=datetime(2026, 8, 1, 9, 0))
        )
        self.assertEqual(self.session.scalars(select(ReportEvidence)).all(), [])


class InvestigationCaseSchemaTests(InvestigationSchemaTestCase):
    def test_defaults_apply_when_omitted(self):
        case = InvestigationCase(
            title="Defaulted case",
            description=None,
            created_by_moderator_id=2001,
            created_at=CREATED_AT,
            updated_at=CREATED_AT,
        )
        self.session.add(case)
        self.session.commit()
        case_id = case.id
        self.session.expire_all()
        stored = self.session.get(InvestigationCase, case_id)
        self.assertEqual(stored.status, "open")
        self.assertEqual(stored.priority, "normal")
        self.assertIsNone(stored.assigned_moderator_id)
        self.assertIsNone(stored.description)

    def test_supported_statuses_and_priorities_are_accepted(self):
        statuses = (
            "open",
            "investigating",
            "pending_review",
            "resolved",
            "closed",
        )
        priorities = ("low", "normal", "high", "critical")
        for status in statuses:
            self.add_record(
                investigation_case(title=f"Status {status}", status=status)
            )
        for priority in priorities:
            self.add_record(
                investigation_case(
                    title=f"Priority {priority}", priority=priority
                )
            )
        stored = self.session.scalars(select(InvestigationCase)).all()
        self.assertEqual(len(stored), len(statuses) + len(priorities))
        self.assertEqual(
            {row.status for row in stored[: len(statuses)]}, set(statuses)
        )
        self.assertEqual(
            {row.priority for row in stored[len(statuses) :]}, set(priorities)
        )

    def test_assignment_is_optional_and_one_moderator_can_own_many_cases(self):
        unassigned = self.add_record(
            investigation_case(title="Unassigned", assigned_moderator_id=None)
        )
        first = self.add_record(
            investigation_case(title="Assigned one", assigned_moderator_id=2002)
        )
        second = self.add_record(
            investigation_case(
                title="Assigned two", assigned_moderator_id=2002
            )
        )
        self.assertIsNone(unassigned.assigned_moderator_id)
        self.assertEqual(first.assigned_moderator_id, 2002)
        self.assertEqual(second.assigned_moderator_id, 2002)

    def test_blank_title_or_description_is_rejected(self):
        for field in ("title", "description"):
            for value in ("", "   "):
                with self.subTest(field=field, value=repr(value)):
                    self.assert_flush_rejected(
                        investigation_case(**{field: value})
                    )

    def test_invalid_status_or_priority_is_rejected(self):
        with self.subTest(field="status"):
            self.assert_flush_rejected(
                investigation_case(status="archived")
            )
        with self.subTest(field="priority"):
            self.assert_flush_rejected(
                investigation_case(priority="urgent")
            )

    def test_invalid_foreign_keys_are_rejected(self):
        with self.subTest(field="assigned_moderator_id"):
            self.assert_flush_rejected(
                investigation_case(assigned_moderator_id=9999)
            )
        with self.subTest(field="created_by_moderator_id"):
            self.assert_flush_rejected(
                investigation_case(created_by_moderator_id=9999)
            )

    def test_required_fields_reject_null(self):
        for field in (
            "title",
            "created_by_moderator_id",
            "created_at",
            "updated_at",
        ):
            with self.subTest(field=field):
                self.assert_flush_rejected(
                    investigation_case(**{field: None})
                )

    def test_explicit_null_status_or_priority_is_rejected(self):
        for field, value in (
            ("status", "open"),
            ("priority", "normal"),
        ):
            values = {
                "title": f"Null {field} case",
                "description": None,
                "status": "open",
                "priority": "normal",
                "created_by_moderator_id": 2001,
                "created_at": CREATED_AT,
                "updated_at": CREATED_AT,
            }
            values[field] = None
            with self.subTest(field=field):
                with self.assertRaises(IntegrityError):
                    self.session.execute(
                        insert(InvestigationCase).values(**values)
                    )
                self.session.rollback()

    def test_naive_timestamps_are_rejected(self):
        for field in ("created_at", "updated_at"):
            with self.subTest(field=field):
                self.assert_naive_timestamp_rejected(
                    investigation_case(
                        **{field: datetime(2026, 8, 1, 9, 0)}
                    )
                )
        self.assertEqual(self.session.scalars(select(InvestigationCase)).all(), [])


class CaseReportSchemaTests(InvestigationSchemaTestCase):
    def setUp(self):
        super().setUp()
        self.case_one = self.add_record(
            investigation_case(title="Case one")
        )
        self.case_two = self.add_record(
            investigation_case(title="Case two")
        )

    def test_valid_association_round_trips(self):
        added = self.add_record(
            case_report(
                case_id=self.case_one.id,
                report_id=5001,
                added_by_moderator_id=2002,
            )
        )
        self.session.expire_all()
        stored = self.session.get(CaseReport, added.id)
        self.assertEqual(stored.case_id, self.case_one.id)
        self.assertEqual(stored.report_id, 5001)
        self.assertEqual(stored.added_by_moderator_id, 2002)
        self.assertEqual(stored.added_at, CREATED_AT)

    def test_one_case_can_contain_multiple_reports(self):
        self.add_record(
            case_report(case_id=self.case_one.id, report_id=5001)
        )
        self.add_record(
            case_report(case_id=self.case_one.id, report_id=5002)
        )
        associations = self.session.scalars(
            select(CaseReport).where(CaseReport.case_id == self.case_one.id)
        ).all()
        self.assertEqual(
            {association.report_id for association in associations},
            {5001, 5002},
        )

    def test_duplicate_report_id_is_rejected_in_same_or_other_case(self):
        self.add_record(
            case_report(case_id=self.case_one.id, report_id=5001)
        )
        with self.subTest(scope="same case"):
            self.assert_flush_rejected(
                case_report(case_id=self.case_one.id, report_id=5001)
            )
        with self.subTest(scope="different case"):
            self.assert_flush_rejected(
                case_report(case_id=self.case_two.id, report_id=5001)
            )

    def test_invalid_foreign_keys_are_rejected(self):
        with self.subTest(field="case_id"):
            self.assert_flush_rejected(case_report(case_id=9999))
        with self.subTest(field="report_id"):
            self.assert_flush_rejected(
                case_report(case_id=self.case_one.id, report_id=9999)
            )
        with self.subTest(field="added_by_moderator_id"):
            self.assert_flush_rejected(
                case_report(
                    case_id=self.case_one.id,
                    added_by_moderator_id=9999,
                )
            )

    def test_required_fields_reject_null(self):
        for field in (
            "case_id",
            "report_id",
            "added_by_moderator_id",
            "added_at",
        ):
            with self.subTest(field=field):
                self.assert_flush_rejected(case_report(**{field: None}))

    def test_naive_timestamp_is_rejected(self):
        self.assert_naive_timestamp_rejected(
            case_report(
                case_id=self.case_one.id,
                added_at=datetime(2026, 8, 1, 9, 0),
            )
        )
        self.assertEqual(self.session.scalars(select(CaseReport)).all(), [])


class CaseEventSchemaTests(InvestigationSchemaTestCase):
    def setUp(self):
        super().setUp()
        self.case = self.add_record(investigation_case(title="Event case"))

    def test_all_event_types_and_object_details_round_trip(self):
        details_by_type = {
            "case_created": {
                "initial_report_id": 5001,
                "priority": "normal",
            },
            "report_added": {"report_id": 5001},
            "case_assigned": {
                "previous_moderator_id": None,
                "new_moderator_id": 2002,
            },
            "case_unassigned": {
                "previous_moderator_id": 2002,
                "new_moderator_id": None,
            },
            "status_changed": {
                "previous_status": "open",
                "new_status": "investigating",
            },
            "priority_changed": {
                "previous_priority": "normal",
                "new_priority": "critical",
            },
        }
        case_id = self.case.id
        for event_type, details in details_by_type.items():
            self.add_record(
                case_event(
                    case_id=case_id,
                    event_type=event_type,
                    details=details,
                )
            )

        self.session.expire_all()
        events = self.session.scalars(
            select(CaseEvent).where(CaseEvent.case_id == case_id)
        ).all()
        self.assertEqual(len(events), len(details_by_type))
        self.assertEqual(
            {event.event_type: event.details for event in events},
            details_by_type,
        )
        for event in events:
            self.assertEqual(event.moderator_id, 2001)
            self.assertEqual(event.created_at, CREATED_AT)

    def test_invalid_event_type_is_rejected(self):
        with self.subTest(value="unknown"):
            self.assert_flush_rejected(
                case_event(case_id=self.case.id, event_type="case_deleted")
            )
        with self.subTest(value="blank"):
            self.assert_flush_rejected(
                case_event(case_id=self.case.id, event_type="")
            )

    def test_null_details_are_rejected(self):
        self.assert_flush_rejected(
            case_event(case_id=self.case.id, details=None)
        )

    def test_invalid_foreign_keys_are_rejected(self):
        with self.subTest(field="case_id"):
            self.assert_flush_rejected(case_event(case_id=9999))
        with self.subTest(field="moderator_id"):
            self.assert_flush_rejected(
                case_event(case_id=self.case.id, moderator_id=9999)
            )

    def test_required_fields_reject_null(self):
        for field in (
            "case_id",
            "moderator_id",
            "event_type",
            "details",
            "created_at",
        ):
            with self.subTest(field=field):
                values = {"case_id": self.case.id}
                values[field] = None
                self.assert_flush_rejected(case_event(**values))

    def test_naive_timestamp_is_rejected(self):
        self.assert_naive_timestamp_rejected(
            case_event(
                case_id=self.case.id,
                created_at=datetime(2026, 8, 1, 9, 0),
            )
        )
        self.assertEqual(self.session.scalars(select(CaseEvent)).all(), [])


if __name__ == "__main__":
    unittest.main()
