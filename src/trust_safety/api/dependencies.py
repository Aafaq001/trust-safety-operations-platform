"""Request-scoped dependencies: database session and authenticated moderator.

``get_session`` manages session lifecycle only: one session per request,
closed when the request finishes or raises. It never commits or rolls back.
The investigation and case routes own the request-level transaction and commit
once after a successful mutation; services and repositories never commit,
roll back or close the caller's session. The existing moderation workflow
retains its own internal transaction ownership.

``get_current_moderator`` turns the bearer access token into an active
``Moderator`` row. HTTP bearer authentication is documented in OpenAPI with
``HTTPBearer``; callers obtain the token from the JSON login endpoint and send
it as ``Authorization: Bearer <token>``. The dependency depends on
``get_session`` so the endpoint, the authentication check and the workflow
share one request-scoped session.
"""

from __future__ import annotations

from collections.abc import Generator

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from trust_safety.auth.token import TokenError, decode_access_token
from trust_safety.db.models import Moderator
from trust_safety.repositories import moderator_repository

NOT_AUTHENTICATED_DETAIL = "Not authenticated"
INVALID_TOKEN_DETAIL = "Invalid or expired access token."
INACTIVE_MODERATOR_DETAIL = "Moderator account is inactive."

AUTHENTICATION_RESPONSES: dict[int, dict[str, str]] = {
    401: {
        "description": (
            "Missing, invalid or expired access token, or the authenticated "
            "moderator no longer exists"
        )
    },
    403: {"description": "Authenticated moderator account is inactive"},
}

http_bearer = HTTPBearer(auto_error=False)


def get_session(request: Request) -> Generator[Session, None, None]:
    """Yield a session from the app's factory and always close it."""
    session_factory = request.app.state.session_factory
    session = session_factory()
    try:
        yield session
    finally:
        session.close()


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def get_current_moderator(
    session: Session = Depends(get_session),
    credentials: HTTPAuthorizationCredentials | None = Depends(http_bearer),
) -> Moderator:
    """Return the active moderator identified by the bearer token.

    Missing or non-bearer Authorization headers, invalid or expired tokens,
    unusable subjects and moderators that no longer exist all return a generic
    401. Inactive moderators return 403. Signing-secret misconfiguration is
    not an authentication failure and propagates as a server error.
    """
    if credentials is None:
        raise _unauthorized(NOT_AUTHENTICATED_DETAIL)
    try:
        moderator_id = decode_access_token(credentials.credentials)
    except TokenError as error:
        raise _unauthorized(INVALID_TOKEN_DETAIL) from error

    moderator = moderator_repository.get_moderator_by_id(session, moderator_id)
    if moderator is None:
        raise _unauthorized(INVALID_TOKEN_DETAIL)
    if not moderator.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=INACTIVE_MODERATOR_DETAIL,
        )
    return moderator
