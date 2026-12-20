"""Database access for investigation cases.

Cases are created and updated through the caller-owned session, which owns the
transaction and is never committed or closed here. Listing returns newest
cases first with the ID as a deterministic tie-breaker.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from trust_safety.db.models import InvestigationCase


def create_case(
    session: Session, case: InvestigationCase
) -> InvestigationCase:
    """Add ``case`` and flush it into the caller's transaction."""
    session.add(case)
    session.flush()
    return case


def get_case_by_id(
    session: Session, case_id: int
) -> InvestigationCase | None:
    """Return the case with ``case_id``, or ``None`` when absent."""
    return session.scalars(
        select(InvestigationCase).where(InvestigationCase.id == case_id)
    ).one_or_none()


def get_cases(session: Session) -> list[InvestigationCase]:
    """Return every case, newest first, with ID descending as tie-breaker."""
    return list(
        session.scalars(
            select(InvestigationCase).order_by(
                InvestigationCase.created_at.desc(),
                InvestigationCase.id.desc(),
            )
        ).all()
    )


def update_case(
    session: Session, case: InvestigationCase
) -> InvestigationCase:
    """Flush changes on an existing case into the caller's transaction."""
    session.add(case)
    session.flush()
    return case
