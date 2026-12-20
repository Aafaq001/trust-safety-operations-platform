"""Tests for Alembic schema migrations against temporary SQLite databases."""

import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from sqlalchemy import inspect, text  # noqa: E402
from sqlalchemy.exc import IntegrityError  # noqa: E402

from repository_support import (  # noqa: E402
    CREATED_AT,
    moderation_action,
    moderator,
    report,
    table_counts,
    user,
)
from trust_safety.db.config import DATABASE_URL_ENV  # noqa: E402
from trust_safety.db.database import (  # noqa: E402
    create_tables,
    make_engine,
    make_session_factory,
)
from trust_safety.db.models import Report  # noqa: E402
from trust_safety.seed_importer import import_seed_data  # noqa: E402
from trust_safety.services.workflow_service import process_report  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[1]
ALEMBIC_INI = REPO_ROOT / "alembic.ini"
INITIAL_REVISION = "0001_initial_schema"
EXPECTED_TABLES = {
    "users",
    "moderators",
    "moderator_credentials",
    "reports",
    "moderation_actions",
}
BAN_REASON = "Coordinated abuse confirmed across multiple live rooms."


def schema_snapshot(engine):
    """Describe tables, columns and constraints for schema comparison."""
    inspector = inspect(engine)
    snapshot = {}
    for table in sorted(inspector.get_table_names()):
        if table == "alembic_version":
            continue
        snapshot[table] = {
            "columns": [
                (
                    column["name"],
                    str(column["type"]),
                    column["nullable"],
                    column.get("default"),
                )
                for column in inspector.get_columns(table)
            ],
            "primary_key": tuple(
                inspector.get_pk_constraint(table)["constrained_columns"]
            ),
            "uniques": {
                tuple(constraint["column_names"])
                for constraint in inspector.get_unique_constraints(table)
            },
            "foreign_keys": {
                (
                    tuple(foreign_key["constrained_columns"]),
                    foreign_key["referred_table"],
                    tuple(foreign_key["referred_columns"]),
                )
                for foreign_key in inspector.get_foreign_keys(table)
            },
            "checks": {
                (check["name"], " ".join(check["sqltext"].split()))
                for check in inspector.get_check_constraints(table)
            },
        }
    return snapshot


class MigrationTestCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.db_path = Path(self.tmp.name) / "migration.db"
        self.database_url = f"sqlite:///{self.db_path.as_posix()}"
        env_patcher = mock.patch.dict(
            os.environ, {DATABASE_URL_ENV: self.database_url}
        )
        env_patcher.start()
        self.addCleanup(env_patcher.stop)

    def alembic_config(self):
        return Config(str(ALEMBIC_INI))

    def upgrade(self, revision="head"):
        command.upgrade(self.alembic_config(), revision)

    def downgrade(self, revision):
        command.downgrade(self.alembic_config(), revision)

    def engine(self, url=None):
        engine = make_engine(url or self.database_url)
        self.addCleanup(engine.dispose)
        return engine

    def version_rows(self, engine):
        with engine.connect() as connection:
            return connection.execute(
                text("SELECT version_num FROM alembic_version")
            ).scalars().all()

    def migrated_session_factory(self):
        self.upgrade()
        return make_session_factory(self.engine())


class MigrationSchemaTests(MigrationTestCase):
    def test_upgrade_head_creates_expected_tables_and_version(self):
        self.upgrade()
        engine = self.engine()

        self.assertEqual(
            set(inspect(engine).get_table_names()),
            EXPECTED_TABLES | {"alembic_version"},
        )
        self.assertEqual(self.version_rows(engine), [INITIAL_REVISION])

    def test_migrated_schema_matches_orm_metadata(self):
        self.upgrade()
        migrated = schema_snapshot(self.engine())

        model_url = (
            f"sqlite:///{(Path(self.tmp.name) / 'models.db').as_posix()}"
        )
        model_engine = self.engine(model_url)
        create_tables(model_engine)
        expected = schema_snapshot(model_engine)

        self.assertEqual(migrated, expected)
        self.assertEqual(
            sum(len(table["checks"]) for table in migrated.values()), 15
        )

    def test_single_migration_head_has_no_autogenerate_drift(self):
        self.upgrade()

        command.check(self.alembic_config())

    def test_downgrade_base_removes_application_tables(self):
        self.upgrade()
        self.downgrade("base")
        engine = self.engine()

        self.assertEqual(
            set(inspect(engine).get_table_names()), {"alembic_version"}
        )
        self.assertEqual(self.version_rows(engine), [])

    def test_upgrade_is_repeatable_after_downgrade(self):
        self.upgrade()
        self.upgrade()
        engine = self.engine()
        self.assertEqual(self.version_rows(engine), [INITIAL_REVISION])

        self.downgrade("base")
        self.upgrade()
        upgraded_again = self.engine()

        self.assertEqual(
            set(inspect(upgraded_again).get_table_names()),
            EXPECTED_TABLES | {"alembic_version"},
        )
        self.assertEqual(
            self.version_rows(upgraded_again), [INITIAL_REVISION]
        )


class MigratedDatabaseBehaviourTests(MigrationTestCase):
    def test_migrated_database_round_trips_records_and_timestamps(self):
        Session = self.migrated_session_factory()
        with Session() as session:
            session.add_all(
                [
                    user(1001, "user_alpha"),
                    user(1002, "user_beta"),
                    moderator(2001, "mod_sarah"),
                ]
            )
            session.flush()
            session.add(
                report(
                    report_id=5001,
                    reporter_id=1002,
                    reported_user_id=1001,
                )
            )
            session.flush()
            session.add(
                moderation_action(
                    action_id=1,
                    user_id=1001,
                    moderator_id=2001,
                    report_id=5001,
                )
            )
            session.commit()

        with Session() as session:
            stored = session.get(Report, 5001)
            self.assertEqual(stored.created_at, CREATED_AT)
            self.assertEqual(
                stored.created_at.utcoffset().total_seconds(), 0
            )

    def test_migrated_database_enforces_unique_and_check_constraints(self):
        Session = self.migrated_session_factory()
        with Session() as session:
            session.add_all(
                [
                    user(1001, "user_alpha"),
                    user(1002, "user_beta"),
                    moderator(2001, "mod_sarah"),
                ]
            )
            session.commit()

        with Session() as session:
            session.add(user(1100, "user_alpha"))
            with self.assertRaises(IntegrityError):
                session.commit()
            session.rollback()

        with Session() as session:
            session.add(
                user(
                    1101,
                    "inconsistent_flag",
                    account_status="banned",
                    is_banned=False,
                )
            )
            with self.assertRaises(IntegrityError):
                session.commit()
            session.rollback()

        with Session() as session:
            session.add(
                report(
                    report_id=5009,
                    reporter_id=1001,
                    reported_user_id=1001,
                )
            )
            with self.assertRaises(IntegrityError):
                session.commit()
            session.rollback()

    def test_migrated_database_enforces_foreign_keys(self):
        Session = self.migrated_session_factory()
        with Session() as session:
            session.add(
                report(
                    report_id=5010,
                    reporter_id=9999,
                    reported_user_id=1001,
                )
            )
            with self.assertRaises(IntegrityError):
                session.commit()
            session.rollback()

    def test_seed_import_and_moderation_workflow_work_on_migrated_schema(self):
        Session = self.migrated_session_factory()
        with Session() as session:
            import_seed_data(session)
            session.commit()
            self.assertEqual(
                table_counts(session),
                {
                    "users": 13,
                    "moderators": 5,
                    "reports": 16,
                    "moderation_actions": 0,
                },
            )

        with Session() as session:
            result = process_report(session, 5001, 2001, "ban", BAN_REASON)

            self.assertEqual(result.report.status, "resolved")
            self.assertEqual(result.report.assigned_moderator_id, 2001)
            self.assertEqual(result.action.action, "ban")
            self.assertEqual(result.action.moderator_id, 2001)


class MigrationCliTests(MigrationTestCase):
    def run_alembic(self, *args, extra_env=None):
        env = os.environ.copy()
        env.pop("PYTHONPATH", None)
        env[DATABASE_URL_ENV] = self.database_url
        if extra_env:
            env.update(extra_env)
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
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_cli_upgrade_head_uses_configured_environment_url(self):
        result = self.run_alembic("upgrade", "head")

        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(INITIAL_REVISION, result.stderr)
        engine = self.engine()
        self.assertEqual(
            set(inspect(engine).get_table_names()),
            EXPECTED_TABLES | {"alembic_version"},
        )
        self.assertEqual(self.version_rows(engine), [INITIAL_REVISION])

    def test_cli_fails_clearly_on_invalid_database_url(self):
        invalid = "postgresql://ts_user:topsecret@localhost/trust_safety"
        result = self.run_alembic(
            "upgrade", "head", extra_env={DATABASE_URL_ENV: invalid}
        )

        self.assertNotEqual(result.returncode, 0)
        combined = result.stdout + result.stderr
        self.assertIn(DATABASE_URL_ENV, combined)
        self.assertIn("postgresql+psycopg://", combined)
        self.assertNotIn("topsecret", combined)
        self.assertFalse(self.db_path.exists())


if __name__ == "__main__":
    unittest.main()
