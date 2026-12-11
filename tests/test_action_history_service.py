"""Tests for the database-backed append-only moderation action history."""

from datetime import datetime, timezone

from repository_support import (
    RepositoryTestCase,
    moderation_action,
    moderator,
    report,
    seed_digests,
    table_counts,
    user,
)

from trust_safety.db.models import ModerationAction
from trust_safety.seed_importer import import_seed_data
from trust_safety.services.action_history_service import (
    ActionModeratorNotFoundError,
    ActionReportNotFoundError,
    ActionUserNotFoundError,
    InvalidModerationActionError,
    get_actions_for_user,
    record_moderation_action,
)

VALID_REASON = "Repeated use of prohibited language in live rooms."

RECORD_FIELDS = (
    "id",
    "user_id",
    "moderator_id",
    "report_id",
    "action",
    "reason",
    "created_at",
)


class ActionHistoryTestCase(RepositoryTestCase):
    """Two users, two active moderators, one inactive moderator, two reports."""

    def setUp(self):
        super().setUp()
        self.session.add_all(
            [
                user(1001, "user_alpha"),
                user(1002, "user_beta"),
                moderator(2001, "mod_sarah"),
                moderator(2002, "mod_daniel"),
                moderator(2004, "mod_omar", is_active=False),
            ]
        )
        self.session.flush()
        self.session.add_all(
            [
                report(
                    5001,
                    reporter_id=1002,
                    reported_user_id=1001,
                    assigned_moderator_id=2001,
                ),
                report(
                    5002,
                    reporter_id=1001,
                    reported_user_id=1002,
                    assigned_moderator_id=2002,
                ),
            ]
        )
        self.session.commit()

    def record(self, **overrides):
        values = {
            "user_id": 1001,
            "moderator_id": 2001,
            "action": "warning",
            "reason": VALID_REASON,
            "report_id": 5001,
        }
        values.update(overrides)
        return record_moderation_action(self.session, **values)

    def action_count(self):
        return table_counts(self.session)["moderation_actions"]

    def assert_rejected(self, exception, **overrides):
        count_before = self.action_count()
        with self.assertRaises(exception):
            self.record(**overrides)
        self.assertEqual(self.action_count(), count_before)


class SuccessfulRecordingTests(ActionHistoryTestCase):
    def test_each_supported_action_is_recorded(self):
        for supported in (
            "warning",
            "suspension",
            "ban",
            "reinstatement",
            "dismissal",
        ):
            with self.subTest(action=supported):
                result = self.record(action=supported)
                self.assertEqual(result.action, supported)
                self.assertIsNotNone(result.id)

    def test_record_has_the_seven_required_fields(self):
        result = self.record()
        for field in RECORD_FIELDS:
            self.assertTrue(hasattr(result, field), field)

    def test_record_preserves_user_moderator_reason_and_report(self):
        result = self.record()
        self.assertEqual(result.user_id, 1001)
        self.assertEqual(result.moderator_id, 2001)
        self.assertEqual(result.report_id, 5001)
        self.assertEqual(result.reason, VALID_REASON)

    def test_action_without_report_stores_none(self):
        result = self.record(report_id=None)
        self.assertIsNone(result.report_id)

    def test_timestamp_is_timezone_aware_utc(self):
        result = self.record()
        self.assertIsNotNone(result.created_at.tzinfo)
        self.assertEqual(result.created_at.utcoffset().total_seconds(), 0)

    def test_database_assigns_sequential_ids(self):
        first = self.record()
        second = self.record()
        self.assertEqual((first.id, second.id), (1, 2))


class IdGenerationTests(ActionHistoryTestCase):
    def test_ids_continue_after_existing_records(self):
        self.session.add(moderation_action(action_id=5, report_id=None))
        self.session.flush()
        result = self.record()
        self.assertEqual(result.id, 6)


class ValidationFailureTests(ActionHistoryTestCase):
    def test_unknown_user_raises(self):
        self.assert_rejected(ActionUserNotFoundError, user_id=9999)

    def test_unknown_moderator_raises(self):
        self.assert_rejected(ActionModeratorNotFoundError, moderator_id=9999)

    def test_inactive_moderator_raises(self):
        self.assert_rejected(InvalidModerationActionError, moderator_id=2004)

    def test_unknown_report_raises(self):
        self.assert_rejected(ActionReportNotFoundError, report_id=9999)

    def test_report_for_another_user_raises(self):
        self.assert_rejected(
            InvalidModerationActionError, user_id=1001, report_id=5002
        )

    def test_report_assigned_to_another_moderator_raises(self):
        self.assert_rejected(
            InvalidModerationActionError, user_id=1002, report_id=5002
        )

    def test_unsupported_action_raises(self):
        self.assert_rejected(InvalidModerationActionError, action="delete")

    def test_empty_reason_raises(self):
        self.assert_rejected(InvalidModerationActionError, reason="")

    def test_whitespace_only_reason_raises(self):
        self.assert_rejected(InvalidModerationActionError, reason="   ")

    def test_boolean_user_id_raises(self):
        self.assert_rejected(InvalidModerationActionError, user_id=True)

    def test_boolean_moderator_id_raises(self):
        self.assert_rejected(InvalidModerationActionError, moderator_id=False)

    def test_non_integer_user_id_raises(self):
        self.assert_rejected(InvalidModerationActionError, user_id="1001")

    def test_non_integer_report_id_raises(self):
        self.assert_rejected(InvalidModerationActionError, report_id="5001")

    def test_boolean_report_id_raises(self):
        self.assert_rejected(InvalidModerationActionError, report_id=True)


class HistoryRetrievalTests(ActionHistoryTestCase):
    def add_spec_example_actions(self):
        self.session.add_all(
            [
                moderation_action(
                    action_id=1,
                    user_id=1001,
                    created_at=datetime(
                        2026, 1, 1, 10, 0, tzinfo=timezone.utc
                    ),
                ),
                moderation_action(
                    action_id=2,
                    user_id=1002,
                    created_at=datetime(
                        2026, 1, 2, 10, 0, tzinfo=timezone.utc
                    ),
                ),
                moderation_action(
                    action_id=3,
                    user_id=1001,
                    created_at=datetime(
                        2026, 1, 3, 10, 0, tzinfo=timezone.utc
                    ),
                ),
            ]
        )
        self.session.flush()

    def test_returns_all_actions_for_user_and_excludes_others(self):
        self.add_spec_example_actions()
        history = get_actions_for_user(self.session, 1001)
        self.assertEqual([item.id for item in history], [1, 3])

    def test_user_without_history_gets_empty_list(self):
        self.add_spec_example_actions()
        self.assertEqual(get_actions_for_user(self.session, 9999), [])

    def test_results_are_ordered_oldest_first(self):
        self.add_spec_example_actions()
        history = get_actions_for_user(self.session, 1001)
        self.assertEqual(
            [item.created_at for item in history],
            sorted(item.created_at for item in history),
        )

    def test_equal_timestamps_are_ordered_by_id(self):
        timestamp = datetime(2026, 1, 1, 10, 0, tzinfo=timezone.utc)
        self.session.add_all(
            [
                moderation_action(action_id=2, created_at=timestamp),
                moderation_action(action_id=1, created_at=timestamp),
            ]
        )
        self.session.flush()
        history = get_actions_for_user(self.session, 1001)
        self.assertEqual([item.id for item in history], [1, 2])


class AppendOnlyTests(ActionHistoryTestCase):
    def test_existing_actions_remain_unchanged_after_new_record(self):
        self.session.add(moderation_action(action_id=1))
        self.session.flush()
        existing = self.session.get(ModerationAction, 1)
        snapshot = (
            existing.user_id,
            existing.moderator_id,
            existing.report_id,
            existing.action,
            existing.reason,
            existing.created_at,
        )

        self.record()

        self.session.expire_all()
        stored = self.session.get(ModerationAction, 1)
        self.assertEqual(self.action_count(), 2)
        self.assertEqual(
            (
                stored.user_id,
                stored.moderator_id,
                stored.report_id,
                stored.action,
                stored.reason,
                stored.created_at,
            ),
            snapshot,
        )

    def test_rejected_operation_does_not_touch_existing_records(self):
        self.session.add(moderation_action(action_id=1))
        self.session.flush()
        self.assert_rejected(InvalidModerationActionError, moderator_id=2004)
        self.assertEqual(self.action_count(), 1)


class TransactionTests(ActionHistoryTestCase):
    def test_rollback_removes_the_newly_created_action(self):
        self.record()
        self.session.rollback()

        fresh = self.open_session()
        self.assertEqual(table_counts(fresh)["moderation_actions"], 0)

    def test_committed_action_is_visible_to_a_new_session(self):
        result = self.record()
        self.session.commit()

        fresh = self.open_session()
        self.assertIsNotNone(fresh.get(ModerationAction, result.id))


class SeedFileIntegrityTests(RepositoryTestCase):
    def test_seed_files_unchanged_after_successful_record(self):
        before = seed_digests()
        import_seed_data(self.session)
        result = record_moderation_action(
            self.session,
            1001,
            2001,
            "warning",
            "Real seed data must stay untouched.",
        )
        self.assertEqual(result.action, "warning")
        self.assertEqual(seed_digests(), before)

    def test_seed_files_unchanged_after_rejected_record(self):
        before = seed_digests()
        import_seed_data(self.session)
        with self.assertRaises(InvalidModerationActionError):
            record_moderation_action(
                self.session,
                1001,
                2004,
                "warning",
                "Rejected action must write nothing.",
            )
        self.assertEqual(seed_digests(), before)
