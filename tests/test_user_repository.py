"""Tests for the user repository."""

from repository_support import RepositoryTestCase, user

from trust_safety.db.models import User
from trust_safety.repositories.user_repository import (
    create_user,
    get_user_by_id,
    get_user_by_username,
    list_users,
)


class UserRepositoryTests(RepositoryTestCase):
    def test_create_user_flushes_and_returns_orm_object(self):
        created = create_user(self.session, user())
        self.assertIsInstance(created, User)
        self.assertIs(self.session.get(User, 1001), created)

    def test_get_user_by_id_returns_match(self):
        create_user(self.session, user())
        stored = get_user_by_id(self.session, 1001)
        self.assertEqual(stored.username, "user_alpha")

    def test_get_user_by_id_returns_none_when_absent(self):
        self.assertIsNone(get_user_by_id(self.session, 9999))

    def test_get_user_by_username_returns_match(self):
        create_user(self.session, user())
        self.assertEqual(
            get_user_by_username(self.session, "user_alpha").id, 1001
        )

    def test_username_lookup_is_case_sensitive(self):
        create_user(self.session, user())
        self.assertIsNone(get_user_by_username(self.session, "USER_ALPHA"))

    def test_list_users_returns_all_ordered_by_id(self):
        create_user(self.session, user(1003, "user_gamma"))
        create_user(self.session, user(1001, "user_alpha"))
        create_user(self.session, user(1002, "user_beta"))
        self.assertEqual(
            [stored.id for stored in list_users(self.session)],
            [1001, 1002, 1003],
        )

    def test_duplicate_usernames_are_rejected_by_the_database(self):
        create_user(self.session, user())
        self.assert_flush_rejected(user(1002, "user_alpha"))

    def test_repository_does_not_commit(self):
        create_user(self.session, user())
        self.session.rollback()

        other_session = self.open_session()
        self.assertIsNone(get_user_by_id(other_session, 1001))
