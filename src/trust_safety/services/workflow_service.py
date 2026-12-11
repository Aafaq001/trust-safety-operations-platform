"""One atomic moderation workflow across assignment, decision and audit.

The workflow service owns the transaction boundary: it wraps the three
lower-level services in a single ``session.begin()`` block, so either all
three changes commit together or an exception rolls back everything. It
does not duplicate any validation, and it never closes the caller's
session. The caller must supply a session with no active transaction.
"""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.orm import Session

from trust_safety.db.models import ModerationAction, Report
from trust_safety.services.action_history_service import record_moderation_action
from trust_safety.services.assignment_service import assign_report
from trust_safety.services.decision_service import make_decision


@dataclass(frozen=True)
class ModerationWorkflowResult:
    """Final report state plus the audit record created for it."""

    report: Report
    action: ModerationAction


def process_report(
    session: Session,
    report_id: int,
    moderator_id: int,
    decision: str,
    reason: str,
) -> ModerationWorkflowResult:
    """Assign, decide and record the audit action in one transaction.

    Commits when all three succeed, rolls back and re-raises the original
    exception otherwise. ``session`` must have no active transaction.
    """
    with session.begin():
        assigned_report = assign_report(session, report_id, moderator_id)
        decided_report = make_decision(
            session, report_id, moderator_id, decision, reason
        )
        action = record_moderation_action(
            session,
            assigned_report.reported_user_id,
            moderator_id,
            decision,
            reason,
            report_id=report_id,
        )

    return ModerationWorkflowResult(report=decided_report, action=action)
