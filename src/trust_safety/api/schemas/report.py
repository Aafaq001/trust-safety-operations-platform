"""Response schema for reports."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict


class ReportResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    reporter_id: int
    reported_user_id: int
    category: str
    description: str
    severity: str
    status: str
    assigned_moderator_id: int | None
    created_at: datetime
