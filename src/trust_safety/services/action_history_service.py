"""Append-only moderation action history, persisted through the database.

Records audit events: what happened, who did it, why and when. The caller
supplies the session and owns the transaction; this service never commits or
closes it. Existing actions are never updated or deleted here.

Boundary: this service records events only. It never changes user accounts,
report status or report assignment. One row is created per successful call,
and only after every validation passes. The database assigns the primary key.
"""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy.orm import Session

from trust_safety.db.models import ModerationAction
from trust_safety.repositories import (
    moderation_action_repository,
    moderator_repository,
    report_repository,
    user_repository,
)

SUPPORTED_ACTIONS = {"warning", "suspension", "ban", "reinstatement", "dismissal"}


class ActionHistoryError(Exception):
    """Base exception for moderation action history errors."""


class ActionUserNotFoundError(ActionHistoryError):
    """Raised when the target user does not exist."""


class ActionModeratorNotFoundError(ActionHistoryError):
    """Raised when the moderator does not exist."""


class ActionReportNotFoundError(ActionHistoryError):
    """Raised when the supplied report does not exist."""


class InvalidModerationActionError(ActionHistoryError):
    """Raised when an action or its associated data is invalid."""


def record_moderation_action(
    session: Session,
    user_id: int,
    moderator_id: int,
    action: str,
    reason: str,
    report_id: int | None = None,
) -> ModerationAction:
    """Validate and persist one moderation action; return the ORM object.

    Nothing is written if any validation fails. The caller must commit or
    roll back.
    """
    _validate_argument_types(user_id, moderator_id, action, reason, report_id)

    user = user_repository.get_user_by_id(session, user_id)
    if user is None:
        raise ActionUserNotFoundError(f"User {user_id} does not exist.")

    moderator = moderator_repository.get_moderator_by_id(session, moderator_id)
    if moderator is None:
        raise ActionModeratorNotFoundError(
            f"Moderator {moderator_id} does not exist."
        )
    if not moderator.is_active:
        raise InvalidModerationActionError(
            f"Moderator {moderator_id} is inactive and cannot record actions."
        )

    if report_id is not None:
        report = report_repository.get_report_by_id(session, report_id)
        if report is None:
            raise ActionReportNotFoundError(f"Report {report_id} does not exist.")
        if report.reported_user_id != user_id:
            raise InvalidModerationActionError(
                f"Report {report_id} concerns user "
                f"{report.reported_user_id}, not {user_id}."
            )
        if report.assigned_moderator_id != moderator_id:
            raise InvalidModerationActionError(
                f"Report {report_id} is not assigned to moderator {moderator_id}."
            )

    if action not in SUPPORTED_ACTIONS:
        raise InvalidModerationActionError(
            f"Unsupported action {action!r}. "
            f"Expected one of: {sorted(SUPPORTED_ACTIONS)}."
        )

    if not reason.strip():
        raise InvalidModerationActionError(
            "A moderation action requires a non-empty reason."
        )

    record = ModerationAction(
        user_id=user_id,
        moderator_id=moderator_id,
        report_id=report_id,
        action=action,
        reason=reason,
        created_at=datetime.now(timezone.utc),
    )
    return moderation_action_repository.create_moderation_action(session, record)


def get_actions_for_user(
    session: Session, user_id: int
) -> list[ModerationAction]:
    """Return one user's actions, oldest first, with ID as tie-breaker."""
    return moderation_action_repository.get_actions_for_user(session, user_id)


def _validate_argument_types(
    user_id: int,
    moderator_id: int,
    action: str,
    reason: str,
    report_id: int | None,
) -> None:
    # bool is a subclass of int, so bools must be excluded explicitly.
    if isinstance(user_id, bool) or not isinstance(user_id, int):
        raise InvalidModerationActionError("user_id must be an integer.")
    if isinstance(moderator_id, bool) or not isinstance(moderator_id, int):
        raise InvalidModerationActionError("moderator_id must be an integer.")

    if not isinstance(action, str):
        raise InvalidModerationActionError("action must be a string.")
    if not isinstance(reason, str):
        raise InvalidModerationActionError("reason must be a string.")

    if report_id is not None and (
        isinstance(report_id, bool) or not isinstance(report_id, int)
    ):
        raise InvalidModerationActionError("report_id must be an integer or None.")
