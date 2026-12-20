"""Database access for case-report associations.

The interface is append-only: associations are created and read through the
caller-owned session and are never updated or deleted here. The database's
unique constraint on ``report_id`` remains the final safeguard against linking
one report to more than one case.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from trust_safety.db.models import CaseReport


def create_case_report(
    session: Session, case_report: CaseReport
) -> CaseReport:
    """Add ``case_report`` and flush it into the caller's transaction."""
    session.add(case_report)
    session.flush()
    return case_report


def get_case_report_by_report_id(
    session: Session, report_id: int
) -> CaseReport | None:
    """Return the association for ``report_id``, or ``None`` when absent."""
    return session.scalars(
        select(CaseReport).where(CaseReport.report_id == report_id)
    ).one_or_none()


def get_reports_for_case(
    session: Session, case_id: int
) -> list[CaseReport]:
    """Return a case's report associations, oldest first, ID tie-breaker."""
    return list(
        session.scalars(
            select(CaseReport)
            .where(CaseReport.case_id == case_id)
            .order_by(CaseReport.added_at, CaseReport.id)
        ).all()
    )
