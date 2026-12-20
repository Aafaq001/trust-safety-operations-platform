"""Alembic migration environment.

The database URL is read from the TRUST_SAFETY_DATABASE_URL environment
variable (defaulting to the local SQLite file) through
trust_safety.db.config.get_database_url(), so migrations use the same
configuration as the API and no credentials live in alembic.ini. The URL is
never printed.
"""

from __future__ import annotations

from logging.config import fileConfig

from alembic import context

from trust_safety.db import models  # noqa: F401  register tables on Base.metadata
from trust_safety.db.config import get_database_url
from trust_safety.db.database import Base, make_engine

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name, disable_existing_loggers=False)

target_metadata = Base.metadata


def run_migrations_offline() -> None:
    """Emit migration SQL without opening a database connection."""
    context.configure(
        url=get_database_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations against the configured database."""
    engine = make_engine(get_database_url())
    try:
        with engine.connect() as connection:
            context.configure(
                connection=connection,
                target_metadata=target_metadata,
                render_as_batch=connection.dialect.name == "sqlite",
            )
            with context.begin_transaction():
                context.run_migrations()
    finally:
        engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
