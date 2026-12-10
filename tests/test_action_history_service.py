"""Tests for the append-only moderation action history service."""

import copy
import hashlib
import sys
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from unittest import mock

# The project uses a src layout and is not packaged yet, so make the package
# importable when tests run from the repository root.
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from trust_safety.services import action_history_service  # noqa: E402
from trust_safety.services.action_history_service import (  # noqa: E402
    ActionModeratorNotFoundError,
    ActionReportNotFoundError,
    ActionUserNotFoundError,
    InvalidModerationActionError,
    get_actions_for_user,
    record_moderation_action,
)

SEED_DIR = Path(__file__).resolve().parents[1] / "data" / "seed"

RECORD_FIELDS = {
    "id",
    "user_id",
    "moderator_id",
    "report_id",
    "action",
    "reason",
    "created_at",
}

VALID_REASON = "Repeated use of prohibited language in live rooms."


class ActionHistoryTestCase(unittest.TestCase):
    """Shared fixtures: two users, one active and one inactive moderator."""

    def setUp(self):
        self.users = [
            {"id": 1001, "username": "user_alpha"},
            {"id": 1002, "username": "user_beta"},
        ]
        self.moderators = [
            {"id": 2001, "username": "mod_sarah", "is_active": True},
            {"id": 2004, "username": "mod_omar", "is_active": False},
        ]
        self.reports = [
            {"id": 5001, "reported_user_id": 1001, "assigned_moderator_id": 2001},
            {"id": 5002, "reported_user_id": 1002, "assigned_moderator_id": 2002},
        ]

    def record(self, actions, **overrides):
        kwargs = {
            "user_id": 1001,
            "moderator_id": 2001,
            "action": "warning",
            "reason": VALID_REASON,
            "report_id": 5001,
        }
        kwargs.update(overrides)
        with (
            mock.patch.object(
                action_history_service, "load_users", return_value=self.users
            ),
            mock.patch.object(
                action_history_service, "load_moderators", return_value=self.moderators
            ),
            mock.patch.object(
                action_history_service, "load_reports", return_value=self.reports
            ),
        ):
            return record_moderation_action(actions, **kwargs)

    def assert_rejected(self, exception, actions, **overrides):
        snapshot = copy.deepcopy(actions)
        with self.assertRaises(exception):
            self.record(actions, **overrides)
        self.assertEqual(actions, snapshot)

    @staticmethod
    def action(action_id, user_id=1001, created_at="2026-01-01T10:00:00+00:00"):
        return {
            "id": action_id,
            "user_id": user_id,
            "moderator_id": 2001,
            "report_id": None,
            "action": "warning",
            "reason": f"Reason for action {action_id}.",
            "created_at": created_at,
        }


class SuccessfulRecordingTests(ActionHistoryTestCase):
    def test_each_supported_action_is_recorded(self):
        for supported in ("warning", "suspension", "ban", "reinstatement", "dismissal"):
            with self.subTest(action=supported):
                actions = []
                result = self.record(actions, action=supported)
                self.assertEqual(result["action"], supported)
                self.assertEqual(len(actions), 1)

    def test_record_has_exactly_the_seven_required_fields(self):
        result = self.record([])
        self.assertEqual(set(result), RECORD_FIELDS)

    def test_record_preserves_user_moderator_reason_and_report(self):
        result = self.record([])
        self.assertEqual(result["user_id"], 1001)
        self.assertEqual(result["moderator_id"], 2001)
        self.assertEqual(result["report_id"], 5001)
        self.assertEqual(result["reason"], VALID_REASON)

    def test_action_without_report_stores_none(self):
        result = self.record([], report_id=None)
        self.assertIsNone(result["report_id"])

    def test_timestamp_is_iso8601_and_timezone_aware(self):
        result = self.record([])
        parsed = datetime.fromisoformat(result["created_at"])
        self.assertEqual(parsed.utcoffset(), timedelta(0))

    def test_append_happens_exactly_once_and_returns_a_copy(self):
        actions = []
        result = self.record(actions)
        self.assertEqual(len(actions), 1)
        self.assertEqual(actions[0], result)
        self.assertIsNot(actions[0], result)


class IdGenerationTests(ActionHistoryTestCase):
    def test_empty_collection_starts_at_one(self):
        result = self.record([])
        self.assertEqual(result["id"], 1)

    def test_sequential_ids_continue(self):
        actions = [self.action(1), self.action(2), self.action(3)]
        result = self.record(actions)
        self.assertEqual(result["id"], 4)

    def test_non_sequential_ids_use_max_plus_one(self):
        actions = [self.action(1), self.action(2), self.action(5)]
        result = self.record(actions)
        self.assertEqual(result["id"], 6)


class ValidationFailureTests(ActionHistoryTestCase):
    def test_unknown_user_raises(self):
        actions = [self.action(1)]
        self.assert_rejected(ActionUserNotFoundError, actions, user_id=9999)

    def test_unknown_moderator_raises(self):
        actions = [self.action(1)]
        self.assert_rejected(ActionModeratorNotFoundError, actions, moderator_id=9999)

    def test_inactive_moderator_raises(self):
        actions = [self.action(1)]
        self.assert_rejected(
            InvalidModerationActionError, actions, moderator_id=2004
        )

    def test_unknown_report_raises(self):
        actions = [self.action(1)]
        self.assert_rejected(ActionReportNotFoundError, actions, report_id=9999)

    def test_report_for_another_user_raises(self):
        actions = [self.action(1)]
        self.assert_rejected(
            InvalidModerationActionError, actions, user_id=1001, report_id=5002
        )

    def test_report_assigned_to_another_moderator_raises(self):
        actions = [self.action(1)]
        self.assert_rejected(
            InvalidModerationActionError, actions, user_id=1002, report_id=5002
        )

    def test_unsupported_action_raises(self):
        actions = [self.action(1)]
        self.assert_rejected(InvalidModerationActionError, actions, action="delete")

    def test_empty_reason_raises(self):
        actions = [self.action(1)]
        self.assert_rejected(InvalidModerationActionError, actions, reason="")

    def test_whitespace_only_reason_raises(self):
        actions = [self.action(1)]
        self.assert_rejected(InvalidModerationActionError, actions, reason="   ")

    def test_non_list_actions_raises(self):
        with self.assertRaises(InvalidModerationActionError):
            self.record({"not": "a list"})

    def test_boolean_user_id_raises(self):
        actions = [self.action(1)]
        self.assert_rejected(InvalidModerationActionError, actions, user_id=True)

    def test_boolean_moderator_id_raises(self):
        actions = [self.action(1)]
        self.assert_rejected(InvalidModerationActionError, actions, moderator_id=False)

    def test_non_integer_user_id_raises(self):
        actions = [self.action(1)]
        self.assert_rejected(InvalidModerationActionError, actions, user_id="1001")

    def test_non_integer_report_id_raises(self):
        actions = [self.action(1)]
        self.assert_rejected(InvalidModerationActionError, actions, report_id="5001")

    def test_boolean_report_id_raises(self):
        actions = [self.action(1)]
        self.assert_rejected(InvalidModerationActionError, actions, report_id=True)


class HistoryRetrievalTests(ActionHistoryTestCase):
    def spec_example_actions(self):
        return [
            self.action(1, user_id=1001, created_at="2026-01-01T10:00:00+00:00"),
            self.action(2, user_id=1002, created_at="2026-01-02T10:00:00+00:00"),
            self.action(3, user_id=1001, created_at="2026-01-03T10:00:00+00:00"),
        ]

    def test_returns_all_actions_for_user_and_excludes_others(self):
        history = get_actions_for_user(self.spec_example_actions(), 1001)
        self.assertEqual([item["id"] for item in history], [1, 3])

    def test_user_without_history_gets_empty_list(self):
        self.assertEqual(get_actions_for_user(self.spec_example_actions(), 9999), [])

    def test_results_are_ordered_oldest_first(self):
        actions = [
            self.action(3, created_at="2026-01-03T10:00:00+00:00"),
            self.action(1, created_at="2026-01-01T10:00:00+00:00"),
        ]
        history = get_actions_for_user(actions, 1001)
        self.assertEqual([item["id"] for item in history], [1, 3])

    def test_original_collection_is_not_reordered(self):
        actions = [
            self.action(3, created_at="2026-01-03T10:00:00+00:00"),
            self.action(1, created_at="2026-01-01T10:00:00+00:00"),
        ]
        get_actions_for_user(actions, 1001)
        self.assertEqual([item["id"] for item in actions], [3, 1])

    def test_mutating_recorded_result_does_not_modify_stored_record(self):
        actions = []
        result = self.record(actions)
        result["reason"] = "tampered"
        self.assertEqual(actions[0]["reason"], VALID_REASON)

    def test_mutating_history_record_does_not_modify_stored_record(self):
        actions = self.spec_example_actions()
        history = get_actions_for_user(actions, 1001)
        history[0]["reason"] = "tampered"
        self.assertEqual(actions[0]["reason"], "Reason for action 1.")


class AppendOnlyTests(ActionHistoryTestCase):
    def test_existing_actions_remain_unchanged_after_new_record(self):
        existing = [self.action(1), self.action(2)]
        before = copy.deepcopy(existing)
        self.record(existing)
        self.assertEqual(len(existing), 3)
        self.assertEqual(existing[:2], before)

    def test_rejected_operation_does_not_touch_existing_records(self):
        existing = [self.action(1), self.action(2)]
        self.assert_rejected(
            InvalidModerationActionError, existing, moderator_id=2004
        )


class SeedFileIntegrityTests(unittest.TestCase):
    def seed_digests(self):
        return {
            name: hashlib.sha256((SEED_DIR / name).read_bytes()).hexdigest()
            for name in ("users.json", "reports.json", "moderators.json")
        }

    def test_seed_files_unchanged_after_successful_record(self):
        before = self.seed_digests()
        result = record_moderation_action(
            [], 1001, 2001, "warning", "Real seed data must stay untouched."
        )
        self.assertEqual(result["action"], "warning")
        self.assertEqual(self.seed_digests(), before)

    def test_seed_files_unchanged_after_rejected_record(self):
        # 2004 (mod_omar) is inactive in the seed data.
        before = self.seed_digests()
        with self.assertRaises(InvalidModerationActionError):
            record_moderation_action(
                [], 1001, 2004, "warning", "Rejected action must write nothing."
            )
        self.assertEqual(self.seed_digests(), before)


if __name__ == "__main__":
    unittest.main()
