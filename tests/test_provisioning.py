"""Tests for secure moderator credential provisioning."""

import io
from contextlib import redirect_stderr, redirect_stdout
from unittest import mock

from pwdlib import PasswordHash
from sqlalchemy import select

from repository_support import RepositoryTestCase, moderator

from trust_safety import provisioning
from trust_safety.db.models import ModeratorCredential
from trust_safety.provisioning import (
    CredentialProvisioningError,
    provision_credential,
)
from trust_safety.repositories import credential_repository
from trust_safety.repositories.moderator_repository import create_moderator

DEV_PASSWORD = "correct horse battery staple"
VERIFIER = PasswordHash.recommended()


class ProvisioningTestCase(RepositoryTestCase):
    def setUp(self):
        super().setUp()
        create_moderator(self.session, moderator(2001, "mod_sarah"))
        create_moderator(self.session, moderator(2002, "mod_daniel"))
        create_moderator(
            self.session, moderator(2004, "mod_omar", is_active=False)
        )
        self.session.commit()

    def stored_credentials(self, session=None):
        target = session or self.open_session()
        return list(target.scalars(select(ModeratorCredential)).all())


class ProvisionCredentialTests(ProvisioningTestCase):
    def test_credential_is_stored_as_argon2_hash_not_plaintext(self):
        created = provision_credential(self.session, 2001, DEV_PASSWORD)

        self.assertIsInstance(created, ModeratorCredential)
        self.assertEqual(created.moderator_id, 2001)
        self.assertNotEqual(created.password_hash, DEV_PASSWORD)
        self.assertNotIn(DEV_PASSWORD, created.password_hash)
        self.assertTrue(created.password_hash.startswith("$argon2"))
        self.assertTrue(VERIFIER.verify(DEV_PASSWORD, created.password_hash))
        self.assertFalse(
            VERIFIER.verify("some other password", created.password_hash)
        )

    def test_credential_can_be_retrieved_by_moderator_id(self):
        created = provision_credential(self.session, 2001, DEV_PASSWORD)
        self.session.commit()

        fresh = self.open_session()
        stored = credential_repository.get_credential_by_moderator_id(
            fresh, 2001
        )
        self.assertEqual(stored.id, created.id)
        self.assertEqual(stored.password_hash, created.password_hash)
        self.assertEqual(stored.created_at.utcoffset().total_seconds(), 0)
        self.assertIsNone(
            credential_repository.get_credential_by_moderator_id(fresh, 2002)
        )

    def test_same_password_gets_a_unique_salted_hash_per_moderator(self):
        first = provision_credential(self.session, 2001, DEV_PASSWORD)
        second = provision_credential(self.session, 2002, DEV_PASSWORD)

        self.assertNotEqual(first.password_hash, second.password_hash)
        self.assertTrue(VERIFIER.verify(DEV_PASSWORD, first.password_hash))
        self.assertTrue(VERIFIER.verify(DEV_PASSWORD, second.password_hash))

    def test_nonexistent_moderator_cannot_receive_credentials(self):
        with self.assertRaisesRegex(
            CredentialProvisioningError, "does not exist"
        ):
            provision_credential(self.session, 9999, DEV_PASSWORD)

        self.assertEqual(self.stored_credentials(), [])

    def test_inactive_moderator_cannot_receive_credentials(self):
        with self.assertRaisesRegex(CredentialProvisioningError, "inactive"):
            provision_credential(self.session, 2004, DEV_PASSWORD)

        self.assertEqual(self.stored_credentials(), [])

    def test_second_credential_for_same_moderator_is_rejected(self):
        first = provision_credential(self.session, 2001, DEV_PASSWORD)
        self.session.commit()

        with self.assertRaisesRegex(
            CredentialProvisioningError, "already has a credential"
        ):
            provision_credential(self.session, 2001, "another password")

        fresh = self.open_session()
        stored = credential_repository.get_credential_by_moderator_id(
            fresh, 2001
        )
        self.assertEqual(stored.password_hash, first.password_hash)
        self.assertTrue(VERIFIER.verify(DEV_PASSWORD, stored.password_hash))
        self.assertEqual(len(self.stored_credentials(fresh)), 1)

    def test_blank_password_is_rejected(self):
        for password in ("", "   ", "\t\n"):
            with self.subTest(password=repr(password)):
                with self.assertRaisesRegex(
                    CredentialProvisioningError, "non-whitespace"
                ):
                    provision_credential(self.session, 2001, password)

        self.assertEqual(self.stored_credentials(), [])

    def test_provisioning_does_not_commit_until_the_caller_commits(self):
        provision_credential(self.session, 2001, DEV_PASSWORD)

        self.assertEqual(self.stored_credentials(), [])

        self.session.commit()
        self.assertEqual(len(self.stored_credentials()), 1)

    def test_rollback_leaves_no_credential_behind(self):
        provision_credential(self.session, 2001, DEV_PASSWORD)
        self.session.rollback()

        fresh = self.open_session()
        self.assertIsNone(
            credential_repository.get_credential_by_moderator_id(fresh, 2001)
        )
        self.assertEqual(self.stored_credentials(fresh), [])


class ProvisioningCliTests(ProvisioningTestCase):
    def run_cli(self, moderator_id, typed_passwords):
        stdout, stderr = io.StringIO(), io.StringIO()
        with mock.patch.object(
            provisioning.getpass, "getpass", side_effect=typed_passwords
        ) as prompt, redirect_stdout(stdout), redirect_stderr(stderr):
            exit_code = provisioning.main(
                [str(moderator_id)], session_factory=self.Session
            )
        return exit_code, stdout.getvalue(), stderr.getvalue(), prompt

    def test_cli_provisions_credential_and_commits(self):
        exit_code, out, err, prompt = self.run_cli(
            2001, [DEV_PASSWORD, DEV_PASSWORD]
        )

        self.assertEqual(exit_code, 0)
        self.assertEqual(prompt.call_count, 2)
        self.assertIn("Credential created for moderator 2001.", out)
        self.assertEqual(err, "")
        self.assertNotIn(DEV_PASSWORD, out + err)

        fresh = self.open_session()
        stored = credential_repository.get_credential_by_moderator_id(
            fresh, 2001
        )
        self.assertIsNotNone(stored)
        self.assertNotIn(DEV_PASSWORD, stored.password_hash)
        self.assertTrue(VERIFIER.verify(DEV_PASSWORD, stored.password_hash))

    def test_cli_rejects_mismatched_confirmation(self):
        exit_code, out, err, prompt = self.run_cli(
            2001, [DEV_PASSWORD, "different password"]
        )

        self.assertEqual(exit_code, 1)
        self.assertEqual(prompt.call_count, 2)
        self.assertIn("Passwords do not match", err)
        self.assertNotIn(DEV_PASSWORD, out + err)
        self.assertEqual(self.stored_credentials(), [])

    def test_cli_rejects_blank_password(self):
        exit_code, out, err, _ = self.run_cli(2001, ["   ", "   "])

        self.assertEqual(exit_code, 1)
        self.assertIn("non-whitespace", err)
        self.assertEqual(self.stored_credentials(), [])

    def test_cli_rejects_nonexistent_moderator_without_prompting(self):
        exit_code, out, err, prompt = self.run_cli(9999, [])

        self.assertEqual(exit_code, 1)
        self.assertIn("Moderator 9999 does not exist.", err)
        self.assertFalse(prompt.called)
        self.assertEqual(self.stored_credentials(), [])

    def test_cli_rejects_inactive_moderator_without_prompting(self):
        exit_code, out, err, prompt = self.run_cli(2004, [])

        self.assertEqual(exit_code, 1)
        self.assertIn("inactive", err)
        self.assertFalse(prompt.called)
        self.assertEqual(self.stored_credentials(), [])

    def test_cli_rejects_second_credential_without_prompting(self):
        self.assertEqual(
            self.run_cli(2001, [DEV_PASSWORD, DEV_PASSWORD])[0], 0
        )

        exit_code, out, err, prompt = self.run_cli(2001, [])

        self.assertEqual(exit_code, 1)
        self.assertIn("already has a credential", err)
        self.assertFalse(prompt.called)
        fresh = self.open_session()
        stored = credential_repository.get_credential_by_moderator_id(
            fresh, 2001
        )
        self.assertTrue(VERIFIER.verify(DEV_PASSWORD, stored.password_hash))
        self.assertEqual(len(self.stored_credentials(fresh)), 1)

    def test_cli_reports_a_database_integrity_conflict_cleanly(self):
        from sqlalchemy.exc import IntegrityError

        stdout, stderr = io.StringIO(), io.StringIO()
        conflict = IntegrityError(
            "INSERT INTO moderator_credentials",
            {},
            Exception("UNIQUE constraint failed: moderator_credentials.moderator_id"),
        )
        with mock.patch.object(
            provisioning.getpass,
            "getpass",
            side_effect=[DEV_PASSWORD, DEV_PASSWORD],
        ), mock.patch.object(
            credential_repository,
            "create_credential",
            side_effect=conflict,
        ), redirect_stdout(stdout), redirect_stderr(stderr):
            exit_code = provisioning.main(
                ["2001"], session_factory=self.Session
            )

        self.assertEqual(exit_code, 1)
        self.assertIn(
            "Moderator 2001 already has a credential.",
            stderr.getvalue(),
        )
        self.assertNotIn("Traceback", stderr.getvalue())
        self.assertNotIn(DEV_PASSWORD, stdout.getvalue() + stderr.getvalue())
        self.assertEqual(self.stored_credentials(), [])
