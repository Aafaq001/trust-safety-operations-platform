"""Moderation decision business rules.

Part 3 records a moderator's decision on an assigned ``under_review`` report.
The service validates who may decide, under which report state, and with what
reason, then moves the report to its resulting workflow status.

The decision itself, the reason and when it was made are NOT stored on the
report; they belong to the moderation action record arriving in Part 4. Only
``report["status"]`` changes here. Changes are in-memory only, and the seed
JSON files are never written.

A moderator decision of ``dismissal`` is distinct from the ``dismissed``
report status it produces; the decision type and the resulting status are
kept apart deliberately so history can record both later.
"""

from __future__ import annotations

from trust_safety.data_loader import Record, load_moderators, load_reports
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
    report_id: int,
    moderator_id: int,
    decision: str,
    reason: str,
) -> Record:
    """Record ``decision`` by an active, assigned moderator on a report.

    Returns the updated report. Raises :class:`ReportNotFoundError` or
    :class:`ModeratorNotFoundError` for unknown IDs, and
    :class:`DecisionError` when the moderator is inactive, the report is not
    assigned to that moderator, the report is not ``under_review``, the
    decision is unsupported, or the reason is empty.

    Validation completes before any mutation, so a rejected decision leaves
    the report exactly as it was.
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

    _validate_decision(report, moderator, decision, reason)

    report["status"] = DECISION_OUTCOMES[decision]
    return report


def _validate_decision(
    report: Record, moderator: Record, decision: str, reason: str
) -> None:
    if not moderator.get("is_active"):
        raise DecisionError(
            f"Moderator {moderator['id']} is inactive and cannot make decisions."
        )

    assignee = report.get("assigned_moderator_id")
    if assignee is None:
        raise DecisionError(f"Report {report['id']} is not assigned to any moderator.")
    if assignee != moderator["id"]:
        raise DecisionError(
            f"Report {report['id']} is assigned to moderator {assignee}, "
            f"not {moderator['id']}."
        )

    status = report.get("status")
    if status != "under_review":
        raise DecisionError(
            f"Report {report['id']} must be under review to receive a decision "
            f"(current status: {status!r})."
        )

    if decision not in DECISION_OUTCOMES:
        raise DecisionError(
            f"Unsupported decision {decision!r}. "
            f"Expected one of: {sorted(DECISION_OUTCOMES)}."
        )

    if not reason.strip():
        raise DecisionError("A decision requires a non-empty reason.")
