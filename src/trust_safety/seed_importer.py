"""One-time import of JSON seed data into the database.

The caller supplies the session and owns the transaction: this module flushes
through the repositories but never commits. Import is only allowed into a
database whose four tables are empty, otherwise ``SeedImportError`` is raised
so seed data is never silently merged or overwritten.

There is no action seed file, so no moderation actions are imported; they are
created through the repository when needed.
"""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from trust_safety.data_loader import (
    DEFAULT_DATA_DIR,
    load_moderators,
    load_reports,
    load_users,
)
from trust_safety.db.models import Moderator, ModerationAction, Report, User
from trust_safety.repositories.moderator_repository import create_moderator
from trust_safety.repositories.report_repository import create_report
from trust_safety.repositories.user_repository import create_user

Record = dict[str, Any]


class SeedImportError(Exception):
    """Raised when seed data cannot be imported safely."""


def import_seed_data(
    session: Session, data_dir: Path | str = DEFAULT_DATA_DIR
) -> dict[str, int]:
    """Import seed users, moderators and reports into an empty database.

    Seed IDs are preserved. Returns per-table counts. Raises
    :class:`SeedImportError` when a table already holds rows or a timestamp is
    not timezone-aware; :class:`DataLoadError` from the JSON loader propagates
    unchanged. The caller must commit or roll back.
    """
    _require_empty_tables(session)

    users = [_to_user(record) for record in load_users(data_dir)]
    moderators = [_to_moderator(record) for record in load_moderators(data_dir)]
    reports = [_to_report(record) for record in load_reports(data_dir)]

    for user in users:
        create_user(session, user)
    for moderator in moderators:
        create_moderator(session, moderator)
    for report in reports:
        create_report(session, report)

    return {
        "users": len(users),
        "moderators": len(moderators),
        "reports": len(reports),
        "moderation_actions": 0,
    }


def _require_empty_tables(session: Session) -> None:
    for model in (User, Moderator, Report, ModerationAction):
        count = session.scalar(select(func.count()).select_from(model))
        if count:
            raise SeedImportError(
                f"Cannot import seed data: table {model.__tablename__!r} "
                f"already contains {count} row(s). Import only into an "
                "empty database."
            )


def _parse_utc(record: Record, field: str = "created_at") -> datetime:
    value = datetime.fromisoformat(record[field])
    if value.tzinfo is None:
        raise SeedImportError(
            f"Seed timestamp must be timezone-aware: record "
            f"{record.get('id')} has {field}={record[field]!r}"
        )
    return value


def _to_user(record: Record) -> User:
    return User(
        id=record["id"],
        username=record["username"],
        country=record["country"],
        account_status=record["account_status"],
        warnings_count=record["warnings_count"],
        bans_count=record["bans_count"],
        is_banned=record["is_banned"],
        created_at=_parse_utc(record),
    )


def _to_moderator(record: Record) -> Moderator:
    return Moderator(
        id=record["id"],
        username=record["username"],
        display_name=record["display_name"],
        email=record["email"],
        role=record["role"],
        is_active=record["is_active"],
        created_at=_parse_utc(record),
    )


def _to_report(record: Record) -> Report:
    return Report(
        id=record["id"],
        reporter_id=record["reporter_id"],
        reported_user_id=record["reported_user_id"],
        category=record["category"],
        description=record["description"],
        severity=record["severity"],
        status=record["status"],
        assigned_moderator_id=record.get("assigned_moderator_id"),
        created_at=_parse_utc(record),
    )
