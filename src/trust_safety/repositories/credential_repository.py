"""Database access for moderator credentials.

Each moderator has at most one credential row holding an Argon2 password
hash. Password hashing and verification belong to the auth layer; this
repository only reads and writes rows through a caller-supplied session and
never commits or closes it.
"""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from trust_safety.db.models import ModeratorCredential


def create_credential(
    session: Session, moderator_id: int, password_hash: str
) -> ModeratorCredential:
    """Add a credential for ``moderator_id`` and flush it into the transaction.

    The database rejects a second credential for the same moderator, a
    nonexistent moderator and a blank hash with ``IntegrityError`` on flush.
    """
    credential = ModeratorCredential(
        moderator_id=moderator_id,
        password_hash=password_hash,
        created_at=datetime.now(timezone.utc),
    )
    session.add(credential)
    session.flush()
    return credential


def get_credential_by_moderator_id(
    session: Session, moderator_id: int
) -> ModeratorCredential | None:
    """Return the credential for ``moderator_id``, or ``None`` when absent."""
    return session.scalars(
        select(ModeratorCredential).where(
            ModeratorCredential.moderator_id == moderator_id
        )
    ).one_or_none()
