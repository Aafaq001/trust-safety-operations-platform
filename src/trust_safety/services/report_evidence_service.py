"""Report evidence business rules, backed by the database.

Evidence records are append-only references attached to a report. The caller
supplies the session and owns the transaction; this service never commits or
closes it. Validation completes before a record is created, so rejected input
leaves no stored or pending record. The submitting moderator identity is the
authenticated moderator ID supplied by the API layer, never an arbitrary
client actor. References and descriptions are stored as untrusted text and
are never fetched, rendered or logged here.
"""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy.orm import Session

from trust_safety.db.models import ReportEvidence
from trust_safety.repositories import (
    moderator_repository,
    report_evidence_repository,
    report_repository,
)

SUPPORTED_EVIDENCE_TYPES = {"url", "text_reference", "external_reference"}


class ReportEvidenceError(Exception):
    """Base exception for report evidence errors."""


class EvidenceReportNotFoundError(ReportEvidenceError):
    """Raised when the target report does not exist."""


class EvidenceNotFoundError(ReportEvidenceError):
    """Raised when the requested evidence record does not exist."""


class EvidenceModeratorNotFoundError(ReportEvidenceError):
    """Raised when the submitting moderator does not exist."""


class InvalidReportEvidenceError(ReportEvidenceError):
    """Raised when evidence or its submitter is invalid."""


def create_report_evidence(
    session: Session,
    report_id: int,
    moderator_id: int,
    evidence_type: str,
    reference: str,
    description: str,
) -> ReportEvidence:
    """Validate and persist one evidence reference; return the ORM object.

    Nothing is written if any validation fails. The caller must commit or
    roll back.
    """
    _validate_argument_types(
        report_id, moderator_id, evidence_type, reference, description
    )

    report = report_repository.get_report_by_id(session, report_id)
    if report is None:
        raise EvidenceReportNotFoundError(f"Report {report_id} does not exist.")

    moderator = moderator_repository.get_moderator_by_id(session, moderator_id)
    if moderator is None:
        raise EvidenceModeratorNotFoundError(
            f"Moderator {moderator_id} does not exist."
        )
    if not moderator.is_active:
        raise InvalidReportEvidenceError(
            f"Moderator {moderator_id} is inactive and cannot submit evidence."
        )

    if evidence_type not in SUPPORTED_EVIDENCE_TYPES:
        raise InvalidReportEvidenceError(
            f"Unsupported evidence type {evidence_type!r}. "
            f"Expected one of: {sorted(SUPPORTED_EVIDENCE_TYPES)}."
        )
    if not reference.strip():
        raise InvalidReportEvidenceError(
            "Evidence requires a non-empty reference."
        )
    if not description.strip():
        raise InvalidReportEvidenceError(
            "Evidence requires a non-empty description."
        )

    evidence = ReportEvidence(
        report_id=report_id,
        submitted_by_moderator_id=moderator_id,
        evidence_type=evidence_type,
        reference=reference,
        description=description,
        created_at=datetime.now(timezone.utc),
    )
    return report_evidence_repository.create_report_evidence(session, evidence)


def get_report_evidence(
    session: Session, evidence_id: int
) -> ReportEvidence:
    """Return one evidence record or raise :class:`EvidenceNotFoundError`."""
    if isinstance(evidence_id, bool) or not isinstance(evidence_id, int):
        raise InvalidReportEvidenceError("evidence_id must be an integer.")
    evidence = report_evidence_repository.get_evidence_by_id(
        session, evidence_id
    )
    if evidence is None:
        raise EvidenceNotFoundError(
            f"Evidence {evidence_id} does not exist."
        )
    return evidence


def get_evidence_for_report(
    session: Session, report_id: int
) -> list[ReportEvidence]:
    """Return one report's evidence, oldest first, with ID as tie-breaker.

    Raises :class:`EvidenceReportNotFoundError` when the report does not exist.
    """
    report = report_repository.get_report_by_id(session, report_id)
    if report is None:
        raise EvidenceReportNotFoundError(
            f"Report {report_id} does not exist."
        )
    return report_evidence_repository.get_evidence_for_report(session, report_id)


def _validate_argument_types(
    report_id: int,
    moderator_id: int,
    evidence_type: str,
    reference: str,
    description: str,
) -> None:
    # bool is a subclass of int, so bools must be excluded explicitly.
    if isinstance(report_id, bool) or not isinstance(report_id, int):
        raise InvalidReportEvidenceError("report_id must be an integer.")
    if isinstance(moderator_id, bool) or not isinstance(moderator_id, int):
        raise InvalidReportEvidenceError("moderator_id must be an integer.")
    if not isinstance(evidence_type, str):
        raise InvalidReportEvidenceError("evidence_type must be a string.")
    if not isinstance(reference, str):
        raise InvalidReportEvidenceError("reference must be a string.")
    if not isinstance(description, str):
        raise InvalidReportEvidenceError("description must be a string.")
