"""Moderation workflow endpoint.

The route coordinates HTTP only: the caller is authenticated before the body
is validated, the authenticated moderator's ID is the only identity used,
Pydantic validates the request, the existing transactional workflow owns every
business rule and the transaction, and known workflow exceptions are
translated to HTTP status codes. Unexpected exceptions propagate unchanged as
server errors. The read-only authentication transaction is rolled back before
the workflow starts, because the workflow requires a session with no active
transaction.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from trust_safety.api.dependencies import (
    AUTHENTICATION_RESPONSES,
    get_current_moderator,
    get_session,
)
from trust_safety.api.schemas.moderation import (
    ModerationRequest,
    ModerationWorkflowResponse,
)
from trust_safety.api.schemas.moderation_action import ModerationActionResponse
from trust_safety.api.schemas.report import ReportResponse
from trust_safety.db.models import Moderator
from trust_safety.services import workflow_service
from trust_safety.services.action_history_service import (
    ActionModeratorNotFoundError,
    ActionReportNotFoundError,
    ActionUserNotFoundError,
    InvalidModerationActionError,
)
from trust_safety.services.assignment_service import (
    AssignmentError,
    ModeratorNotFoundError,
    ReportNotFoundError,
)
from trust_safety.services.decision_service import DecisionError

router = APIRouter(prefix="/reports", tags=["Moderation"])

BUSINESS_ERROR_STATUS: dict[type[Exception], int] = {
    ReportNotFoundError: 404,
    ModeratorNotFoundError: 404,
    AssignmentError: 409,
    DecisionError: 409,
    ActionUserNotFoundError: 404,
    ActionModeratorNotFoundError: 404,
    ActionReportNotFoundError: 404,
    InvalidModerationActionError: 409,
}


def _status_for_business_error(error: Exception) -> int:
    for error_type, status_code in BUSINESS_ERROR_STATUS.items():
        if isinstance(error, error_type):
            return status_code
    raise AssertionError("unreachable: exception is not a mapped workflow error")


@router.post(
    "/{report_id}/moderation",
    response_model=ModerationWorkflowResponse,
    responses={
        **AUTHENTICATION_RESPONSES,
        404: {"description": "Report, moderator, or related record not found"},
        409: {"description": "Moderation workflow conflicts with current state"},
        500: {"description": "Unexpected server error"},
    },
)
def moderate_report(
    report_id: int,
    request: ModerationRequest,
    current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> ModerationWorkflowResponse:
    """Run the complete moderation workflow for one report."""
    moderator_id = current_moderator.id
    if session.in_transaction():
        # The authentication lookup autobegins a read transaction; the
        # workflow requires a clean session so it can own its own transaction.
        session.rollback()
    try:
        result = workflow_service.process_report(
            session=session,
            report_id=report_id,
            moderator_id=moderator_id,
            decision=request.decision,
            reason=request.reason,
        )
    except tuple(BUSINESS_ERROR_STATUS) as error:
        raise HTTPException(
            status_code=_status_for_business_error(error), detail=str(error)
        ) from error

    return ModerationWorkflowResponse(
        report=ReportResponse.model_validate(result.report),
        action=ModerationActionResponse.model_validate(result.action),
    )
