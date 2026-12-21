"""Investigation note business rules, backed by the database.

Notes are append-only internal records attached to a report. The caller
supplies the session and owns the transaction; this service never commits or
closes it. Validation completes before a note is created, so rejected input
leaves no stored or pending record. The author identity is the authenticated
moderator ID supplied by the API layer, never an arbitrary client actor.
"""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy.orm import Session

from trust_safety.db.models import InvestigationNote
from trust_safety.repositories import (
    investigation_note_repository,
    moderator_repository,
    report_repository,
)


class InvestigationNoteError(Exception):
    """Base exception for investigation note errors."""


class NoteReportNotFoundError(InvestigationNoteError):
    """Raised when the target report does not exist."""


class NoteNotFoundError(InvestigationNoteError):
    """Raised when the requested investigation note does not exist."""


class NoteModeratorNotFoundError(InvestigationNoteError):
    """Raised when the author moderator does not exist."""


class InvalidInvestigationNoteError(InvestigationNoteError):
    """Raised when a note or its author is invalid."""


def create_investigation_note(
    session: Session,
    report_id: int,
    moderator_id: int,
    content: str,
) -> InvestigationNote:
    """Validate and persist one investigation note; return the ORM object.

    Nothing is written if any validation fails. The caller must commit or
    roll back.
    """
    _validate_argument_types(report_id, moderator_id, content)

    report = report_repository.get_report_by_id(session, report_id)
    if report is None:
        raise NoteReportNotFoundError(f"Report {report_id} does not exist.")

    moderator = moderator_repository.get_moderator_by_id(session, moderator_id)
    if moderator is None:
        raise NoteModeratorNotFoundError(
            f"Moderator {moderator_id} does not exist."
        )
    if not moderator.is_active:
        raise InvalidInvestigationNoteError(
            f"Moderator {moderator_id} is inactive and cannot create "
            "investigation notes."
        )

    if not content.strip():
        raise InvalidInvestigationNoteError(
            "An investigation note requires non-empty content."
        )

    note = InvestigationNote(
        report_id=report_id,
        moderator_id=moderator_id,
        content=content,
        created_at=datetime.now(timezone.utc),
    )
    return investigation_note_repository.create_investigation_note(session, note)


def get_investigation_note(
    session: Session, note_id: int
) -> InvestigationNote:
    """Return one note or raise :class:`NoteNotFoundError`."""
    if isinstance(note_id, bool) or not isinstance(note_id, int):
        raise InvalidInvestigationNoteError("note_id must be an integer.")
    note = investigation_note_repository.get_note_by_id(session, note_id)
    if note is None:
        raise NoteNotFoundError(f"Note {note_id} does not exist.")
    return note


def get_notes_for_report(
    session: Session, report_id: int
) -> list[InvestigationNote]:
    """Return one report's notes, oldest first, with ID as tie-breaker.

    Raises :class:`NoteReportNotFoundError` when the report does not exist.
    """
    report = report_repository.get_report_by_id(session, report_id)
    if report is None:
        raise NoteReportNotFoundError(f"Report {report_id} does not exist.")
    return investigation_note_repository.get_notes_for_report(session, report_id)


def _validate_argument_types(
    report_id: int, moderator_id: int, content: str
) -> None:
    # bool is a subclass of int, so bools must be excluded explicitly.
    if isinstance(report_id, bool) or not isinstance(report_id, int):
        raise InvalidInvestigationNoteError("report_id must be an integer.")
    if isinstance(moderator_id, bool) or not isinstance(moderator_id, int):
        raise InvalidInvestigationNoteError("moderator_id must be an integer.")
    if not isinstance(content, str):
        raise InvalidInvestigationNoteError("content must be a string.")
