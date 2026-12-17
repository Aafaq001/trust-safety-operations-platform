"""Response schema for moderators."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict


class ModeratorResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    display_name: str
    email: str
    role: str
    is_active: bool
    created_at: datetime
