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
import subprocess
import sys
import unittest
from pathlib import Path
from unittest import mock
from urllib.parse import unquote

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from sqlalchemy import inspect, select, text  # noqa: E402
from sqlalchemy.engine import make_url  # noqa: E402
from sqlalchemy.exc import IntegrityError  # noqa: E402

from repository_support import (  # noqa: E402
    CREATED_AT,
    moderation_action,
    moderator,
    report,
    user,
)
from trust_safety.db.config import DATABASE_URL_ENV, get_database_url  # noqa: E402
from trust_safety.db.database import (  # noqa: E402
    make_engine,
    make_session_factory,
)
from trust_safety.db.models import ModeratorCredential, User  # noqa: E402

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


class LivePostgreSQLAlembicMigrationTests(LivePostgreSQLTestCase):
    def setUp(self):
        self.engine = self.fresh_engine()

    def run_alembic(self, *args):
        environment = os.environ.copy()
        environment.pop("PYTHONPATH", None)
        environment[DATABASE_URL_ENV] = self.database_url
        return subprocess.run(
            [
                sys.executable,
                "-m",
                "alembic",
                "-c",
                str(ALEMBIC_INI),
                *args,
            ],
            cwd=REPO_ROOT,
            env=environment,
            capture_output=True,
            text=True,
            check=False,
        )

    def assert_alembic_ok(self, result, *args):
        if result.returncode != 0:
            output = scrub_database_url(
                (result.stdout or "") + "\n" + (result.stderr or ""),
                self.database_url,
            )
            self.fail(
                f"alembic {' '.join(args)} exited with {result.returncode}:\n"
                f"{output}"
            )

    def table_names(self):
        return set(inspect(self.engine).get_table_names())

    def alembic_version_rows(self):
        if "alembic_version" not in self.table_names():
            return []
        with self.engine.connect() as connection:
            return list(
                connection.execute(
                    text("SELECT version_num FROM alembic_version")
                ).scalars()
            )

    def test_alembic_upgrade_head_creates_all_expected_tables(self):
        result = self.run_alembic("downgrade", "base")
        self.assert_alembic_ok(result, "downgrade", "base")
        self.assertEqual(self.table_names() & EXPECTED_TABLES, set())

        result = self.run_alembic("upgrade", "head")
        self.assert_alembic_ok(result, "upgrade", "head")

        self.assertEqual(
            self.table_names(), EXPECTED_TABLES | {"alembic_version"}
        )
        self.assertEqual(self.alembic_version_rows(), [INITIAL_REVISION])

    def test_alembic_current_reports_initial_revision(self):
        result = self.run_alembic("upgrade", "head")
        self.assert_alembic_ok(result, "upgrade", "head")

        result = self.run_alembic("current")
        self.assert_alembic_ok(result, "current")
        self.assertIn(INITIAL_REVISION, result.stdout)
        self.assertIn("(head)", result.stdout)

    def test_alembic_check_reports_no_schema_drift(self):
        result = self.run_alembic("upgrade", "head")
        self.assert_alembic_ok(result, "upgrade", "head")

        result = self.run_alembic("check")
        self.assert_alembic_ok(result, "check")
        self.assertIn("No new upgrade operations detected", result.stdout)

    def test_alembic_upgrade_is_repeatable_and_downgrade_upgrade_works(self):
        for _ in range(2):
            result = self.run_alembic("upgrade", "head")
            self.assert_alembic_ok(result, "upgrade", "head")
        self.assertEqual(
            self.table_names(), EXPECTED_TABLES | {"alembic_version"}
        )
        self.assertEqual(self.alembic_version_rows(), [INITIAL_REVISION])

        result = self.run_alembic("downgrade", "base")
        self.assert_alembic_ok(result, "downgrade", "base")
        remaining_tables = self.table_names()
        self.assertTrue(
            remaining_tables <= {"alembic_version"},
            "Application tables remain after downgrade base: "
            f"{sorted(remaining_tables - {'alembic_version'})}",
        )
        self.assertEqual(self.alembic_version_rows(), [])

        result = self.run_alembic("upgrade", "head")
        self.assert_alembic_ok(result, "upgrade", "head")
        self.assertEqual(
            self.table_names(), EXPECTED_TABLES | {"alembic_version"}
        )
        self.assertEqual(self.alembic_version_rows(), [INITIAL_REVISION])


def moderator_credential(moderator_id=2001, **overrides):
    values = {
        "moderator_id": moderator_id,
        "password_hash": "$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA",
        "created_at": CREATED_AT,
    }
    values.update(overrides)
    return ModeratorCredential(**values)


class LivePostgreSQLSchemaTestCase(LivePostgreSQLTestCase):
    """Base for live tests that need a freshly migrated, empty schema."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.engine = cls.configured_engine()
        cls.addClassCleanup(cls.engine.dispose)
        cls.Session = make_session_factory(cls.engine)
        cls.reset_schema_to_head()

    @classmethod
    def alembic_config(cls):
        return Config(str(ALEMBIC_INI))

    @classmethod
    def reset_schema_to_head(cls):
        try:
            command.downgrade(cls.alembic_config(), "base")
            command.upgrade(cls.alembic_config(), "head")
        except Exception as exc:
            raise AssertionError(
                "Alembic schema reset failed for the PostgreSQL test database: "
                + scrub_database_url(str(exc), cls.database_url)
            ) from None

    def setUp(self):
        with self.engine.begin() as connection:
            connection.execute(
                text(
                    "TRUNCATE TABLE moderation_actions, reports, "
                    "moderator_credentials, moderators, users "
                    "RESTART IDENTITY CASCADE"
                )
            )

    def open_session(self):
        session = self.Session()
        self.addCleanup(session.close)
        return session


class LivePostgreSQLConstraintTests(LivePostgreSQLSchemaTestCase):
    def add_base_records(self):
        with self.Session() as session:
            session.add_all(
                [
                    user(1001, "user_alpha"),
                    user(1002, "user_beta"),
                    moderator(2001, "mod_sarah"),
                ]
            )
            session.commit()

    def assert_rejected(self, instance):
        session = self.open_session()
        session.add(instance)
        with self.assertRaises(IntegrityError):
            session.commit()
        session.rollback()
        self.assertEqual(
            session.execute(text("SELECT 1")).scalar_one(),
            1,
            "Session was not usable after rolling back the failed transaction",
        )

    def test_primary_keys_reject_duplicate_ids(self):
        self.add_base_records()
        self.assert_rejected(user(1001, "user_other"))

    def test_duplicate_usernames_and_emails_are_rejected(self):
        self.add_base_records()
        with self.subTest(field="users.username"):
            self.assert_rejected(user(1003, "user_alpha"))
        with self.subTest(field="moderators.username"):
            self.assert_rejected(
                moderator(2002, "mod_sarah", email="mod2002@example.com")
            )
        with self.subTest(field="moderators.email"):
            self.assert_rejected(
                moderator(2003, "mod_other", email="mod_sarah@example.com")
            )

    def test_duplicate_moderator_credentials_are_rejected(self):
        self.add_base_records()
        with self.Session() as session:
            session.add(moderator_credential(moderator_id=2001))
            session.commit()

        self.assert_rejected(moderator_credential(moderator_id=2001))

        with self.Session() as session:
            stored = session.scalars(select(ModeratorCredential)).all()
            self.assertEqual(len(stored), 1)
            self.assertEqual(stored[0].moderator_id, 2001)

    def test_foreign_keys_reject_invalid_references(self):
        self.add_base_records()
        cases = [
            ("report reporter", report(5001, reporter_id=9999)),
            ("report reported user", report(5002, reported_user_id=9999)),
            (
                "report assigned moderator",
                report(5003, assigned_moderator_id=9999),
            ),
            ("credential moderator", moderator_credential(9999)),
            ("action user", moderation_action(user_id=9999)),
            ("action moderator", moderation_action(moderator_id=9999)),
            ("action report", moderation_action(report_id=9999)),
        ]
        for label, row in cases:
            with self.subTest(reference=label):
                self.assert_rejected(row)

    def test_self_reports_are_rejected(self):
        self.add_base_records()
        self.assert_rejected(
            report(5001, reporter_id=1001, reported_user_id=1001)
        )

    def test_invalid_report_status_is_rejected(self):
        self.add_base_records()
        with self.subTest(field="status"):
            self.assert_rejected(report(5001, status="open"))
        with self.subTest(field="category"):
            self.assert_rejected(report(5002, category="gossip"))
        with self.subTest(field="severity"):
            self.assert_rejected(report(5003, severity="extreme"))

    def test_invalid_moderation_action_is_rejected(self):
        self.add_base_records()
        self.assert_rejected(moderation_action(action="fine"))

    def test_blank_fields_are_rejected(self):
        self.add_base_records()
        with self.subTest(field="users.username", value="empty"):
            self.assert_rejected(user(1003, ""))
        with self.subTest(field="users.username", value="whitespace"):
            self.assert_rejected(user(1004, "   "))
        with self.subTest(field="moderators.username", value="empty"):
            self.assert_rejected(
                moderator(2002, "", email="mod2002@example.com")
            )
        with self.subTest(field="moderators.username", value="whitespace"):
            self.assert_rejected(
                moderator(2003, "   ", email="mod2003@example.com")
            )
        with self.subTest(field="moderator_credentials.password_hash", value="empty"):
            self.assert_rejected(moderator_credential(password_hash=""))
        with self.subTest(
            field="moderator_credentials.password_hash", value="whitespace"
        ):
            self.assert_rejected(moderator_credential(password_hash="   "))
        with self.subTest(field="reports.description", value="empty"):
            self.assert_rejected(report(5001, description=""))
        with self.subTest(field="reports.description", value="whitespace"):
            self.assert_rejected(report(5002, description="   "))
        with self.subTest(field="moderation_actions.reason", value="empty"):
            self.assert_rejected(moderation_action(reason=""))
        with self.subTest(field="moderation_actions.reason", value="whitespace"):
            self.assert_rejected(moderation_action(reason="   "))

    def test_inconsistent_banned_state_is_rejected(self):
        with self.subTest(case="banned status without flag"):
            self.assert_rejected(
                user(1003, "user_gamma", account_status="banned", is_banned=False)
            )
        with self.subTest(case="flag without banned status"):
            self.assert_rejected(
                user(1004, "user_delta", account_status="active", is_banned=True)
            )

        with self.Session() as session:
            session.add(
                user(
                    1005,
                    "user_banned",
                    account_status="banned",
                    is_banned=True,
                )
            )
            session.commit()
        with self.Session() as session:
            stored = session.get(User, 1005)
            self.assertIsNotNone(stored)
            self.assertEqual(stored.account_status, "banned")
            self.assertTrue(stored.is_banned)


if __name__ == "__main__":
    unittest.main()
