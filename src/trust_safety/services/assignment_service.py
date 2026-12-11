"""Report assignment business rules, backed by the database.

Records come from the repositories; the caller supplies the session and owns
the transaction. Validation always completes before any field changes, so a
rejected assignment leaves the stored report exactly as it was. The service
never commits or closes the caller's session.
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from trust_safety.db.models import Moderator, Report
from trust_safety.repositories import moderator_repository, report_repository

ASSIGNABLE_STATUS = "pending"


class AssignmentError(Exception):
    """Raised when a business rule prevents a report assignment."""


class ReportNotFoundError(Exception):
    """Raised when no report exists with the requested ID."""


class ModeratorNotFoundError(Exception):
    """Raised when no moderator exists with the requested ID."""


def assign_report(session: Session, report_id: int, moderator_id: int) -> Report:
    """Assign a pending, unassigned report to an active moderator.

    Returns the updated ORM report. Raises :class:`ReportNotFoundError` or
    :class:`ModeratorNotFoundError` for unknown IDs, and
    :class:`AssignmentError` when the report's status or assignee, or the
    moderator's activity, violates the assignment rules.
    """
    report = report_repository.get_report_by_id(session, report_id)
    if report is None:
        raise ReportNotFoundError(f"Report {report_id} does not exist.")

    moderator = moderator_repository.get_moderator_by_id(session, moderator_id)
    if moderator is None:
        raise ModeratorNotFoundError(f"Moderator {moderator_id} does not exist.")

    _validate_assignment(report, moderator)

    report.assigned_moderator_id = moderator_id
    report.status = "under_review"
    session.flush()
    return report


def _validate_assignment(report: Report, moderator: Moderator) -> None:
    if report.assigned_moderator_id is not None:
        raise AssignmentError(
            f"Report {report.id} is already assigned to moderator "
            f"{report.assigned_moderator_id}."
        )

    if report.status == "under_review":
        raise AssignmentError(f"Report {report.id} is already under review.")
    if report.status in ("resolved", "dismissed"):
        raise AssignmentError(
            f"Report {report.id} has status {report.status!r} and cannot be "
            "assigned."
        )
    if report.status != ASSIGNABLE_STATUS:
        raise AssignmentError(
            f"Report {report.id} has unexpected status {report.status!r}."
        )

    if not moderator.is_active:
        raise AssignmentError(
            f"Moderator {moderator.id} is inactive and cannot receive "
            "assignments."
        )
