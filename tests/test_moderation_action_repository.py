"""Tests for the moderation action repository."""

from datetime import datetime, timezone

from repository_support import (
    RepositoryTestCase,
    add_base_records,
    moderation_action,
)

import trust_safety.repositories.moderation_action_repository as action_repository
from trust_safety.repositories.moderation_action_repository import (
    create_moderation_action,
    get_action_by_id,
    get_actions_for_user,
    list_actions,
)


class ModerationActionRepositoryTests(RepositoryTestCase):
    def setUp(self):
        super().setUp()
        add_base_records(self.session)

    def test_create_action_assigns_database_ids(self):
        first = create_moderation_action(self.session, moderation_action())
        second = create_moderation_action(self.session, moderation_action())
        self.assertEqual((first.id, second.id), (1, 2))
        self.assertEqual(get_action_by_id(self.session, 2).id, 2)

    def test_get_action_by_id_returns_none_when_absent(self):
        self.assertIsNone(get_action_by_id(self.session, 9999))

    def test_get_actions_for_user_filters_by_user(self):
        create_moderation_action(self.session, moderation_action(user_id=1001))
        create_moderation_action(self.session, moderation_action(user_id=1002))
        create_moderation_action(self.session, moderation_action(user_id=1001))
        self.assertEqual(
            [stored.id for stored in get_actions_for_user(self.session, 1001)],
            [1, 3],
        )

    def test_get_actions_for_user_orders_oldest_first(self):
        later = datetime(2026, 9, 1, 9, 0, tzinfo=timezone.utc)
        create_moderation_action(
            self.session, moderation_action(created_at=later)
        )
        create_moderation_action(self.session, moderation_action())
        self.assertEqual(
            [stored.id for stored in get_actions_for_user(self.session, 1001)],
            [2, 1],
        )

    def test_equal_timestamps_are_ordered_by_id(self):
        create_moderation_action(self.session, moderation_action())
        create_moderation_action(self.session, moderation_action())
        create_moderation_action(self.session, moderation_action())
        self.assertEqual(
            [stored.id for stored in get_actions_for_user(self.session, 1001)],
            [1, 2, 3],
        )

    def test_list_actions_orders_oldest_first(self):
        later = datetime(2026, 9, 1, 9, 0, tzinfo=timezone.utc)
        create_moderation_action(
            self.session, moderation_action(created_at=later)
        )
        create_moderation_action(self.session, moderation_action())
        self.assertEqual(
            [stored.id for stored in list_actions(self.session)], [2, 1]
        )

    def test_invalid_report_reference_is_rejected_by_the_database(self):
        self.assert_flush_rejected(moderation_action(report_id=9999))

    def test_repository_exposes_no_update_or_delete_functions(self):
        public_names = [
            name
            for name in dir(action_repository)
            if not name.startswith("_")
        ]
        forbidden = [
            name
            for name in public_names
            if name.startswith(("update_", "delete_"))
        ]
        self.assertEqual(forbidden, [])
