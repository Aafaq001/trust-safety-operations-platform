"""Database access for report evidence references.

The interface is append-only: there are deliberately no update or delete
functions. Evidence records are added through the caller-owned session, which
owns the transaction and is never committed or closed here.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from trust_safety.db.models import ReportEvidence


def create_report_evidence(
    session: Session, evidence: ReportEvidence
) -> ReportEvidence:
    """Add ``evidence`` and flush it into the caller's transaction."""
    session.add(evidence)
    session.flush()
    return evidence


def get_evidence_by_id(
    session: Session, evidence_id: int
) -> ReportEvidence | None:
    """Return the evidence with ``evidence_id``, or ``None`` when absent."""
    return session.scalars(
        select(ReportEvidence).where(ReportEvidence.id == evidence_id)
    ).one_or_none()


def get_evidence_for_report(
    session: Session, report_id: int
) -> list[ReportEvidence]:
    """Return one report's evidence, oldest first, with ID as tie-breaker."""
    return list(
        session.scalars(
            select(ReportEvidence)
            .where(ReportEvidence.report_id == report_id)
            .order_by(ReportEvidence.created_at, ReportEvidence.id)
        ).all()
    )


def list_evidence(session: Session) -> list[ReportEvidence]:
    """Return every evidence record, oldest first, with ID as tie-breaker."""
    return list(
        session.scalars(
            select(ReportEvidence).order_by(
                ReportEvidence.created_at, ReportEvidence.id
            )
        ).all()
    )
