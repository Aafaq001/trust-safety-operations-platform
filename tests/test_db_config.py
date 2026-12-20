"""Tests for environment-driven database URL configuration."""

import io
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from sqlalchemy.engine import make_url  # noqa: E402

from trust_safety.db.config import (  # noqa: E402
    DATABASE_URL_ENV,
    DatabaseConfigurationError,
    get_database_url,
)
from trust_safety.db.database import (  # noqa: E402
    DEFAULT_DATABASE_URL,
    DEFAULT_DB_PATH,
    make_engine,
)

SQLITE_URL = "sqlite:///C:/data/trust_safety.db"
POSTGRES_URL = (
    "postgresql+psycopg://ts_user:topsecret@localhost:5432/trust_safety"
)


class DatabaseUrlConfigurationTests(unittest.TestCase):
    def configured_url(self, value):
        with mock.patch.dict(os.environ, {DATABASE_URL_ENV: value}):
            return get_database_url()

    def test_absent_variable_uses_existing_repository_root_sqlite_default(self):
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop(DATABASE_URL_ENV, None)
            url = get_database_url()

        self.assertEqual(url, DEFAULT_DATABASE_URL)
        self.assertTrue(url.startswith("sqlite:///"))
        self.assertEqual(Path(url.removeprefix("sqlite:///")), DEFAULT_DB_PATH)
        self.assertEqual(
            DEFAULT_DB_PATH,
            Path(__file__).resolve().parents[1] / "trust_safety.db",
        )

    def test_sqlite_url_is_selected(self):
        self.assertEqual(self.configured_url(SQLITE_URL), SQLITE_URL)

    def test_postgresql_psycopg_url_is_selected(self):
        self.assertEqual(self.configured_url(POSTGRES_URL), POSTGRES_URL)

    def test_surrounding_whitespace_is_trimmed(self):
        self.assertEqual(
            self.configured_url(f"  {SQLITE_URL}\t\n"), SQLITE_URL
        )

    def test_empty_value_is_rejected(self):
        with self.assertRaises(DatabaseConfigurationError) as ctx:
            self.configured_url("")
        self.assertIn(DATABASE_URL_ENV, str(ctx.exception))

    def test_whitespace_only_value_is_rejected(self):
        with self.assertRaises(DatabaseConfigurationError) as ctx:
            self.configured_url("   \t\n ")
        self.assertIn(DATABASE_URL_ENV, str(ctx.exception))

    def test_plain_postgresql_url_is_rejected(self):
        url = "postgresql://ts_user:topsecret@localhost:5432/trust_safety"
        with self.assertRaises(DatabaseConfigurationError) as ctx:
            self.configured_url(url)
        message = str(ctx.exception)
        self.assertIn("postgresql+psycopg://", message)
        self.assertNotIn("topsecret", message)
        self.assertNotIn(url, message)

    def test_unsupported_scheme_is_rejected_without_echoing_the_value(self):
        url = "mysql+pymysql://ts_user:topsecret@localhost/trust_safety"
        with self.assertRaises(DatabaseConfigurationError) as ctx:
            self.configured_url(url)
        message = str(ctx.exception)
        self.assertIn(DATABASE_URL_ENV, message)
        self.assertNotIn("topsecret", message)
        self.assertNotIn("mysql", message)

    def test_reading_the_url_neither_prints_nor_logs_it(self):
        buffer = io.StringIO()
        with mock.patch.dict(os.environ, {DATABASE_URL_ENV: POSTGRES_URL}):
            with redirect_stdout(buffer), redirect_stderr(buffer):
                get_database_url()
        self.assertEqual(buffer.getvalue(), "")

        with self.assertNoLogs(level="DEBUG"):
            self.configured_url(POSTGRES_URL)


class DatabaseEngineSelectionTests(unittest.TestCase):
    def test_sqlite_url_selects_sqlite_dialect(self):
        with tempfile.TemporaryDirectory() as tmp:
            url = f"sqlite:///{(Path(tmp) / 'test.db').as_posix()}"
            engine = make_engine(url)
            self.addCleanup(engine.dispose)

            self.assertEqual(engine.dialect.name, "sqlite")
            self.assertEqual(engine.url, make_url(url))

    def test_postgresql_url_selects_psycopg_dialect_without_connecting(self):
        with mock.patch(
            "psycopg.connect",
            side_effect=AssertionError("engine creation must not connect"),
        ):
            engine = make_engine(POSTGRES_URL)
            self.addCleanup(engine.dispose)

            self.assertEqual(engine.dialect.name, "postgresql")
            self.assertEqual(engine.dialect.driver, "psycopg")
            self.assertEqual(engine.url, make_url(POSTGRES_URL))
            self.assertNotIn("topsecret", str(engine.url))
            self.assertIn("***", str(engine.url))
            engine.dispose()


if __name__ == "__main__":
    unittest.main()
