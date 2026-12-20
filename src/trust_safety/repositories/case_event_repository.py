"""Database access for case events.

The interface is append-only: events are created and read through the
caller-owned session, which owns the transaction and is never committed or
closed here. There are deliberately no update or delete functions.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from trust_safety.db.models import CaseEvent


def create_case_event(
    session: Session, event: CaseEvent
) -> CaseEvent:
    """Add ``event`` and flush it into the caller's transaction."""
    session.add(event)
    session.flush()
    return event


def get_events_for_case(
    session: Session, case_id: int
) -> list[CaseEvent]:
    """Return a case's events, oldest first, with ID as tie-breaker."""
    return list(
        session.scalars(
            select(CaseEvent)
            .where(CaseEvent.case_id == case_id)
            .order_by(CaseEvent.created_at, CaseEvent.id)
        ).all()
    )
