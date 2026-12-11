"""Tests for the moderator repository."""

from repository_support import RepositoryTestCase, moderator

from trust_safety.db.models import Moderator
from trust_safety.repositories.moderator_repository import (
    create_moderator,
    get_moderator_by_id,
    get_moderator_by_username,
    list_moderators,
)


class ModeratorRepositoryTests(RepositoryTestCase):
    def test_create_moderator_flushes_and_returns_orm_object(self):
        created = create_moderator(self.session, moderator())
        self.assertIsInstance(created, Moderator)
        self.assertIs(self.session.get(Moderator, 2001), created)

    def test_get_moderator_by_id_returns_match(self):
        create_moderator(self.session, moderator())
        stored = get_moderator_by_id(self.session, 2001)
        self.assertEqual(stored.username, "mod_sarah")

    def test_get_moderator_by_id_returns_none_when_absent(self):
        self.assertIsNone(get_moderator_by_id(self.session, 9999))

    def test_get_moderator_by_username_returns_match(self):
        create_moderator(self.session, moderator())
        self.assertEqual(
            get_moderator_by_username(self.session, "mod_sarah").id, 2001
        )

    def test_list_moderators_returns_all_ordered_by_id(self):
        create_moderator(self.session, moderator(2003, "mod_priya"))
        create_moderator(self.session, moderator(2001, "mod_sarah"))
        create_moderator(self.session, moderator(2002, "mod_daniel"))
        self.assertEqual(
            [stored.id for stored in list_moderators(self.session)],
            [2001, 2002, 2003],
        )

    def test_list_moderators_includes_inactive_moderators(self):
        create_moderator(self.session, moderator(2004, "mod_omar", is_active=False))
        stored = list_moderators(self.session)
        self.assertEqual([row.username for row in stored], ["mod_omar"])
        self.assertFalse(stored[0].is_active)

    def test_duplicate_moderator_emails_are_rejected_by_the_database(self):
        create_moderator(self.session, moderator())
        self.assert_flush_rejected(
            moderator(2002, "mod_daniel", email="mod_sarah@example.com")
        )
