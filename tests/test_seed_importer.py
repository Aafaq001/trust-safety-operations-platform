"""Tests for the one-time seed data importer."""

from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

from sqlalchemy import select

from repository_support import RepositoryTestCase, table_counts, user

import trust_safety.seed_importer as seed_importer
from trust_safety.data_loader import DataLoadError
from trust_safety.db.models import Moderator, Report, User
from trust_safety.repositories.user_repository import create_user
from trust_safety.seed_importer import SeedImportError, import_seed_data


class SeedImporterTests(RepositoryTestCase):
    def test_import_into_empty_database_succeeds(self):
        counts = import_seed_data(self.session)
        self.assertEqual(
            counts,
            {
                "users": 13,
                "moderators": 5,
                "reports": 16,
                "moderation_actions": 0,
            },
        )
        self.assertEqual(
            table_counts(self.session),
            {
                "users": 13,
                "moderators": 5,
                "reports": 16,
                "moderation_actions": 0,
            },
        )

    def test_seed_primary_keys_are_preserved(self):
        import_seed_data(self.session)
        self.assertEqual(
            [
                row.id
                for row in self.session.scalars(select(User).order_by(User.id))
            ],
            list(range(1001, 1014)),
        )
        self.assertEqual(
            [
                row.id
                for row in self.session.scalars(
                    select(Moderator).order_by(Moderator.id)
                )
            ],
            list(range(2001, 2006)),
        )
        self.assertEqual(
            [
                row.id
                for row in self.session.scalars(
                    select(Report).order_by(Report.id)
                )
            ],
            list(range(5001, 5017)),
        )

    def test_seed_timestamps_are_aware_utc(self):
        import_seed_data(self.session)
        sample = self.session.get(User, 1001)
        self.assertEqual(
            sample.created_at, datetime(2026, 8, 1, 9, 0, tzinfo=timezone.utc)
        )
        for model in (User, Moderator, Report):
            for row in self.session.scalars(select(model)):
                self.assertIsNotNone(row.created_at.tzinfo)
                self.assertEqual(row.created_at.utcoffset().total_seconds(), 0)

    def test_seed_reports_are_unassigned(self):
        import_seed_data(self.session)
        reports = self.session.scalars(select(Report)).all()
        self.assertTrue(
            all(report.assigned_moderator_id is None for report in reports)
        )

    def test_report_user_references_resolve(self):
        import_seed_data(self.session)
        for stored in self.session.scalars(select(Report)):
            self.assertIsNotNone(self.session.get(User, stored.reporter_id))
            self.assertIsNotNone(self.session.get(User, stored.reported_user_id))

    def test_import_into_non_empty_database_is_rejected(self):
        create_user(self.session, user())
        with self.assertRaises(SeedImportError):
            import_seed_data(self.session)
        self.assertEqual(
            table_counts(self.session),
            {
                "users": 1,
                "moderators": 0,
                "reports": 0,
                "moderation_actions": 0,
            },
        )

    def test_missing_seed_file_fails_without_partial_data(self):
        empty_dir = Path(self.tmp.name) / "empty"
        empty_dir.mkdir()
        with self.assertRaises(DataLoadError):
            import_seed_data(self.session, data_dir=empty_dir)
        self.assertEqual(table_counts(self.session)["users"], 0)

    def test_malformed_seed_file_fails_without_partial_data(self):
        seed_dir = Path(self.tmp.name) / "seed"
        seed_dir.mkdir()
        (seed_dir / "users.json").write_text("{not json", encoding="utf-8")
        with self.assertRaises(DataLoadError):
            import_seed_data(self.session, data_dir=seed_dir)
        self.assertEqual(
            sum(table_counts(self.session).values()), 0
        )

    def test_duplicate_import_is_rejected_without_changes(self):
        import_seed_data(self.session)
        self.session.commit()
        with self.assertRaises(SeedImportError):
            import_seed_data(self.session)
        self.assertEqual(
            table_counts(self.session)["users"],
            13,
        )

    def test_failure_midway_rolls_back_to_empty(self):
        with mock.patch.object(
            seed_importer, "create_report", side_effect=RuntimeError("boom")
        ):
            with self.assertRaises(RuntimeError):
                import_seed_data(self.session)
        self.session.rollback()

        other_session = self.open_session()
        self.assertEqual(
            table_counts(other_session),
            {
                "users": 0,
                "moderators": 0,
                "reports": 0,
                "moderation_actions": 0,
            },
        )

    def test_importer_does_not_commit(self):
        import_seed_data(self.session)
        self.session.rollback()

        other_session = self.open_session()
        self.assertEqual(sum(table_counts(other_session).values()), 0)
