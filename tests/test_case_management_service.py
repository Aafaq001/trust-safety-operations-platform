"""Tests for the database-backed case management service."""

from datetime import datetime, timedelta, timezone
import inspect
import unittest
from unittest.mock import patch

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from repository_support import (
    CREATED_AT,
    RepositoryTestCase,
    case_event,
    case_report,
    investigation_case,
    moderator,
    report,
    user,
)

import trust_safety.services.case_management_service as case_service
from trust_safety.db.models import (
    CaseEvent,
    CaseReport,
    InvestigationCase,
    ModerationAction,
    Report,
    User,
)
from trust_safety.repositories import case_report_repository
from trust_safety.services.case_management_service import (
    ALLOWED_STATUS_TRANSITIONS,
    CASE_PRIORITIES,
    CASE_STATUSES,
    CaseAuthorizationError,
    CaseManagementError,
    CaseModeratorNotFoundError,
    CaseNotFoundError,
    CaseReportAlreadyLinkedError,
    CaseReportNotFoundError,
    InvalidCaseError,
    InvalidCaseTransitionError,
    ReportAlreadyInAnotherCaseError,
    add_report_to_case,
    assign_case,
    create_case,
    get_case,
    get_case_events,
    get_cases,
    unassign_case,
    update_case_priority,
    update_case_status,
)

VALID_TITLE = "Coordinated account abuse investigation"
VALID_DESCRIPTION = "Investigation into related fictional reports."
LATER = CREATED_AT + timedelta(days=1)


def case_count(session):
    return session.scalar(
        select(func.count()).select_from(InvestigationCase)
    )


def event_count(session):
    return session.scalar(select(func.count()).select_from(CaseEvent))


def association_count(session):
    return session.scalar(select(func.count()).select_from(CaseReport))


def action_count(session):
    return session.scalar(
        select(func.count()).select_from(ModerationAction)
    )


def report_statuses(session):
    return {
        row.id: (row.status, row.assigned_moderator_id)
        for row in session.scalars(select(Report).order_by(Report.id))
    }


def user_snapshots(session):
    return {
        row.id: (
            row.account_status,
            row.warnings_count,
            row.bans_count,
            row.is_banned,
        )
        for row in session.scalars(select(User).order_by(User.id))
    }


class CaseManagementTestCase(RepositoryTestCase):
    """Users, active/inactive moderators and reports with varied statuses."""

    def setUp(self):
        super().setUp()
        self.session.add_all(
            [
                user(1001, "user_alpha"),
                user(1002, "user_beta"),
                moderator(2001, "mod_sarah"),
                moderator(2002, "mod_kevin"),
                moderator(2003, "mod_daniel", role="senior_moderator"),
                moderator(2004, "mod_omar", is_active=False),
                moderator(2005, "mod_priya", role="administrator"),
                moderator(
                    2006,
                    "mod_ina_senior",
                    role="senior_moderator",
                    is_active=False,
                ),
            ]
        )
        self.session.flush()
        self.session.add_all(
            [
                report(5001),
                report(
                    5002,
                    status="under_review",
                    assigned_moderator_id=2002,
                ),
                report(5003, status="resolved"),
                report(5004, status="dismissed"),
            ]
        )
        self.session.commit()

    def add_case(self, case_id=6001, reports=(), **overrides):
        values = {
            "case_id": case_id,
            "title": f"Case {case_id}",
            "description": VALID_DESCRIPTION,
            "status": "open",
            "priority": "normal",
            "assigned_moderator_id": None,
            "created_by_moderator_id": 2001,
            "created_at": CREATED_AT,
            "updated_at": CREATED_AT,
        }
        values.update(overrides)
        case = investigation_case(**values)
        self.session.add(case)
        self.session.flush()
        for report_id in reports:
            self.session.add(
                case_report(case_id=case_id, report_id=report_id)
            )
        self.session.commit()
        return case

    def add_report_record(self, report_id=7000, **overrides):
        record = report(report_id, **overrides)
        self.session.add(record)
        self.session.commit()
        return record

    def assert_no_pending_changes(self):
        self.assertEqual(list(self.session.new), [])
        self.assertEqual(list(self.session.dirty), [])

    def case_snapshot(self, case):
        return (
            case.id,
            case.title,
            case.description,
            case.status,
            case.priority,
            case.assigned_moderator_id,
            case.created_by_moderator_id,
            case.created_at,
            case.updated_at,
        )


class CaseCreationTests(CaseManagementTestCase):
    def test_create_case_with_defaults_returns_open_normal_case(self):
        before = datetime.now(timezone.utc)
        case = create_case(self.session, 2001, VALID_TITLE)
        after = datetime.now(timezone.utc)

        self.assertIsInstance(case, InvestigationCase)
        self.assertIsNotNone(case.id)
        self.assertEqual(case.title, VALID_TITLE)
        self.assertIsNone(case.description)
        self.assertEqual(case.status, "open")
        self.assertEqual(case.priority, "normal")
        self.assertIsNone(case.assigned_moderator_id)
        self.assertEqual(case.created_by_moderator_id, 2001)
        self.assertIsNotNone(case.created_at.tzinfo)
        self.assertEqual(case.created_at.utcoffset().total_seconds(), 0)
        self.assertEqual(case.created_at, case.updated_at)
        self.assertLessEqual(before, case.created_at)
        self.assertLessEqual(case.created_at, after)
        self.assertEqual(case_count(self.session), 1)
        self.assertEqual(association_count(self.session), 0)
        self.assertIs(get_case(self.session, case.id), case)

    def test_create_case_records_exact_case_created_event(self):
        case = create_case(
            self.session,
            2001,
            VALID_TITLE,
            description="  Detailed case notes.  ",
            priority="critical",
        )
        events = get_case_events(self.session, case.id)
        self.assertEqual(len(events), 1)
        event = events[0]
        self.assertEqual(event.case_id, case.id)
        self.assertEqual(event.moderator_id, 2001)
        self.assertEqual(event.event_type, "case_created")
        self.assertIsInstance(event.details, dict)
        self.assertEqual(
            event.details,
            {
                "title": VALID_TITLE,
                "status": "open",
                "priority": "critical",
            },
        )
        self.assertEqual(set(event.details), {"title", "status", "priority"})
        self.assertIsNotNone(event.created_at.tzinfo)
        self.assertEqual(event.created_at.utcoffset().total_seconds(), 0)
        self.assertEqual(event.created_at, case.created_at)
        self.assertEqual(case.description, "  Detailed case notes.  ")

    def test_explicit_none_description_is_allowed(self):
        case = create_case(
            self.session, 2001, VALID_TITLE, description=None
        )
        self.assertIsNone(case.description)
        self.assertEqual(event_count(self.session), 1)

    def test_any_active_moderator_role_can_create_a_case(self):
        for index, moderator_id in enumerate((2001, 2002, 2003, 2005)):
            with self.subTest(moderator_id=moderator_id):
                case = create_case(
                    self.session,
                    moderator_id,
                    f"Case by moderator {moderator_id}",
                )
                self.assertEqual(case.created_by_moderator_id, moderator_id)
                event = get_case_events(self.session, case.id)[0]
                self.assertEqual(event.moderator_id, moderator_id)
                self.assertEqual(event.event_type, "case_created")
                self.assertEqual(event_count(self.session), index + 1)

    def test_case_creation_does_not_associate_reports(self):
        case = create_case(self.session, 2001, VALID_TITLE)
        self.assertEqual(
            case_report_repository.get_reports_for_case(
                self.session, case.id
            ),
            [],
        )
        self.assertEqual(association_count(self.session), 0)
        stored_report = self.session.get(Report, 5001)
        self.assertEqual(stored_report.status, "pending")
        self.assertIsNone(stored_report.assigned_moderator_id)
        events = get_case_events(self.session, case.id)
        self.assertEqual([event.event_type for event in events], ["case_created"])

    def test_create_case_validation_failures_leave_no_case_or_event(self):
        failures = (
            (InvalidCaseError, {"actor_moderator_id": True}, "bool actor"),
            (InvalidCaseError, {"actor_moderator_id": False}, "false actor"),
            (InvalidCaseError, {"actor_moderator_id": "2001"}, "str actor"),
            (InvalidCaseError, {"actor_moderator_id": None}, "none actor"),
            (
                CaseModeratorNotFoundError,
                {"actor_moderator_id": 9999},
                "missing actor",
            ),
            (
                CaseAuthorizationError,
                {"actor_moderator_id": 2004},
                "inactive moderator actor",
            ),
            (
                CaseAuthorizationError,
                {"actor_moderator_id": 2006},
                "inactive senior actor",
            ),
            (InvalidCaseError, {"title": None}, "none title"),
            (InvalidCaseError, {"title": 123}, "int title"),
            (InvalidCaseError, {"title": ""}, "empty title"),
            (InvalidCaseError, {"title": " \t\n "}, "blank title"),
            (InvalidCaseError, {"description": 123}, "int description"),
            (InvalidCaseError, {"description": ""}, "empty description"),
            (
                InvalidCaseError,
                {"description": "   "},
                "blank description",
            ),
            (InvalidCaseError, {"priority": None}, "none priority"),
            (InvalidCaseError, {"priority": 5}, "int priority"),
            (InvalidCaseError, {"priority": "urgent"}, "unknown priority"),
            (InvalidCaseError, {"priority": ""}, "empty priority"),
        )
        for exception, overrides, label in failures:
            with self.subTest(case=label):
                values = {
                    "actor_moderator_id": 2001,
                    "title": VALID_TITLE,
                    "description": None,
                    "priority": "normal",
                }
                values.update(overrides)
                with self.assertRaises(exception):
                    create_case(self.session, **values)
                self.assertEqual(case_count(self.session), 0)
                self.assertEqual(event_count(self.session), 0)
                self.assert_no_pending_changes()
        self.session.commit()
        fresh = self.open_session()
        self.assertEqual(case_count(fresh), 0)
        self.assertEqual(event_count(fresh), 0)


class ReportAssociationTests(CaseManagementTestCase):
    def test_add_report_creates_association_and_event(self):
        case = self.add_case(6001)
        association = add_report_to_case(self.session, 6001, 5001, 2001)

        self.assertIsInstance(association, CaseReport)
        self.assertIsNotNone(association.id)
        self.assertEqual(association.case_id, 6001)
        self.assertEqual(association.report_id, 5001)
        self.assertEqual(association.added_by_moderator_id, 2001)
        self.assertIsNotNone(association.added_at.tzinfo)
        self.assertEqual(association.added_at.utcoffset().total_seconds(), 0)
        self.assertEqual(association_count(self.session), 1)
        self.assertIs(
            case_report_repository.get_case_report_by_report_id(
                self.session, 5001
            ),
            association,
        )

        stored_report = self.session.get(Report, 5001)
        self.assertEqual(stored_report.status, "pending")
        self.assertIsNone(stored_report.assigned_moderator_id)
        stored_case = self.session.get(InvestigationCase, 6001)
        self.assertEqual(stored_case.status, "open")
        self.assertEqual(stored_case.priority, "normal")
        self.assertEqual(stored_case.updated_at, CREATED_AT)

        events = get_case_events(self.session, case.id)
        self.assertEqual(len(events), 1)
        event = events[0]
        self.assertEqual(event.case_id, 6001)
        self.assertEqual(event.moderator_id, 2001)
        self.assertEqual(event.event_type, "report_added")
        self.assertEqual(event.details, {"report_id": 5001})
        self.assertIsInstance(event.details, dict)
        self.assertEqual(event.created_at, association.added_at)
        self.assertEqual(event.created_at.utcoffset().total_seconds(), 0)

    def test_multiple_reports_can_be_added_to_one_case(self):
        self.add_case(6001)
        first = add_report_to_case(self.session, 6001, 5001, 2001)
        second = add_report_to_case(self.session, 6001, 5002, 2001)
        third = add_report_to_case(self.session, 6001, 5003, 2001)

        associations = case_report_repository.get_reports_for_case(
            self.session, 6001
        )
        self.assertEqual(
            [row.id for row in associations],
            [first.id, second.id, third.id],
        )
        self.assertEqual(
            [row.report_id for row in associations], [5001, 5002, 5003]
        )
        events = get_case_events(self.session, 6001)
        self.assertEqual(
            [event.event_type for event in events],
            ["report_added", "report_added", "report_added"],
        )
        self.assertEqual(
            [event.details for event in events],
            [
                {"report_id": 5001},
                {"report_id": 5002},
                {"report_id": 5003},
            ],
        )
        self.assertTrue(
            all(event.moderator_id == 2001 for event in events)
        )

    def test_adding_reports_preserves_report_and_case_statuses(self):
        self.add_case(6001)
        statuses_before = report_statuses(self.session)
        for report_id in (5001, 5002, 5003, 5004):
            add_report_to_case(self.session, 6001, report_id, 2001)
        self.assertEqual(report_statuses(self.session), statuses_before)
        case = self.session.get(InvestigationCase, 6001)
        self.assertEqual(case.status, "open")
        self.assertEqual(association_count(self.session), 4)
        self.assertEqual(event_count(self.session), 4)
        self.assertEqual(action_count(self.session), 0)

    def test_report_can_be_added_to_closed_case(self):
        self.add_case(6001, status="closed", reports=[5004])
        association = add_report_to_case(self.session, 6001, 5001, 2001)
        self.assertEqual(association.case_id, 6001)
        case = self.session.get(InvestigationCase, 6001)
        self.assertEqual(case.status, "closed")
        self.assertEqual(case.updated_at, CREATED_AT)
        events = get_case_events(self.session, 6001)
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0].event_type, "report_added")
        self.assertEqual(events[0].details, {"report_id": 5001})

    def test_adding_same_report_to_same_case_twice_is_rejected(self):
        self.add_case(6001)
        first = add_report_to_case(self.session, 6001, 5001, 2001)
        snapshot = (
            first.id,
            first.case_id,
            first.report_id,
            first.added_by_moderator_id,
            first.added_at,
        )
        with self.assertRaises(CaseReportAlreadyLinkedError):
            add_report_to_case(self.session, 6001, 5001, 2002)
        self.assertEqual(association_count(self.session), 1)
        self.assertEqual(event_count(self.session), 1)
        self.assert_no_pending_changes()
        self.session.expire_all()
        stored = self.session.get(CaseReport, first.id)
        self.assertEqual(
            (
                stored.id,
                stored.case_id,
                stored.report_id,
                stored.added_by_moderator_id,
                stored.added_at,
            ),
            snapshot,
        )

    def test_adding_report_already_in_another_case_is_rejected(self):
        self.add_case(6001)
        self.add_case(6002)
        add_report_to_case(self.session, 6001, 5001, 2001)
        with self.assertRaises(ReportAlreadyInAnotherCaseError):
            add_report_to_case(self.session, 6002, 5001, 2001)
        self.assertEqual(association_count(self.session), 1)
        self.assertEqual(
            case_report_repository.get_case_report_by_report_id(
                self.session, 5001
            ).case_id,
            6001,
        )
        self.assertEqual(len(get_case_events(self.session, 6001)), 1)
        self.assertEqual(get_case_events(self.session, 6002), [])
        self.assert_no_pending_changes()

    def test_missing_report_and_missing_case_are_rejected(self):
        self.add_case(6001)
        with self.assertRaises(CaseReportNotFoundError):
            add_report_to_case(self.session, 6001, 9999, 2001)
        with self.assertRaises(CaseNotFoundError):
            add_report_to_case(self.session, 9999, 5001, 2001)
        self.assertEqual(association_count(self.session), 0)
        self.assertEqual(event_count(self.session), 0)
        self.assert_no_pending_changes()

    def test_missing_inactive_or_invalid_actor_is_rejected(self):
        self.add_case(6001)
        failures = (
            (CaseModeratorNotFoundError, 9999, "missing actor"),
            (CaseAuthorizationError, 2004, "inactive moderator actor"),
            (CaseAuthorizationError, 2006, "inactive senior actor"),
            (InvalidCaseError, True, "bool actor"),
            (InvalidCaseError, False, "false actor"),
            (InvalidCaseError, "2001", "str actor"),
            (InvalidCaseError, None, "none actor"),
        )
        for exception, actor_id, label in failures:
            with self.subTest(case=label):
                with self.assertRaises(exception):
                    add_report_to_case(self.session, 6001, 5001, actor_id)
                self.assertEqual(association_count(self.session), 0)
                self.assertEqual(event_count(self.session), 0)
                self.assert_no_pending_changes()

    def test_invalid_case_and_report_id_types_are_rejected(self):
        self.add_case(6001)
        for bad_case_id in (True, False, "6001", None, 6001.0):
            with self.subTest(case_id=bad_case_id):
                with self.assertRaises(InvalidCaseError):
                    add_report_to_case(
                        self.session, bad_case_id, 5001, 2001
                    )
        for bad_report_id in (True, False, "5001", None, 5001.0):
            with self.subTest(report_id=bad_report_id):
                with self.assertRaises(InvalidCaseError):
                    add_report_to_case(
                        self.session, 6001, bad_report_id, 2001
                    )
        self.assertEqual(association_count(self.session), 0)
        self.assertEqual(event_count(self.session), 0)
        self.assert_no_pending_changes()

    def test_actor_not_report_assignee_or_case_creator_is_event_actor(self):
        self.add_case(6001, created_by_moderator_id=2001)
        association = add_report_to_case(self.session, 6001, 5002, 2005)
        self.assertEqual(association.added_by_moderator_id, 2005)
        event = get_case_events(self.session, 6001)[0]
        self.assertEqual(event.moderator_id, 2005)
        self.assertEqual(event.details, {"report_id": 5002})


class CaseAssignmentTests(CaseManagementTestCase):
    def test_moderator_assigns_unassigned_case_to_self(self):
        case = self.add_case(6001, reports=[5001])
        result = assign_case(self.session, 6001, 2001, 2001)

        self.assertIs(result, case)
        self.assertEqual(result.assigned_moderator_id, 2001)
        self.assertEqual(result.status, "open")
        self.assertEqual(result.priority, "normal")
        self.assertIsNotNone(result.updated_at.tzinfo)
        self.assertEqual(result.updated_at.utcoffset().total_seconds(), 0)
        self.assertNotEqual(result.updated_at, CREATED_AT)
        stored_report = self.session.get(Report, 5001)
        self.assertEqual(stored_report.status, "pending")

        events = get_case_events(self.session, 6001)
        self.assertEqual(len(events), 1)
        event = events[0]
        self.assertEqual(event.case_id, 6001)
        self.assertEqual(event.moderator_id, 2001)
        self.assertEqual(event.event_type, "case_assigned")
        self.assertEqual(
            event.details,
            {
                "previous_assigned_moderator_id": None,
                "assigned_moderator_id": 2001,
            },
        )
        self.assertEqual(
            set(event.details),
            {"previous_assigned_moderator_id", "assigned_moderator_id"},
        )
        self.assertEqual(event.created_at, result.updated_at)
        self.assertEqual(event.created_at.utcoffset().total_seconds(), 0)

    def test_senior_moderator_assigns_to_another_active_moderator(self):
        self.add_case(6001)
        result = assign_case(self.session, 6001, 2003, 2002)
        self.assertEqual(result.assigned_moderator_id, 2002)
        self.assertEqual(result.status, "open")
        event = get_case_events(self.session, 6001)[0]
        self.assertEqual(event.event_type, "case_assigned")
        self.assertEqual(event.moderator_id, 2003)
        self.assertEqual(
            event.details,
            {
                "previous_assigned_moderator_id": None,
                "assigned_moderator_id": 2002,
            },
        )

    def test_administrator_assigns_to_another_active_moderator(self):
        self.add_case(6001)
        result = assign_case(self.session, 6001, 2005, 2002)
        self.assertEqual(result.assigned_moderator_id, 2002)
        event = get_case_events(self.session, 6001)[0]
        self.assertEqual(event.event_type, "case_assigned")
        self.assertEqual(event.moderator_id, 2005)
        self.assertEqual(
            event.details,
            {
                "previous_assigned_moderator_id": None,
                "assigned_moderator_id": 2002,
            },
        )

    def test_moderator_cannot_assign_unassigned_case_to_another(self):
        case = self.add_case(6001)
        snapshot = self.case_snapshot(case)
        with self.assertRaises(CaseAuthorizationError):
            assign_case(self.session, 6001, 2001, 2002)
        self.assertEqual(self.case_snapshot(case), snapshot)
        self.assertEqual(get_case_events(self.session, 6001), [])
        self.assert_no_pending_changes()

    def test_moderator_cannot_take_over_another_moderators_case(self):
        case = self.add_case(
            6001,
            status="investigating",
            priority="high",
            assigned_moderator_id=2002,
        )
        snapshot = self.case_snapshot(case)
        with self.assertRaises(CaseAuthorizationError):
            assign_case(self.session, 6001, 2001, 2001)
        self.assertEqual(self.case_snapshot(case), snapshot)
        self.assertEqual(get_case_events(self.session, 6001), [])
        self.assert_no_pending_changes()

    def test_moderator_cannot_reassign_own_case_to_another_moderator(self):
        case = self.add_case(6001, assigned_moderator_id=2001)
        snapshot = self.case_snapshot(case)
        with self.assertRaises(CaseAuthorizationError):
            assign_case(self.session, 6001, 2001, 2002)
        self.assertEqual(self.case_snapshot(case), snapshot)
        self.assertEqual(get_case_events(self.session, 6001), [])
        self.assert_no_pending_changes()

    def test_senior_moderator_can_take_over_another_moderators_case(self):
        case = self.add_case(
            6001,
            status="pending_review",
            priority="critical",
            assigned_moderator_id=2002,
        )
        result = assign_case(self.session, 6001, 2003, 2003)
        self.assertEqual(result.assigned_moderator_id, 2003)
        self.assertEqual(result.status, "pending_review")
        self.assertEqual(result.priority, "critical")
        event = get_case_events(self.session, 6001)[0]
        self.assertEqual(event.event_type, "case_assigned")
        self.assertEqual(event.moderator_id, 2003)
        self.assertEqual(
            event.details,
            {
                "previous_assigned_moderator_id": 2002,
                "assigned_moderator_id": 2003,
            },
        )

    def test_senior_moderator_can_reassign_to_third_moderator(self):
        self.add_case(6001, assigned_moderator_id=2002)
        result = assign_case(self.session, 6001, 2003, 2001)
        self.assertEqual(result.assigned_moderator_id, 2001)
        event = get_case_events(self.session, 6001)[0]
        self.assertEqual(event.moderator_id, 2003)
        self.assertEqual(
            event.details,
            {
                "previous_assigned_moderator_id": 2002,
                "assigned_moderator_id": 2001,
            },
        )

    def test_administrator_can_take_over_or_reassign_anothers_case(self):
        self.add_case(6001, assigned_moderator_id=2002)
        self.add_case(6002, assigned_moderator_id=2002)
        first = assign_case(self.session, 6001, 2005, 2005)
        second = assign_case(self.session, 6002, 2005, 2001)
        self.assertEqual(first.assigned_moderator_id, 2005)
        self.assertEqual(second.assigned_moderator_id, 2001)
        first_event = get_case_events(self.session, 6001)[0]
        second_event = get_case_events(self.session, 6002)[0]
        self.assertEqual(first_event.moderator_id, 2005)
        self.assertEqual(
            first_event.details,
            {
                "previous_assigned_moderator_id": 2002,
                "assigned_moderator_id": 2005,
            },
        )
        self.assertEqual(second_event.moderator_id, 2005)
        self.assertEqual(
            second_event.details,
            {
                "previous_assigned_moderator_id": 2002,
                "assigned_moderator_id": 2001,
            },
        )

    def test_repeated_assignment_to_same_assignee_is_noop(self):
        senior_case = self.add_case(6001, assigned_moderator_id=2002)
        senior_snapshot = self.case_snapshot(senior_case)
        result = assign_case(self.session, 6001, 2003, 2002)
        self.assertEqual(self.case_snapshot(result), senior_snapshot)
        self.assertEqual(get_case_events(self.session, 6001), [])

        own_case = self.add_case(6002, assigned_moderator_id=2001)
        own_snapshot = self.case_snapshot(own_case)
        result = assign_case(self.session, 6002, 2001, 2001)
        self.assertEqual(self.case_snapshot(result), own_snapshot)
        self.assertEqual(get_case_events(self.session, 6002), [])
        self.assert_no_pending_changes()

    def test_inactive_target_cannot_be_assigned(self):
        case = self.add_case(6001)
        snapshot = self.case_snapshot(case)
        with self.assertRaises(InvalidCaseError):
            assign_case(self.session, 6001, 2003, 2004)
        with self.assertRaises(InvalidCaseError):
            assign_case(self.session, 6001, 2005, 2006)
        self.assertEqual(self.case_snapshot(case), snapshot)
        self.assertEqual(get_case_events(self.session, 6001), [])
        self.assert_no_pending_changes()

    def test_missing_target_moderator_is_rejected(self):
        case = self.add_case(6001)
        snapshot = self.case_snapshot(case)
        with self.assertRaises(CaseModeratorNotFoundError):
            assign_case(self.session, 6001, 2003, 9999)
        self.assertEqual(self.case_snapshot(case), snapshot)
        self.assertEqual(get_case_events(self.session, 6001), [])
        self.assert_no_pending_changes()

    def test_missing_case_or_missing_or_inactive_actor_is_rejected(self):
        case = self.add_case(6001)
        snapshot = self.case_snapshot(case)
        with self.assertRaises(CaseNotFoundError):
            assign_case(self.session, 9999, 2003, 2001)
        with self.assertRaises(CaseModeratorNotFoundError):
            assign_case(self.session, 6001, 9999, 2001)
        with self.assertRaises(CaseAuthorizationError):
            assign_case(self.session, 6001, 2004, 2001)
        with self.assertRaises(CaseAuthorizationError):
            assign_case(self.session, 6001, 2006, 2001)
        self.assertEqual(self.case_snapshot(case), snapshot)
        self.assertEqual(get_case_events(self.session, 6001), [])
        self.assert_no_pending_changes()

    def test_invalid_id_types_are_rejected(self):
        case = self.add_case(6001)
        snapshot = self.case_snapshot(case)
        for bad_case_id in (True, False, "6001", None, 6001.0):
            with self.subTest(case_id=bad_case_id):
                with self.assertRaises(InvalidCaseError):
                    assign_case(self.session, bad_case_id, 2003, 2001)
        for bad_actor_id in (True, False, "2003", None, 2003.0):
            with self.subTest(actor_id=bad_actor_id):
                with self.assertRaises(InvalidCaseError):
                    assign_case(self.session, 6001, bad_actor_id, 2001)
        for bad_target_id in (True, False, "2001", None, 2001.0):
            with self.subTest(target_id=bad_target_id):
                with self.assertRaises(InvalidCaseError):
                    assign_case(self.session, 6001, 2003, bad_target_id)
        self.assertEqual(self.case_snapshot(case), snapshot)
        self.assertEqual(get_case_events(self.session, 6001), [])
        self.assert_no_pending_changes()

    def test_assignment_preserves_status_priority_reports_actions_users(self):
        case = self.add_case(
            6001,
            status="investigating",
            priority="critical",
            reports=[5001, 5002],
        )
        statuses_before = report_statuses(self.session)
        users_before = user_snapshots(self.session)
        result = assign_case(self.session, 6001, 2005, 2003)
        self.assertEqual(result.assigned_moderator_id, 2003)
        self.assertEqual(result.status, "investigating")
        self.assertEqual(result.priority, "critical")
        self.assertEqual(report_statuses(self.session), statuses_before)
        self.assertEqual(user_snapshots(self.session), users_before)
        self.assertEqual(action_count(self.session), 0)
        self.assertEqual(event_count(self.session), 1)
        self.assertIs(result, case)


class CaseUnassignmentTests(CaseManagementTestCase):
    def test_moderator_unassigns_own_case(self):
        case = self.add_case(
            6001,
            status="investigating",
            priority="high",
            assigned_moderator_id=2001,
            reports=[5001],
        )
        statuses_before = report_statuses(self.session)
        result = unassign_case(self.session, 6001, 2001)
        self.assertIs(result, case)
        self.assertIsNone(result.assigned_moderator_id)
        self.assertEqual(result.status, "investigating")
        self.assertEqual(result.priority, "high")
        self.assertIsNotNone(result.updated_at.tzinfo)
        self.assertEqual(result.updated_at.utcoffset().total_seconds(), 0)
        self.assertNotEqual(result.updated_at, CREATED_AT)
        self.assertEqual(report_statuses(self.session), statuses_before)
        self.assertEqual(action_count(self.session), 0)

        events = get_case_events(self.session, 6001)
        self.assertEqual(len(events), 1)
        event = events[0]
        self.assertEqual(event.case_id, 6001)
        self.assertEqual(event.moderator_id, 2001)
        self.assertEqual(event.event_type, "case_unassigned")
        self.assertEqual(
            event.details,
            {
                "previous_assigned_moderator_id": 2001,
                "assigned_moderator_id": None,
            },
        )
        self.assertEqual(
            set(event.details),
            {"previous_assigned_moderator_id", "assigned_moderator_id"},
        )
        self.assertEqual(event.created_at, result.updated_at)
        self.assertEqual(event.created_at.utcoffset().total_seconds(), 0)

    def test_moderator_cannot_unassign_another_moderators_case(self):
        case = self.add_case(6001, assigned_moderator_id=2002)
        snapshot = self.case_snapshot(case)
        with self.assertRaises(CaseAuthorizationError):
            unassign_case(self.session, 6001, 2001)
        self.assertEqual(self.case_snapshot(case), snapshot)
        self.assertEqual(get_case_events(self.session, 6001), [])
        self.assert_no_pending_changes()

    def test_senior_moderator_can_unassign_another_moderators_case(self):
        case = self.add_case(
            6001,
            status="pending_review",
            priority="high",
            assigned_moderator_id=2001,
            reports=[5001],
        )
        statuses_before = report_statuses(self.session)
        result = unassign_case(self.session, 6001, 2003)
        self.assertIs(result, case)
        self.assertIsNone(result.assigned_moderator_id)
        self.assertEqual(result.status, "pending_review")
        self.assertEqual(result.priority, "high")
        self.assertEqual(report_statuses(self.session), statuses_before)
        event = get_case_events(self.session, 6001)[0]
        self.assertEqual(event.moderator_id, 2003)
        self.assertEqual(event.event_type, "case_unassigned")
        self.assertEqual(
            event.details,
            {
                "previous_assigned_moderator_id": 2001,
                "assigned_moderator_id": None,
            },
        )

    def test_administrator_can_unassign_another_moderators_case(self):
        self.add_case(6001, assigned_moderator_id=2002)
        result = unassign_case(self.session, 6001, 2005)
        self.assertIsNone(result.assigned_moderator_id)
        event = get_case_events(self.session, 6001)[0]
        self.assertEqual(event.moderator_id, 2005)
        self.assertEqual(event.event_type, "case_unassigned")
        self.assertEqual(
            event.details,
            {
                "previous_assigned_moderator_id": 2002,
                "assigned_moderator_id": None,
            },
        )

    def test_unassigning_unassigned_case_is_noop(self):
        for index, actor_id in enumerate((2001, 2003, 2005)):
            case_id = 6001 + index
            case = self.add_case(case_id)
            snapshot = self.case_snapshot(case)
            result = unassign_case(self.session, case_id, actor_id)
            self.assertEqual(self.case_snapshot(result), snapshot)
            self.assertEqual(get_case_events(self.session, case_id), [])
        self.assert_no_pending_changes()

    def test_missing_case_or_missing_or_inactive_actor_is_rejected(self):
        case = self.add_case(6001, assigned_moderator_id=2001)
        snapshot = self.case_snapshot(case)
        with self.assertRaises(CaseNotFoundError):
            unassign_case(self.session, 9999, 2001)
        with self.assertRaises(CaseModeratorNotFoundError):
            unassign_case(self.session, 6001, 9999)
        with self.assertRaises(CaseAuthorizationError):
            unassign_case(self.session, 6001, 2004)
        with self.assertRaises(CaseAuthorizationError):
            unassign_case(self.session, 6001, 2006)
        self.assertEqual(self.case_snapshot(case), snapshot)
        self.assertEqual(get_case_events(self.session, 6001), [])
        self.assert_no_pending_changes()

    def test_invalid_id_types_are_rejected(self):
        case = self.add_case(6001, assigned_moderator_id=2001)
        snapshot = self.case_snapshot(case)
        for bad_case_id in (True, False, "6001", None, 6001.0):
            with self.subTest(case_id=bad_case_id):
                with self.assertRaises(InvalidCaseError):
                    unassign_case(self.session, bad_case_id, 2001)
        for bad_actor_id in (True, False, "2001", None, 2001.0):
            with self.subTest(actor_id=bad_actor_id):
                with self.assertRaises(InvalidCaseError):
                    unassign_case(self.session, 6001, bad_actor_id)
        self.assertEqual(self.case_snapshot(case), snapshot)
        self.assertEqual(get_case_events(self.session, 6001), [])
        self.assert_no_pending_changes()


class CaseStatusTests(CaseManagementTestCase):
    def test_transition_map_matches_requirements_exactly(self):
        self.assertEqual(
            ALLOWED_STATUS_TRANSITIONS,
            {
                "open": {"investigating"},
                "investigating": {"pending_review", "resolved"},
                "pending_review": {"investigating", "resolved"},
                "resolved": {"investigating", "closed"},
                "closed": {"investigating"},
            },
        )
        self.assertEqual(
            CASE_STATUSES,
            {
                "open",
                "investigating",
                "pending_review",
                "resolved",
                "closed",
            },
        )
        self.assertEqual(
            CASE_PRIORITIES, {"low", "normal", "high", "critical"}
        )

    def test_every_permitted_transition_succeeds_and_records_event(self):
        permitted = (
            ("open", "investigating"),
            ("investigating", "pending_review"),
            ("investigating", "resolved"),
            ("pending_review", "investigating"),
            ("pending_review", "resolved"),
            ("resolved", "investigating"),
            ("resolved", "closed"),
            ("closed", "investigating"),
        )
        for index, (current, target) in enumerate(permitted):
            with self.subTest(current=current, target=target):
                report_id = 7000 + index
                self.add_report_record(report_id)
                case_id = 6100 + index
                case = self.add_case(
                    case_id,
                    status=current,
                    priority="high",
                    assigned_moderator_id=2002,
                    reports=[report_id],
                )
                result = update_case_status(
                    self.session, case_id, 2001, target
                )
                self.assertIs(result, case)
                self.assertEqual(result.status, target)
                self.assertEqual(result.priority, "high")
                self.assertEqual(result.assigned_moderator_id, 2002)
                self.assertIsNotNone(result.updated_at.tzinfo)
                self.assertEqual(
                    result.updated_at.utcoffset().total_seconds(), 0
                )
                self.assertNotEqual(result.updated_at, CREATED_AT)
                stored_report = self.session.get(Report, report_id)
                self.assertEqual(stored_report.status, "pending")
                self.assertEqual(action_count(self.session), 0)

                events = get_case_events(self.session, case_id)
                self.assertEqual(len(events), 1)
                event = events[0]
                self.assertEqual(event.case_id, case_id)
                self.assertEqual(event.moderator_id, 2001)
                self.assertEqual(event.event_type, "status_changed")
                self.assertEqual(
                    event.details,
                    {
                        "previous_status": current,
                        "new_status": target,
                    },
                )
                self.assertEqual(
                    set(event.details), {"previous_status", "new_status"}
                )
                self.assertEqual(event.created_at, result.updated_at)
                self.assertEqual(
                    event.created_at.utcoffset().total_seconds(), 0
                )

    def test_full_lifecycle_chain_accumulates_chronological_events(self):
        self.add_report_record(7000)
        self.add_case(6100, reports=[7000])
        steps = (
            (2001, "investigating"),
            (2003, "pending_review"),
            (2005, "resolved"),
            (2001, "closed"),
            (2003, "investigating"),
        )
        for actor_id, new_status in steps:
            update_case_status(self.session, 6100, actor_id, new_status)
            self.assertEqual(
                self.session.get(InvestigationCase, 6100).status,
                new_status,
            )
            stored_report = self.session.get(Report, 7000)
            self.assertEqual(stored_report.status, "pending")
            self.assertEqual(action_count(self.session), 0)

        events = get_case_events(self.session, 6100)
        self.assertEqual(
            [event.event_type for event in events],
            ["status_changed"] * 5,
        )
        self.assertEqual(
            [event.moderator_id for event in events],
            [2001, 2003, 2005, 2001, 2003],
        )
        self.assertEqual(
            [event.details for event in events],
            [
                {
                    "previous_status": "open",
                    "new_status": "investigating",
                },
                {
                    "previous_status": "investigating",
                    "new_status": "pending_review",
                },
                {
                    "previous_status": "pending_review",
                    "new_status": "resolved",
                },
                {
                    "previous_status": "resolved",
                    "new_status": "closed",
                },
                {
                    "previous_status": "closed",
                    "new_status": "investigating",
                },
            ],
        )

    def test_every_forbidden_transition_is_rejected(self):
        transitions = []
        for current in sorted(CASE_STATUSES):
            for target in sorted(CASE_STATUSES):
                if target == current:
                    continue
                if target not in ALLOWED_STATUS_TRANSITIONS[current]:
                    transitions.append((current, target))
        self.assertEqual(len(transitions), 12)
        for index, (current, target) in enumerate(transitions):
            with self.subTest(current=current, target=target):
                report_id = 7200 + index
                self.add_report_record(report_id)
                case_id = 6200 + index
                case = self.add_case(
                    case_id, status=current, reports=[report_id]
                )
                snapshot = self.case_snapshot(case)
                with self.assertRaises(InvalidCaseTransitionError):
                    update_case_status(
                        self.session, case_id, 2001, target
                    )
                self.assertEqual(self.case_snapshot(case), snapshot)
                self.assertEqual(get_case_events(self.session, case_id), [])
                self.assertEqual(
                    self.session.get(Report, report_id).status, "pending"
                )
                self.assert_no_pending_changes()

    def test_same_status_update_is_noop_for_every_status(self):
        for index, status_value in enumerate(sorted(CASE_STATUSES)):
            with self.subTest(status=status_value):
                case_id = 6300 + index
                case = self.add_case(case_id, status=status_value)
                snapshot = self.case_snapshot(case)
                result = update_case_status(
                    self.session, case_id, 2001, status_value
                )
                self.assertEqual(self.case_snapshot(result), snapshot)
                self.assertEqual(get_case_events(self.session, case_id), [])
        self.assert_no_pending_changes()

    def test_resolving_or_closing_empty_case_is_rejected(self):
        cases = (
            ("investigating", "resolved"),
            ("pending_review", "resolved"),
            ("resolved", "closed"),
        )
        for index, (current, target) in enumerate(cases):
            with self.subTest(current=current, target=target):
                case_id = 6400 + index
                case = self.add_case(case_id, status=current)
                snapshot = self.case_snapshot(case)
                with self.assertRaises(InvalidCaseTransitionError):
                    update_case_status(
                        self.session, case_id, 2001, target
                    )
                self.assertEqual(self.case_snapshot(case), snapshot)
                self.assertEqual(get_case_events(self.session, case_id), [])
                self.assert_no_pending_changes()

    def test_status_change_does_not_modify_reports_actions_or_users(self):
        self.add_case(
            6001,
            status="investigating",
            priority="high",
            assigned_moderator_id=2002,
            reports=[5001, 5002],
        )
        statuses_before = report_statuses(self.session)
        users_before = user_snapshots(self.session)
        for target in ("pending_review", "resolved", "closed"):
            result = update_case_status(self.session, 6001, 2001, target)
            self.assertEqual(result.priority, "high")
            self.assertEqual(result.assigned_moderator_id, 2002)
            self.assertEqual(report_statuses(self.session), statuses_before)
            self.assertEqual(user_snapshots(self.session), users_before)
            self.assertEqual(action_count(self.session), 0)
        self.assertEqual(
            [event.event_type for event in get_case_events(self.session, 6001)],
            ["status_changed", "status_changed", "status_changed"],
        )

    def test_status_change_uses_explicit_actor_not_assignee(self):
        self.add_case(6001, assigned_moderator_id=2002)
        result = update_case_status(self.session, 6001, 2001, "investigating")
        self.assertEqual(result.assigned_moderator_id, 2002)
        event = get_case_events(self.session, 6001)[0]
        self.assertEqual(event.moderator_id, 2001)

    def test_status_validation_and_actor_errors_leave_state_unchanged(self):
        self.add_case(6001, reports=[5001])
        failures = (
            (
                CaseNotFoundError,
                (9999, 2001, "investigating"),
                "missing case",
            ),
            (
                CaseModeratorNotFoundError,
                (6001, 9999, "investigating"),
                "missing actor",
            ),
            (
                CaseAuthorizationError,
                (6001, 2004, "investigating"),
                "inactive moderator actor",
            ),
            (
                CaseAuthorizationError,
                (6001, 2006, "investigating"),
                "inactive senior actor",
            ),
            (
                InvalidCaseError,
                (6001, 2001, None),
                "none status",
            ),
            (
                InvalidCaseError,
                (6001, 2001, 123),
                "int status",
            ),
            (
                InvalidCaseError,
                (6001, 2001, True),
                "bool status",
            ),
            (
                InvalidCaseError,
                (6001, 2001, ["open"]),
                "list status",
            ),
            (
                InvalidCaseError,
                (6001, 2001, "archived"),
                "unsupported status",
            ),
            (
                InvalidCaseError,
                (6001, 2001, ""),
                "empty status",
            ),
            (
                InvalidCaseError,
                (True, 2001, "investigating"),
                "bool case id",
            ),
            (
                InvalidCaseError,
                ("6001", 2001, "investigating"),
                "str case id",
            ),
            (
                InvalidCaseError,
                (6001, True, "investigating"),
                "bool actor id",
            ),
            (
                InvalidCaseError,
                (6001, "2001", "investigating"),
                "str actor id",
            ),
        )
        for exception, arguments, label in failures:
            with self.subTest(case=label):
                with self.assertRaises(exception):
                    update_case_status(self.session, *arguments)
                stored = self.session.get(InvestigationCase, 6001)
                self.assertEqual(stored.status, "open")
                self.assertEqual(stored.updated_at, CREATED_AT)
                self.assertEqual(get_case_events(self.session, 6001), [])
                self.assert_no_pending_changes()


class CasePriorityTests(CaseManagementTestCase):
    def test_each_supported_priority_change_succeeds_and_records_event(self):
        changes = (
            ("normal", "low"),
            ("normal", "high"),
            ("normal", "critical"),
            ("high", "normal"),
        )
        for index, (previous, new) in enumerate(changes):
            with self.subTest(previous=previous, new=new):
                case_id = 6500 + index
                case = self.add_case(
                    case_id,
                    status="investigating",
                    assigned_moderator_id=2002,
                    priority=previous,
                )
                result = update_case_priority(
                    self.session, case_id, 2001, new
                )
                self.assertIs(result, case)
                self.assertEqual(result.priority, new)
                self.assertEqual(result.status, "investigating")
                self.assertEqual(result.assigned_moderator_id, 2002)
                self.assertIsNotNone(result.updated_at.tzinfo)
                self.assertEqual(
                    result.updated_at.utcoffset().total_seconds(), 0
                )
                self.assertNotEqual(result.updated_at, CREATED_AT)

                events = get_case_events(self.session, case_id)
                self.assertEqual(len(events), 1)
                event = events[0]
                self.assertEqual(event.case_id, case_id)
                self.assertEqual(event.moderator_id, 2001)
                self.assertEqual(event.event_type, "priority_changed")
                self.assertEqual(
                    event.details,
                    {
                        "previous_priority": previous,
                        "new_priority": new,
                    },
                )
                self.assertEqual(
                    set(event.details),
                    {"previous_priority", "new_priority"},
                )
                self.assertEqual(event.created_at, result.updated_at)
                self.assertEqual(
                    event.created_at.utcoffset().total_seconds(), 0
                )

    def test_same_priority_is_noop_for_every_priority(self):
        for index, priority in enumerate(sorted(CASE_PRIORITIES)):
            with self.subTest(priority=priority):
                case_id = 6600 + index
                case = self.add_case(case_id, priority=priority)
                snapshot = self.case_snapshot(case)
                result = update_case_priority(
                    self.session, case_id, 2001, priority
                )
                self.assertEqual(self.case_snapshot(result), snapshot)
                self.assertEqual(get_case_events(self.session, case_id), [])
        self.assert_no_pending_changes()

    def test_priority_change_preserves_status_reports_actions_users(self):
        self.add_case(
            6001,
            status="pending_review",
            priority="low",
            assigned_moderator_id=2002,
            reports=[5001],
        )
        statuses_before = report_statuses(self.session)
        users_before = user_snapshots(self.session)
        result = update_case_priority(self.session, 6001, 2005, "critical")
        self.assertEqual(result.priority, "critical")
        self.assertEqual(result.status, "pending_review")
        self.assertEqual(result.assigned_moderator_id, 2002)
        self.assertEqual(report_statuses(self.session), statuses_before)
        self.assertEqual(user_snapshots(self.session), users_before)
        self.assertEqual(action_count(self.session), 0)
        events = get_case_events(self.session, 6001)
        self.assertEqual([event.event_type for event in events], ["priority_changed"])
        self.assertEqual(events[0].moderator_id, 2005)

    def test_priority_validation_and_actor_errors_leave_state_unchanged(self):
        self.add_case(6001)
        failures = (
            (CaseNotFoundError, (9999, 2001, "high"), "missing case"),
            (
                CaseModeratorNotFoundError,
                (6001, 9999, "high"),
                "missing actor",
            ),
            (
                CaseAuthorizationError,
                (6001, 2004, "high"),
                "inactive moderator actor",
            ),
            (
                CaseAuthorizationError,
                (6001, 2006, "high"),
                "inactive senior actor",
            ),
            (InvalidCaseError, (6001, 2001, None), "none priority"),
            (InvalidCaseError, (6001, 2001, 123), "int priority"),
            (InvalidCaseError, (6001, 2001, True), "bool priority"),
            (InvalidCaseError, (6001, 2001, "urgent"), "unknown priority"),
            (InvalidCaseError, (6001, 2001, ""), "empty priority"),
            (InvalidCaseError, (6001, 2001, "NORMAL"), "case-sensitive priority"),
            (InvalidCaseError, (True, 2001, "high"), "bool case id"),
            (InvalidCaseError, ("6001", 2001, "high"), "str case id"),
            (InvalidCaseError, (6001, True, "high"), "bool actor id"),
            (InvalidCaseError, (6001, "2001", "high"), "str actor id"),
        )
        for exception, arguments, label in failures:
            with self.subTest(case=label):
                with self.assertRaises(exception):
                    update_case_priority(self.session, *arguments)
                stored = self.session.get(InvestigationCase, 6001)
                self.assertEqual(stored.priority, "normal")
                self.assertEqual(stored.status, "open")
                self.assertEqual(stored.updated_at, CREATED_AT)
                self.assertEqual(get_case_events(self.session, 6001), [])
                self.assert_no_pending_changes()


class CaseReadTests(CaseManagementTestCase):
    def test_get_case_returns_existing_case_without_creating_events(self):
        case = self.add_case(
            6001,
            description=None,
            status="investigating",
            priority="high",
            assigned_moderator_id=2002,
        )
        result = get_case(self.session, 6001)
        self.assertIs(result, case)
        self.assertEqual(self.case_snapshot(result), self.case_snapshot(case))
        self.assertEqual(event_count(self.session), 0)
        self.assert_no_pending_changes()

    def test_get_case_missing_or_invalid_id_is_rejected(self):
        with self.assertRaises(CaseNotFoundError):
            get_case(self.session, 9999)
        with self.assertRaises(CaseNotFoundError):
            get_case(self.session, 6001)
        for bad_case_id in (True, False, "6001", None, 6001.0):
            with self.subTest(case_id=bad_case_id):
                with self.assertRaises(InvalidCaseError):
                    get_case(self.session, bad_case_id)

    def test_get_cases_returns_empty_list_when_none(self):
        self.assertEqual(get_cases(self.session), [])

    def test_get_cases_orders_newest_first_with_id_tiebreaker(self):
        self.add_case(6001, created_at=CREATED_AT)
        self.add_case(6002, created_at=CREATED_AT)
        self.add_case(6003, created_at=LATER)
        self.add_case(6004, created_at=CREATED_AT - timedelta(days=1))
        self.assertEqual(
            [case.id for case in get_cases(self.session)],
            [6003, 6002, 6001, 6004],
        )

    def test_get_case_events_empty_for_existing_case_without_events(self):
        self.add_case(6001)
        self.assertEqual(get_case_events(self.session, 6001), [])

    def test_get_case_events_missing_or_invalid_case_is_not_empty_list(self):
        with self.assertRaises(CaseNotFoundError):
            get_case_events(self.session, 9999)
        for bad_case_id in (True, False, "6001", None, 6001.0):
            with self.subTest(case_id=bad_case_id):
                with self.assertRaises(InvalidCaseError):
                    get_case_events(self.session, bad_case_id)

    def test_get_case_events_chronological_with_id_tiebreaker_and_scope(self):
        self.add_case(6001)
        self.add_case(6002)
        later_event = case_event(
            case_id=6001,
            event_type="case_created",
            details={"title": "Later", "status": "open", "priority": "normal"},
            created_at=LATER,
        )
        self.session.add(later_event)
        self.session.flush()
        earlier_low = case_event(
            case_id=6001,
            event_type="report_added",
            details={"report_id": 5001},
            created_at=CREATED_AT,
        )
        earlier_high = case_event(
            case_id=6001,
            event_type="case_assigned",
            details={
                "previous_assigned_moderator_id": None,
                "assigned_moderator_id": 2001,
            },
            created_at=CREATED_AT,
        )
        other_case_event = case_event(
            case_id=6002,
            event_type="case_created",
            details={"title": "Other", "status": "open", "priority": "normal"},
            created_at=CREATED_AT,
        )
        self.session.add_all(
            [earlier_low, earlier_high, other_case_event]
        )
        self.session.commit()

        events = get_case_events(self.session, 6001)
        self.assertEqual(
            [event.id for event in events],
            [earlier_low.id, earlier_high.id, later_event.id],
        )
        self.assertEqual(
            [event.event_type for event in events],
            ["report_added", "case_assigned", "case_created"],
        )

    def test_read_operations_do_not_create_events_or_mutations(self):
        self.add_case(6001)
        counts_before = (
            case_count(self.session),
            association_count(self.session),
            event_count(self.session),
        )
        get_case(self.session, 6001)
        get_cases(self.session)
        get_case_events(self.session, 6001)
        self.assertEqual(
            (
                case_count(self.session),
                association_count(self.session),
                event_count(self.session),
            ),
            counts_before,
        )
        self.assert_no_pending_changes()
        self.assertEqual(
            self.session.get(InvestigationCase, 6001).updated_at,
            CREATED_AT,
        )


class CaseEventTests(CaseManagementTestCase):
    def test_all_mutation_events_satisfy_invariants(self):
        case = create_case(self.session, 2001, VALID_TITLE)
        add_report_to_case(self.session, case.id, 5001, 2002)
        assign_case(self.session, case.id, 2003, 2005)
        update_case_status(self.session, case.id, 2005, "investigating")
        update_case_priority(self.session, case.id, 2003, "high")
        unassign_case(self.session, case.id, 2005)

        events = get_case_events(self.session, case.id)
        self.assertEqual(
            [event.event_type for event in events],
            [
                "case_created",
                "report_added",
                "case_assigned",
                "status_changed",
                "priority_changed",
                "case_unassigned",
            ],
        )
        self.assertEqual(
            [event.moderator_id for event in events],
            [2001, 2002, 2003, 2005, 2003, 2005],
        )
        self.assertEqual(
            [event.details for event in events],
            [
                {
                    "title": VALID_TITLE,
                    "status": "open",
                    "priority": "normal",
                },
                {"report_id": 5001},
                {
                    "previous_assigned_moderator_id": None,
                    "assigned_moderator_id": 2005,
                },
                {
                    "previous_status": "open",
                    "new_status": "investigating",
                },
                {
                    "previous_priority": "normal",
                    "new_priority": "high",
                },
                {
                    "previous_assigned_moderator_id": 2005,
                    "assigned_moderator_id": None,
                },
            ],
        )
        self.assertEqual(
            [event.id for event in events], sorted(event.id for event in events)
        )
        timestamps = [event.created_at for event in events]
        self.assertEqual(timestamps, sorted(timestamps))
        for event in events:
            self.assertEqual(event.case_id, case.id)
            self.assertIsInstance(event.details, dict)
            self.assertIsNotNone(event.created_at.tzinfo)
            self.assertEqual(
                event.created_at.utcoffset().total_seconds(), 0
            )

    def test_noop_operations_do_not_create_events(self):
        case = create_case(self.session, 2001, VALID_TITLE)
        update_case_status(self.session, case.id, 2001, "open")
        update_case_priority(self.session, case.id, 2001, "normal")
        unassign_case(self.session, case.id, 2001)
        self.assertEqual(
            [event.event_type for event in get_case_events(self.session, case.id)],
            ["case_created"],
        )
        assign_case(self.session, case.id, 2001, 2001)
        assign_case(self.session, case.id, 2003, 2001)
        self.assertEqual(
            [event.event_type for event in get_case_events(self.session, case.id)],
            ["case_created", "case_assigned"],
        )
        unassign_case(self.session, case.id, 2001)
        unassign_case(self.session, case.id, 2003)
        self.assertEqual(
            [event.event_type for event in get_case_events(self.session, case.id)],
            ["case_created", "case_assigned", "case_unassigned"],
        )

    def test_rejected_operations_do_not_create_events(self):
        self.add_case(6001, assigned_moderator_id=2002)
        with self.assertRaises(InvalidCaseTransitionError):
            update_case_status(self.session, 6001, 2001, "closed")
        with self.assertRaises(InvalidCaseError):
            update_case_priority(self.session, 6001, 2001, "urgent")
        with self.assertRaises(CaseAuthorizationError):
            assign_case(self.session, 6001, 2001, 2001)
        with self.assertRaises(CaseAuthorizationError):
            unassign_case(self.session, 6001, 2001)
        with self.assertRaises(CaseReportNotFoundError):
            add_report_to_case(self.session, 6001, 9999, 2001)
        self.assertEqual(get_case_events(self.session, 6001), [])
        self.assertEqual(event_count(self.session), 0)

    def test_no_public_event_writer_or_mutator_functions(self):
        public_functions = [
            name
            for name in dir(case_service)
            if not name.startswith("_")
            and inspect.isfunction(getattr(case_service, name))
        ]
        event_names = [
            name for name in public_functions if "event" in name.lower()
        ]
        self.assertEqual(event_names, ["get_case_events"])
        forbidden = [
            name
            for name in public_functions
            if name.startswith(
                (
                    "create_event",
                    "record_event",
                    "update_event",
                    "delete_event",
                    "edit_event",
                    "remove_event",
                    "delete_",
                )
            )
        ]
        self.assertEqual(forbidden, [])


class CaseTransactionOwnershipTests(CaseManagementTestCase):
    def test_services_never_commit_rollback_or_close_caller_session(self):
        with patch.object(
            self.session,
            "commit",
            side_effect=AssertionError("service must not commit"),
        ), patch.object(
            self.session,
            "rollback",
            side_effect=AssertionError("service must not rollback"),
        ), patch.object(
            self.session,
            "close",
            side_effect=AssertionError("service must not close"),
        ):
            case = create_case(self.session, 2001, VALID_TITLE)
            add_report_to_case(self.session, case.id, 5001, 2001)
            assign_case(self.session, case.id, 2003, 2002)
            update_case_status(self.session, case.id, 2001, "investigating")
            update_case_priority(self.session, case.id, 2005, "high")
            unassign_case(self.session, case.id, 2005)
            read_case = get_case(self.session, case.id)
            self.assertEqual(read_case.id, case.id)
            self.assertIsNotNone(get_cases(self.session))
            events = get_case_events(self.session, case.id)
            self.assertEqual(len(events), 6)
            self.assertTrue(self.session.in_transaction())
            self.assertEqual(read_case.assigned_moderator_id, None)
            self.assertEqual(read_case.status, "investigating")
            self.assertEqual(read_case.priority, "high")

    def test_committed_records_visible_from_fresh_session(self):
        case = create_case(self.session, 2001, VALID_TITLE)
        add_report_to_case(self.session, case.id, 5001, 2002)
        assign_case(self.session, case.id, 2003, 2002)
        update_case_status(self.session, case.id, 2005, "investigating")
        update_case_priority(self.session, case.id, 2001, "critical")
        unassign_case(self.session, case.id, 2005)
        self.session.commit()

        fresh = self.open_session()
        stored = get_case(fresh, case.id)
        self.assertEqual(stored.status, "investigating")
        self.assertEqual(stored.priority, "critical")
        self.assertIsNone(stored.assigned_moderator_id)
        self.assertEqual(stored.created_by_moderator_id, 2001)
        self.assertEqual(association_count(fresh), 1)
        self.assertEqual(
            case_report_repository.get_case_report_by_report_id(
                fresh, 5001
            ).case_id,
            case.id,
        )
        events = get_case_events(fresh, case.id)
        self.assertEqual(
            [event.event_type for event in events],
            [
                "case_created",
                "report_added",
                "case_assigned",
                "status_changed",
                "priority_changed",
                "case_unassigned",
            ],
        )
        self.assertEqual(
            [event.moderator_id for event in events],
            [2001, 2002, 2003, 2005, 2001, 2005],
        )
        self.assertEqual(events[2].details, {
            "previous_assigned_moderator_id": None,
            "assigned_moderator_id": 2002,
        })
        self.assertEqual(events[-1].details, {
            "previous_assigned_moderator_id": 2002,
            "assigned_moderator_id": None,
        })

    def test_rollback_removes_created_case_and_event(self):
        create_case(self.session, 2001, VALID_TITLE)
        self.session.rollback()

        fresh = self.open_session()
        self.assertEqual(case_count(fresh), 0)
        self.assertEqual(event_count(fresh), 0)

    def test_rollback_removes_association_and_event(self):
        self.add_case(6001)
        add_report_to_case(self.session, 6001, 5001, 2001)
        self.session.rollback()

        fresh = self.open_session()
        self.assertEqual(association_count(fresh), 0)
        self.assertEqual(event_count(fresh), 0)
        self.assertEqual(
            fresh.get(InvestigationCase, 6001).status, "open"
        )
        self.assertEqual(fresh.get(Report, 5001).status, "pending")

    def test_rollback_restores_assignment_and_removes_event(self):
        self.add_case(6001)
        assign_case(self.session, 6001, 2001, 2001)
        self.session.rollback()

        fresh = self.open_session()
        stored = fresh.get(InvestigationCase, 6001)
        self.assertIsNone(stored.assigned_moderator_id)
        self.assertEqual(stored.updated_at, CREATED_AT)
        self.assertEqual(get_case_events(fresh, 6001), [])

    def test_rollback_restores_unassignment_and_removes_event(self):
        self.add_case(6001, assigned_moderator_id=2001)
        unassign_case(self.session, 6001, 2001)
        self.session.rollback()

        fresh = self.open_session()
        stored = fresh.get(InvestigationCase, 6001)
        self.assertEqual(stored.assigned_moderator_id, 2001)
        self.assertEqual(stored.updated_at, CREATED_AT)
        self.assertEqual(get_case_events(fresh, 6001), [])

    def test_rollback_restores_status_and_removes_event(self):
        self.add_case(6001, reports=[5001])
        update_case_status(self.session, 6001, 2001, "investigating")
        self.session.rollback()

        fresh = self.open_session()
        stored = fresh.get(InvestigationCase, 6001)
        self.assertEqual(stored.status, "open")
        self.assertEqual(stored.updated_at, CREATED_AT)
        self.assertEqual(get_case_events(fresh, 6001), [])

    def test_rollback_restores_priority_and_removes_event(self):
        self.add_case(6001)
        update_case_priority(self.session, 6001, 2001, "high")
        self.session.rollback()

        fresh = self.open_session()
        stored = fresh.get(InvestigationCase, 6001)
        self.assertEqual(stored.priority, "normal")
        self.assertEqual(stored.updated_at, CREATED_AT)
        self.assertEqual(get_case_events(fresh, 6001), [])

    def test_event_creation_failure_leaves_each_mutation_rollbackable(self):
        self.add_case(6001)
        self.add_case(6002)
        self.add_case(6003, assigned_moderator_id=2001)
        self.add_case(6004, reports=[5001])
        self.add_case(6005)
        fixture_cases = case_count(self.session)

        def failing_event(*args, **kwargs):
            raise RuntimeError("simulated event failure")

        with patch.object(
            case_service.case_event_repository,
            "create_case_event",
            side_effect=failing_event,
        ):
            with self.assertRaisesRegex(
                RuntimeError, "simulated event failure"
            ):
                create_case(self.session, 2001, "Failure case")
            self.session.rollback()
            fresh = self.open_session()
            self.assertEqual(case_count(fresh), fixture_cases)
            self.assertEqual(event_count(fresh), 0)

            with self.assertRaisesRegex(
                RuntimeError, "simulated event failure"
            ):
                add_report_to_case(self.session, 6001, 5002, 2001)
            self.session.rollback()
            fresh = self.open_session()
            self.assertEqual(association_count(fresh), 1)
            self.assertEqual(event_count(fresh), 0)

            with self.assertRaisesRegex(
                RuntimeError, "simulated event failure"
            ):
                assign_case(self.session, 6002, 2001, 2001)
            self.session.rollback()
            fresh = self.open_session()
            self.assertIsNone(
                fresh.get(InvestigationCase, 6002).assigned_moderator_id
            )
            self.assertEqual(
                fresh.get(InvestigationCase, 6002).updated_at, CREATED_AT
            )
            self.assertEqual(event_count(fresh), 0)

            with self.assertRaisesRegex(
                RuntimeError, "simulated event failure"
            ):
                unassign_case(self.session, 6003, 2001)
            self.session.rollback()
            fresh = self.open_session()
            self.assertEqual(
                fresh.get(InvestigationCase, 6003).assigned_moderator_id,
                2001,
            )
            self.assertEqual(
                fresh.get(InvestigationCase, 6003).updated_at, CREATED_AT
            )
            self.assertEqual(event_count(fresh), 0)

            with self.assertRaisesRegex(
                RuntimeError, "simulated event failure"
            ):
                update_case_status(self.session, 6004, 2001, "investigating")
            self.session.rollback()
            fresh = self.open_session()
            self.assertEqual(
                fresh.get(InvestigationCase, 6004).status, "open"
            )
            self.assertEqual(
                fresh.get(InvestigationCase, 6004).updated_at, CREATED_AT
            )
            self.assertEqual(event_count(fresh), 0)

            with self.assertRaisesRegex(
                RuntimeError, "simulated event failure"
            ):
                update_case_priority(self.session, 6005, 2001, "high")
            self.session.rollback()
            fresh = self.open_session()
            self.assertEqual(
                fresh.get(InvestigationCase, 6005).priority, "normal"
            )
            self.assertEqual(
                fresh.get(InvestigationCase, 6005).updated_at, CREATED_AT
            )
            self.assertEqual(event_count(fresh), 0)

    def test_unique_violation_propagates_without_partial_event(self):
        self.add_case(6001)
        self.add_case(6002)
        add_report_to_case(self.session, 6001, 5001, 2001)
        self.session.commit()
        self.assertEqual(association_count(self.session), 1)
        self.assertEqual(event_count(self.session), 1)

        with patch.object(
            case_service.case_report_repository,
            "get_case_report_by_report_id",
            return_value=None,
        ):
            with self.assertRaises(IntegrityError):
                add_report_to_case(self.session, 6002, 5001, 2001)
        self.session.rollback()

        fresh = self.open_session()
        self.assertEqual(association_count(fresh), 1)
        self.assertEqual(event_count(fresh), 1)
        stored_association = fresh.get(CaseReport, 1)
        self.assertEqual(stored_association.case_id, 6001)
        self.assertEqual(stored_association.report_id, 5001)
        stored_event = fresh.get(CaseEvent, 1)
        self.assertEqual(stored_event.case_id, 6001)
        self.assertEqual(stored_event.event_type, "report_added")
        self.assertEqual(stored_event.details, {"report_id": 5001})

    def test_rejected_operations_leave_existing_records_unchanged(self):
        case = self.add_case(
            6001,
            status="investigating",
            priority="high",
            assigned_moderator_id=2002,
            reports=[5001],
        )
        snapshot = self.case_snapshot(case)
        association_snapshot = case_report_repository.get_reports_for_case(
            self.session, 6001
        )
        with self.assertRaises(InvalidCaseTransitionError):
            update_case_status(self.session, 6001, 2001, "open")
        with self.assertRaises(InvalidCaseError):
            update_case_priority(self.session, 6001, 2001, "none")
        with self.assertRaises(CaseAuthorizationError):
            assign_case(self.session, 6001, 2001, 2001)
        with self.assertRaises(CaseAuthorizationError):
            unassign_case(self.session, 6001, 2001)
        with self.assertRaises(CaseReportAlreadyLinkedError):
            add_report_to_case(self.session, 6001, 5001, 2001)
        self.assertEqual(self.case_snapshot(case), snapshot)
        self.assertEqual(
            [
                row.id
                for row in case_report_repository.get_reports_for_case(
                    self.session, 6001
                )
            ],
            [row.id for row in association_snapshot],
        )
        self.assertEqual(get_case_events(self.session, 6001), [])
        self.assert_no_pending_changes()


if __name__ == "__main__":
    unittest.main()
