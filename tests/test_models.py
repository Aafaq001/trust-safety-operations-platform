"""Tests for ORM models and database-enforced constraints."""

import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

# The project uses a src layout and is not packaged yet, so make the package
# importable when tests run from the repository root.
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from sqlalchemy.exc import IntegrityError, StatementError  # noqa: E402

from trust_safety.db.database import (  # noqa: E402
    create_tables,
    make_engine,
    make_session_factory,
)
from trust_safety.db.models import (  # noqa: E402
    Moderator,
    ModeratorCredential,
    ModerationAction,
    Report,
    User,
)

CREATED_AT = datetime(2026, 8, 1, 9, 0, tzinfo=timezone.utc)


def user(user_id=1001, username="user_alpha", **overrides):
    values = {
        "id": user_id,
        "username": username,
        "country": "Pakistan",
        "account_status": "active",
        "warnings_count": 0,
        "bans_count": 0,
        "is_banned": False,
        "created_at": CREATED_AT,
    }
    values.update(overrides)
    return User(**values)


def moderator(mod_id=2001, username="mod_sarah", **overrides):
    values = {
        "id": mod_id,
        "username": username,
        "display_name": "Sarah Khan",
        "email": "sarah.khan@example.com",
        "role": "moderator",
        "is_active": True,
        "created_at": CREATED_AT,
    }
    values.update(overrides)
    return Moderator(**values)


def report(report_id=5001, reporter_id=1002, reported_user_id=1001, **overrides):
    values = {
        "id": report_id,
        "reporter_id": reporter_id,
        "reported_user_id": reported_user_id,
        "category": "harassment",
        "description": "Repeated abusive messages.",
        "severity": "medium",
        "status": "pending",
        "assigned_moderator_id": None,
        "created_at": CREATED_AT,
    }
    values.update(overrides)
    return Report(**values)


def moderation_action(
    action_id=9001, user_id=1001, moderator_id=2001, report_id=None, **overrides
):
    values = {
        "id": action_id,
        "user_id": user_id,
        "moderator_id": moderator_id,
        "report_id": report_id,
        "action": "warning",
        "reason": "Repeated prohibited language.",
        "created_at": CREATED_AT,
    }
    values.update(overrides)
    return ModerationAction(**values)


def moderator_credential(moderator_id=2001, **overrides):
    values = {
        "moderator_id": moderator_id,
        "password_hash": "$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA",
        "created_at": CREATED_AT,
    }
    values.update(overrides)
    return ModeratorCredential(**values)


class ModelTestCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        database_url = f"sqlite:///{(Path(self.tmp.name) / 'test.db').as_posix()}"
        self.engine = make_engine(database_url)
        self.addCleanup(self.engine.dispose)
        create_tables(self.engine)
        self.Session = make_session_factory(self.engine)
        self.session = self.Session()
        self.addCleanup(self.session.close)

    def add(self, instance):
        self.session.add(instance)
        self.session.commit()
        return instance

    def assert_rejected(self, instance):
        self.session.add(instance)
        with self.assertRaises(IntegrityError):
            self.session.commit()
        self.session.rollback()

    def add_base_records(self):
        self.add(user(1001, "user_alpha"))
        self.add(user(1002, "user_beta"))
        self.add(moderator())


class SuccessfulInsertTests(ModelTestCase):
    def test_valid_user_can_be_inserted(self):
        added = self.add(user())
        self.assertEqual(self.session.get(User, added.id).username, "user_alpha")

    def test_valid_moderator_can_be_inserted(self):
        added = self.add(moderator())
        self.assertEqual(
            self.session.get(Moderator, added.id).role, "moderator"
        )

    def test_valid_report_references_existing_users(self):
        self.add_base_records()
        added = self.add(report())
        stored = self.session.get(Report, added.id)
        self.assertEqual(stored.reporter_id, 1002)
        self.assertEqual(stored.reported_user_id, 1001)

    def test_report_can_be_unassigned_or_assigned(self):
        self.add_base_records()
        unassigned = self.add(report(5001))
        self.assertIsNone(self.session.get(Report, unassigned.id).assigned_moderator_id)

        assigned = self.add(report(5002, assigned_moderator_id=2001))
        self.assertEqual(
            self.session.get(Report, assigned.id).assigned_moderator_id, 2001
        )

    def test_moderation_action_references_user_moderator_and_report(self):
        self.add_base_records()
        self.add(report(5001))
        added = self.add(moderation_action(report_id=5001))
        stored = self.session.get(ModerationAction, added.id)
        self.assertEqual(stored.user_id, 1001)
        self.assertEqual(stored.moderator_id, 2001)
        self.assertEqual(stored.report_id, 5001)


class ConstraintRejectionTests(ModelTestCase):
    def test_duplicate_usernames_are_rejected(self):
        self.add(user(1001, "user_alpha"))
        self.assert_rejected(user(1002, "user_alpha"))

    def test_duplicate_moderator_emails_are_rejected(self):
        self.add(moderator(2001, "mod_sarah"))
        self.assert_rejected(moderator(2002, "mod_daniel"))

    def test_duplicate_moderator_usernames_are_rejected(self):
        self.add(moderator(2001, "mod_sarah"))
        self.assert_rejected(
            moderator(2002, "mod_sarah", email="daniel@example.com")
        )

    def test_blank_usernames_are_rejected(self):
        with self.subTest(model="User", value="empty"):
            self.assert_rejected(user(1001, ""))
        with self.subTest(model="User", value="whitespace"):
            self.assert_rejected(user(1002, "   "))
        with self.subTest(model="Moderator", value="empty"):
            self.assert_rejected(moderator(2001, ""))
        with self.subTest(model="Moderator", value="whitespace"):
            self.assert_rejected(
                moderator(2002, "   ", email="daniel@example.com")
            )

    def test_blank_report_description_is_rejected(self):
        self.add_base_records()
        with self.subTest(value="empty"):
            self.assert_rejected(report(5001, description=""))
        with self.subTest(value="whitespace"):
            self.assert_rejected(report(5002, description="   "))

    def test_invalid_enum_values_are_rejected(self):
        self.add_base_records()
        self.add(report(5001))
        invalid_rows = [
            user(1003, "user_gamma", account_status="zombie"),
            moderator(2002, "mod_daniel", email="daniel@example.com", role="intern"),
            report(5002, category="gossip"),
            report(5003, severity="extreme"),
            report(5004, status="open"),
            moderation_action(9002, action="fine"),
        ]
        for row in invalid_rows:
            with self.subTest(model=type(row).__name__):
                self.assert_rejected(row)

    def test_self_reports_are_rejected(self):
        self.add_base_records()
        self.assert_rejected(report(5001, reporter_id=1001, reported_user_id=1001))

    def test_negative_counts_are_rejected(self):
        with self.subTest(field="warnings_count"):
            self.assert_rejected(user(1003, "user_gamma", warnings_count=-1))
        with self.subTest(field="bans_count"):
            self.assert_rejected(user(1004, "user_delta", bans_count=-1))

    def test_inconsistent_ban_flags_are_rejected(self):
        with self.subTest(case="banned status without flag"):
            self.assert_rejected(
                user(1003, "user_gamma", account_status="banned", is_banned=False)
            )
        with self.subTest(case="flag without banned status"):
            self.assert_rejected(user(1004, "user_delta", is_banned=True))

    def test_invalid_foreign_key_references_are_rejected(self):
        self.add_base_records()
        with self.subTest(reference="report reporter"):
            self.assert_rejected(report(5001, reporter_id=9999))
        with self.subTest(reference="report reported user"):
            self.assert_rejected(report(5002, reported_user_id=9999))
        with self.subTest(reference="report assigned moderator"):
            self.assert_rejected(report(5003, assigned_moderator_id=9999))
        with self.subTest(reference="action user"):
            self.assert_rejected(moderation_action(user_id=9999))
        with self.subTest(reference="action moderator"):
            self.assert_rejected(moderation_action(moderator_id=9999))
        with self.subTest(reference="action report"):
            self.assert_rejected(moderation_action(report_id=9999))

    def test_blank_moderation_reason_is_rejected(self):
        self.add_base_records()
        self.assert_rejected(moderation_action(reason="   "))


class ModeratorCredentialModelTests(ModelTestCase):
    def setUp(self):
        super().setUp()
        self.add(moderator(2001, "mod_sarah"))

    def test_valid_credential_references_existing_moderator(self):
        added = self.add(moderator_credential())
        stored = self.session.get(ModeratorCredential, added.id)
        self.assertEqual(stored.moderator_id, 2001)
        self.assertTrue(stored.password_hash)
        self.assertEqual(stored.created_at, CREATED_AT)
        self.assertEqual(stored.created_at.tzinfo, timezone.utc)

    def test_one_credential_per_moderator(self):
        self.add(moderator_credential())
        self.assert_rejected(moderator_credential())

    def test_different_moderators_can_each_have_a_credential(self):
        self.add(moderator(2002, "mod_daniel", email="daniel@example.com"))
        first = self.add(moderator_credential(2001))
        second = self.add(moderator_credential(2002))
        self.assertNotEqual(first.id, second.id)

    def test_credential_for_nonexistent_moderator_is_rejected(self):
        self.assert_rejected(moderator_credential(9999))

    def test_blank_password_hash_is_rejected(self):
        with self.subTest(value="empty"):
            self.assert_rejected(moderator_credential(password_hash=""))
        with self.subTest(value="whitespace"):
            self.assert_rejected(moderator_credential(password_hash="   "))


class TimestampConventionTests(ModelTestCase):
    def test_aware_timestamps_are_stored_as_utc(self):
        local_time = datetime(
            2026, 1, 1, 17, 30, tzinfo=timezone(timedelta(hours=5))
        )
        self.add(user(created_at=local_time))
        self.session.expunge_all()
        stored = self.session.get(User, 1001)
        self.assertEqual(
            stored.created_at,
            datetime(2026, 1, 1, 12, 30, tzinfo=timezone.utc),
        )
        self.assertEqual(stored.created_at.tzinfo, timezone.utc)

    def test_naive_timestamps_are_rejected(self):
        self.session.add(user(created_at=datetime(2026, 1, 1, 12, 30)))
        with self.assertRaises(StatementError) as caught:
            self.session.commit()
        self.assertIsInstance(caught.exception.orig, ValueError)
        self.session.rollback()


if __name__ == "__main__":
    unittest.main()
