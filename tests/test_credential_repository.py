"""Tests for the moderator credential repository."""

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from repository_support import RepositoryTestCase, moderator

from trust_safety.db.models import ModeratorCredential
from trust_safety.repositories.credential_repository import (
    create_credential,
    get_credential_by_moderator_id,
)
from trust_safety.repositories.moderator_repository import create_moderator

SAMPLE_HASH = "$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA"


class CredentialRepositoryTests(RepositoryTestCase):
    def setUp(self):
        super().setUp()
        create_moderator(self.session, moderator(2001, "mod_sarah"))
        create_moderator(self.session, moderator(2002, "mod_daniel"))
        self.session.commit()

    def all_credentials(self, session=None):
        return list(
            (session or self.open_session())
            .scalars(select(ModeratorCredential))
            .all()
        )

    def test_create_credential_flushes_and_returns_orm_object(self):
        created = create_credential(self.session, 2001, SAMPLE_HASH)

        self.assertIsInstance(created, ModeratorCredential)
        self.assertIsNotNone(created.id)
        self.assertEqual(created.moderator_id, 2001)
        self.assertEqual(created.password_hash, SAMPLE_HASH)
        self.assertEqual(created.created_at.utcoffset().total_seconds(), 0)
        self.assertIs(self.session.get(ModeratorCredential, created.id), created)

    def test_get_credential_by_moderator_id_returns_match(self):
        created = create_credential(self.session, 2001, SAMPLE_HASH)

        stored = get_credential_by_moderator_id(self.session, 2001)

        self.assertIs(stored, created)
        self.assertEqual(stored.moderator_id, 2001)
        self.assertEqual(stored.password_hash, SAMPLE_HASH)

    def test_get_credential_by_moderator_id_returns_none_when_absent(self):
        self.assertIsNone(get_credential_by_moderator_id(self.session, 2001))

        create_credential(self.session, 2001, SAMPLE_HASH)

        self.assertIsNone(get_credential_by_moderator_id(self.session, 2002))

    def test_multiple_moderators_can_each_have_a_credential(self):
        create_credential(self.session, 2001, SAMPLE_HASH)
        create_credential(self.session, 2002, SAMPLE_HASH)
        self.session.commit()

        fresh = self.open_session()
        self.assertEqual(
            get_credential_by_moderator_id(fresh, 2001).moderator_id, 2001
        )
        self.assertEqual(
            get_credential_by_moderator_id(fresh, 2002).moderator_id, 2002
        )

    def test_duplicate_credentials_are_rejected_by_the_database(self):
        original = create_credential(self.session, 2001, SAMPLE_HASH)
        self.session.commit()

        with self.assertRaises(IntegrityError):
            create_credential(self.session, 2001, "another-hash")
        self.session.rollback()

        fresh = self.open_session()
        stored = get_credential_by_moderator_id(fresh, 2001)
        self.assertEqual(stored.id, original.id)
        self.assertEqual(stored.password_hash, SAMPLE_HASH)
        self.assertEqual(len(self.all_credentials(fresh)), 1)

    def test_nonexistent_moderator_is_rejected_by_the_foreign_key(self):
        with self.assertRaises(IntegrityError):
            create_credential(self.session, 9999, SAMPLE_HASH)
        self.session.rollback()

        self.assertEqual(self.all_credentials(), [])

    def test_blank_password_hash_is_rejected_by_the_database(self):
        for value in ("", "   "):
            with self.subTest(value=repr(value)):
                with self.assertRaises(IntegrityError):
                    create_credential(self.session, 2001, value)
                self.session.rollback()

        self.assertEqual(self.all_credentials(), [])

    def test_repository_does_not_commit(self):
        create_credential(self.session, 2001, SAMPLE_HASH)

        self.assertEqual(self.all_credentials(), [])

        self.session.commit()
        self.assertEqual(len(self.all_credentials()), 1)

    def test_rollback_leaves_no_credential_behind(self):
        create_credential(self.session, 2001, SAMPLE_HASH)
        self.session.rollback()

        fresh = self.open_session()
        self.assertIsNone(
            get_credential_by_moderator_id(fresh, 2001)
        )
        self.assertEqual(self.all_credentials(fresh), [])
