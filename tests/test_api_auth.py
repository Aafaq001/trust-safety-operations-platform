"""HTTP integration tests for POST /api/v1/auth/token."""

import os
import secrets
from datetime import datetime, timezone
from unittest import mock

import jwt
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from api_support import ApiTestCase
from trust_safety.auth.password import hash_password
from trust_safety.auth.token import JWT_ALGORITHM, JWT_SECRET_ENV
from trust_safety.db.models import ModeratorCredential, ModerationAction
from trust_safety.repositories import credential_repository

DEV_PASSWORD = "correct horse battery staple"
LOGIN_URL = "/api/v1/auth/token"
GENERIC_DETAIL = "Invalid username or password."
TEST_SECRET = "test-secret-" + secrets.token_urlsafe(48)


class LoginApiTestCase(ApiTestCase):
    def setUp(self):
        super().setUp()
        patcher = mock.patch.dict(
            os.environ, {JWT_SECRET_ENV: TEST_SECRET}
        )
        patcher.start()
        self.addCleanup(patcher.stop)

        self.password_hash = hash_password(DEV_PASSWORD)
        credential_repository.create_credential(
            self.session, 2001, self.password_hash
        )
        credential_repository.create_credential(
            self.session, 2004, hash_password(DEV_PASSWORD)
        )
        self.session.commit()

    def login(self, payload=None, *, client=None, **overrides):
        body = {"username": "mod_sarah", "password": DEV_PASSWORD}
        body.update(overrides)
        if payload is not None:
            body = payload
        return (client or self.client).post(LOGIN_URL, json=body)

    def assert_generic_401(self, response):
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json(), {"detail": GENERIC_DETAIL})
        self.assertEqual(response.headers.get("www-authenticate"), "Bearer")
        self.assertNotIn("access_token", response.text)
        self.assertNotIn(DEV_PASSWORD, response.text)
        self.assertNotIn(self.password_hash, response.text)
        self.assertNotIn("$argon2", response.text)


class SuccessfulLoginApiTests(LoginApiTestCase):
    def test_valid_credentials_return_a_bearer_token(self):
        response = self.login()

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(set(body), {"access_token", "token_type"})
        self.assertEqual(body["token_type"], "bearer")
        self.assertIsInstance(body["access_token"], str)
        self.assertEqual(body["access_token"].count("."), 2)

    def test_token_identifies_moderator_and_expires_in_the_future(self):
        response = self.login()

        token = response.json()["access_token"]
        payload = jwt.decode(
            token, TEST_SECRET, algorithms=[JWT_ALGORITHM]
        )
        self.assertEqual(set(payload), {"sub", "exp"})
        self.assertEqual(payload["sub"], "2001")
        self.assertGreater(
            payload["exp"], int(datetime.now(timezone.utc).timestamp())
        )

    def test_response_does_not_expose_credentials(self):
        response = self.login()

        self.assertNotIn(DEV_PASSWORD, response.text)
        self.assertNotIn(self.password_hash, response.text)
        self.assertNotIn("$argon2", response.text)
        self.assertNotIn("password", response.text.lower())
        self.assertEqual(
            response.headers["content-type"], "application/json"
        )

    def test_login_does_not_change_credentials_or_actions(self):
        response = self.login()
        self.assertEqual(response.status_code, 200)

        fresh = self.open_session()
        stored = credential_repository.get_credential_by_moderator_id(
            fresh, 2001
        )
        self.assertEqual(stored.password_hash, self.password_hash)
        self.assertEqual(
            fresh.scalar(select(func.count()).select_from(ModeratorCredential)),
            2,
        )
        self.assertEqual(
            fresh.scalar(select(func.count()).select_from(ModerationAction)),
            0,
        )


class FailedLoginApiTests(LoginApiTestCase):
    def test_wrong_password_returns_401(self):
        self.assert_generic_401(self.login(password="wrong password"))

    def test_unknown_username_returns_401(self):
        self.assert_generic_401(self.login(username="mod_nobody"))

    def test_moderator_without_credentials_returns_401(self):
        self.assert_generic_401(self.login(username="mod_daniel"))

    def test_inactive_moderator_cannot_log_in(self):
        self.assert_generic_401(self.login(username="mod_omar"))

    def test_inactive_moderator_with_wrong_password_returns_same_401(self):
        self.assert_generic_401(
            self.login(username="mod_omar", password="wrong password")
        )

    def test_failures_share_one_generic_message(self):
        responses = [
            self.login(username="mod_sarah", password="wrong password"),
            self.login(username="mod_nobody"),
            self.login(username="mod_daniel"),
            self.login(username="mod_omar"),
        ]
        for response in responses:
            with self.subTest(status=response.status_code):
                self.assert_generic_401(response)

    def test_blank_credentials_return_401(self):
        for username, password in (
            ("", DEV_PASSWORD),
            ("   ", DEV_PASSWORD),
            ("mod_sarah", ""),
            ("mod_sarah", "   "),
        ):
            with self.subTest(username=repr(username), password=repr(password)):
                self.assert_generic_401(
                    self.login(username=username, password=password)
                )

    def test_username_is_case_sensitive(self):
        self.assert_generic_401(self.login(username="MOD_SARAH"))


class LoginRequestValidationTests(LoginApiTestCase):
    def test_missing_fields_are_rejected_with_422(self):
        for payload in ({"username": "mod_sarah"}, {"password": DEV_PASSWORD}, {}):
            with self.subTest(payload=payload):
                response = self.client.post(LOGIN_URL, json=payload)
                self.assertEqual(response.status_code, 422)
                body = response.json()
                self.assertNotIn("access_token", body)
                self.assertNotIn(self.password_hash, response.text)
                self.assertNotIn("$argon2", response.text)

    def test_extra_fields_are_rejected_with_422(self):
        for extra in (
            {"moderator_id": 2001},
            {"role": "administrator"},
            {"is_active": True},
            {"access_token": "forged"},
        ):
            with self.subTest(extra=extra):
                response = self.login(**extra)
                self.assertEqual(response.status_code, 422)
                body = response.json()
                self.assertEqual(set(body), {"detail"})
                self.assertNotIn("access_token", body)
                self.assertNotIn(self.password_hash, response.text)
                self.assertNotIn("$argon2", response.text)

    def test_malformed_json_is_rejected_with_422(self):
        response = self.client.post(
            LOGIN_URL,
            content="{not json",
            headers={"content-type": "application/json"},
        )
        self.assertEqual(response.status_code, 422)

    def test_non_string_fields_are_rejected_with_422(self):
        for payload in (
            {"username": 2001, "password": DEV_PASSWORD},
            {"username": "mod_sarah", "password": 12345},
        ):
            with self.subTest(payload=payload):
                response = self.login(payload)
                self.assertEqual(response.status_code, 422)


class LoginConfigurationFailureTests(LoginApiTestCase):
    def test_missing_signing_secret_returns_generic_500(self):
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop(JWT_SECRET_ENV, None)
            with TestClient(
                self.app, raise_server_exceptions=False
            ) as client:
                response = self.login(client=client)

        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.text, "Internal Server Error")
        self.assertNotIn(JWT_SECRET_ENV, response.text)
        self.assertNotIn("Traceback", response.text)
        self.assertNotIn(DEV_PASSWORD, response.text)
        self.assertNotIn(self.password_hash, response.text)

    def test_short_signing_secret_returns_generic_500(self):
        with mock.patch.dict(os.environ, {JWT_SECRET_ENV: "too-short"}):
            with TestClient(
                self.app, raise_server_exceptions=False
            ) as client:
                response = self.login(client=client)

        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.text, "Internal Server Error")
        self.assertNotIn("too-short", response.text)
