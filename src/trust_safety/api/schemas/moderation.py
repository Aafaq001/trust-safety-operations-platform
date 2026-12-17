"""Request and response schemas for the moderation workflow endpoint."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from trust_safety.api.schemas.moderation_action import ModerationActionResponse
from trust_safety.api.schemas.report import ReportResponse

ModerationDecision = Literal["warning", "suspension", "ban", "dismissal"]


class ModerationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    moderator_id: int = Field(gt=0)
    decision: ModerationDecision
    reason: str

    @field_validator("reason")
    @classmethod
    def _reason_must_not_be_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("reason must contain non-whitespace text")
        return value


class ModerationWorkflowResponse(BaseModel):
    report: ReportResponse
    action: ModerationActionResponse
