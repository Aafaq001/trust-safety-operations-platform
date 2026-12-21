"""Request and response schemas for investigation notes and evidence."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, field_validator

EvidenceType = Literal["url", "text_reference", "external_reference"]


class InvestigationNoteCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content: str

    @field_validator("content")
    @classmethod
    def _content_must_not_be_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("content must contain non-whitespace text")
        return value


class InvestigationNoteRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    report_id: int
    moderator_id: int
    content: str
    created_at: datetime


class ReportEvidenceCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    evidence_type: EvidenceType
    reference: str
    description: str

    @field_validator("reference", "description")
    @classmethod
    def _text_must_not_be_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("field must contain non-whitespace text")
        return value


class ReportEvidenceRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    report_id: int
    submitted_by_moderator_id: int
    evidence_type: str
    reference: str
    description: str
    created_at: datetime
