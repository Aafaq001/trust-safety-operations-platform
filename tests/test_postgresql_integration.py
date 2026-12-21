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
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock
from urllib.parse import unquote

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import inspect, select, text  # noqa: E402
from sqlalchemy.engine import make_url  # noqa: E402
from sqlalchemy.exc import IntegrityError, StatementError  # noqa: E402

from api_support import TEST_JWT_SECRET, bearer_headers  # noqa: E402
from repository_support import (  # noqa: E402
    CREATED_AT,
    case_event,
    case_report,
    moderation_action,
    moderator,
    report,
    table_counts,
    user,
)
from trust_safety.api.app import create_app  # noqa: E402
from trust_safety.auth.token import JWT_SECRET_ENV  # noqa: E402
from trust_safety.db.config import DATABASE_URL_ENV, get_database_url  # noqa: E402
from trust_safety.db.database import (  # noqa: E402
    make_engine,
    make_session_factory,
)
from trust_safety.db.models import (  # noqa: E402
    CaseEvent,
    CaseReport,
    InvestigationCase,
    Moderator,
    ModeratorCredential,
    ModerationAction,
    Report,
    User,
)
from trust_safety.repositories import (  # noqa: E402
    case_event_repository,
    case_report_repository,
    investigation_note_repository,
    moderation_action_repository,
    moderator_repository,
    report_evidence_repository,
    report_repository,
    user_repository,
)
from trust_safety.repositories.user_repository import create_user  # noqa: E402
from trust_safety.seed_importer import (  # noqa: E402
    SeedImportError,
    import_seed_data,
)
from trust_safety.services import (  # noqa: E402
    case_management_service,
    workflow_service,
)
from trust_safety.services.case_management_service import (  # noqa: E402
    CaseReportAlreadyLinkedError,
    ReportAlreadyInAnotherCaseError,
    add_report_to_case,
    assign_case,
    create_case,
    get_case,
    get_case_events,
    get_cases,
    unassign_case,
    update_case_priority,
    update_case_status,
)
from trust_safety.services.workflow_service import process_report  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[1]
ALEMBIC_INI = REPO_ROOT / "alembic.ini"
TEST_POSTGRESQL_URL_ENV = "TRUST_SAFETY_TEST_POSTGRESQL_URL"
POSTGRESQL_URL_PREFIX = "postgresql+psycopg://"
HEAD_REVISION = "0002_investigation_case_schema"
EXPECTED_TABLES = {
    "users",
    "moderators",
    "moderator_credentials",
    "reports",
    "moderation_actions",
    "investigation_notes",
    "report_evidence",
    "investigation_cases",
    "case_reports",
    "case_events",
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
        self.assertEqual(self.alembic_version_rows(), [HEAD_REVISION])

    def test_alembic_current_reports_head_revision(self):
        result = self.run_alembic("upgrade", "head")
        self.assert_alembic_ok(result, "upgrade", "head")

        result = self.run_alembic("current")
        self.assert_alembic_ok(result, "current")
        self.assertIn(HEAD_REVISION, result.stdout)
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
        self.assertEqual(self.alembic_version_rows(), [HEAD_REVISION])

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
        self.assertEqual(self.alembic_version_rows(), [HEAD_REVISION])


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

    @classmethod
    def truncate_tables(cls):
        with cls.engine.begin() as connection:
            connection.execute(
                text(
                    "TRUNCATE TABLE case_events, case_reports, "
                    "report_evidence, investigation_notes, "
                    "investigation_cases, moderation_actions, reports, "
                    "moderator_credentials, moderators, users "
                    "RESTART IDENTITY CASCADE"
                )
            )

    def setUp(self):
        self.truncate_tables()
        # Cleanups run last-in-first-out, so this runs after sessions are closed.
        self.addCleanup(self.truncate_tables)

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


class LivePostgreSQLSeedImportTests(LivePostgreSQLSchemaTestCase):
    def test_seed_import_populates_expected_counts_and_preserves_ids(self):
        with self.Session() as session:
            counts = import_seed_data(session)
            self.assertEqual(
                counts,
                {
                    "users": 13,
                    "moderators": 5,
                    "reports": 16,
                    "moderation_actions": 0,
                },
            )
            session.commit()

        with self.Session() as fresh:
            self.assertEqual(
                table_counts(fresh),
                {
                    "users": 13,
                    "moderators": 5,
                    "reports": 16,
                    "moderation_actions": 0,
                },
            )
            self.assertEqual(
                [
                    row.id
                    for row in fresh.scalars(select(User).order_by(User.id))
                ],
                list(range(1001, 1014)),
            )
            self.assertEqual(
                [
                    row.id
                    for row in fresh.scalars(
                        select(Moderator).order_by(Moderator.id)
                    )
                ],
                list(range(2001, 2006)),
            )
            self.assertEqual(
                [
                    row.id
                    for row in fresh.scalars(select(Report).order_by(Report.id))
                ],
                list(range(5001, 5017)),
            )
            for stored_report in fresh.scalars(select(Report)):
                self.assertIsNotNone(
                    fresh.get(User, stored_report.reporter_id)
                )
                self.assertIsNotNone(
                    fresh.get(User, stored_report.reported_user_id)
                )
                self.assertIsNone(stored_report.assigned_moderator_id)

    def test_seed_records_are_retrievable_through_repositories(self):
        with self.Session() as session:
            import_seed_data(session)
            session.commit()

        with self.Session() as session:
            users = user_repository.list_users(session)
            self.assertEqual([row.id for row in users], list(range(1001, 1014)))
            alpha = user_repository.get_user_by_id(session, 1001)
            self.assertIsNotNone(alpha)
            self.assertEqual(alpha.username, "user_alpha")
            self.assertEqual(
                user_repository.get_user_by_username(
                    session, "user_alpha"
                ).id,
                1001,
            )
            self.assertIsNone(user_repository.get_user_by_id(session, 9999))

            moderators = moderator_repository.list_moderators(session)
            self.assertEqual(
                [row.id for row in moderators], list(range(2001, 2006))
            )
            self.assertEqual(
                moderator_repository.get_moderator_by_id(
                    session, 2001
                ).username,
                "mod_sarah",
            )
            self.assertEqual(
                moderator_repository.get_moderator_by_username(
                    session, "mod_sarah"
                ).id,
                2001,
            )

            reports = report_repository.list_reports(session)
            self.assertEqual(
                [row.id for row in reports], list(range(5001, 5017))
            )
            self.assertEqual(
                report_repository.get_report_by_id(session, 5001).id, 5001
            )
            self.assertEqual(
                [
                    row.id
                    for row in report_repository.get_reports_by_status(
                        session, "pending"
                    )
                ],
                [5001, 5004, 5009, 5013, 5015],
            )
            self.assertEqual(
                [
                    row.id
                    for row in report_repository.get_reports_for_user(
                        session, 1001
                    )
                ],
                [5001, 5006, 5013],
            )
            self.assertEqual(
                moderation_action_repository.list_actions(session), []
            )

    def test_importer_does_not_commit_callers_transaction(self):
        writer = self.open_session()
        counts = import_seed_data(writer)
        self.assertEqual(counts["users"], 13)
        self.assertEqual(table_counts(writer)["reports"], 16)
        self.assertTrue(writer.in_transaction())

        reader = self.open_session()
        self.assertEqual(
            table_counts(reader),
            {
                "users": 0,
                "moderators": 0,
                "reports": 0,
                "moderation_actions": 0,
            },
        )

        writer.rollback()
        self.assertEqual(
            table_counts(reader),
            {
                "users": 0,
                "moderators": 0,
                "reports": 0,
                "moderation_actions": 0,
            },
        )

    def test_importer_rejects_non_empty_database(self):
        with self.Session() as session:
            create_user(session, user(1001, "user_alpha"))
            session.commit()

        session = self.open_session()
        with self.assertRaises(SeedImportError):
            import_seed_data(session)
        session.rollback()

        with self.Session() as fresh:
            self.assertEqual(
                table_counts(fresh),
                {
                    "users": 1,
                    "moderators": 0,
                    "reports": 0,
                    "moderation_actions": 0,
                },
            )


class LivePostgreSQLModerationWorkflowTests(LivePostgreSQLSchemaTestCase):
    def seed_database(self):
        with self.Session() as session:
            import_seed_data(session)
            session.commit()

    def test_ban_decision_persists_report_state_and_single_action(self):
        self.seed_database()

        with self.Session() as session:
            target = report_repository.get_report_by_id(session, 5001)
            self.assertEqual(target.status, "pending")
            self.assertIsNone(target.assigned_moderator_id)
            reported_user_id = target.reported_user_id

        with self.Session() as session:
            result = process_report(session, 5001, 2001, "ban", BAN_REASON)

            self.assertEqual(result.report.status, "resolved")
            self.assertEqual(result.report.assigned_moderator_id, 2001)
            self.assertEqual(result.action.action, "ban")
            self.assertEqual(result.action.moderator_id, 2001)
            self.assertEqual(result.action.user_id, reported_user_id)
            self.assertEqual(result.action.report_id, 5001)
            self.assertEqual(result.action.reason, BAN_REASON)

        with self.Session() as fresh:
            stored = report_repository.get_report_by_id(fresh, 5001)
            self.assertEqual(stored.status, "resolved")
            self.assertEqual(stored.assigned_moderator_id, 2001)

            actions = list(fresh.scalars(select(ModerationAction)))
            self.assertEqual(len(actions), 1)
            action = actions[0]
            self.assertEqual(action.action, "ban")
            self.assertEqual(action.moderator_id, 2001)
            self.assertEqual(action.user_id, reported_user_id)
            self.assertEqual(action.report_id, 5001)
            self.assertEqual(action.reason, BAN_REASON)
            self.assertIsNotNone(action.created_at.tzinfo)
            self.assertEqual(
                action.created_at.utcoffset().total_seconds(), 0
            )
            self.assertEqual(
                [
                    row.id
                    for row in moderation_action_repository.get_actions_for_user(
                        fresh, reported_user_id
                    )
                ],
                [action.id],
            )

            untouched = report_repository.get_report_by_id(fresh, 5004)
            self.assertEqual(untouched.status, "pending")
            self.assertIsNone(untouched.assigned_moderator_id)

    def test_workflow_failure_rolls_back_everything(self):
        self.seed_database()

        with self.Session() as session:
            with mock.patch.object(
                workflow_service,
                "record_moderation_action",
                side_effect=RuntimeError(
                    "Simulated audit persistence failure"
                ),
            ):
                with self.assertRaisesRegex(
                    RuntimeError, "Simulated audit persistence failure"
                ):
                    process_report(session, 5001, 2001, "ban", BAN_REASON)
            self.assertTrue(session.is_active)

        with self.Session() as fresh:
            stored = report_repository.get_report_by_id(fresh, 5001)
            self.assertEqual(stored.status, "pending")
            self.assertIsNone(stored.assigned_moderator_id)
            self.assertEqual(
                fresh.scalars(select(ModerationAction)).all(), []
            )
            self.assertEqual(
                table_counts(fresh),
                {
                    "users": 13,
                    "moderators": 5,
                    "reports": 16,
                    "moderation_actions": 0,
                },
            )


class LivePostgreSQLCaseManagementTests(LivePostgreSQLSchemaTestCase):
    def seed_case_fixture(self):
        with self.Session() as session:
            session.add_all(
                [
                    user(1001, "user_alpha"),
                    user(1002, "user_beta"),
                    moderator(2001, "mod_sarah"),
                    moderator(2002, "mod_kevin"),
                    moderator(
                        2003,
                        "mod_daniel",
                        role="senior_moderator",
                    ),
                    moderator(2004, "mod_omar", is_active=False),
                    moderator(
                        2005, "mod_priya", role="administrator"
                    ),
                ]
            )
            session.flush()
            session.add_all(
                [
                    report(5001),
                    report(5002, status="under_review"),
                    report(5003, status="resolved"),
                ]
            )
            session.commit()

    def assert_db_rejected(self, instance):
        with self.Session() as session:
            session.add(instance)
            with self.assertRaises(IntegrityError):
                session.commit()
            session.rollback()
            self.assertEqual(
                session.execute(text("SELECT 1")).scalar_one(), 1
            )

    def test_case_lifecycle_persists_events_json_and_utc_timestamps(self):
        self.seed_case_fixture()
        title = "Cross-database case"
        with self.Session() as session:
            case = create_case(
                session,
                2001,
                title,
                description="PostgreSQL lifecycle verification.",
                priority="high",
            )
            add_report_to_case(session, case.id, 5001, 2001)
            assign_case(session, case.id, 2003, 2002)
            update_case_status(session, case.id, 2002, "investigating")
            update_case_status(session, case.id, 2002, "pending_review")
            update_case_priority(session, case.id, 2001, "critical")
            unassign_case(session, case.id, 2005)
            session.commit()
            case_id = case.id

        with self.Session() as fresh:
            stored = get_case(fresh, case_id)
            self.assertEqual(stored.title, title)
            self.assertEqual(
                stored.description, "PostgreSQL lifecycle verification."
            )
            self.assertEqual(stored.status, "pending_review")
            self.assertEqual(stored.priority, "critical")
            self.assertIsNone(stored.assigned_moderator_id)
            self.assertEqual(stored.created_by_moderator_id, 2001)
            for timestamp in (stored.created_at, stored.updated_at):
                self.assertIsNotNone(timestamp.tzinfo)
                self.assertEqual(
                    timestamp.utcoffset().total_seconds(), 0
                )
            self.assertLessEqual(stored.created_at, stored.updated_at)
            self.assertEqual(
                [row.id for row in get_cases(fresh)], [case_id]
            )

            events = get_case_events(fresh, case_id)
            self.assertEqual(
                [event.event_type for event in events],
                [
                    "case_created",
                    "report_added",
                    "case_assigned",
                    "status_changed",
                    "status_changed",
                    "priority_changed",
                    "case_unassigned",
                ],
            )
            self.assertEqual(
                [event.moderator_id for event in events],
                [2001, 2001, 2003, 2002, 2002, 2001, 2005],
            )
            self.assertEqual(
                [event.details for event in events],
                [
                    {
                        "title": title,
                        "status": "open",
                        "priority": "high",
                    },
                    {"report_id": 5001},
                    {
                        "previous_assigned_moderator_id": None,
                        "assigned_moderator_id": 2002,
                    },
                    {
                        "previous_status": "open",
                        "new_status": "investigating",
                    },
                    {
                        "previous_status": "investigating",
                        "new_status": "pending_review",
                    },
                    {
                        "previous_priority": "high",
                        "new_priority": "critical",
                    },
                    {
                        "previous_assigned_moderator_id": 2002,
                        "assigned_moderator_id": None,
                    },
                ],
            )
            self.assertEqual(
                [event.id for event in events],
                sorted(event.id for event in events),
            )
            timestamps = [event.created_at for event in events]
            self.assertEqual(timestamps, sorted(timestamps))
            for event in events:
                self.assertEqual(event.case_id, case_id)
                self.assertIsInstance(event.details, dict)
                self.assertIsNotNone(event.created_at.tzinfo)
                self.assertEqual(
                    event.created_at.utcoffset().total_seconds(), 0
                )

            associations = list(fresh.scalars(select(CaseReport)))
            self.assertEqual(len(associations), 1)
            self.assertEqual(associations[0].case_id, case_id)
            self.assertEqual(associations[0].report_id, 5001)
            stored_report = fresh.get(Report, 5001)
            self.assertEqual(stored_report.status, "pending")
            self.assertIsNone(stored_report.assigned_moderator_id)
            self.assertEqual(
                fresh.scalars(select(ModerationAction)).all(), []
            )

    def test_report_association_is_unique_across_cases(self):
        self.seed_case_fixture()
        with self.Session() as session:
            first = create_case(session, 2001, "First case")
            second = create_case(session, 2001, "Second case")
            add_report_to_case(session, first.id, 5001, 2001)
            session.commit()
            first_id, second_id = first.id, second.id

        with self.Session() as session:
            with self.assertRaises(CaseReportAlreadyLinkedError):
                add_report_to_case(session, first_id, 5001, 2001)
            with self.assertRaises(ReportAlreadyInAnotherCaseError):
                add_report_to_case(session, second_id, 5001, 2001)

        self.assert_db_rejected(
            case_report(case_id=second_id, report_id=5001)
        )

        with self.Session() as fresh:
            associations = list(fresh.scalars(select(CaseReport)))
            self.assertEqual(len(associations), 1)
            self.assertEqual(associations[0].case_id, first_id)
            self.assertEqual(associations[0].report_id, 5001)
            self.assertEqual(
                [
                    event.event_type
                    for event in get_case_events(fresh, first_id)
                ],
                ["case_created", "report_added"],
            )
            self.assertEqual(
                [
                    event.event_type
                    for event in get_case_events(fresh, second_id)
                ],
                ["case_created"],
            )

    def test_case_tables_enforce_foreign_keys_and_event_type_check(self):
        self.seed_case_fixture()
        with self.Session() as session:
            case = create_case(session, 2001, "Constraint case")
            session.commit()
            case_id = case.id

        rejected_instances = (
            (
                "case_report missing case",
                case_report(case_id=9999, report_id=5001),
            ),
            (
                "case_report missing report",
                case_report(case_id=case_id, report_id=9999),
            ),
            (
                "case_report missing added_by moderator",
                case_report(
                    case_id=case_id,
                    report_id=5002,
                    added_by_moderator_id=9999,
                ),
            ),
            (
                "case_event missing case",
                case_event(
                    case_id=9999,
                    moderator_id=2001,
                    event_type="report_added",
                    details={"report_id": 5001},
                ),
            ),
            (
                "case_event missing moderator",
                case_event(
                    case_id=case_id,
                    moderator_id=9999,
                    event_type="report_added",
                    details={"report_id": 5001},
                ),
            ),
            (
                "case_event unsupported event type",
                case_event(
                    case_id=case_id,
                    moderator_id=2001,
                    event_type="assignment_changed",
                    details={
                        "previous_assigned_moderator_id": None,
                        "assigned_moderator_id": 2001,
                    },
                ),
            ),
        )
        for label, instance in rejected_instances:
            with self.subTest(case=label):
                self.assert_db_rejected(instance)

        with self.Session() as fresh:
            self.assertEqual(
                fresh.scalars(select(CaseReport)).all(), []
            )
            self.assertEqual(
                fresh.scalars(select(CaseEvent)).one().event_type,
                "case_created",
            )

    def test_failed_event_or_unique_insert_rolls_back_atomically(self):
        self.seed_case_fixture()
        with self.Session() as session:
            case = create_case(session, 2001, "Atomic case")
            session.commit()
            case_id = case.id
            original_updated_at = case.updated_at

        def failing_case_event(*args, **kwargs):
            raise RuntimeError("Simulated case event failure")

        with self.Session() as session:
            with mock.patch.object(
                case_management_service.case_event_repository,
                "create_case_event",
                side_effect=failing_case_event,
            ):
                with self.assertRaisesRegex(
                    RuntimeError, "Simulated case event failure"
                ):
                    assign_case(session, case_id, 2001, 2001)
            session.rollback()
            with mock.patch.object(
                case_management_service.case_event_repository,
                "create_case_event",
                side_effect=failing_case_event,
            ):
                with self.assertRaisesRegex(
                    RuntimeError, "Simulated case event failure"
                ):
                    add_report_to_case(session, case_id, 5001, 2001)
            session.rollback()

        with self.Session() as fresh:
            stored = fresh.get(InvestigationCase, case_id)
            self.assertIsNone(stored.assigned_moderator_id)
            self.assertEqual(stored.updated_at, original_updated_at)
            self.assertEqual(fresh.scalars(select(CaseReport)).all(), [])
            self.assertEqual(
                [
                    event.event_type
                    for event in get_case_events(fresh, case_id)
                ],
                ["case_created"],
            )

        with self.Session() as session:
            add_report_to_case(session, case_id, 5001, 2001)
            session.commit()
        with self.Session() as session:
            second = create_case(session, 2001, "Second atomic case")
            session.commit()
            second_id = second.id
        with self.Session() as session:
            with mock.patch.object(
                case_management_service.case_report_repository,
                "get_case_report_by_report_id",
                return_value=None,
            ):
                with self.assertRaises(IntegrityError):
                    add_report_to_case(session, second_id, 5001, 2001)
            session.rollback()

        with self.Session() as fresh:
            associations = list(fresh.scalars(select(CaseReport)))
            self.assertEqual(len(associations), 1)
            self.assertEqual(associations[0].case_id, case_id)
            self.assertEqual(associations[0].report_id, 5001)
            self.assertEqual(
                [
                    event.event_type
                    for event in get_case_events(fresh, case_id)
                ],
                ["case_created", "report_added"],
            )
            self.assertEqual(
                [
                    event.event_type
                    for event in get_case_events(fresh, second_id)
                ],
                ["case_created"],
            )


class LivePostgreSQLTimestampTests(LivePostgreSQLSchemaTestCase):
    def test_utc_timestamp_round_trip_is_timezone_aware_and_same_instant(self):
        original = datetime(
            2026, 1, 1, 17, 30, tzinfo=timezone(timedelta(hours=5))
        )
        expected_utc = datetime(2026, 1, 1, 12, 30, tzinfo=timezone.utc)

        with self.engine.connect() as connection:
            data_type = connection.execute(
                text(
                    "SELECT data_type FROM information_schema.columns "
                    "WHERE table_schema = current_schema() "
                    "AND table_name = 'users' "
                    "AND column_name = 'created_at'"
                )
            ).scalar_one()
        self.assertEqual(data_type, "timestamp with time zone")

        with self.Session() as session:
            session.add(user(1001, "user_alpha", created_at=original))
            session.commit()

        with self.Session() as fresh:
            stored = fresh.get(User, 1001)
            self.assertIsNotNone(stored.created_at.tzinfo)
            self.assertEqual(stored.created_at.utcoffset().total_seconds(), 0)
            self.assertEqual(stored.created_at, expected_utc)
            self.assertEqual(
                stored.created_at.astimezone(timezone.utc),
                original.astimezone(timezone.utc),
            )
            self.assertEqual(
                stored.created_at.timestamp(), original.timestamp()
            )

    def test_naive_timestamp_is_rejected_and_not_persisted(self):
        session = self.open_session()
        session.add(
            user(1001, "user_alpha", created_at=datetime(2026, 1, 1, 12, 30))
        )
        with self.assertRaises(StatementError) as caught:
            session.commit()
        self.assertIsInstance(caught.exception.orig, ValueError)
        session.rollback()

        with self.Session() as fresh:
            self.assertIsNone(fresh.get(User, 1001))


class LivePostgreSQLApiWorkflowTests(LivePostgreSQLSchemaTestCase):
    """Opt-in HTTP/API workflows over the migrated PostgreSQL schema."""

    def setUp(self):
        super().setUp()
        jwt_patcher = mock.patch.dict(
            os.environ, {JWT_SECRET_ENV: TEST_JWT_SECRET}
        )
        jwt_patcher.start()
        self.addCleanup(jwt_patcher.stop)

        with self.Session() as session:
            import_seed_data(session)
            session.commit()

        self.app = create_app(self.Session)
        self.client = self.make_client(2001)

    def make_client(self, moderator_id=None, **client_kwargs):
        headers = (
            bearer_headers(moderator_id)
            if moderator_id is not None
            else None
        )
        client = TestClient(self.app, headers=headers, **client_kwargs)
        self.addCleanup(client.close)
        return client

    def create_case_over_http(self, client=None, **body):
        payload = {
            "title": "PostgreSQL HTTP workflow",
            "description": "Case workflow exercised through the API.",
            "priority": "normal",
        }
        payload.update(body)
        response = (client or self.client).post(
            "/api/v1/cases", json=payload
        )
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def assert_utc(self, value):
        self.assertIsNotNone(value.tzinfo)
        self.assertEqual(value.utcoffset().total_seconds(), 0)

    def case_fields(self, case_id):
        with self.Session() as fresh:
            stored = get_case(fresh, case_id)
            return (
                stored.id,
                stored.title,
                stored.description,
                stored.status,
                stored.priority,
                stored.assigned_moderator_id,
                stored.created_by_moderator_id,
                stored.created_at,
                stored.updated_at,
            )

    def association_report_ids(self, case_id):
        with self.Session() as fresh:
            rows = case_report_repository.get_reports_for_case(fresh, case_id)
            return [row.report_id for row in rows]

    def event_snapshot(self, case_id):
        with self.Session() as fresh:
            events = case_event_repository.get_events_for_case(fresh, case_id)
            return [
                (
                    event.id,
                    event.case_id,
                    event.moderator_id,
                    event.event_type,
                    dict(event.details),
                    event.created_at,
                )
                for event in events
            ]

    def note_snapshot(self, report_id):
        with self.Session() as fresh:
            rows = investigation_note_repository.get_notes_for_report(
                fresh, report_id
            )
            return [
                (
                    row.id,
                    row.report_id,
                    row.moderator_id,
                    row.content,
                    row.created_at,
                )
                for row in rows
            ]

    def evidence_snapshot(self, report_id):
        with self.Session() as fresh:
            rows = report_evidence_repository.get_evidence_for_report(
                fresh, report_id
            )
            return [
                (
                    row.id,
                    row.report_id,
                    row.submitted_by_moderator_id,
                    row.evidence_type,
                    row.reference,
                    row.description,
                    row.created_at,
                )
                for row in rows
            ]

    def test_http_case_workflow_persists_state_events_and_utc_timestamps(self):
        case = self.create_case_over_http(
            title="PostgreSQL complete API workflow",
            description="Full investigation workflow over HTTP.",
            priority="normal",
        )
        case_id = case["id"]

        association = self.client.post(
            f"/api/v1/cases/{case_id}/reports", json={"report_id": 5001}
        )
        self.assertEqual(association.status_code, 201, association.text)
        self.assertEqual(association.json()["added_by_moderator_id"], 2001)

        note_response = self.client.post(
            "/api/v1/reports/5001/notes",
            json={"content": "PostgreSQL HTTP investigation note."},
        )
        self.assertEqual(note_response.status_code, 201, note_response.text)
        note = note_response.json()

        evidence_response = self.client.post(
            "/api/v1/reports/5001/evidence",
            json={
                "evidence_type": "url",
                "reference": "https://evidence.invalid/pg/report/5001",
                "description": "PostgreSQL HTTP evidence reference.",
            },
        )
        self.assertEqual(
            evidence_response.status_code, 201, evidence_response.text
        )
        evidence = evidence_response.json()

        for path, payload in (
            (f"/api/v1/cases/{case_id}/assignment", {"target_moderator_id": 2001}),
            (f"/api/v1/cases/{case_id}/status", {"status": "investigating"}),
            (f"/api/v1/cases/{case_id}/priority", {"priority": "high"}),
        ):
            response = self.client.patch(path, json=payload)
            self.assertEqual(response.status_code, 200, response.text)

        with self.Session() as fresh:
            stored = get_case(fresh, case_id)
            self.assertEqual(stored.title, "PostgreSQL complete API workflow")
            self.assertEqual(
                stored.description, "Full investigation workflow over HTTP."
            )
            self.assertEqual(stored.status, "investigating")
            self.assertEqual(stored.priority, "high")
            self.assertEqual(stored.assigned_moderator_id, 2001)
            self.assertEqual(stored.created_by_moderator_id, 2001)
            for timestamp in (stored.created_at, stored.updated_at):
                self.assert_utc(timestamp)
            self.assertLessEqual(stored.created_at, stored.updated_at)

            associations = case_report_repository.get_reports_for_case(
                fresh, case_id
            )
            self.assertEqual(
                [row.report_id for row in associations], [5001]
            )
            self.assertEqual(
                associations[0].added_by_moderator_id, 2001
            )
            self.assert_utc(associations[0].added_at)

            events = case_event_repository.get_events_for_case(fresh, case_id)
            self.assertEqual(
                [event.event_type for event in events],
                [
                    "case_created",
                    "report_added",
                    "case_assigned",
                    "status_changed",
                    "priority_changed",
                ],
            )
            self.assertEqual(
                [event.moderator_id for event in events], [2001] * 5
            )
            self.assertEqual(
                [event.details for event in events],
                [
                    {
                        "title": "PostgreSQL complete API workflow",
                        "status": "open",
                        "priority": "normal",
                    },
                    {"report_id": 5001},
                    {
                        "previous_assigned_moderator_id": None,
                        "assigned_moderator_id": 2001,
                    },
                    {
                        "previous_status": "open",
                        "new_status": "investigating",
                    },
                    {
                        "previous_priority": "normal",
                        "new_priority": "high",
                    },
                ],
            )
            self.assertEqual(
                [event.id for event in events],
                sorted(event.id for event in events),
            )
            timestamps = [event.created_at for event in events]
            self.assertEqual(timestamps, sorted(timestamps))
            for event in events:
                self.assertEqual(event.case_id, case_id)
                self.assert_utc(event.created_at)

            notes = investigation_note_repository.get_notes_for_report(
                fresh, 5001
            )
            self.assertEqual(len(notes), 1)
            self.assertEqual(notes[0].id, note["id"])
            self.assertEqual(notes[0].moderator_id, 2001)
            self.assertEqual(
                notes[0].content, "PostgreSQL HTTP investigation note."
            )
            self.assert_utc(notes[0].created_at)

            evidence_records = (
                report_evidence_repository.get_evidence_for_report(fresh, 5001)
            )
            self.assertEqual(len(evidence_records), 1)
            self.assertEqual(evidence_records[0].id, evidence["id"])
            self.assertEqual(evidence_records[0].submitted_by_moderator_id, 2001)
            self.assertEqual(
                evidence_records[0].reference,
                "https://evidence.invalid/pg/report/5001",
            )
            self.assert_utc(evidence_records[0].created_at)

            stored_report = report_repository.get_report_by_id(fresh, 5001)
            self.assertEqual(stored_report.status, "pending")
            self.assertIsNone(stored_report.assigned_moderator_id)
            self.assertEqual(
                moderation_action_repository.list_actions(fresh), []
            )

        self.assertEqual(
            self.client.get(f"/api/v1/cases/{case_id}").json()["status"],
            "investigating",
        )
        api_events = self.client.get(
            f"/api/v1/cases/{case_id}/events"
        ).json()
        self.assertEqual(
            [event["event_type"] for event in api_events],
            [
                "case_created",
                "report_added",
                "case_assigned",
                "status_changed",
                "priority_changed",
            ],
        )
        self.assertEqual(self.client.get("/api/v1/reports/5001/notes").json(), [note])
        self.assertEqual(
            self.client.get("/api/v1/reports/5001/evidence").json(), [evidence]
        )
        self.assertEqual(self.client.get("/api/v1/reports/5001").json()["status"], "pending")

        before_case = self.case_fields(case_id)
        before_events = self.event_snapshot(case_id)
        for path, payload in (
            (f"/api/v1/cases/{case_id}/assignment", {"target_moderator_id": 2001}),
            (f"/api/v1/cases/{case_id}/status", {"status": "investigating"}),
            (f"/api/v1/cases/{case_id}/priority", {"priority": "high"}),
        ):
            response = self.client.patch(path, json=payload)
            self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(self.case_fields(case_id), before_case)
        self.assertEqual(self.event_snapshot(case_id), before_events)

    def test_http_conflicts_and_failed_request_roll_back_atomically(self):
        case_a = self.create_case_over_http(title="PostgreSQL conflict case A")
        case_b = self.create_case_over_http(title="PostgreSQL conflict case B")
        case_a_id = case_a["id"]
        case_b_id = case_b["id"]

        linked = self.client.post(
            f"/api/v1/cases/{case_a_id}/reports", json={"report_id": 5001}
        )
        self.assertEqual(linked.status_code, 201, linked.text)

        duplicate = self.client.post(
            f"/api/v1/cases/{case_a_id}/reports", json={"report_id": 5001}
        )
        self.assertEqual(duplicate.status_code, 409, duplicate.text)
        cross_case = self.client.post(
            f"/api/v1/cases/{case_b_id}/reports", json={"report_id": 5001}
        )
        self.assertEqual(cross_case.status_code, 409, cross_case.text)

        self.assertEqual(self.association_report_ids(case_a_id), [5001])
        self.assertEqual(self.association_report_ids(case_b_id), [])
        case_a_before = self.case_fields(case_a_id)
        case_b_before = self.case_fields(case_b_id)
        events_a = self.event_snapshot(case_a_id)
        events_b = self.event_snapshot(case_b_id)
        self.assertEqual(
            [event[3] for event in events_a], ["case_created", "report_added"]
        )
        self.assertEqual([event[3] for event in events_b], ["case_created"])
        self.assertEqual(
            self.client.get("/api/v1/reports/5001").json()["status"], "pending"
        )

        failing_client = self.make_client(2001, raise_server_exceptions=False)
        sentinel = "simulated PostgreSQL event failure"
        with mock.patch.object(
            case_event_repository,
            "create_case_event",
            side_effect=RuntimeError(sentinel),
        ):
            response = failing_client.patch(
                f"/api/v1/cases/{case_a_id}/status",
                json={"status": "investigating"},
            )
        self.assertEqual(response.status_code, 500, response.text)
        self.assertEqual(response.text, "Internal Server Error")
        self.assertNotIn(sentinel, response.text)
        self.assertEqual(self.association_report_ids(case_a_id), [5001])
        self.assertEqual(self.association_report_ids(case_b_id), [])
        self.assertEqual(self.case_fields(case_a_id), case_a_before)
        self.assertEqual(self.case_fields(case_b_id), case_b_before)
        self.assertEqual(self.event_snapshot(case_a_id), events_a)
        self.assertEqual(self.event_snapshot(case_b_id), events_b)

        recovered = self.client.patch(
            f"/api/v1/cases/{case_a_id}/status",
            json={"status": "investigating"},
        )
        self.assertEqual(recovered.status_code, 200, recovered.text)
        self.assertEqual(recovered.json()["status"], "investigating")
        recovered_events = self.event_snapshot(case_a_id)
        self.assertEqual(recovered_events[: len(events_a)], events_a)
        self.assertEqual(len(recovered_events), len(events_a) + 1)
        self.assertEqual(recovered_events[-1][3], "status_changed")
        self.assertEqual(
            recovered_events[-1][4],
            {"previous_status": "open", "new_status": "investigating"},
        )
        self.assert_utc(recovered_events[-1][5])

    def test_http_case_and_moderation_workflows_keep_state_independent(self):
        case = self.create_case_over_http(
            title="PostgreSQL cross-feature case",
            description="Case with two independently moderated reports.",
            priority="normal",
        )
        case_id = case["id"]
        for report_id in (5001, 5004):
            associated = self.client.post(
                f"/api/v1/cases/{case_id}/reports",
                json={"report_id": report_id},
            )
            self.assertEqual(associated.status_code, 201, associated.text)
            note = self.client.post(
                f"/api/v1/reports/{report_id}/notes",
                json={"content": f"PostgreSQL note for report {report_id}."},
            )
            self.assertEqual(note.status_code, 201, note.text)
            evidence = self.client.post(
                f"/api/v1/reports/{report_id}/evidence",
                json={
                    "evidence_type": "url",
                    "reference": f"https://evidence.invalid/pg/report/{report_id}",
                    "description": f"Reference for report {report_id}.",
                },
            )
            self.assertEqual(evidence.status_code, 201, evidence.text)
        assigned = self.client.patch(
            f"/api/v1/cases/{case_id}/assignment",
            json={"target_moderator_id": 2001},
        )
        self.assertEqual(assigned.status_code, 200, assigned.text)

        before_case = self.case_fields(case_id)
        before_events = self.event_snapshot(case_id)
        before_associations = self.association_report_ids(case_id)
        before_notes = {
            report_id: self.note_snapshot(report_id)
            for report_id in (5001, 5004)
        }
        before_evidence = {
            report_id: self.evidence_snapshot(report_id)
            for report_id in (5001, 5004)
        }
        with self.Session() as fresh:
            before_reports = {
                report_id: report_repository.get_report_by_id(fresh, report_id)
                for report_id in (5001, 5004)
            }
            reported_user_5001 = before_reports[5001].reported_user_id
            reported_user_5004 = before_reports[5004].reported_user_id
            for stored_report in before_reports.values():
                self.assertEqual(stored_report.status, "pending")
                self.assertIsNone(stored_report.assigned_moderator_id)

        self.assertEqual(before_associations, [5001, 5004])
        self.assertEqual(
            [event[3] for event in before_events],
            [
                "case_created",
                "report_added",
                "report_added",
                "case_assigned",
            ],
        )

        suspension = self.client.post(
            "/api/v1/reports/5001/moderation",
            json={
                "decision": "suspension",
                "reason": "PostgreSQL cross-feature suspension.",
            },
        )
        self.assertEqual(suspension.status_code, 200, suspension.text)
        suspension_payload = suspension.json()
        self.assertEqual(suspension_payload["report"]["status"], "resolved")
        self.assertEqual(
            suspension_payload["report"]["assigned_moderator_id"], 2001
        )
        self.assertEqual(
            suspension_payload["action"]["user_id"], reported_user_5001
        )
        self.assertEqual(suspension_payload["action"]["moderator_id"], 2001)
        self.assertEqual(suspension_payload["action"]["report_id"], 5001)
        self.assertEqual(suspension_payload["action"]["action"], "suspension")

        dismissal = self.make_client(2005).post(
            "/api/v1/reports/5004/moderation",
            json={
                "decision": "dismissal",
                "reason": "PostgreSQL cross-feature dismissal.",
            },
        )
        self.assertEqual(dismissal.status_code, 200, dismissal.text)
        dismissal_payload = dismissal.json()
        self.assertEqual(dismissal_payload["report"]["status"], "dismissed")
        self.assertEqual(
            dismissal_payload["report"]["assigned_moderator_id"], 2005
        )
        self.assertEqual(
            dismissal_payload["action"]["user_id"], reported_user_5004
        )
        self.assertEqual(dismissal_payload["action"]["moderator_id"], 2005)
        self.assertEqual(dismissal_payload["action"]["report_id"], 5004)
        self.assertEqual(dismissal_payload["action"]["action"], "dismissal")

        self.assertEqual(self.case_fields(case_id), before_case)
        self.assertEqual(self.event_snapshot(case_id), before_events)
        self.assertEqual(
            self.association_report_ids(case_id), before_associations
        )
        self.assertEqual(self.note_snapshot(5001), before_notes[5001])
        self.assertEqual(self.note_snapshot(5004), before_notes[5004])
        self.assertEqual(self.evidence_snapshot(5001), before_evidence[5001])
        self.assertEqual(self.evidence_snapshot(5004), before_evidence[5004])

        with self.Session() as fresh:
            report_5001 = report_repository.get_report_by_id(fresh, 5001)
            report_5004 = report_repository.get_report_by_id(fresh, 5004)
            self.assertEqual(report_5001.status, "resolved")
            self.assertEqual(report_5001.assigned_moderator_id, 2001)
            self.assertEqual(report_5004.status, "dismissed")
            self.assertEqual(report_5004.assigned_moderator_id, 2005)

            actions_5001 = moderation_action_repository.get_actions_for_user(
                fresh, reported_user_5001
            )
            actions_5004 = moderation_action_repository.get_actions_for_user(
                fresh, reported_user_5004
            )
            self.assertEqual(len(actions_5001), 1)
            self.assertEqual(len(actions_5004), 1)
            self.assertEqual(
                actions_5001[0].id, suspension_payload["action"]["id"]
            )
            self.assertEqual(
                actions_5004[0].id, dismissal_payload["action"]["id"]
            )
            self.assertEqual(actions_5001[0].action, "suspension")
            self.assertEqual(actions_5004[0].action, "dismissal")
            self.assert_utc(actions_5001[0].created_at)
            self.assert_utc(actions_5004[0].created_at)
            self.assertEqual(
                len(moderation_action_repository.list_actions(fresh)), 2
            )

        api_case = self.client.get(f"/api/v1/cases/{case_id}").json()
        self.assertEqual(api_case["status"], "open")
        self.assertEqual(api_case["priority"], "normal")
        self.assertEqual(api_case["assigned_moderator_id"], 2001)
        api_events = self.client.get(
            f"/api/v1/cases/{case_id}/events"
        ).json()
        self.assertEqual(
            [event["id"] for event in api_events],
            [event[0] for event in before_events],
        )
        self.assertEqual(
            [event["event_type"] for event in api_events],
            ["case_created", "report_added", "report_added", "case_assigned"],
        )
        self.assertEqual(
            self.client.get("/api/v1/reports/5001").json(),
            suspension_payload["report"],
        )
        self.assertEqual(
            self.client.get("/api/v1/reports/5004").json(),
            dismissal_payload["report"],
        )
        self.assertEqual(
            self.client.get(
                f"/api/v1/users/{reported_user_5001}/moderation-actions"
            ).json(),
            [suspension_payload["action"]],
        )
        self.assertEqual(
            self.client.get(
                f"/api/v1/users/{reported_user_5004}/moderation-actions"
            ).json(),
            [dismissal_payload["action"]],
        )


if __name__ == "__main__":
    unittest.main()
