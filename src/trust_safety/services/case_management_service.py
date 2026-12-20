"""Case-management business rules, backed by the database.

The caller supplies the session and owns the transaction; this service never
commits, rolls back or closes it. Each successful mutation records exactly one
``CaseEvent`` in the same transaction, using the explicit actor moderator ID
supplied by the authenticated API layer. Events are append-only and event
construction is private to this module.

Assignment events use the schema's existing ``case_assigned`` and
``case_unassigned`` event types because the database CHECK constraint permits
those rather than a combined ``assignment_changed`` type. Their details record
both ``previous_assigned_moderator_id`` and ``assigned_moderator_id``.
"""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy.orm import Session

from trust_safety.db.models import CaseEvent, CaseReport, InvestigationCase
from trust_safety.repositories import (
    case_event_repository,
    case_report_repository,
    investigation_case_repository,
    moderator_repository,
    report_repository,
)

CASE_STATUSES = {
    "open",
    "investigating",
    "pending_review",
    "resolved",
    "closed",
}
CASE_PRIORITIES = {"low", "normal", "high", "critical"}
ALLOWED_STATUS_TRANSITIONS = {
    "open": {"investigating"},
    "investigating": {"pending_review", "resolved"},
    "pending_review": {"investigating", "resolved"},
    "resolved": {"investigating", "closed"},
    "closed": {"investigating"},
}
_ASSIGNMENT_OVERRIDE_ROLES = {"senior_moderator", "administrator"}
_REPORT_REQUIRED_STATUSES = {"resolved", "closed"}


class CaseManagementError(Exception):
    """Base exception for case-management errors."""


class CaseNotFoundError(CaseManagementError):
    """The requested case does not exist."""


class CaseReportNotFoundError(CaseManagementError):
    """The requested report does not exist."""


class CaseModeratorNotFoundError(CaseManagementError):
    """The requested moderator does not exist."""


class InvalidCaseError(CaseManagementError):
    """Case input or a case attribute is invalid."""


class InvalidCaseTransitionError(CaseManagementError):
    """The requested status transition is not permitted."""


class CaseReportAlreadyLinkedError(CaseManagementError):
    """The report is already associated with this case."""


class ReportAlreadyInAnotherCaseError(CaseManagementError):
    """The report is already associated with a different case."""


class CaseAuthorizationError(CaseManagementError):
    """The actor is not authorized to perform the operation."""


def create_case(
    session: Session,
    actor_moderator_id: int,
    title: str,
    description: str | None = None,
    priority: str = "normal",
) -> InvestigationCase:
    """Validate and create an open case with its ``case_created`` event.

    Nothing is written if validation fails. The caller must commit or roll
    back.
    """
    _validate_create_case_types(
        actor_moderator_id, title, description, priority
    )
    actor = _get_active_actor(session, actor_moderator_id)

    if not title.strip():
        raise InvalidCaseError("A case requires a non-empty title.")
    if description is not None and not description.strip():
        raise InvalidCaseError(
            "Case description must be null or a non-empty string."
        )
    if priority not in CASE_PRIORITIES:
        raise InvalidCaseError(
            f"Unsupported case priority {priority!r}. "
            f"Expected one of: {sorted(CASE_PRIORITIES)}."
        )

    now = datetime.now(timezone.utc)
    case = InvestigationCase(
        title=title,
        description=description,
        status="open",
        priority=priority,
        assigned_moderator_id=None,
        created_by_moderator_id=actor.id,
        created_at=now,
        updated_at=now,
    )
    investigation_case_repository.create_case(session, case)
    _record_event(
        session,
        case.id,
        actor.id,
        "case_created",
        {
            "title": case.title,
            "status": case.status,
            "priority": case.priority,
        },
        now,
    )
    return case


def add_report_to_case(
    session: Session,
    case_id: int,
    report_id: int,
    actor_moderator_id: int,
) -> CaseReport:
    """Associate an existing report with an existing case.

    Rejects duplicate or cross-case associations before creating anything and
    records a ``report_added`` event. Neither the case status nor the report
    status is changed.
    """
    _require_int(case_id, "case_id")
    _require_int(report_id, "report_id")
    _require_int(actor_moderator_id, "actor_moderator_id")

    case = _require_case(session, case_id)
    report = report_repository.get_report_by_id(session, report_id)
    if report is None:
        raise CaseReportNotFoundError(f"Report {report_id} does not exist.")
    actor = _get_active_actor(session, actor_moderator_id)

    existing = case_report_repository.get_case_report_by_report_id(
        session, report.id
    )
    if existing is not None:
        if existing.case_id == case.id:
            raise CaseReportAlreadyLinkedError(
                f"Report {report.id} is already associated with case "
                f"{case.id}."
            )
        raise ReportAlreadyInAnotherCaseError(
            f"Report {report.id} is already associated with case "
            f"{existing.case_id}."
        )

    now = datetime.now(timezone.utc)
    case_report = CaseReport(
        case_id=case.id,
        report_id=report.id,
        added_by_moderator_id=actor.id,
        added_at=now,
    )
    case_report_repository.create_case_report(session, case_report)
    _record_event(
        session,
        case.id,
        actor.id,
        "report_added",
        {"report_id": report.id},
        now,
    )
    return case_report


def assign_case(
    session: Session,
    case_id: int,
    actor_moderator_id: int,
    target_moderator_id: int,
) -> InvestigationCase:
    """Assign a case to an active moderator under the role permissions.

    Regular moderators may only assign an unassigned case to themselves and
    cannot take over another moderator's case. Senior moderators and
    administrators may assign any case to any active moderator. Reassigning
    the current assignee is a no-op without an event.
    """
    _require_int(case_id, "case_id")
    _require_int(actor_moderator_id, "actor_moderator_id")
    _require_int(target_moderator_id, "target_moderator_id")

    case = _require_case(session, case_id)
    actor = _get_active_actor(session, actor_moderator_id)
    target = moderator_repository.get_moderator_by_id(
        session, target_moderator_id
    )
    if target is None:
        raise CaseModeratorNotFoundError(
            f"Moderator {target_moderator_id} does not exist."
        )
    if not target.is_active:
        raise InvalidCaseError(
            f"Moderator {target_moderator_id} is inactive and cannot be "
            "assigned to a case."
        )

    current = case.assigned_moderator_id
    _authorize_assignment(actor, target, current)

    if target.id == current:
        return case

    now = datetime.now(timezone.utc)
    case.assigned_moderator_id = target.id
    case.updated_at = now
    investigation_case_repository.update_case(session, case)
    _record_event(
        session,
        case.id,
        actor.id,
        "case_assigned",
        {
            "previous_assigned_moderator_id": current,
            "assigned_moderator_id": target.id,
        },
        now,
    )
    return case


def unassign_case(
    session: Session,
    case_id: int,
    actor_moderator_id: int,
) -> InvestigationCase:
    """Clear a case's assigned moderator and record the change.

    Unassigning an already unassigned case is a no-op without an event.
    Regular moderators may unassign only their own cases; senior moderators
    and administrators may unassign any case.
    """
    _require_int(case_id, "case_id")
    _require_int(actor_moderator_id, "actor_moderator_id")

    case = _require_case(session, case_id)
    actor = _get_active_actor(session, actor_moderator_id)

    current = case.assigned_moderator_id
    if current is None:
        return case
    if (
        actor.role not in _ASSIGNMENT_OVERRIDE_ROLES
        and current != actor.id
    ):
        raise CaseAuthorizationError(
            f"Moderator {actor.id} cannot unassign case {case.id} from "
            f"moderator {current}."
        )

    now = datetime.now(timezone.utc)
    case.assigned_moderator_id = None
    case.updated_at = now
    investigation_case_repository.update_case(session, case)
    _record_event(
        session,
        case.id,
        actor.id,
        "case_unassigned",
        {
            "previous_assigned_moderator_id": current,
            "assigned_moderator_id": None,
        },
        now,
    )
    return case


def update_case_status(
    session: Session,
    case_id: int,
    actor_moderator_id: int,
    new_status: str,
) -> InvestigationCase:
    """Move a case through the permitted status transitions.

    Setting the current status is a no-op without an event. Resolving or
    closing requires at least one associated report. No report or user state
    is changed.
    """
    _require_int(case_id, "case_id")
    _require_int(actor_moderator_id, "actor_moderator_id")
    if not isinstance(new_status, str):
        raise InvalidCaseError("new_status must be a string.")

    case = _require_case(session, case_id)
    _get_active_actor(session, actor_moderator_id)

    if new_status not in CASE_STATUSES:
        raise InvalidCaseError(
            f"Unsupported case status {new_status!r}. "
            f"Expected one of: {sorted(CASE_STATUSES)}."
        )
    if new_status == case.status:
        return case
    allowed = ALLOWED_STATUS_TRANSITIONS.get(case.status, set())
    if new_status not in allowed:
        raise InvalidCaseTransitionError(
            f"Case {case.id} cannot transition from {case.status!r} to "
            f"{new_status!r}."
        )
    if new_status in _REPORT_REQUIRED_STATUSES:
        associations = case_report_repository.get_reports_for_case(
            session, case.id
        )
        if not associations:
            raise InvalidCaseTransitionError(
                f"Case {case.id} cannot transition to {new_status!r} without "
                "at least one associated report."
            )

    previous_status = case.status
    now = datetime.now(timezone.utc)
    case.status = new_status
    case.updated_at = now
    investigation_case_repository.update_case(session, case)
    _record_event(
        session,
        case.id,
        actor_moderator_id,
        "status_changed",
        {
            "previous_status": previous_status,
            "new_status": new_status,
        },
        now,
    )
    return case


def update_case_priority(
    session: Session,
    case_id: int,
    actor_moderator_id: int,
    new_priority: str,
) -> InvestigationCase:
    """Change a case's priority without affecting its status or reports.

    Setting the current priority is a no-op without an event.
    """
    _require_int(case_id, "case_id")
    _require_int(actor_moderator_id, "actor_moderator_id")
    if not isinstance(new_priority, str):
        raise InvalidCaseError("new_priority must be a string.")

    case = _require_case(session, case_id)
    _get_active_actor(session, actor_moderator_id)

    if new_priority not in CASE_PRIORITIES:
        raise InvalidCaseError(
            f"Unsupported case priority {new_priority!r}. "
            f"Expected one of: {sorted(CASE_PRIORITIES)}."
        )
    if new_priority == case.priority:
        return case

    previous_priority = case.priority
    now = datetime.now(timezone.utc)
    case.priority = new_priority
    case.updated_at = now
    investigation_case_repository.update_case(session, case)
    _record_event(
        session,
        case.id,
        actor_moderator_id,
        "priority_changed",
        {
            "previous_priority": previous_priority,
            "new_priority": new_priority,
        },
        now,
    )
    return case


def get_case(session: Session, case_id: int) -> InvestigationCase:
    """Return one case or raise :class:`CaseNotFoundError`."""
    _require_int(case_id, "case_id")
    return _require_case(session, case_id)


def get_cases(session: Session) -> list[InvestigationCase]:
    """Return every case, newest first, with ID descending as tie-breaker."""
    return investigation_case_repository.get_cases(session)


def get_case_events(session: Session, case_id: int) -> list[CaseEvent]:
    """Return one case's events oldest first, or raise if the case is absent.

    An existing case with no events returns an empty list.
    """
    _require_int(case_id, "case_id")
    case = _require_case(session, case_id)
    return case_event_repository.get_events_for_case(session, case.id)


def _validate_create_case_types(
    actor_moderator_id: int,
    title: str,
    description: str | None,
    priority: str,
) -> None:
    _require_int(actor_moderator_id, "actor_moderator_id")
    if not isinstance(title, str):
        raise InvalidCaseError("title must be a string.")
    if description is not None and not isinstance(description, str):
        raise InvalidCaseError("description must be a string or None.")
    if not isinstance(priority, str):
        raise InvalidCaseError("priority must be a string.")


def _require_int(value: object, name: str) -> None:
    # bool is a subclass of int, so bools must be excluded explicitly.
    if isinstance(value, bool) or not isinstance(value, int):
        raise InvalidCaseError(f"{name} must be an integer.")


def _require_case(session: Session, case_id: int) -> InvestigationCase:
    case = investigation_case_repository.get_case_by_id(session, case_id)
    if case is None:
        raise CaseNotFoundError(f"Case {case_id} does not exist.")
    return case


def _get_active_actor(session: Session, moderator_id: int):
    moderator = moderator_repository.get_moderator_by_id(
        session, moderator_id
    )
    if moderator is None:
        raise CaseModeratorNotFoundError(
            f"Moderator {moderator_id} does not exist."
        )
    if not moderator.is_active:
        raise CaseAuthorizationError(
            f"Moderator {moderator_id} is inactive and cannot perform case "
            "management operations."
        )
    return moderator


def _authorize_assignment(actor, target, current_assigned_moderator_id):
    if actor.role in _ASSIGNMENT_OVERRIDE_ROLES:
        return
    if current_assigned_moderator_id is None:
        if target.id == actor.id:
            return
        raise CaseAuthorizationError(
            f"Moderator {actor.id} cannot assign an unassigned case to "
            f"moderator {target.id}."
        )
    if current_assigned_moderator_id == actor.id:
        if target.id == actor.id:
            return
        raise CaseAuthorizationError(
            f"Moderator {actor.id} cannot assign a case to another moderator."
        )
    raise CaseAuthorizationError(
        f"Moderator {actor.id} cannot take over or reassign a case assigned "
        f"to moderator {current_assigned_moderator_id}."
    )


def _record_event(
    session: Session,
    case_id: int,
    actor_moderator_id: int,
    event_type: str,
    details: dict,
    created_at: datetime,
) -> CaseEvent:
    event = CaseEvent(
        case_id=case_id,
        moderator_id=actor_moderator_id,
        event_type=event_type,
        details=dict(details),
        created_at=created_at,
    )
    return case_event_repository.create_case_event(session, event)
