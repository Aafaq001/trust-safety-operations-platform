"""Response schema for moderation actions."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict


class ModerationActionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    moderator_id: int
    report_id: int | None
    action: str
    reason: str
    created_at: datetime
