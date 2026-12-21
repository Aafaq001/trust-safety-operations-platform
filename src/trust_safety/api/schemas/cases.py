"""Request and response schemas for cases, associations and events."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

CasePriority = Literal["low", "normal", "high", "critical"]
CaseStatus = Literal[
    "open",
    "investigating",
    "pending_review",
    "resolved",
    "closed",
]
PositiveId = Annotated[int, Field(strict=True, gt=0)]


class InvestigationCaseCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str
    description: str | None = None
    priority: CasePriority = "normal"

    @field_validator("title")
    @classmethod
    def _title_must_not_be_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("title must contain non-whitespace text")
        return value

    @field_validator("description")
    @classmethod
    def _description_must_be_null_or_nonblank(
        cls, value: str | None
    ) -> str | None:
        if value is not None and not value.strip():
            raise ValueError(
                "description must be null or contain non-whitespace text"
            )
        return value


class InvestigationCaseRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    description: str | None
    status: str
    priority: str
    assigned_moderator_id: int | None
    created_by_moderator_id: int
    created_at: datetime
    updated_at: datetime


class CaseReportCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    report_id: PositiveId


class CaseReportRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    case_id: int
    report_id: int
    added_by_moderator_id: int
    added_at: datetime


class CaseAssignmentUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    target_moderator_id: PositiveId


class CaseStatusUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: CaseStatus


class CasePriorityUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    priority: CasePriority


class CaseEventRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    case_id: int
    moderator_id: int
    event_type: str
    details: dict
    created_at: datetime
