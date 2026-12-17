"""Moderator login service: verify credentials and issue an access token."""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.orm import Session

from trust_safety.auth.password import verify_password
from trust_safety.auth.token import create_access_token
from trust_safety.db.models import Moderator
from trust_safety.repositories import credential_repository, moderator_repository

GENERIC_AUTH_FAILURE = "Invalid username or password."


class AuthenticationError(Exception):
    """Raised when a login attempt fails; always carries a generic message."""


@dataclass(frozen=True)
class IssuedAccessToken:
    """Bearer token returned after a successful login."""

    access_token: str
    token_type: str = "bearer"


def authenticate_moderator(
    session: Session, username: str, password: str
) -> IssuedAccessToken:
    """Verify ``username``/``password`` and return a signed access token.

    Unknown usernames, moderators without a credential, wrong passwords,
    blank input and inactive accounts all raise :class:`AuthenticationError`
    with the same message, so a caller cannot tell which check failed. The
    database is only read, never modified. Raises ``TokenConfigurationError``
    when the signing secret is missing or insecure.
    """
    moderator = _verified_moderator(session, username, password)
    return IssuedAccessToken(access_token=create_access_token(moderator.id))


def _verified_moderator(
    session: Session, username: str, password: str
) -> Moderator:
    if not isinstance(username, str) or not isinstance(password, str):
        raise AuthenticationError(GENERIC_AUTH_FAILURE)
    if not username.strip() or not password.strip():
        raise AuthenticationError(GENERIC_AUTH_FAILURE)
    moderator = moderator_repository.get_moderator_by_username(
        session, username
    )
    if moderator is None:
        raise AuthenticationError(GENERIC_AUTH_FAILURE)
    credential = credential_repository.get_credential_by_moderator_id(
        session, moderator.id
    )
    if credential is None:
        raise AuthenticationError(GENERIC_AUTH_FAILURE)
    if not verify_password(password, credential.password_hash):
        raise AuthenticationError(GENERIC_AUTH_FAILURE)
    if not moderator.is_active:
        raise AuthenticationError(GENERIC_AUTH_FAILURE)
    return moderator
