"""Tests for the database engine, sessions and table creation."""

import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

# The project uses a src layout and is not packaged yet, so make the package
# importable when tests run from the repository root.
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from sqlalchemy import inspect, text  # noqa: E402
from sqlalchemy.engine import Engine  # noqa: E402

from trust_safety.db.database import (  # noqa: E402
    create_tables,
    make_engine,
    make_session_factory,
)
from trust_safety.db.models import User  # noqa: E402


class DatabaseSetupTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.database_url = (
            f"sqlite:///{(Path(self.tmp.name) / 'test.db').as_posix()}"
        )
        self.engine = make_engine(self.database_url)
        self.addCleanup(self.engine.dispose)
        create_tables(self.engine)
        self.Session = make_session_factory(self.engine)

    def test_engine_creation_succeeds(self):
        self.assertIsInstance(self.engine, Engine)
        self.assertEqual(self.engine.dialect.name, "sqlite")

    def test_session_factory_is_bound_to_engine(self):
        session = self.Session()
        self.addCleanup(session.close)
        self.assertIs(session.get_bind(), self.engine)

    def test_tables_can_be_created(self):
        self.assertGreater(len(inspect(self.engine).get_table_names()), 0)

    def test_expected_tables_exist(self):
        self.assertEqual(
            set(inspect(self.engine).get_table_names()),
            {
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
            },
        )

    def test_sqlite_foreign_keys_are_enabled(self):
        with self.engine.connect() as connection:
            self.assertEqual(
                connection.execute(text("PRAGMA foreign_keys")).scalar(), 1
            )

    def test_session_can_insert_and_retrieve_a_record(self):
        with self.Session() as session:
            session.add(
                User(
                    id=1001,
                    username="user_alpha",
                    country="Pakistan",
                    account_status="active",
                    warnings_count=0,
                    bans_count=0,
                    is_banned=False,
                    created_at=datetime(2026, 8, 1, 9, 0, tzinfo=timezone.utc),
                )
            )
            session.commit()

        with self.Session() as session:
            user = session.get(User, 1001)
            self.assertIsNotNone(user)
            self.assertEqual(user.username, "user_alpha")


if __name__ == "__main__":
    unittest.main()
