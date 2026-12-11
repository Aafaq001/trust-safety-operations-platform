"""Database access for moderators.

Inactive moderators are returned like any other record: choosing who may act
is a service rule, not a storage rule.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from trust_safety.db.models import Moderator


def create_moderator(session: Session, moderator: Moderator) -> Moderator:
    """Add ``moderator`` and flush it into the caller's transaction."""
    session.add(moderator)
    session.flush()
    return moderator


def get_moderator_by_id(session: Session, moderator_id: int) -> Moderator | None:
    """Return the moderator with ``moderator_id``, or ``None`` when absent."""
    return session.scalars(
        select(Moderator).where(Moderator.id == moderator_id)
    ).one_or_none()


def get_moderator_by_username(
    session: Session, username: str
) -> Moderator | None:
    """Return the moderator with the exact username, or ``None``."""
    return session.scalars(
        select(Moderator).where(Moderator.username == username)
    ).one_or_none()


def list_moderators(session: Session) -> list[Moderator]:
    """Return every moderator, active or not, ordered by ID ascending."""
    return list(session.scalars(select(Moderator).order_by(Moderator.id)).all())
