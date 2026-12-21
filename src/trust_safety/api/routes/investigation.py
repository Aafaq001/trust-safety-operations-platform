"""Investigation note and report evidence endpoints.

Every route requires an active authenticated moderator. Mutating routes take
the author identity from that authenticated moderator and delegate all domain
validation to the existing services. The request boundary owns the
transaction: successful mutations commit once after the service returns;
service failures leave the session for its dependency to close and roll back.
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
from trust_safety.api.schemas.investigation import (
    InvestigationNoteCreate,
    InvestigationNoteRead,
    ReportEvidenceCreate,
    ReportEvidenceRead,
)
from trust_safety.db.models import InvestigationNote, Moderator, ReportEvidence
from trust_safety.services import (
    investigation_note_service,
    report_evidence_service,
)

router = APIRouter(tags=["Investigation"])

NOT_FOUND_RESPONSE = {404: {"description": "Report or record not found"}}
CONFLICT_RESPONSE = {
    409: {"description": "Operation conflicts with current state"}
}


@router.post(
    "/reports/{report_id}/notes",
    response_model=InvestigationNoteRead,
    status_code=status.HTTP_201_CREATED,
    responses={
        **AUTHENTICATION_RESPONSES,
        **NOT_FOUND_RESPONSE,
        **CONFLICT_RESPONSE,
        500: {"description": "Unexpected server error"},
    },
)
def create_note(
    report_id: int,
    request: InvestigationNoteCreate,
    current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> InvestigationNote:
    """Create an investigation note authored by the authenticated moderator."""
    try:
        note = investigation_note_service.create_investigation_note(
            session=session,
            report_id=report_id,
            moderator_id=current_moderator.id,
            content=request.content,
        )
    except SERVICE_ERROR_TYPES as error:
        raise_http_error(error)
    session.commit()
    return note


@router.get(
    "/reports/{report_id}/notes",
    response_model=list[InvestigationNoteRead],
    responses={
        **AUTHENTICATION_RESPONSES,
        **NOT_FOUND_RESPONSE,
        500: {"description": "Unexpected server error"},
    },
)
def list_notes(
    report_id: int,
    _current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> list[InvestigationNote]:
    """Return one report's notes in the service's deterministic order."""
    try:
        return investigation_note_service.get_notes_for_report(
            session, report_id
        )
    except SERVICE_ERROR_TYPES as error:
        raise_http_error(error)


@router.get(
    "/notes/{note_id}",
    response_model=InvestigationNoteRead,
    responses={
        **AUTHENTICATION_RESPONSES,
        **NOT_FOUND_RESPONSE,
        500: {"description": "Unexpected server error"},
    },
)
def get_note(
    note_id: int,
    _current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> InvestigationNote:
    """Return one investigation note, or 404 when it does not exist."""
    try:
        return investigation_note_service.get_investigation_note(
            session, note_id
        )
    except SERVICE_ERROR_TYPES as error:
        raise_http_error(error)


@router.post(
    "/reports/{report_id}/evidence",
    response_model=ReportEvidenceRead,
    status_code=status.HTTP_201_CREATED,
    responses={
        **AUTHENTICATION_RESPONSES,
        **NOT_FOUND_RESPONSE,
        **CONFLICT_RESPONSE,
        500: {"description": "Unexpected server error"},
    },
)
def create_evidence(
    report_id: int,
    request: ReportEvidenceCreate,
    current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> ReportEvidence:
    """Store one untrusted evidence reference for a report."""
    try:
        evidence = report_evidence_service.create_report_evidence(
            session=session,
            report_id=report_id,
            moderator_id=current_moderator.id,
            evidence_type=request.evidence_type,
            reference=request.reference,
            description=request.description,
        )
    except SERVICE_ERROR_TYPES as error:
        raise_http_error(error)
    session.commit()
    return evidence


@router.get(
    "/reports/{report_id}/evidence",
    response_model=list[ReportEvidenceRead],
    responses={
        **AUTHENTICATION_RESPONSES,
        **NOT_FOUND_RESPONSE,
        500: {"description": "Unexpected server error"},
    },
)
def list_evidence(
    report_id: int,
    _current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> list[ReportEvidence]:
    """Return one report's evidence in the service's deterministic order."""
    try:
        return report_evidence_service.get_evidence_for_report(
            session, report_id
        )
    except SERVICE_ERROR_TYPES as error:
        raise_http_error(error)


@router.get(
    "/evidence/{evidence_id}",
    response_model=ReportEvidenceRead,
    responses={
        **AUTHENTICATION_RESPONSES,
        **NOT_FOUND_RESPONSE,
        500: {"description": "Unexpected server error"},
    },
)
def get_evidence(
    evidence_id: int,
    _current_moderator: Moderator = Depends(get_current_moderator),
    session: Session = Depends(get_session),
) -> ReportEvidence:
    """Return one evidence record, or 404 when it does not exist."""
    try:
        return report_evidence_service.get_report_evidence(
            session, evidence_id
        )
    except SERVICE_ERROR_TYPES as error:
        raise_http_error(error)
