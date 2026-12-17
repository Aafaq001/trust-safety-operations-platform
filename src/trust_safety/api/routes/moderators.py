"""Read-only moderator endpoints: authenticated moderators only.

All moderators are listed, including inactive ones: eligibility to act is a
service-layer rule, not a read-model filter.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from trust_safety.api.dependencies import (
    AUTHENTICATION_RESPONSES,
    get_current_moderator,
    get_session,
)
from trust_safety.api.schemas.moderator import ModeratorResponse
from trust_safety.db.models import Moderator
from trust_safety.repositories import moderator_repository

router = APIRouter(prefix="/moderators", tags=["Moderators"])


@router.get(
    "",
    response_model=list[ModeratorResponse],
    responses=AUTHENTICATION_RESPONSES,
)
def list_moderators(
    _current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> list[Moderator]:
    """Return every moderator, active or not, ordered by ID ascending."""
    return moderator_repository.list_moderators(session)


@router.get(
    "/{moderator_id}",
    response_model=ModeratorResponse,
    responses=AUTHENTICATION_RESPONSES,
)
def get_moderator(
    moderator_id: int,
    _current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> Moderator:
    """Return one moderator, or 404 when it does not exist."""
    moderator = moderator_repository.get_moderator_by_id(session, moderator_id)
    if moderator is None:
        raise HTTPException(status_code=404, detail="Moderator not found")
    return moderator
