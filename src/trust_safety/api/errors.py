"""Translate service exceptions into consistent HTTP errors.

Routes catch their service layer's base exception and delegate here. The
mapping preserves the domain distinctions that matter to clients: missing
records are 404, authorization failures are 403, and state or association
conflicts are 409. Unexpected exceptions are not mapped and propagate.
"""

from __future__ import annotations

from typing import NoReturn

from fastapi import HTTPException

from trust_safety.services.case_management_service import (
    CaseAuthorizationError,
    CaseManagementError,
    CaseModeratorNotFoundError,
    CaseNotFoundError,
    CaseReportAlreadyLinkedError,
    CaseReportNotFoundError,
    InvalidCaseError,
    InvalidCaseTransitionError,
    ReportAlreadyInAnotherCaseError,
)
from trust_safety.services.investigation_note_service import (
    InvestigationNoteError,
    InvalidInvestigationNoteError,
    NoteModeratorNotFoundError,
    NoteNotFoundError,
    NoteReportNotFoundError,
)
from trust_safety.services.report_evidence_service import (
    EvidenceModeratorNotFoundError,
    EvidenceNotFoundError,
    EvidenceReportNotFoundError,
    InvalidReportEvidenceError,
    ReportEvidenceError,
)

SERVICE_ERROR_STATUS: dict[type[Exception], int] = {
    CaseNotFoundError: 404,
    CaseReportNotFoundError: 404,
    CaseModeratorNotFoundError: 404,
    InvalidCaseTransitionError: 409,
    CaseReportAlreadyLinkedError: 409,
    ReportAlreadyInAnotherCaseError: 409,
    InvalidCaseError: 409,
    CaseAuthorizationError: 403,
    NoteReportNotFoundError: 404,
    NoteNotFoundError: 404,
    NoteModeratorNotFoundError: 404,
    InvalidInvestigationNoteError: 409,
    EvidenceReportNotFoundError: 404,
    EvidenceNotFoundError: 404,
    EvidenceModeratorNotFoundError: 404,
    InvalidReportEvidenceError: 409,
}

SERVICE_ERROR_TYPES = (
    CaseManagementError,
    InvestigationNoteError,
    ReportEvidenceError,
)


def raise_http_error(error: Exception) -> NoReturn:
    """Raise the HTTP error mapped to a known service exception."""
    for error_type, status_code in SERVICE_ERROR_STATUS.items():
        if isinstance(error, error_type):
            raise HTTPException(
                status_code=status_code, detail=str(error)
            ) from error
    raise AssertionError("unreachable: exception is not a mapped service error")
