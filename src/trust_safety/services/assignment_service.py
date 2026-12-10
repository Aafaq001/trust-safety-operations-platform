"""Report assignment business rules.

Part 2 implements an in-memory workflow. The service validates the report and
moderator returned by :mod:`trust_safety.data_loader`, then updates the
report dictionary. Changes are observable only in the returned report and are
not persisted; the seed JSON files are never written. Persistent storage
arrives in a later milestone.

Validation always completes before any field is changed, so a rejected
assignment leaves the report exactly as it was.
"""

from __future__ import annotations

from trust_safety.data_loader import Record, load_moderators, load_reports

ASSIGNABLE_STATUS = "pending"


class AssignmentError(Exception):
    """Raised when a business rule prevents a report assignment."""


class ReportNotFoundError(Exception):
    """Raised when no report exists with the requested ID."""


class ModeratorNotFoundError(Exception):
    """Raised when no moderator exists with the requested ID."""


def assign_report(report_id: int, moderator_id: int) -> Record:
    """Assign a pending, unassigned report to an active moderator.

    Returns the updated report. Raises :class:`ReportNotFoundError` or
    :class:`ModeratorNotFoundError` for unknown IDs, and
    :class:`AssignmentError` when the report's status or assignee, or the
    moderator's activity, violates the assignment rules.
    """
    reports = load_reports()
    moderators = load_moderators()

    report = next((item for item in reports if item.get("id") == report_id), None)
    if report is None:
        raise ReportNotFoundError(f"Report {report_id} does not exist.")

    moderator = next(
        (item for item in moderators if item.get("id") == moderator_id), None
    )
    if moderator is None:
        raise ModeratorNotFoundError(f"Moderator {moderator_id} does not exist.")

    _validate_assignment(report, moderator)

    report["assigned_moderator_id"] = moderator_id
    report["status"] = "under_review"
    return report


def _validate_assignment(report: Record, moderator: Record) -> None:
    assignee = report.get("assigned_moderator_id")
    if assignee is not None:
        raise AssignmentError(
            f"Report {report['id']} is already assigned to moderator {assignee}."
        )

    status = report.get("status")
    if status == "under_review":
        raise AssignmentError(f"Report {report['id']} is already under review.")
    if status in ("resolved", "dismissed"):
        raise AssignmentError(
            f"Report {report['id']} has status {status!r} and cannot be assigned."
        )
    if status != ASSIGNABLE_STATUS:
        raise AssignmentError(
            f"Report {report['id']} has unexpected status {status!r}."
        )

    if not moderator.get("is_active"):
        raise AssignmentError(
            f"Moderator {moderator['id']} is inactive and cannot receive assignments."
        )
