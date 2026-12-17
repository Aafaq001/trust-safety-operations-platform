"""Read-only user endpoints: authenticated moderators only."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from trust_safety.api.dependencies import (
    AUTHENTICATION_RESPONSES,
    get_current_moderator,
    get_session,
)
from trust_safety.api.schemas.report import ReportResponse
from trust_safety.api.schemas.user import UserResponse
from trust_safety.db.models import Moderator, Report, User
from trust_safety.repositories import report_repository, user_repository

router = APIRouter(prefix="/users", tags=["Users"])


@router.get(
    "",
    response_model=list[UserResponse],
    responses=AUTHENTICATION_RESPONSES,
)
def list_users(
    _current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> list[User]:
    """Return every user ordered by ID ascending."""
    return user_repository.list_users(session)


@router.get(
    "/{user_id}",
    response_model=UserResponse,
    responses=AUTHENTICATION_RESPONSES,
)
def get_user(
    user_id: int,
    _current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> User:
    """Return one user, or 404 when it does not exist."""
    user = user_repository.get_user_by_id(session, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    return user


@router.get(
    "/{user_id}/reports",
    response_model=list[ReportResponse],
    responses=AUTHENTICATION_RESPONSES,
)
def get_user_reports(
    user_id: int,
    _current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> list[Report]:
    """Return reports where the user is the reporter or the reported user."""
    if user_repository.get_user_by_id(session, user_id) is None:
        raise HTTPException(status_code=404, detail="User not found")
    return report_repository.get_reports_for_user(session, user_id)
