"""Moderation decision business rules, backed by the database.

The service validates who may decide, under which report state, and with what
reason, then moves the report to its resulting workflow status. Records come
from the repositories; the caller supplies the session and owns the
transaction. The service never commits or closes that session.

The decision, the reason and when it was made are NOT stored on the report;
they belong to the moderation action record. Only ``report.status`` changes
here. A decision of ``dismissal`` is distinct from the ``dismissed`` status it
produces.
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from trust_safety.db.models import Moderator, Report
from trust_safety.repositories import moderator_repository, report_repository
from trust_safety.services.assignment_service import (
    ModeratorNotFoundError,
    ReportNotFoundError,
)

DECISION_OUTCOMES = {
    "warning": "resolved",
    "suspension": "resolved",
    "ban": "resolved",
    "dismissal": "dismissed",
}


class DecisionError(Exception):
    """Raised when a business rule prevents recording a moderation decision."""


def make_decision(
    session: Session,
    report_id: int,
    moderator_id: int,
    decision: str,
    reason: str,
) -> Report:
    """Record ``decision`` by an active, assigned moderator on a report.

    Returns the updated ORM report. Raises :class:`ReportNotFoundError` or
    :class:`ModeratorNotFoundError` for unknown IDs, and
    :class:`DecisionError` when the moderator is inactive, the report is not
    assigned to that moderator, the report is not ``under_review``, the
    decision is unsupported, or the reason is empty.

    Validation completes before any mutation, so a rejected decision leaves
    the stored report exactly as it was.
    """
    report = report_repository.get_report_by_id(session, report_id)
    if report is None:
        raise ReportNotFoundError(f"Report {report_id} does not exist.")

    moderator = moderator_repository.get_moderator_by_id(session, moderator_id)
    if moderator is None:
        raise ModeratorNotFoundError(f"Moderator {moderator_id} does not exist.")

    _validate_decision(report, moderator, decision, reason)

    report.status = DECISION_OUTCOMES[decision]
    session.flush()
    return report


def _validate_decision(
    report: Report, moderator: Moderator, decision: str, reason: str
) -> None:
    if not moderator.is_active:
        raise DecisionError(
            f"Moderator {moderator.id} is inactive and cannot make decisions."
        )

    assignee = report.assigned_moderator_id
    if assignee is None:
        raise DecisionError(f"Report {report.id} is not assigned to any moderator.")
    if assignee != moderator.id:
        raise DecisionError(
            f"Report {report.id} is assigned to moderator {assignee}, "
            f"not {moderator.id}."
        )

    if report.status != "under_review":
        raise DecisionError(
            f"Report {report.id} must be under review to receive a decision "
            f"(current status: {report.status!r})."
        )

    if decision not in DECISION_OUTCOMES:
        raise DecisionError(
            f"Unsupported decision {decision!r}. "
            f"Expected one of: {sorted(DECISION_OUTCOMES)}."
        )

    if not reason.strip():
        raise DecisionError("A decision requires a non-empty reason.")
