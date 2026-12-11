"""Database access for moderation actions.

The interface is append-only: there are deliberately no update or delete
functions. New rows are created by the database, which assigns their IDs.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from trust_safety.db.models import ModerationAction


def create_moderation_action(
    session: Session, action: ModerationAction
) -> ModerationAction:
    """Add ``action`` and flush it so the database-assigned ID is available."""
    session.add(action)
    session.flush()
    return action


def get_action_by_id(
    session: Session, action_id: int
) -> ModerationAction | None:
    """Return the action with ``action_id``, or ``None`` when absent."""
    return session.scalars(
        select(ModerationAction).where(ModerationAction.id == action_id)
    ).one_or_none()


def get_actions_for_user(
    session: Session, user_id: int
) -> list[ModerationAction]:
    """Return one user's actions, oldest first, with ID as tie-breaker."""
    return list(
        session.scalars(
            select(ModerationAction)
            .where(ModerationAction.user_id == user_id)
            .order_by(ModerationAction.created_at, ModerationAction.id)
        ).all()
    )


def list_actions(session: Session) -> list[ModerationAction]:
    """Return every action, oldest first, with ID as tie-breaker."""
    return list(
        session.scalars(
            select(ModerationAction).order_by(
                ModerationAction.created_at, ModerationAction.id
            )
        ).all()
    )
