"""Database infrastructure: engine factory, declarative base, sessions.

SQLite is used for local development and tests; the models avoid
SQLite-specific SQL so a PostgreSQL URL can be supplied later. The default
database file lives at the repository root and is git-ignored.
"""

from __future__ import annotations

from pathlib import Path

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

DEFAULT_DB_PATH = Path(__file__).resolve().parents[3] / "trust_safety.db"
DEFAULT_DATABASE_URL = f"sqlite:///{DEFAULT_DB_PATH.as_posix()}"


class Base(DeclarativeBase):
    """Shared declarative base for every ORM model."""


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
    does not know about them. ``create_all`` is fine for local development;
    schema migrations come later.
    """
    from trust_safety.db import models  # noqa: F401

    Base.metadata.create_all(engine)
