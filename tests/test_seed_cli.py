"""Tests for the explicit transactional seed-import CLI."""

import io
import os
import subprocess
import sys
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from repository_support import RepositoryTestCase, table_counts, user

import trust_safety.seed_cli as seed_cli
import trust_safety.seed_importer as seed_importer
from trust_safety.api.app import create_app
from trust_safety.db.config import DATABASE_URL_ENV
from trust_safety.db.database import create_tables, make_engine, make_session_factory
from trust_safety.repositories.user_repository import create_user
from trust_safety.seed_importer import SeedImportError

POSTGRES_URL = (
    "postgresql+psycopg://ts_user:topsecret@127.0.0.1:1/trust_safety"
)
EXPECTED_COUNTS = {
    "users": 13,
    "moderators": 5,
    "reports": 16,
    "moderation_actions": 0,
}
EXPECTED_SUMMARY = (
    "Seed import complete: users=13, moderators=5, reports=16, "
    "moderation_actions=0.\n"
)


class SeedCliTestCase(RepositoryTestCase):
    def run_cli(self, *, session_factory=None, data_dir=seed_cli.DEFAULT_DATA_DIR):
        stdout, stderr = io.StringIO(), io.StringIO()
        with redirect_stdout(stdout), redirect_stderr(stderr):
            exit_code = seed_cli.main(
                [],
                session_factory=session_factory,
                data_dir=data_dir,
            )
        return exit_code, stdout.getvalue(), stderr.getvalue()


class SeedCliImportTests(SeedCliTestCase):
    def test_cli_imports_seed_data_and_commits(self):
        exit_code, out, err = self.run_cli(session_factory=self.Session)

        self.assertEqual(exit_code, 0)
        self.assertEqual(out, EXPECTED_SUMMARY)
        self.assertEqual(err, "")
        fresh = self.open_session()
        self.assertEqual(table_counts(fresh), EXPECTED_COUNTS)

    def test_cli_prints_counts_returned_by_the_importer(self):
        fake_engine = mock.Mock()
        fake_session = mock.Mock()
        fake_factory = mock.Mock(return_value=fake_session)
        counts = {
            "users": 3,
            "moderators": 2,
            "reports": 4,
            "moderation_actions": 0,
        }
        stdout, stderr = io.StringIO(), io.StringIO()
        with (
            mock.patch.dict(os.environ, {DATABASE_URL_ENV: POSTGRES_URL}),
            mock.patch.object(
                seed_cli, "make_engine", return_value=fake_engine
            ) as engine_mock,
            mock.patch.object(
                seed_cli,
                "make_session_factory",
                return_value=fake_factory,
            ) as factory_mock,
            mock.patch.object(
                seed_cli, "import_seed_data", return_value=counts
            ) as import_mock,
            redirect_stdout(stdout),
            redirect_stderr(stderr),
        ):
            exit_code = seed_cli.main([])

        self.assertEqual(exit_code, 0)
        self.assertEqual(
            stdout.getvalue(),
            "Seed import complete: users=3, moderators=2, reports=4, "
            "moderation_actions=0.\n",
        )
        self.assertEqual(stderr.getvalue(), "")
        engine_mock.assert_called_once_with(POSTGRES_URL)
        factory_mock.assert_called_once_with(fake_engine)
        import_mock.assert_called_once_with(
            fake_session, data_dir=seed_cli.DEFAULT_DATA_DIR
        )
        fake_session.commit.assert_called_once_with()
        fake_session.rollback.assert_not_called()
        fake_session.close.assert_called_once_with()
        fake_engine.dispose.assert_called_once_with()
        output = stdout.getvalue() + stderr.getvalue()
        self.assertNotIn("topsecret", output)
        self.assertNotIn(POSTGRES_URL, output)

    def test_cli_rejects_non_empty_database_without_changes(self):
        create_user(self.session, user())
        self.session.commit()

        exit_code, out, err = self.run_cli(session_factory=self.Session)

        self.assertEqual(exit_code, 1)
        self.assertEqual(out, "")
        self.assertIn("already contains", err)
        self.assertIn("empty database", err)
        self.assertNotIn("Traceback", err)
        fresh = self.open_session()
        self.assertEqual(
            table_counts(fresh),
            {
                "users": 1,
                "moderators": 0,
                "reports": 0,
                "moderation_actions": 0,
            },
        )

    def test_cli_rolls_back_on_import_failure(self):
        with mock.patch.object(
            seed_importer, "create_report", side_effect=RuntimeError("boom")
        ):
            exit_code, out, err = self.run_cli(session_factory=self.Session)

        self.assertEqual(exit_code, 1)
        self.assertEqual(out, "")
        self.assertIn("Seed import failed", err)
        self.assertNotIn("boom", err)
        self.assertNotIn("Traceback", err)
        fresh = self.open_session()
        self.assertEqual(sum(table_counts(fresh).values()), 0)

    def test_cli_rolls_back_on_commit_failure(self):
        session = self.open_session()
        with (
            mock.patch.object(
                session, "commit", side_effect=RuntimeError("commit failed")
            ) as commit_mock,
            mock.patch.object(
                session, "rollback", wraps=session.rollback
            ) as rollback_mock,
        ):
            exit_code, out, err = self.run_cli(session_factory=lambda: session)

        self.assertEqual(exit_code, 1)
        self.assertEqual(out, "")
        self.assertIn("Seed import failed", err)
        self.assertNotIn("commit failed", err)
        self.assertNotIn("Traceback", err)
        commit_mock.assert_called_once_with()
        rollback_mock.assert_called_once_with()
        fresh = self.open_session()
        self.assertEqual(sum(table_counts(fresh).values()), 0)

    def test_cli_reports_seed_import_error_without_committing(self):
        fake_engine = mock.Mock()
        fake_session = mock.Mock()
        fake_factory = mock.Mock(return_value=fake_session)
        error = SeedImportError(
            "Cannot import seed data: table 'users' already contains 1 "
            "row(s). Import only into an empty database."
        )
        stdout, stderr = io.StringIO(), io.StringIO()
        with (
            mock.patch.dict(os.environ, {DATABASE_URL_ENV: POSTGRES_URL}),
            mock.patch.object(seed_cli, "make_engine", return_value=fake_engine),
            mock.patch.object(
                seed_cli,
                "make_session_factory",
                return_value=fake_factory,
            ),
            mock.patch.object(
                seed_cli, "import_seed_data", side_effect=error
            ),
            redirect_stdout(stdout),
            redirect_stderr(stderr),
        ):
            exit_code = seed_cli.main([])

        self.assertEqual(exit_code, 1)
        self.assertEqual(stdout.getvalue(), "")
        self.assertIn(str(error), stderr.getvalue())
        self.assertNotIn("Traceback", stderr.getvalue())
        fake_session.commit.assert_not_called()
        fake_session.rollback.assert_called_once_with()
        fake_session.close.assert_called_once_with()
        fake_engine.dispose.assert_called_once_with()

    def test_cli_reports_seed_data_loading_error_without_partial_import(self):
        empty_dir = Path(self.tmp.name) / "missing_seed"
        empty_dir.mkdir()

        exit_code, out, err = self.run_cli(
            session_factory=self.Session, data_dir=empty_dir
        )

        self.assertEqual(exit_code, 1)
        self.assertEqual(out, "")
        self.assertIn("Unable to load seed data", err)
        self.assertIn("Seed data file not found", err)
        self.assertNotIn("Traceback", err)
        fresh = self.open_session()
        self.assertEqual(sum(table_counts(fresh).values()), 0)


class SeedCliDatabaseSelectionTests(SeedCliTestCase):
    def test_invalid_environment_url_fails_without_creating_an_engine(self):
        cases = (
            ("", DATABASE_URL_ENV),
            ("   \t\n", DATABASE_URL_ENV),
            (
                "postgresql://ts_user:topsecret@localhost:5432/trust_safety",
                "postgresql+psycopg://",
            ),
            (
                "mysql+pymysql://ts_user:topsecret@localhost/trust_safety",
                DATABASE_URL_ENV,
            ),
        )
        for value, expected_fragment in cases:
            with self.subTest(value=repr(value)):
                stdout, stderr = io.StringIO(), io.StringIO()
                with (
                    mock.patch.dict(os.environ, {DATABASE_URL_ENV: value}),
                    mock.patch.object(seed_cli, "make_engine") as engine_mock,
                    mock.patch.object(
                        seed_cli, "make_session_factory"
                    ) as factory_mock,
                    redirect_stdout(stdout),
                    redirect_stderr(stderr),
                ):
                    exit_code = seed_cli.main([])

                self.assertEqual(exit_code, 1)
                engine_mock.assert_not_called()
                factory_mock.assert_not_called()
                output = stdout.getvalue() + stderr.getvalue()
                self.assertIn(expected_fragment, stderr.getvalue())
                self.assertNotIn("topsecret", output)
                self.assertNotIn("Traceback", output)
                if value.strip():
                    self.assertNotIn(value, output)

    def test_engine_initialization_failure_does_not_expose_credentials(self):
        stdout, stderr = io.StringIO(), io.StringIO()
        failure = OperationalError(
            "SELECT 1",
            {},
            RuntimeError(f"connection failed for {POSTGRES_URL}"),
        )
        with (
            mock.patch.dict(os.environ, {DATABASE_URL_ENV: POSTGRES_URL}),
            mock.patch.object(
                seed_cli, "make_engine", side_effect=failure
            ) as engine_mock,
            mock.patch.object(seed_cli, "make_session_factory") as factory_mock,
            redirect_stdout(stdout),
            redirect_stderr(stderr),
        ):
            exit_code = seed_cli.main([])

        self.assertEqual(exit_code, 1)
        engine_mock.assert_called_once_with(POSTGRES_URL)
        factory_mock.assert_not_called()
        output = stdout.getvalue() + stderr.getvalue()
        self.assertIn("Unable to initialize the configured database.", stderr.getvalue())
        self.assertNotIn("topsecret", output)
        self.assertNotIn(POSTGRES_URL, output)
        self.assertNotIn("Traceback", output)

    def test_engine_is_disposed_when_session_factory_creation_fails(self):
        fake_engine = mock.Mock()
        stdout, stderr = io.StringIO(), io.StringIO()
        failure = RuntimeError(
            f"cannot create session factory for {POSTGRES_URL}"
        )
        with (
            mock.patch.dict(os.environ, {DATABASE_URL_ENV: POSTGRES_URL}),
            mock.patch.object(
                seed_cli, "make_engine", return_value=fake_engine
            ) as engine_mock,
            mock.patch.object(
                seed_cli, "make_session_factory", side_effect=failure
            ) as factory_mock,
            redirect_stdout(stdout),
            redirect_stderr(stderr),
        ):
            exit_code = seed_cli.main([])

        self.assertEqual(exit_code, 1)
        engine_mock.assert_called_once_with(POSTGRES_URL)
        factory_mock.assert_called_once_with(fake_engine)
        fake_engine.dispose.assert_called_once_with()
        output = stdout.getvalue() + stderr.getvalue()
        self.assertIn("Unable to initialize the configured database.", stderr.getvalue())
        self.assertNotIn("topsecret", output)
        self.assertNotIn(POSTGRES_URL, output)
        self.assertNotIn("Traceback", output)

    def test_database_operation_failure_is_sanitized_and_resources_closed(self):
        fake_engine = mock.Mock()
        fake_session = mock.Mock()
        fake_factory = mock.Mock(return_value=fake_session)
        stdout, stderr = io.StringIO(), io.StringIO()
        failure = OperationalError(
            "SELECT 1",
            {},
            RuntimeError(f"connection failed for {POSTGRES_URL}"),
        )
        with (
            mock.patch.dict(os.environ, {DATABASE_URL_ENV: POSTGRES_URL}),
            mock.patch.object(
                seed_cli, "make_engine", return_value=fake_engine
            ) as engine_mock,
            mock.patch.object(
                seed_cli, "make_session_factory", return_value=fake_factory
            ),
            mock.patch.object(
                seed_cli, "import_seed_data", side_effect=failure
            ),
            redirect_stdout(stdout),
            redirect_stderr(stderr),
        ):
            exit_code = seed_cli.main([])

        self.assertEqual(exit_code, 1)
        engine_mock.assert_called_once_with(POSTGRES_URL)
        fake_session.commit.assert_not_called()
        fake_session.rollback.assert_called_once_with()
        fake_session.close.assert_called_once_with()
        fake_engine.dispose.assert_called_once_with()
        output = stdout.getvalue() + stderr.getvalue()
        self.assertIn("Seed import failed", stderr.getvalue())
        self.assertNotIn("topsecret", output)
        self.assertNotIn(POSTGRES_URL, output)
        self.assertNotIn("Traceback", output)


class SeedCliAutomaticExecutionTests(SeedCliTestCase):
    def test_importing_seed_cli_module_does_not_import_seed_data(self):
        database_url = (
            f"sqlite:///{(Path(self.tmp.name) / 'import_only.db').as_posix()}"
        )
        setup_engine = make_engine(database_url)
        self.addCleanup(setup_engine.dispose)
        create_tables(setup_engine)
        env = os.environ.copy()
        env[DATABASE_URL_ENV] = database_url
        env["PYTHONPATH"] = str(Path(__file__).resolve().parents[1] / "src")

        result = subprocess.run(
            [sys.executable, "-c", "import trust_safety.seed_cli"],
            cwd=Path(__file__).resolve().parents[1],
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )

        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, "")
        self.assertEqual(result.stderr, "")
        with make_session_factory(setup_engine)() as session:
            self.assertEqual(sum(table_counts(session).values()), 0)

    def test_application_startup_does_not_run_seed_cli_or_import_seed_data(self):
        with (
            mock.patch.object(seed_cli, "main") as seed_main_mock,
            mock.patch.object(
                seed_importer, "import_seed_data"
            ) as import_mock,
        ):
            app = create_app(session_factory=self.Session)
            with TestClient(app) as client:
                response = client.get("/health")

        self.assertEqual(response.status_code, 200)
        seed_main_mock.assert_not_called()
        import_mock.assert_not_called()
        fresh = self.open_session()
        self.assertEqual(sum(table_counts(fresh).values()), 0)
