"""Read-only access to the platform's seed data.

Sprint 1 has no database yet: users and reports live in JSON files under
``data/seed``. This module is the only place that knows those file names,
formats and failure modes, so the business logic in later sprints can move
to PostgreSQL without changing its own code.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

Record = dict[str, Any]

DEFAULT_DATA_DIR = Path(__file__).resolve().parents[2] / "data" / "seed"


class DataLoadError(Exception):
    """Raised when seed data is missing, unreadable or structurally invalid."""


def load_users(data_dir: Path | str = DEFAULT_DATA_DIR) -> list[Record]:
    """Return every user record from ``users.json``.

    Raises :class:`DataLoadError` when the file is missing, cannot be read,
    is not valid JSON, or does not contain a JSON array of objects.
    """
    return _load_records(Path(data_dir) / "users.json")


def load_reports(data_dir: Path | str = DEFAULT_DATA_DIR) -> list[Record]:
    """Return every report record from ``reports.json``.

    Raises :class:`DataLoadError` under the same conditions as
    :func:`load_users`.
    """
    return _load_records(Path(data_dir) / "reports.json")


def get_user_by_id(users: list[Record], user_id: int) -> Record | None:
    """Return the user whose ``id`` is ``user_id``, or ``None`` if absent."""
    return next((user for user in users if user.get("id") == user_id), None)


def get_report_by_id(reports: list[Record], report_id: int) -> Record | None:
    """Return the report whose ``id`` is ``report_id``, or ``None`` if absent."""
    return next((report for report in reports if report.get("id") == report_id), None)


def get_reports_against_user(reports: list[Record], user_id: int) -> list[Record]:
    """Return every report whose ``reported_user_id`` is ``user_id``.

    Returns an empty list when the user has never been reported, so callers
    do not need to treat "no reports" as an error.
    """
    return [report for report in reports if report.get("reported_user_id") == user_id]


def _load_records(path: Path) -> list[Record]:
    try:
        raw = path.read_text(encoding="utf-8")
    except FileNotFoundError as exc:
        raise DataLoadError(f"Seed data file not found: {path}") from exc
    except OSError as exc:
        raise DataLoadError(f"Could not read seed data file: {path}") from exc

    try:
        records = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise DataLoadError(
            f"Seed data file is not valid JSON: {path} "
            f"({exc.msg} at line {exc.lineno}, column {exc.colno})"
        ) from exc

    if not isinstance(records, list) or not all(
        isinstance(record, dict) for record in records
    ):
        raise DataLoadError(
            f"Seed data file must contain a JSON array of objects: {path}"
        )
    return records
