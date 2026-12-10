"""Append-only moderation action history.

Part 4 records audit events: what happened, who did it, why and when. The
service operates on a caller-supplied in-memory list; there is no persistence
yet, and the seed JSON files are never written.

Boundary: this service records events only. It never changes user accounts,
report status or report assignment, and it never modifies or removes existing
actions. One record is appended per successful call, and only after every
validation passes.
"""

from __future__ import annotations

from datetime import datetime, timezone

from trust_safety.data_loader import (
    Record,
    load_moderators,
    load_reports,
    load_users,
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
    actions: list[Record],
    user_id: int,
    moderator_id: int,
    action: str,
    reason: str,
    report_id: int | None = None,
) -> Record:
    """Validate and append one moderation action; return a copy of it.

    The collection is left untouched if any validation fails.
    """
    _validate_argument_types(
        actions, user_id, moderator_id, action, reason, report_id
    )

    users = load_users()
    user = next((item for item in users if item.get("id") == user_id), None)
    if user is None:
        raise ActionUserNotFoundError(f"User {user_id} does not exist.")

    moderators = load_moderators()
    moderator = next(
        (item for item in moderators if item.get("id") == moderator_id), None
    )
    if moderator is None:
        raise ActionModeratorNotFoundError(
            f"Moderator {moderator_id} does not exist."
        )
    if not moderator.get("is_active"):
        raise InvalidModerationActionError(
            f"Moderator {moderator_id} is inactive and cannot record actions."
        )

    if report_id is not None:
        reports = load_reports()
        report = next((item for item in reports if item.get("id") == report_id), None)
        if report is None:
            raise ActionReportNotFoundError(f"Report {report_id} does not exist.")
        if report.get("reported_user_id") != user_id:
            raise InvalidModerationActionError(
                f"Report {report_id} concerns user "
                f"{report.get('reported_user_id')}, not {user_id}."
            )
        if report.get("assigned_moderator_id") != moderator_id:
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

    record = {
        "id": max((item.get("id", 0) for item in actions), default=0) + 1,
        "user_id": user_id,
        "moderator_id": moderator_id,
        "report_id": report_id,
        "action": action,
        "reason": reason,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    actions.append(record)
    return dict(record)


def get_actions_for_user(actions: list[Record], user_id: int) -> list[Record]:
    """Return copies of a user's actions, oldest first.

    The original collection is neither modified nor reordered.
    """
    matching = [item for item in actions if item.get("user_id") == user_id]
    matching.sort(key=lambda item: item["created_at"])
    return [dict(item) for item in matching]


def _validate_argument_types(
    actions: list[Record],
    user_id: int,
    moderator_id: int,
    action: str,
    reason: str,
    report_id: int | None,
) -> None:
    if not isinstance(actions, list):
        raise InvalidModerationActionError("actions must be a list.")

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
