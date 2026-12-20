"""Environment-driven database URL configuration.

``TRUST_SAFETY_DATABASE_URL`` selects the database. When it is unset, the
default local SQLite file at the repository root is used. An explicitly set
but empty value is rejected instead of silently falling back, because an
empty value usually means a broken deployment configuration.

Supported URLs:
- ``sqlite:///...`` for SQLite
- ``postgresql+psycopg://...`` for PostgreSQL through psycopg 3

The URL is never printed or logged because PostgreSQL URLs can contain
credentials. No ``.env`` file is loaded automatically; the value comes from
the process environment. The environment is read on every call so tests and
deployments can change the URL without re-importing the module.
"""

from __future__ import annotations

import os

from trust_safety.db.database import DEFAULT_DATABASE_URL

DATABASE_URL_ENV = "TRUST_SAFETY_DATABASE_URL"
SQLITE_URL_PREFIX = "sqlite:///"
POSTGRESQL_URL_PREFIX = "postgresql+psycopg://"


class DatabaseConfigurationError(Exception):
    """Raised when the configured database URL is empty or unsupported."""


def get_database_url() -> str:
    """Return the database URL selected by the environment."""
    configured = os.environ.get(DATABASE_URL_ENV)
    if configured is None:
        return DEFAULT_DATABASE_URL
    url = configured.strip()
    if not url:
        raise DatabaseConfigurationError(
            f"{DATABASE_URL_ENV} is set but empty. Provide a "
            "sqlite:///... or postgresql+psycopg://... URL, or unset it to "
            "use the default SQLite database."
        )
    if url.startswith((SQLITE_URL_PREFIX, POSTGRESQL_URL_PREFIX)):
        return url
    raise DatabaseConfigurationError(
        f"{DATABASE_URL_ENV} must start with '{SQLITE_URL_PREFIX}' or "
        f"'{POSTGRESQL_URL_PREFIX}'. Plain 'postgresql://' and other "
        "unsupported database schemes are not accepted."
    )
