"""Read-only moderation history endpoints.

The audit trail is append-only, so no update or delete routes exist here.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from trust_safety.api.dependencies import get_session
from trust_safety.api.schemas.moderation_action import ModerationActionResponse
from trust_safety.db.models import ModerationAction
from trust_safety.repositories import moderation_action_repository, user_repository

router = APIRouter(prefix="/users", tags=["Moderation Actions"])


@router.get(
    "/{user_id}/moderation-actions",
    response_model=list[ModerationActionResponse],
)
def get_user_moderation_actions(
    user_id: int, session: Session = Depends(get_session)
) -> list[ModerationAction]:
    """Return one user's moderation actions, oldest first."""
    if user_repository.get_user_by_id(session, user_id) is None:
        raise HTTPException(status_code=404, detail="User not found")
    return moderation_action_repository.get_actions_for_user(session, user_id)
