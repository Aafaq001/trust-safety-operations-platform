"""Live PostgreSQL integration tests against a disposable database.

These tests run only when ``TRUST_SAFETY_TEST_POSTGRESQL_URL`` points at a
dedicated, disposable PostgreSQL database using the psycopg driver::

    postgresql+psycopg://USERNAME:PASSWORD@HOST:PORT/DATABASE

They are destructive: Alembic downgrade removes application tables and tests
truncate table data. Never use a production or personal application database.
When the variable is absent the live tests skip, so the ordinary SQLite suite
does not depend on PostgreSQL. A SQLite URL is rejected and PostgreSQL tests
never fall back to SQLite.
"""

from __future__ import annotations

import os
import sys
import unittest
from pathlib import Path
from unittest import mock
from urllib.parse import unquote

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from sqlalchemy import text  # noqa: E402
from sqlalchemy.engine import make_url  # noqa: E402

from trust_safety.db.config import DATABASE_URL_ENV, get_database_url  # noqa: E402
from trust_safety.db.database import make_engine  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[1]
ALEMBIC_INI = REPO_ROOT / "alembic.ini"
TEST_POSTGRESQL_URL_ENV = "TRUST_SAFETY_TEST_POSTGRESQL_URL"
POSTGRESQL_URL_PREFIX = "postgresql+psycopg://"
INITIAL_REVISION = "0001_initial_schema"
EXPECTED_TABLES = {
    "users",
    "moderators",
    "moderator_credentials",
    "reports",
    "moderation_actions",
}
BAN_REASON = "Coordinated abuse confirmed across multiple live rooms."


class PostgreSQLTestConfigurationError(ValueError):
    """Raised when the test URL is blank or not a disposable PostgreSQL URL."""


def configured_test_database_url() -> str | None:
    """Return the disposable PostgreSQL test URL, or ``None`` when unset.

    Only ``TRUST_SAFETY_TEST_POSTGRESQL_URL`` is consulted: the application's
    ``TRUST_SAFETY_DATABASE_URL`` is never used as a fallback. Error messages
    never include the configured value.
    """
    raw = os.environ.get(TEST_POSTGRESQL_URL_ENV)
    if raw is None:
        return None
    url = raw.strip()
    if not url:
        raise PostgreSQLTestConfigurationError(
            f"{TEST_POSTGRESQL_URL_ENV} is set but blank. Set it to a "
            f"disposable PostgreSQL URL starting with {POSTGRESQL_URL_PREFIX!r}, "
            "or unset it to skip the PostgreSQL integration tests."
        )
    if not url.startswith(POSTGRESQL_URL_PREFIX):
        raise PostgreSQLTestConfigurationError(
            f"{TEST_POSTGRESQL_URL_ENV} must start with "
            f"{POSTGRESQL_URL_PREFIX!r} and point at a disposable PostgreSQL "
            "database. SQLite and other database URLs are rejected; these tests "
            "never fall back to SQLite."
        )
    return url


def scrub_database_url(text_value: str, database_url: str) -> str:
    """Remove the URL and its credentials from text before it is shown."""
    if not text_value:
        return ""
    if not database_url:
        return text_value
    try:
        parsed = make_url(database_url)
    except Exception:
        return text_value.replace(database_url, "***")
    secrets = {database_url}
    for value in (parsed.password, parsed.username):
        if value:
            secrets.add(value)
            secrets.add(unquote(value))
    scrubbed = text_value
    for secret in sorted(secrets, key=len, reverse=True):
        if secret:
            scrubbed = scrubbed.replace(secret, "***")
    return scrubbed


class LivePostgreSQLTestCase(unittest.TestCase):
    """Base for opt-in tests that require a disposable PostgreSQL database."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        database_url = configured_test_database_url()
        if database_url is None:
            raise unittest.SkipTest(
                f"{TEST_POSTGRESQL_URL_ENV} is not set; skipping live "
                "PostgreSQL integration tests. The SQLite suite continues "
                "without PostgreSQL."
            )
        cls.database_url = database_url
        env_patcher = mock.patch.dict(
            os.environ,
            {
                TEST_POSTGRESQL_URL_ENV: database_url,
                DATABASE_URL_ENV: database_url,
            },
        )
        env_patcher.start()
        cls.addClassCleanup(env_patcher.stop)

    @classmethod
    def configured_engine(cls):
        """Build an engine through the application's environment-driven config."""
        engine = make_engine(get_database_url())
        if engine.dialect.name != "postgresql" or engine.dialect.driver != "psycopg":
            engine.dispose()
            raise AssertionError(
                "Configured test database engine did not resolve to the "
                "PostgreSQL psycopg dialect."
            )
        try:
            with engine.connect() as connection:
                connection.execute(text("SELECT 1"))
        except Exception as exc:
            engine.dispose()
            raise AssertionError(
                "Could not connect to the PostgreSQL test database configured "
                f"by {TEST_POSTGRESQL_URL_ENV}: "
                + scrub_database_url(str(exc), cls.database_url)
            ) from None
        return engine

    def fresh_engine(self):
        engine = self.configured_engine()
        self.addCleanup(engine.dispose)
        return engine


class LivePostgreSQLConnectionTests(LivePostgreSQLTestCase):
    def test_existing_configuration_reads_postgresql_url(self):
        configured = get_database_url()
        self.assertTrue(
            configured == self.database_url,
            "get_database_url() did not read TRUST_SAFETY_DATABASE_URL",
        )
        self.assertTrue(
            configured.startswith(POSTGRESQL_URL_PREFIX),
            "Configured test URL must use the postgresql+psycopg:// prefix",
        )

    def test_engine_connects_with_postgresql_dialect_and_select_one(self):
        engine = self.fresh_engine()
        self.assertEqual(engine.dialect.name, "postgresql")
        self.assertEqual(engine.dialect.driver, "psycopg")
        with engine.connect() as connection:
            self.assertEqual(connection.dialect.name, "postgresql")
            self.assertEqual(connection.execute(text("SELECT 1")).scalar_one(), 1)

    def test_engine_disposal_releases_resources(self):
        engine = self.fresh_engine()
        with engine.connect() as connection:
            self.assertEqual(connection.execute(text("SELECT 1")).scalar_one(), 1)
        self.assertEqual(engine.pool.checkedout(), 0)
        self.assertEqual(engine.pool.checkedin(), 1)

        engine.dispose()
        self.assertEqual(engine.pool.checkedout(), 0)
        self.assertEqual(engine.pool.checkedin(), 0)

        with engine.connect() as connection:
            self.assertEqual(connection.execute(text("SELECT 1")).scalar_one(), 1)
        engine.dispose()
        self.assertEqual(engine.pool.checkedin(), 0)


class PostgreSQLTestConfigurationTests(unittest.TestCase):
    """Guards that run with or without a live PostgreSQL database."""

    def test_missing_test_variable_requests_skip_and_ignores_application_database(
        self,
    ):
        fake_app_url = "sqlite:///C:/not-the-test-database/trust_safety.db"
        with mock.patch.dict(os.environ, {DATABASE_URL_ENV: fake_app_url}):
            os.environ.pop(TEST_POSTGRESQL_URL_ENV, None)
            self.assertIsNone(configured_test_database_url())

    def test_sqlite_test_url_is_rejected_without_echoing_the_value(self):
        with mock.patch.dict(
            os.environ,
            {TEST_POSTGRESQL_URL_ENV: "sqlite:///C:/private/secret_name.db"},
        ):
            with self.assertRaises(PostgreSQLTestConfigurationError) as caught:
                configured_test_database_url()
        message = str(caught.exception)
        self.assertIn(POSTGRESQL_URL_PREFIX, message)
        self.assertIn("SQLite", message)
        self.assertNotIn("secret_name", message)
        self.assertNotIn("sqlite:///", message)

    def test_plain_postgresql_url_is_rejected_without_echoing_credentials(self):
        with mock.patch.dict(
            os.environ,
            {
                TEST_POSTGRESQL_URL_ENV: (
                    "postgresql://user:topsecret@db.example.invalid:5432/appdb"
                )
            },
        ):
            with self.assertRaises(PostgreSQLTestConfigurationError) as caught:
                configured_test_database_url()
        message = str(caught.exception)
        self.assertIn(POSTGRESQL_URL_PREFIX, message)
        self.assertNotIn("topsecret", message)
        self.assertNotIn("db.example.invalid", message)

    def test_blank_test_url_is_rejected(self):
        with mock.patch.dict(os.environ, {TEST_POSTGRESQL_URL_ENV: "   "}):
            with self.assertRaises(PostgreSQLTestConfigurationError) as caught:
                configured_test_database_url()
        self.assertIn(TEST_POSTGRESQL_URL_ENV, str(caught.exception))

    def test_requested_postgresql_engine_does_not_fall_back_to_sqlite(self):
        url = "postgresql+psycopg://user:topsecret@127.0.0.1:1/disposable_test"
        with mock.patch.dict(
            os.environ,
            {
                TEST_POSTGRESQL_URL_ENV: url,
                DATABASE_URL_ENV: "sqlite:///should_not_be_used.db",
            },
        ):
            configured = configured_test_database_url()
            self.assertTrue(
                configured == url, "Valid PostgreSQL test URL was not accepted"
            )
            with mock.patch(
                "psycopg.connect",
                side_effect=AssertionError(
                    "engine creation must not open a connection"
                ),
            ):
                engine = make_engine(configured)
            self.addCleanup(engine.dispose)
            self.assertEqual(engine.dialect.name, "postgresql")
            self.assertEqual(engine.dialect.driver, "psycopg")
            self.assertNotEqual(engine.dialect.name, "sqlite")


if __name__ == "__main__":
    unittest.main()
