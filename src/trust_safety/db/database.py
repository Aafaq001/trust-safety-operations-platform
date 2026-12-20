"""Database infrastructure: engine factory, declarative base, sessions.

SQLite is used for local development and tests; the models avoid
SQLite-specific SQL so a PostgreSQL URL can be supplied later. The default
database file lives at the repository root and is git-ignored.

Timestamps are stored as timezone-aware UTC through ``UTCDateTime``; naive
datetimes are rejected so aware and naive values never mix.
"""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import DateTime, create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker
from sqlalchemy.types import TypeDecorator

DEFAULT_DB_PATH = Path(__file__).resolve().parents[3] / "trust_safety.db"
DEFAULT_DATABASE_URL = f"sqlite:///{DEFAULT_DB_PATH.as_posix()}"


class Base(DeclarativeBase):
    """Shared declarative base for every ORM model."""


class UTCDateTime(TypeDecorator):
    """Timezone-aware UTC datetime column, portable across databases.

    SQLite has no timezone-aware datetime type, so it persists the value
    normalized to UTC and the offset is re-attached on read. PostgreSQL stores
    a true timestamp with time zone. Naive datetimes are rejected because
    silently guessing their timezone would mix conventions.
    """

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("timestamps must be timezone-aware UTC")
        return value.astimezone(timezone.utc)

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)


def make_engine(database_url: str = DEFAULT_DATABASE_URL) -> Engine:
    """Create an engine for the given URL, enabling SQLite foreign keys."""
    engine = create_engine(database_url)

    @event.listens_for(engine, "connect")
    def _enable_foreign_keys(dbapi_connection, connection_record):
        if engine.dialect.name == "sqlite":
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return engine


def make_session_factory(engine: Engine) -> sessionmaker:
    """Return a session factory bound to ``engine``; close sessions after use."""
    return sessionmaker(bind=engine, expire_on_commit=False)


def create_tables(engine: Engine) -> None:
    """Create all tables registered on ``Base``.

    Models must be imported before metadata is used, otherwise SQLAlchemy
    does not know about them. ``create_all`` remains a convenience for tests
    and quick local setup; versioned schemas are managed by Alembic
    migrations in ``migrations/``.
    """
    from trust_safety.db import models  # noqa: F401

    Base.metadata.create_all(engine)
