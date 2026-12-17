"""Tests for the moderator login service."""

import os
import secrets
from datetime import datetime, timezone
from unittest import mock

import jwt
from sqlalchemy import select

from repository_support import RepositoryTestCase, moderator

from trust_safety.auth.password import hash_password
from trust_safety.auth.token import (
    JWT_ALGORITHM,
    JWT_SECRET_ENV,
    TokenConfigurationError,
    decode_access_token,
)
from trust_safety.db.models import ModeratorCredential
from trust_safety.repositories import credential_repository
from trust_safety.repositories.moderator_repository import create_moderator
from trust_safety.services.auth_service import (
    GENERIC_AUTH_FAILURE,
    AuthenticationError,
    IssuedAccessToken,
    authenticate_moderator,
)

DEV_PASSWORD = "correct horse battery staple"
OTHER_PASSWORD = "another strong password"
TEST_SECRET = "test-secret-" + secrets.token_urlsafe(48)


class AuthServiceTestCase(RepositoryTestCase):
    def setUp(self):
        super().setUp()
        patcher = mock.patch.dict(
            os.environ, {JWT_SECRET_ENV: TEST_SECRET}
        )
        patcher.start()
        self.addCleanup(patcher.stop)

        create_moderator(self.session, moderator(2001, "mod_sarah"))
        create_moderator(self.session, moderator(2002, "mod_daniel"))
        create_moderator(self.session, moderator(2003, "mod_priya"))
        create_moderator(
            self.session, moderator(2004, "mod_omar", is_active=False)
        )
        self.add_credential(2001, DEV_PASSWORD)
        self.add_credential(2003, OTHER_PASSWORD)
        self.add_credential(2004, DEV_PASSWORD)
        self.session.commit()

    def add_credential(self, moderator_id, password):
        credential_repository.create_credential(
            self.session, moderator_id, hash_password(password)
        )

    def assert_generic_failure(self, username, password):
        with self.assertRaises(AuthenticationError) as caught:
            authenticate_moderator(self.session, username, password)
        self.assertEqual(str(caught.exception), GENERIC_AUTH_FAILURE)
        self.assertNotIn(DEV_PASSWORD, str(caught.exception))
        self.assertNotIn(OTHER_PASSWORD, str(caught.exception))
        return caught.exception


class SuccessfulLoginTests(AuthServiceTestCase):
    def test_valid_credentials_return_a_bearer_token(self):
        issued = authenticate_moderator(
            self.session, "mod_sarah", DEV_PASSWORD
        )

        self.assertIsInstance(issued, IssuedAccessToken)
        self.assertEqual(issued.token_type, "bearer")
        self.assertIsInstance(issued.access_token, str)
        self.assertEqual(issued.access_token.count("."), 2)

    def test_token_identifies_the_authenticated_moderator(self):
        issued = authenticate_moderator(
            self.session, "mod_sarah", DEV_PASSWORD
        )

        self.assertEqual(decode_access_token(issued.access_token), 2001)

    def test_token_payload_is_minimal_and_expires_in_the_future(self):
        issued = authenticate_moderator(
            self.session, "mod_sarah", DEV_PASSWORD
        )

        payload = jwt.decode(
            issued.access_token, TEST_SECRET, algorithms=[JWT_ALGORITHM]
        )
        self.assertEqual(set(payload), {"sub", "exp"})
        self.assertEqual(payload["sub"], "2001")
        self.assertGreater(
            payload["exp"], int(datetime.now(timezone.utc).timestamp())
        )

    def test_different_moderators_receive_tokens_for_their_own_identity(self):
        first = authenticate_moderator(
            self.session, "mod_sarah", DEV_PASSWORD
        )
        second = authenticate_moderator(
            self.session, "mod_priya", OTHER_PASSWORD
        )

        self.assertEqual(decode_access_token(first.access_token), 2001)
        self.assertEqual(decode_access_token(second.access_token), 2003)

    def test_successful_login_does_not_modify_the_database(self):
        fresh_before = self.open_session()
        hash_before = credential_repository.get_credential_by_moderator_id(
            fresh_before, 2001
        ).password_hash

        authenticate_moderator(self.session, "mod_sarah", DEV_PASSWORD)
        self.session.commit()

        fresh_after = self.open_session()
        stored = credential_repository.get_credential_by_moderator_id(
            fresh_after, 2001
        )
        self.assertEqual(stored.password_hash, hash_before)
        self.assertEqual(
            len(fresh_after.scalars(select(ModeratorCredential)).all()), 3
        )


class FailedLoginTests(AuthServiceTestCase):
    def test_wrong_password_is_rejected_generically(self):
        self.assert_generic_failure("mod_sarah", "wrong password")

    def test_unknown_username_is_rejected_generically(self):
        self.assert_generic_failure("mod_nobody", DEV_PASSWORD)

    def test_moderator_without_a_credential_is_rejected_generically(self):
        self.assert_generic_failure("mod_daniel", DEV_PASSWORD)

    def test_inactive_moderator_cannot_log_in_even_with_correct_password(self):
        self.assert_generic_failure("mod_omar", DEV_PASSWORD)

    def test_inactive_moderator_with_wrong_password_gets_same_failure(self):
        self.assert_generic_failure("mod_omar", "wrong password")

    def test_username_lookup_is_case_sensitive(self):
        self.assert_generic_failure("MOD_SARAH", DEV_PASSWORD)

    def test_username_with_surrounding_whitespace_is_rejected(self):
        self.assert_generic_failure(" mod_sarah ", DEV_PASSWORD)

    def test_blank_credentials_are_rejected_generically(self):
        cases = [
            ("", DEV_PASSWORD),
            ("   ", DEV_PASSWORD),
            ("mod_sarah", ""),
            ("mod_sarah", "   "),
            ("mod_sarah", "\t\n"),
            ("", ""),
        ]
        for username, password in cases:
            with self.subTest(username=repr(username), password=repr(password)):
                self.assert_generic_failure(username, password)

    def test_non_string_credentials_are_rejected_generically(self):
        cases = [(None, DEV_PASSWORD), ("mod_sarah", None), (2001, DEV_PASSWORD)]
        for username, password in cases:
            with self.subTest(username=repr(username), password=repr(password)):
                self.assert_generic_failure(username, password)

    def test_every_failure_uses_the_same_generic_message(self):
        failures = [
            ("mod_sarah", "wrong password"),
            ("mod_nobody", DEV_PASSWORD),
            ("mod_daniel", DEV_PASSWORD),
            ("mod_omar", DEV_PASSWORD),
        ]
        messages = set()
        for username, password in failures:
            error = self.assert_generic_failure(username, password)
            messages.add(str(error))
        self.assertEqual(messages, {GENERIC_AUTH_FAILURE})

    def test_failures_never_include_the_password_hash(self):
        stored = credential_repository.get_credential_by_moderator_id(
            self.session, 2001
        )
        error = self.assert_generic_failure("mod_sarah", "wrong password")
        self.assertNotIn(stored.password_hash, str(error))
        self.assertNotIn("$argon2", str(error))


class AuthServiceConfigurationTests(AuthServiceTestCase):
    def test_missing_signing_secret_raises_configuration_error(self):
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop(JWT_SECRET_ENV, None)
            with self.assertRaises(TokenConfigurationError):
                authenticate_moderator(self.session, "mod_sarah", DEV_PASSWORD)

    def test_short_signing_secret_raises_configuration_error(self):
        with mock.patch.dict(os.environ, {JWT_SECRET_ENV: "too-short"}):
            with self.assertRaises(TokenConfigurationError):
                authenticate_moderator(self.session, "mod_sarah", DEV_PASSWORD)
