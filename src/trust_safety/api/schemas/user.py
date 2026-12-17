"""Response schema for users."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    country: str
    account_status: str
    warnings_count: int
    bans_count: int
    is_banned: bool
    created_at: datetime
