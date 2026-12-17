"""JWT access-token creation and validation.

Configuration:
- ``TRUST_SAFETY_JWT_SECRET`` (environment variable) is the HMAC signing
  secret. It must contain at least 32 characters; a missing or weak secret
  raises :class:`TokenConfigurationError` instead of falling back to a
  default, so tokens are never signed with a guessable key.
- The signing algorithm is fixed to HS256. Validation only accepts that
  algorithm and ignores the algorithm named in the incoming token header.
- Tokens expire 30 minutes after issue and carry only ``sub`` (the moderator
  ID as a decimal string) and ``exp``. No personal data is placed in the
  payload.
"""

from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone

import jwt

JWT_SECRET_ENV = "TRUST_SAFETY_JWT_SECRET"
JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_LIFETIME = timedelta(minutes=30)
MIN_SECRET_LENGTH = 32


class TokenConfigurationError(Exception):
    """Raised when the JWT signing secret is missing or insecure."""


class TokenError(Exception):
    """Raised when an access token is missing, malformed, invalid or expired."""


def get_jwt_secret() -> str:
    """Return the configured signing secret or fail safely.

    The environment is read on every call so tests and deployments can
    rotate the secret without re-importing the module.
    """
    secret = os.environ.get(JWT_SECRET_ENV)
    if not isinstance(secret, str) or not secret.strip():
        raise TokenConfigurationError(
            f"{JWT_SECRET_ENV} is not set. Configure a strong random secret "
            "before issuing or validating access tokens."
        )
    secret = secret.strip()
    if len(secret) < MIN_SECRET_LENGTH:
        raise TokenConfigurationError(
            f"{JWT_SECRET_ENV} must be at least {MIN_SECRET_LENGTH} "
            "characters long."
        )
    return secret


def create_access_token(
    moderator_id: int,
    *,
    expires_delta: timedelta | None = None,
    now: datetime | None = None,
) -> str:
    """Return a signed JWT whose subject is ``moderator_id``.

    ``now`` and ``expires_delta`` exist for deterministic tests and default
    to the current UTC time and the 30-minute access-token lifetime.
    """
    if (
        isinstance(moderator_id, bool)
        or not isinstance(moderator_id, int)
        or moderator_id <= 0
    ):
        raise ValueError("moderator_id must be a positive integer")
    issued_at = datetime.now(timezone.utc) if now is None else now
    if issued_at.tzinfo is None:
        raise ValueError("now must be timezone-aware")
    lifetime = ACCESS_TOKEN_LIFETIME if expires_delta is None else expires_delta
    payload = {
        "sub": str(moderator_id),
        "exp": issued_at + lifetime,
    }
    return jwt.encode(payload, get_jwt_secret(), algorithm=JWT_ALGORITHM)


def decode_access_token(token: str) -> int:
    """Validate ``token`` and return the moderator ID from its ``sub`` claim.

    Raises :class:`TokenError` for malformed, tampered, expired or wrongly
    signed tokens, tokens missing ``exp``/``sub``, or subjects that are not a
    canonical positive decimal integer. Raises :class:`TokenConfigurationError`
    when the signing secret itself is not configured safely.
    """
    if not isinstance(token, str) or not token.strip():
        raise TokenError("Invalid or expired access token.")
    secret = get_jwt_secret()
    try:
        payload = jwt.decode(
            token,
            secret,
            algorithms=[JWT_ALGORITHM],
            options={"require": ["exp", "sub"]},
        )
    except jwt.PyJWTError as error:
        raise TokenError("Invalid or expired access token.") from error
    subject = payload.get("sub")
    if (
        not isinstance(subject, str)
        or not subject.isascii()
        or not subject.isdigit()
        or subject.startswith("0")
    ):
        raise TokenError("Invalid or expired access token.")
    return int(subject)
