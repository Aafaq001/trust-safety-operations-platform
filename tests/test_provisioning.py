"""Tests for secure moderator credential provisioning."""

import io
import os
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

from pwdlib import PasswordHash
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, OperationalError

from repository_support import RepositoryTestCase, moderator

from trust_safety import provisioning
from trust_safety.db.config import DATABASE_URL_ENV
from trust_safety.db.database import (
    DEFAULT_DATABASE_URL,
    create_tables,
    make_engine,
    make_session_factory,
)
from trust_safety.db.models import ModeratorCredential
from trust_safety.provisioning import (
    CredentialProvisioningError,
    provision_credential,
)
from trust_safety.repositories import credential_repository
from trust_safety.repositories.moderator_repository import create_moderator

DEV_PASSWORD = "correct horse battery staple"
VERIFIER = PasswordHash.recommended()
POSTGRES_URL = (
    "postgresql+psycopg://ts_user:topsecret@127.0.0.1:1/trust_safety"
)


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


class ProvisioningDatabaseSelectionTests(ProvisioningTestCase):
    def test_cli_uses_explicit_sqlite_url_from_environment(self):
        sqlite_url = (
            f"sqlite:///{(Path(self.tmp.name) / 'provisioning_cli.db').as_posix()}"
        )
        setup_engine = make_engine(sqlite_url)
        self.addCleanup(setup_engine.dispose)
        create_tables(setup_engine)
        with make_session_factory(setup_engine)() as setup_session:
            create_moderator(setup_session, moderator(2001, "mod_sarah"))
            setup_session.commit()

        stdout, stderr = io.StringIO(), io.StringIO()
        with (
            mock.patch.dict(os.environ, {DATABASE_URL_ENV: sqlite_url}),
            mock.patch.object(
                provisioning, "make_engine", wraps=make_engine
            ) as engine_mock,
            mock.patch.object(
                provisioning.getpass,
                "getpass",
                side_effect=[DEV_PASSWORD, DEV_PASSWORD],
            ),
            redirect_stdout(stdout),
            redirect_stderr(stderr),
        ):
            exit_code = provisioning.main(["2001"])

        self.assertEqual(exit_code, 0)
        engine_mock.assert_called_once_with(sqlite_url)
        self.assertIn(
            "Credential created for moderator 2001.", stdout.getvalue()
        )
        self.assertEqual(stderr.getvalue(), "")
        output = stdout.getvalue() + stderr.getvalue()
        self.assertNotIn(DEV_PASSWORD, output)
        self.assertNotIn(sqlite_url, output)

        verify_engine = make_engine(sqlite_url)
        self.addCleanup(verify_engine.dispose)
        with make_session_factory(verify_engine)() as verify_session:
            stored = credential_repository.get_credential_by_moderator_id(
                verify_session, 2001
            )
        self.assertIsNotNone(stored)
        self.assertTrue(VERIFIER.verify(DEV_PASSWORD, stored.password_hash))

    def test_cli_uses_explicit_postgresql_url_from_environment(self):
        fake_engine = mock.Mock()
        fake_session = mock.Mock()
        fake_factory = mock.Mock(return_value=fake_session)
        stdout, stderr = io.StringIO(), io.StringIO()
        with (
            mock.patch.dict(os.environ, {DATABASE_URL_ENV: POSTGRES_URL}),
            mock.patch.object(
                provisioning, "make_engine", return_value=fake_engine
            ) as engine_mock,
            mock.patch.object(
                provisioning,
                "make_session_factory",
                return_value=fake_factory,
            ) as factory_mock,
            mock.patch.object(
                provisioning, "validate_provisionable_moderator"
            ) as validate_mock,
            mock.patch.object(
                provisioning, "provision_credential"
            ) as provision_mock,
            mock.patch.object(
                provisioning.getpass,
                "getpass",
                side_effect=[DEV_PASSWORD, DEV_PASSWORD],
            ) as prompt_mock,
            redirect_stdout(stdout),
            redirect_stderr(stderr),
        ):
            exit_code = provisioning.main(["2001"])

        self.assertEqual(exit_code, 0)
        engine_mock.assert_called_once_with(POSTGRES_URL)
        factory_mock.assert_called_once_with(fake_engine)
        validate_mock.assert_called_once_with(fake_session, 2001)
        provision_mock.assert_called_once_with(
            fake_session, 2001, DEV_PASSWORD
        )
        self.assertEqual(prompt_mock.call_count, 2)
        fake_session.commit.assert_called_once()
        fake_session.close.assert_called_once()
        fake_engine.dispose.assert_called_once()
        self.assertIn(
            "Credential created for moderator 2001.", stdout.getvalue()
        )
        self.assertEqual(stderr.getvalue(), "")
        output = stdout.getvalue() + stderr.getvalue()
        self.assertNotIn(DEV_PASSWORD, output)
        self.assertNotIn("topsecret", output)
        self.assertNotIn(POSTGRES_URL, output)

    def test_cli_uses_default_url_when_environment_variable_is_unset(self):
        fake_engine = mock.Mock()
        fake_session = mock.Mock()
        fake_factory = mock.Mock(return_value=fake_session)
        stdout, stderr = io.StringIO(), io.StringIO()
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop(DATABASE_URL_ENV, None)
            with (
                mock.patch.object(
                    provisioning, "make_engine", return_value=fake_engine
                ) as engine_mock,
                mock.patch.object(
                    provisioning,
                    "make_session_factory",
                    return_value=fake_factory,
                ),
                mock.patch.object(
                    provisioning, "validate_provisionable_moderator"
                ),
                mock.patch.object(provisioning, "provision_credential"),
                mock.patch.object(
                    provisioning.getpass,
                    "getpass",
                    side_effect=[DEV_PASSWORD, DEV_PASSWORD],
                ),
                redirect_stdout(stdout),
                redirect_stderr(stderr),
            ):
                exit_code = provisioning.main(["2001"])

        self.assertEqual(exit_code, 0)
        engine_mock.assert_called_once_with(DEFAULT_DATABASE_URL)
        self.assertTrue(DEFAULT_DATABASE_URL.startswith("sqlite:///"))
        fake_engine.dispose.assert_called_once()

    def test_invalid_environment_url_fails_without_creating_an_engine(self):
        cases = (
            ("", DATABASE_URL_ENV),
            ("   \t\n", DATABASE_URL_ENV),
            (
                "postgresql://ts_user:topsecret@localhost:5432/trust_safety",
                "postgresql+psycopg://",
            ),
            (
                "mysql+pymysql://ts_user:topsecret@localhost/trust_safety",
                DATABASE_URL_ENV,
            ),
        )
        for value, expected_fragment in cases:
            with self.subTest(value=repr(value)):
                stdout, stderr = io.StringIO(), io.StringIO()
                with (
                    mock.patch.dict(
                        os.environ, {DATABASE_URL_ENV: value}
                    ),
                    mock.patch.object(provisioning, "make_engine") as engine_mock,
                    mock.patch.object(
                        provisioning, "make_session_factory"
                    ) as factory_mock,
                    mock.patch.object(
                        provisioning.getpass, "getpass"
                    ) as prompt_mock,
                    redirect_stdout(stdout),
                    redirect_stderr(stderr),
                ):
                    exit_code = provisioning.main(["2001"])

                self.assertEqual(exit_code, 1)
                engine_mock.assert_not_called()
                factory_mock.assert_not_called()
                prompt_mock.assert_not_called()
                output = stdout.getvalue() + stderr.getvalue()
                self.assertIn(expected_fragment, stderr.getvalue())
                self.assertNotIn("topsecret", output)
                self.assertNotIn("Traceback", output)
                if value.strip():
                    self.assertNotIn(value, output)

    def test_engine_is_disposed_when_validation_fails(self):
        fake_engine = mock.Mock()
        fake_session = mock.Mock()
        fake_factory = mock.Mock(return_value=fake_session)
        stdout, stderr = io.StringIO(), io.StringIO()
        with (
            mock.patch.dict(os.environ, {DATABASE_URL_ENV: POSTGRES_URL}),
            mock.patch.object(
                provisioning, "make_engine", return_value=fake_engine
            ) as engine_mock,
            mock.patch.object(
                provisioning,
                "make_session_factory",
                return_value=fake_factory,
            ),
            mock.patch.object(
                provisioning,
                "validate_provisionable_moderator",
                side_effect=CredentialProvisioningError(
                    "Moderator 2001 already has a credential."
                ),
            ),
            mock.patch.object(provisioning.getpass, "getpass") as prompt_mock,
            redirect_stdout(stdout),
            redirect_stderr(stderr),
        ):
            exit_code = provisioning.main(["2001"])

        self.assertEqual(exit_code, 1)
        engine_mock.assert_called_once_with(POSTGRES_URL)
        prompt_mock.assert_not_called()
        fake_session.rollback.assert_called_once()
        fake_session.commit.assert_not_called()
        fake_session.close.assert_called_once()
        fake_engine.dispose.assert_called_once()
        self.assertIn(
            "already has a credential", stderr.getvalue()
        )
        output = stdout.getvalue() + stderr.getvalue()
        self.assertNotIn("topsecret", output)
        self.assertNotIn(POSTGRES_URL, output)

    def test_engine_is_disposed_when_session_factory_creation_fails(self):
        fake_engine = mock.Mock()
        stdout, stderr = io.StringIO(), io.StringIO()
        failure = RuntimeError(f"cannot create session factory for {POSTGRES_URL}")
        with (
            mock.patch.dict(os.environ, {DATABASE_URL_ENV: POSTGRES_URL}),
            mock.patch.object(
                provisioning, "make_engine", return_value=fake_engine
            ) as engine_mock,
            mock.patch.object(
                provisioning,
                "make_session_factory",
                side_effect=failure,
            ) as factory_mock,
            mock.patch.object(provisioning.getpass, "getpass") as prompt_mock,
            redirect_stdout(stdout),
            redirect_stderr(stderr),
        ):
            exit_code = provisioning.main(["2001"])

        self.assertEqual(exit_code, 1)
        engine_mock.assert_called_once_with(POSTGRES_URL)
        factory_mock.assert_called_once_with(fake_engine)
        prompt_mock.assert_not_called()
        fake_engine.dispose.assert_called_once()
        output = stdout.getvalue() + stderr.getvalue()
        self.assertIn(
            "Unable to initialize the configured database.",
            stderr.getvalue(),
        )
        self.assertNotIn("topsecret", output)
        self.assertNotIn(POSTGRES_URL, output)
        self.assertNotIn("Traceback", output)

    def test_engine_initialization_failure_does_not_expose_credentials(self):
        stdout, stderr = io.StringIO(), io.StringIO()
        failure = RuntimeError(f"cannot create engine for {POSTGRES_URL}")
        with (
            mock.patch.dict(os.environ, {DATABASE_URL_ENV: POSTGRES_URL}),
            mock.patch.object(
                provisioning, "make_engine", side_effect=failure
            ) as engine_mock,
            mock.patch.object(
                provisioning, "make_session_factory"
            ) as factory_mock,
            mock.patch.object(provisioning.getpass, "getpass") as prompt_mock,
            redirect_stdout(stdout),
            redirect_stderr(stderr),
        ):
            exit_code = provisioning.main(["2001"])

        self.assertEqual(exit_code, 1)
        engine_mock.assert_called_once_with(POSTGRES_URL)
        factory_mock.assert_not_called()
        prompt_mock.assert_not_called()
        output = stdout.getvalue() + stderr.getvalue()
        self.assertIn(
            "Unable to initialize the configured database.",
            stderr.getvalue(),
        )
        self.assertNotIn("topsecret", output)
        self.assertNotIn(POSTGRES_URL, output)
        self.assertNotIn("Traceback", output)

    def test_database_operation_failure_is_sanitized_and_rolled_back(self):
        fake_engine = mock.Mock()
        fake_session = mock.Mock()
        fake_factory = mock.Mock(return_value=fake_session)
        stdout, stderr = io.StringIO(), io.StringIO()
        failure = OperationalError(
            "SELECT 1",
            {},
            RuntimeError(f"connection failed for {POSTGRES_URL}"),
        )
        with (
            mock.patch.dict(os.environ, {DATABASE_URL_ENV: POSTGRES_URL}),
            mock.patch.object(
                provisioning, "make_engine", return_value=fake_engine
            ) as engine_mock,
            mock.patch.object(
                provisioning,
                "make_session_factory",
                return_value=fake_factory,
            ),
            mock.patch.object(
                provisioning,
                "validate_provisionable_moderator",
                side_effect=failure,
            ),
            mock.patch.object(provisioning.getpass, "getpass") as prompt_mock,
            redirect_stdout(stdout),
            redirect_stderr(stderr),
        ):
            exit_code = provisioning.main(["2001"])

        self.assertEqual(exit_code, 1)
        engine_mock.assert_called_once_with(POSTGRES_URL)
        prompt_mock.assert_not_called()
        fake_session.rollback.assert_called_once()
        fake_session.commit.assert_not_called()
        fake_session.close.assert_called_once()
        fake_engine.dispose.assert_called_once()
        output = stdout.getvalue() + stderr.getvalue()
        self.assertIn("Database operation failed", stderr.getvalue())
        self.assertNotIn("topsecret", output)
        self.assertNotIn(POSTGRES_URL, output)
        self.assertNotIn("Traceback", output)
