"""Database access for investigation notes.

The interface is append-only: there are deliberately no update or delete
functions. Notes are added through the caller-owned session, which owns the
transaction and is never committed or closed here.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from trust_safety.db.models import InvestigationNote


def create_investigation_note(
    session: Session, note: InvestigationNote
) -> InvestigationNote:
    """Add ``note`` and flush it into the caller's transaction."""
    session.add(note)
    session.flush()
    return note


def get_note_by_id(
    session: Session, note_id: int
) -> InvestigationNote | None:
    """Return the note with ``note_id``, or ``None`` when absent."""
    return session.scalars(
        select(InvestigationNote).where(InvestigationNote.id == note_id)
    ).one_or_none()


def get_notes_for_report(
    session: Session, report_id: int
) -> list[InvestigationNote]:
    """Return one report's notes, oldest first, with ID as tie-breaker."""
    return list(
        session.scalars(
            select(InvestigationNote)
            .where(InvestigationNote.report_id == report_id)
            .order_by(InvestigationNote.created_at, InvestigationNote.id)
        ).all()
    )


def list_notes(session: Session) -> list[InvestigationNote]:
    """Return every note, oldest first, with ID as tie-breaker."""
    return list(
        session.scalars(
            select(InvestigationNote).order_by(
                InvestigationNote.created_at, InvestigationNote.id
            )
        ).all()
    )
