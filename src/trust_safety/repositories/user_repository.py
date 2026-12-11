"""Database access for users.

Only reads and writes records; account rules stay in the services. Username
lookup uses SQLite's default BINARY collation, so it is case-sensitive.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from trust_safety.db.models import User


def create_user(session: Session, user: User) -> User:
    """Add ``user`` and flush it into the caller's transaction."""
    session.add(user)
    session.flush()
    return user


def get_user_by_id(session: Session, user_id: int) -> User | None:
    """Return the user with ``user_id``, or ``None`` when absent."""
    return session.scalars(select(User).where(User.id == user_id)).one_or_none()


def get_user_by_username(session: Session, username: str) -> User | None:
    """Return the user with the exact username, or ``None``; case-sensitive."""
    return session.scalars(
        select(User).where(User.username == username)
    ).one_or_none()


def list_users(session: Session) -> list[User]:
    """Return every user ordered by ID ascending."""
    return list(session.scalars(select(User).order_by(User.id)).all())
