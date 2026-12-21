"""Case management endpoints.

Routes validate HTTP shape only. The authenticated moderator supplies every
actor identity, the case-management service remains authoritative for
transitions, prerequisites and assignment permissions, and successful
mutations commit once at the request boundary. Rejected or no-op operations
never create events because event creation stays inside the service.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from trust_safety.api.dependencies import (
    AUTHENTICATION_RESPONSES,
    get_current_moderator,
    get_session,
)
from trust_safety.api.errors import SERVICE_ERROR_TYPES, raise_http_error
from trust_safety.api.schemas.cases import (
    CaseAssignmentUpdate,
    CaseEventRead,
    CasePriorityUpdate,
    CaseReportCreate,
    CaseReportRead,
    CaseStatusUpdate,
    InvestigationCaseCreate,
    InvestigationCaseRead,
)
from trust_safety.db.models import (
    CaseEvent,
    CaseReport,
    InvestigationCase,
    Moderator,
)
from trust_safety.services import case_management_service

router = APIRouter(prefix="/cases", tags=["Cases"])

NOT_FOUND_RESPONSE = {
    404: {"description": "Case, report, note, evidence, or moderator not found"}
}
ASSIGN_RESPONSE = {
    403: {"description": "Inactive actor or assignment not authorized"},
    404: {"description": "Case or target moderator not found"},
    409: {"description": "Target moderator is inactive"},
}
UNASSIGN_RESPONSE = {
    403: {"description": "Inactive actor or assignment not authorized"},
    404: {"description": "Case not found"},
}
CONFLICT_RESPONSE = {
    409: {"description": "Operation conflicts with current case state"}
}


@router.post(
    "",
    response_model=InvestigationCaseRead,
    status_code=status.HTTP_201_CREATED,
    responses={
        **AUTHENTICATION_RESPONSES,
        404: {"description": "Acting moderator not found"},
        409: {"description": "Case input is invalid"},
        500: {"description": "Unexpected server error"},
    },
)
def create_case(
    request: InvestigationCaseCreate,
    current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> InvestigationCase:
    """Create an open case whose creator is the authenticated moderator."""
    try:
        case = case_management_service.create_case(
            session=session,
            actor_moderator_id=current_moderator.id,
            title=request.title,
            description=request.description,
            priority=request.priority,
        )
    except SERVICE_ERROR_TYPES as error:
        raise_http_error(error)
    session.commit()
    return case


@router.get(
    "",
    response_model=list[InvestigationCaseRead],
    responses={
        **AUTHENTICATION_RESPONSES,
        500: {"description": "Unexpected server error"},
    },
)
def list_cases(
    _current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> list[InvestigationCase]:
    """Return every case in the service's deterministic newest-first order."""
    return case_management_service.get_cases(session)


@router.get(
    "/{case_id}",
    response_model=InvestigationCaseRead,
    responses={
        **AUTHENTICATION_RESPONSES,
        **NOT_FOUND_RESPONSE,
        500: {"description": "Unexpected server error"},
    },
)
def get_case(
    case_id: int,
    _current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> InvestigationCase:
    """Return one case, or 404 when it does not exist."""
    try:
        return case_management_service.get_case(session, case_id)
    except SERVICE_ERROR_TYPES as error:
        raise_http_error(error)


@router.post(
    "/{case_id}/reports",
    response_model=CaseReportRead,
    status_code=status.HTTP_201_CREATED,
    responses={
        **AUTHENTICATION_RESPONSES,
        **NOT_FOUND_RESPONSE,
        **CONFLICT_RESPONSE,
        500: {"description": "Unexpected server error"},
    },
)
def add_report(
    case_id: int,
    request: CaseReportCreate,
    current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> CaseReport:
    """Associate an existing report with a case."""
    try:
        association = case_management_service.add_report_to_case(
            session=session,
            case_id=case_id,
            report_id=request.report_id,
            actor_moderator_id=current_moderator.id,
        )
    except SERVICE_ERROR_TYPES as error:
        raise_http_error(error)
    session.commit()
    return association


@router.patch(
    "/{case_id}/assignment",
    response_model=InvestigationCaseRead,
    responses={
        **AUTHENTICATION_RESPONSES,
        **ASSIGN_RESPONSE,
        500: {"description": "Unexpected server error"},
    },
)
def assign_case(
    case_id: int,
    request: CaseAssignmentUpdate,
    current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> InvestigationCase:
    """Assign or reassign a case under the service's role permissions."""
    try:
        case = case_management_service.assign_case(
            session=session,
            case_id=case_id,
            actor_moderator_id=current_moderator.id,
            target_moderator_id=request.target_moderator_id,
        )
    except SERVICE_ERROR_TYPES as error:
        raise_http_error(error)
    session.commit()
    return case


@router.delete(
    "/{case_id}/assignment",
    response_model=InvestigationCaseRead,
    responses={
        **AUTHENTICATION_RESPONSES,
        **UNASSIGN_RESPONSE,
        500: {"description": "Unexpected server error"},
    },
)
def unassign_case(
    case_id: int,
    current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> InvestigationCase:
    """Remove a case's assignment under the service's role permissions."""
    try:
        case = case_management_service.unassign_case(
            session=session,
            case_id=case_id,
            actor_moderator_id=current_moderator.id,
        )
    except SERVICE_ERROR_TYPES as error:
        raise_http_error(error)
    session.commit()
    return case


@router.patch(
    "/{case_id}/status",
    response_model=InvestigationCaseRead,
    responses={
        **AUTHENTICATION_RESPONSES,
        **NOT_FOUND_RESPONSE,
        **CONFLICT_RESPONSE,
        500: {"description": "Unexpected server error"},
    },
)
def update_status(
    case_id: int,
    request: CaseStatusUpdate,
    current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> InvestigationCase:
    """Move a case through the service's permitted status transitions."""
    try:
        case = case_management_service.update_case_status(
            session=session,
            case_id=case_id,
            actor_moderator_id=current_moderator.id,
            new_status=request.status,
        )
    except SERVICE_ERROR_TYPES as error:
        raise_http_error(error)
    session.commit()
    return case


@router.patch(
    "/{case_id}/priority",
    response_model=InvestigationCaseRead,
    responses={
        **AUTHENTICATION_RESPONSES,
        **NOT_FOUND_RESPONSE,
        **CONFLICT_RESPONSE,
        500: {"description": "Unexpected server error"},
    },
)
def update_priority(
    case_id: int,
    request: CasePriorityUpdate,
    current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> InvestigationCase:
    """Change a case's priority without altering its status."""
    try:
        case = case_management_service.update_case_priority(
            session=session,
            case_id=case_id,
            actor_moderator_id=current_moderator.id,
            new_priority=request.priority,
        )
    except SERVICE_ERROR_TYPES as error:
        raise_http_error(error)
    session.commit()
    return case


@router.get(
    "/{case_id}/events",
    response_model=list[CaseEventRead],
    responses={
        **AUTHENTICATION_RESPONSES,
        **NOT_FOUND_RESPONSE,
        500: {"description": "Unexpected server error"},
    },
)
def list_case_events(
    case_id: int,
    _current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> list[CaseEvent]:
    """Return one case's events in chronological order."""
    try:
        return case_management_service.get_case_events(session, case_id)
    except SERVICE_ERROR_TYPES as error:
        raise_http_error(error)
