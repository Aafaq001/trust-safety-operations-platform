"""Read-only report endpoints: authenticated moderators only."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from trust_safety.api.dependencies import (
    AUTHENTICATION_RESPONSES,
    get_current_moderator,
    get_session,
)
from trust_safety.api.schemas.report import ReportResponse
from trust_safety.db.models import Moderator, Report
from trust_safety.repositories import report_repository

ReportStatus = Literal["pending", "under_review", "resolved", "dismissed"]

router = APIRouter(prefix="/reports", tags=["Reports"])


@router.get(
    "",
    response_model=list[ReportResponse],
    responses=AUTHENTICATION_RESPONSES,
)
def list_reports(
    status: ReportStatus | None = None,
    _current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> list[Report]:
    """Return all reports, or only those matching a valid status filter."""
    if status is None:
        return report_repository.list_reports(session)
    return report_repository.get_reports_by_status(session, status)


@router.get(
    "/{report_id}",
    response_model=ReportResponse,
    responses=AUTHENTICATION_RESPONSES,
)
def get_report(
    report_id: int,
    _current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> Report:
    """Return one report, or 404 when it does not exist."""
    report = report_repository.get_report_by_id(session, report_id)
    if report is None:
        raise HTTPException(status_code=404, detail="Report not found")
    return report
