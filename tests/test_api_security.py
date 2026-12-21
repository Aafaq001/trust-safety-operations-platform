"""HTTP security tests: authentication, authorization and identity handling."""

import logging
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import jwt  # noqa: E402
from fastapi import Depends  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy.orm import Session, object_session  # noqa: E402

from api_support import (  # noqa: E402
    ACTIVE_MODERATOR_ID,
    INACTIVE_MODERATOR_ID,
    OTHER_ACTIVE_MODERATOR_ID,
    TEST_JWT_SECRET,
    ApiTestCase,
)
from repository_support import moderator  # noqa: E402
from trust_safety.api.dependencies import (  # noqa: E402
    INACTIVE_MODERATOR_DETAIL,
    INVALID_TOKEN_DETAIL,
    NOT_AUTHENTICATED_DETAIL,
    get_current_moderator,
    get_session,
)
from trust_safety.auth.password import hash_password  # noqa: E402
from trust_safety.auth.token import (  # noqa: E402
    JWT_ALGORITHM,
    JWT_SECRET_ENV,
    create_access_token,
)
from trust_safety.db.models import Moderator  # noqa: E402
from trust_safety.repositories import (  # noqa: E402
    credential_repository,
    moderation_action_repository,
    moderator_repository,
    report_repository,
    user_repository,
)

PROTECTED_READ_PATHS = [
    "/api/v1/users",
    "/api/v1/users/1001",
    "/api/v1/users/1001/reports",
    "/api/v1/users/1001/moderation-actions",
    "/api/v1/moderators",
    "/api/v1/moderators/2001",
    "/api/v1/reports",
    "/api/v1/reports/5001",
]
PROTECTED_ROUTE_TEMPLATES = {
    "/api/v1/users",
    "/api/v1/users/{user_id}",
    "/api/v1/users/{user_id}/reports",
    "/api/v1/users/{user_id}/moderation-actions",
    "/api/v1/moderators",
    "/api/v1/moderators/{moderator_id}",
    "/api/v1/reports",
    "/api/v1/reports/{report_id}",
    "/api/v1/reports/{report_id}/moderation",
    "/api/v1/reports/{report_id}/notes",
    "/api/v1/notes/{note_id}",
    "/api/v1/reports/{report_id}/evidence",
    "/api/v1/evidence/{evidence_id}",
    "/api/v1/cases",
    "/api/v1/cases/{case_id}",
    "/api/v1/cases/{case_id}/reports",
    "/api/v1/cases/{case_id}/assignment",
    "/api/v1/cases/{case_id}/status",
    "/api/v1/cases/{case_id}/priority",
    "/api/v1/cases/{case_id}/events",
}
PUBLIC_ROUTE_TEMPLATES = {"/health", "/api/v1/auth/token"}
HEALTH_PATH = "/health"
LOGIN_PATH = "/api/v1/auth/token"
MODERATION_URL = "/api/v1/reports/5001/moderation"
VALID_MODERATION_BODY = {
    "decision": "ban",
    "reason": "Confirmed repeated harassment after prior warnings.",
}
LOGIN_FAILURE_DETAIL = "Invalid username or password."


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def encode_token(payload, secret=TEST_JWT_SECRET, algorithm=JWT_ALGORITHM):
    return jwt.encode(payload, secret, algorithm=algorithm)


def future_exp():
    return datetime.now(timezone.utc) + timedelta(minutes=10)


class _ListHandler(logging.Handler):
    def __init__(self):
        super().__init__(level=logging.DEBUG)
        self.messages = []

    def emit(self, record):
        self.messages.append(self.format(record))


def concrete_url(route_template):
    return (
        route_template.replace("{user_id}", "1001")
        .replace("{moderator_id}", "2001")
        .replace("{report_id}", "5001")
        .replace("{case_id}", "6001")
        .replace("{note_id}", "9001")
        .replace("{evidence_id}", "9001")
    )


class SecurityTestCase(ApiTestCase):
    def assert_401(self, response, detail):
        self.assertEqual(response.status_code, 401, response.text)
        self.assertEqual(response.headers.get("www-authenticate"), "Bearer")
        self.assertEqual(response.json(), {"detail": detail})
        self.assertNotIn("Traceback", response.text)
        self.assertNotIn("InvalidTokenError", response.text)
        self.assertNotIn("ExpiredSignatureError", response.text)

    def assert_403(self, response):
        self.assertEqual(response.status_code, 403, response.text)
        self.assertEqual(response.json(), {"detail": INACTIVE_MODERATOR_DETAIL})
        self.assertNotIn("Traceback", response.text)

    def assert_invalid_token(self, token, path="/api/v1/users"):
        response = self.anonymous_client.get(path, headers=bearer(token))
        self.assert_401(response, INVALID_TOKEN_DETAIL)
        return response

    def assert_moderation_left_no_trace(self, report_id=5001, user_id=1001):
        fresh = self.open_session()
        report = report_repository.get_report_by_id(fresh, report_id)
        self.assertEqual(report.status, "pending")
        self.assertIsNone(report.assigned_moderator_id)
        self.assertEqual(moderation_action_repository.list_actions(fresh), [])


class ProtectedReadEndpointTests(SecurityTestCase):
    def test_every_protected_read_endpoint_rejects_missing_token(self):
        for path in PROTECTED_READ_PATHS:
            with self.subTest(path=path):
                response = self.anonymous_client.get(path)
                self.assert_401(response, NOT_AUTHENTICATED_DETAIL)
                self.assertNotIn("user_alpha", response.text)
                self.assertNotIn("mod_sarah", response.text)

    def test_status_filter_variant_is_also_protected(self):
        response = self.anonymous_client.get(
            "/api/v1/reports", params={"status": "pending"}
        )
        self.assert_401(response, NOT_AUTHENTICATED_DETAIL)

    def test_every_protected_read_endpoint_rejects_invalid_token(self):
        for path in PROTECTED_READ_PATHS:
            with self.subTest(path=path):
                response = self.anonymous_client.get(
                    path, headers=bearer("not-a-real-jwt")
                )
                self.assert_401(response, INVALID_TOKEN_DETAIL)

    def test_every_protected_read_endpoint_accepts_valid_token(self):
        for path in PROTECTED_READ_PATHS:
            with self.subTest(path=path):
                response = self.client.get(path)
                self.assertEqual(response.status_code, 200, path)

    def test_any_active_moderator_token_is_accepted(self):
        for moderator_id in (
            ACTIVE_MODERATOR_ID,
            OTHER_ACTIVE_MODERATOR_ID,
            2005,
        ):
            with self.subTest(moderator_id=moderator_id):
                client = self.client_for(moderator_id)
                response = client.get("/api/v1/users")
                self.assertEqual(response.status_code, 200)

    def test_malformed_authorization_headers_are_rejected(self):
        valid_token = create_access_token(ACTIVE_MODERATOR_ID)
        header_variants = {
            "basic scheme": {"Authorization": "Basic dXNlcjpwYXNz"},
            "wrong bearer-like scheme": {
                "Authorization": f"Token {valid_token}"
            },
            "scheme without credentials": {"Authorization": "Bearer"},
            "scheme with blank credentials": {"Authorization": "Bearer   "},
            "raw token without scheme": {"Authorization": valid_token},
            "empty header": {"Authorization": ""},
        }
        for label, headers in header_variants.items():
            with self.subTest(label):
                response = self.anonymous_client.get(
                    "/api/v1/users", headers=headers
                )
                self.assert_401(response, NOT_AUTHENTICATED_DETAIL)

    def test_expired_token_is_rejected(self):
        expired = create_access_token(
            ACTIVE_MODERATOR_ID, expires_delta=timedelta(seconds=-1)
        )
        self.assert_invalid_token(expired)

    def test_hand_crafted_expired_token_is_rejected(self):
        expired = encode_token(
            {
                "sub": str(ACTIVE_MODERATOR_ID),
                "exp": datetime.now(timezone.utc) - timedelta(minutes=5),
            }
        )
        self.assert_invalid_token(expired)

    def test_token_signed_with_another_secret_is_rejected(self):
        token = encode_token(
            {"sub": str(ACTIVE_MODERATOR_ID), "exp": future_exp()},
            secret="some-other-secret-" + "x" * 40,
        )
        self.assert_invalid_token(token)

    def test_tampered_token_is_rejected(self):
        token = create_access_token(ACTIVE_MODERATOR_ID)
        replacement = "A" if token[-1] != "A" else "B"
        tampered = token[:-1] + replacement
        self.assert_invalid_token(tampered)

    def test_unsigned_token_is_rejected(self):
        token = jwt.encode(
            {"sub": str(ACTIVE_MODERATOR_ID), "exp": future_exp()},
            key="",
            algorithm="none",
        )
        self.assert_invalid_token(token)

    def test_token_with_unusable_subject_or_claims_is_rejected(self):
        exp = future_exp()
        payloads = {
            "missing sub": {"exp": exp},
            "missing exp": {"sub": str(ACTIVE_MODERATOR_ID)},
            "non-numeric sub": {"sub": "mod_sarah", "exp": exp},
            "zero sub": {"sub": "0", "exp": exp},
            "negative sub": {"sub": "-1", "exp": exp},
            "leading zero sub": {"sub": "02001", "exp": exp},
            "whitespace sub": {"sub": "20 01", "exp": exp},
            "integer sub": {"sub": ACTIVE_MODERATOR_ID, "exp": exp},
            "list sub": {"sub": [str(ACTIVE_MODERATOR_ID)], "exp": exp},
            "blank sub": {"sub": "", "exp": exp},
        }
        for label, payload in payloads.items():
            with self.subTest(label):
                self.assert_invalid_token(encode_token(payload))

    def test_token_for_nonexistent_moderator_is_rejected_generically(self):
        response = self.assert_invalid_token(create_access_token(999999))
        self.assertEqual(response.json()["detail"], INVALID_TOKEN_DETAIL)

    def test_token_for_deleted_moderator_is_rejected(self):
        self.session.add(moderator(2999, "mod_temp"))
        self.session.commit()
        token = create_access_token(2999)
        headers = bearer(token)
        self.assertEqual(
            self.anonymous_client.get(
                "/api/v1/users", headers=headers
            ).status_code,
            200,
        )

        fresh = self.open_session()
        stored = moderator_repository.get_moderator_by_id(fresh, 2999)
        fresh.delete(stored)
        fresh.commit()

        response = self.anonymous_client.get("/api/v1/users", headers=headers)
        self.assert_401(response, INVALID_TOKEN_DETAIL)


class InactiveModeratorTests(SecurityTestCase):
    def test_inactive_moderator_is_forbidden_on_every_protected_read_endpoint(
        self,
    ):
        client = self.client_for(INACTIVE_MODERATOR_ID)
        for path in PROTECTED_READ_PATHS:
            with self.subTest(path=path):
                response = client.get(path)
                self.assert_403(response)
                self.assertNotIn("user_alpha", response.text)

    def test_deactivated_moderator_is_denied_with_a_previous_valid_token(self):
        headers = bearer(create_access_token(OTHER_ACTIVE_MODERATOR_ID))
        allowed = self.anonymous_client.get("/api/v1/users", headers=headers)
        self.assertEqual(allowed.status_code, 200)

        fresh = self.open_session()
        stored = moderator_repository.get_moderator_by_id(
            fresh, OTHER_ACTIVE_MODERATOR_ID
        )
        stored.is_active = False
        fresh.commit()

        response = self.anonymous_client.get("/api/v1/users", headers=headers)
        self.assert_403(response)

    def test_inactive_moderator_is_forbidden_before_body_validation(self):
        client = self.client_for(INACTIVE_MODERATOR_ID)
        response = client.post(MODERATION_URL, json={"decision": "delete"})
        self.assert_403(response)
        self.assert_moderation_left_no_trace()


class PublicEndpointTests(SecurityTestCase):
    def test_health_remains_public(self):
        response = self.anonymous_client.get(HEALTH_PATH)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})

    def test_health_ignores_invalid_authorization_headers(self):
        for headers in (
            {"Authorization": "Bearer not-a-real-jwt"},
            {"Authorization": "Basic dXNlcjpwYXNz"},
            bearer(create_access_token(INACTIVE_MODERATOR_ID)),
        ):
            with self.subTest(headers=headers):
                response = self.anonymous_client.get(
                    HEALTH_PATH, headers=headers
                )
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json(), {"status": "ok"})

    def test_login_remains_public(self):
        response = self.anonymous_client.post(
            LOGIN_PATH,
            json={"username": "mod_sarah", "password": "wrong password"},
        )
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json(), {"detail": LOGIN_FAILURE_DETAIL})
        self.assertEqual(response.headers.get("www-authenticate"), "Bearer")

    def test_login_ignores_invalid_authorization_headers(self):
        response = self.anonymous_client.post(
            LOGIN_PATH,
            json={"username": "mod_sarah", "password": "wrong password"},
            headers={"Authorization": "Bearer not-a-real-jwt"},
        )
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json(), {"detail": LOGIN_FAILURE_DETAIL})

    def test_unknown_route_still_returns_404_without_authentication(self):
        response = self.anonymous_client.get("/api/v1/does-not-exist")
        self.assertEqual(response.status_code, 404)


class LoginIssuedTokenTests(SecurityTestCase):
    DEV_PASSWORD = "correct horse battery staple"

    def setUp(self):
        super().setUp()
        credential_repository.create_credential(
            self.session,
            ACTIVE_MODERATOR_ID,
            hash_password(self.DEV_PASSWORD),
        )
        self.session.commit()

    def login(self):
        response = self.anonymous_client.post(
            LOGIN_PATH,
            json={"username": "mod_sarah", "password": self.DEV_PASSWORD},
        )
        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertEqual(body["token_type"], "bearer")
        return body["access_token"]

    def test_token_from_json_login_authenticates_protected_read_endpoint(
        self,
    ):
        token = self.login()
        response = self.anonymous_client.get(
            "/api/v1/users", headers=bearer(token)
        )
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(len(response.json()), 13)

    def test_token_from_json_login_authenticates_moderation_endpoint(self):
        token = self.login()
        response = self.anonymous_client.post(
            MODERATION_URL,
            json=VALID_MODERATION_BODY,
            headers=bearer(token),
        )
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["action"]["moderator_id"], 2001)

    def test_bearer_scheme_is_case_insensitive(self):
        token = self.login()
        response = self.anonymous_client.get(
            "/api/v1/users",
            headers={"Authorization": f"bearer {token}"},
        )
        self.assertEqual(response.status_code, 200, response.text)


class CredentialNonDisclosureTests(SecurityTestCase):
    DEV_PASSWORD = "correct horse battery staple"

    def test_moderator_read_endpoints_never_expose_credentials(self):
        password_hash = hash_password(self.DEV_PASSWORD)
        credential_repository.create_credential(
            self.session, ACTIVE_MODERATOR_ID, password_hash
        )
        self.session.commit()

        for path in ("/api/v1/moderators", "/api/v1/moderators/2001"):
            with self.subTest(path=path):
                response = self.client.get(path)
                self.assertEqual(response.status_code, 200, response.text)
                self.assertIn("mod_sarah", response.text)
                self.assertNotIn(self.DEV_PASSWORD, response.text)
                self.assertNotIn(password_hash, response.text)
                self.assertNotIn("$argon2", response.text)
                self.assertNotIn("password_hash", response.text)
                self.assertNotIn("password", response.text.lower())
                self.assertNotIn("credential", response.text.lower())


class SecretLoggingTests(SecurityTestCase):
    DEV_PASSWORD = "correct horse battery staple"

    def test_login_and_authenticated_calls_do_not_log_secrets(self):
        password_hash = hash_password(self.DEV_PASSWORD)
        credential_repository.create_credential(
            self.session, ACTIVE_MODERATOR_ID, password_hash
        )
        self.session.commit()

        handler = _ListHandler()
        root_logger = logging.getLogger()
        previous_level = root_logger.level
        root_logger.addHandler(handler)
        root_logger.setLevel(logging.DEBUG)
        self.addCleanup(root_logger.setLevel, previous_level)
        self.addCleanup(root_logger.removeHandler, handler)

        login = self.anonymous_client.post(
            LOGIN_PATH,
            json={"username": "mod_sarah", "password": self.DEV_PASSWORD},
        )
        self.assertEqual(login.status_code, 200, login.text)
        token = login.json()["access_token"]
        read = self.client.get("/api/v1/users")
        self.assertEqual(read.status_code, 200, read.text)
        moderation = self.client.post(MODERATION_URL, json=VALID_MODERATION_BODY)
        self.assertEqual(moderation.status_code, 200, moderation.text)

        logged = "\n".join(handler.messages)
        self.assertNotIn(self.DEV_PASSWORD, logged)
        self.assertNotIn(password_hash, logged)
        self.assertNotIn("$argon2", logged)
        self.assertNotIn(token, logged)


class ModerationAuthenticationTests(SecurityTestCase):
    def test_unauthenticated_moderation_is_rejected(self):
        response = self.anonymous_client.post(
            MODERATION_URL, json=VALID_MODERATION_BODY
        )
        self.assert_401(response, NOT_AUTHENTICATED_DETAIL)
        self.assert_moderation_left_no_trace()

    def test_invalid_token_moderation_is_rejected(self):
        response = self.anonymous_client.post(
            MODERATION_URL,
            json=VALID_MODERATION_BODY,
            headers=bearer("not-a-real-jwt"),
        )
        self.assert_401(response, INVALID_TOKEN_DETAIL)
        self.assert_moderation_left_no_trace()

    def test_expired_token_moderation_is_rejected(self):
        expired = create_access_token(
            ACTIVE_MODERATOR_ID, expires_delta=timedelta(seconds=-1)
        )
        response = self.anonymous_client.post(
            MODERATION_URL,
            json=VALID_MODERATION_BODY,
            headers=bearer(expired),
        )
        self.assert_401(response, INVALID_TOKEN_DETAIL)
        self.assert_moderation_left_no_trace()

    def test_token_for_missing_moderator_cannot_moderate(self):
        response = self.anonymous_client.post(
            MODERATION_URL,
            json=VALID_MODERATION_BODY,
            headers=bearer(create_access_token(999999)),
        )
        self.assert_401(response, INVALID_TOKEN_DETAIL)
        self.assert_moderation_left_no_trace()

    def test_inactive_moderator_cannot_moderate(self):
        response = self.anonymous_client.post(
            MODERATION_URL,
            json=VALID_MODERATION_BODY,
            headers=self.headers_for(INACTIVE_MODERATOR_ID),
        )
        self.assert_403(response)
        self.assert_moderation_left_no_trace()

    def test_unauthenticated_invalid_body_is_rejected_as_unauthenticated(self):
        response = self.anonymous_client.post(
            MODERATION_URL, json={"decision": "delete"}
        )
        self.assert_401(response, NOT_AUTHENTICATED_DETAIL)
        self.assert_moderation_left_no_trace()


class ModerationIdentityTests(SecurityTestCase):
    def test_action_records_the_authenticated_moderator(self):
        client = self.client_for(ACTIVE_MODERATOR_ID)

        response = client.post(MODERATION_URL, json=VALID_MODERATION_BODY)

        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertEqual(body["report"]["assigned_moderator_id"], 2001)
        self.assertEqual(body["action"]["moderator_id"], 2001)
        self.assertEqual(body["action"]["report_id"], 5001)
        self.assertEqual(body["action"]["action"], "ban")

        fresh = self.open_session()
        stored_report = report_repository.get_report_by_id(fresh, 5001)
        self.assertEqual(stored_report.status, "resolved")
        self.assertEqual(stored_report.assigned_moderator_id, 2001)
        stored_actions = moderation_action_repository.get_actions_for_user(
            fresh, 1001
        )
        self.assertEqual(len(stored_actions), 1)
        self.assertEqual(stored_actions[0].moderator_id, 2001)

    def test_action_records_whichever_authenticated_moderator_acted(self):
        client = self.client_for(OTHER_ACTIVE_MODERATOR_ID)

        response = client.post(
            "/api/v1/reports/5004/moderation",
            json={
                "decision": "suspension",
                "reason": "Confirmed repeated policy violation.",
            },
        )

        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertEqual(body["report"]["assigned_moderator_id"], 2002)
        self.assertEqual(body["action"]["moderator_id"], 2002)

        fresh = self.open_session()
        stored_actions = moderation_action_repository.get_actions_for_user(
            fresh, 1003
        )
        self.assertEqual(len(stored_actions), 1)
        self.assertEqual(stored_actions[0].moderator_id, 2002)

    def test_client_cannot_impersonate_another_moderator_via_body(self):
        for claimed_id in (OTHER_ACTIVE_MODERATOR_ID, ACTIVE_MODERATOR_ID):
            with self.subTest(claimed_moderator_id=claimed_id):
                response = self.client.post(
                    MODERATION_URL,
                    json={
                        "moderator_id": claimed_id,
                        "decision": "ban",
                        "reason": "Confirmed repeated harassment.",
                    },
                )
                self.assertEqual(response.status_code, 422, response.text)
                self.assert_moderation_left_no_trace()

    def test_identity_ignores_query_parameters_and_extra_headers(self):
        response = self.client.post(
            MODERATION_URL + "?moderator_id=2002",
            json=VALID_MODERATION_BODY,
            headers={
                "X-Moderator-Id": "2002",
                "X-Authenticated-User": "mod_daniel",
            },
        )

        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertEqual(body["report"]["assigned_moderator_id"], 2001)
        self.assertEqual(body["action"]["moderator_id"], 2001)


class ModerationErrorMappingTests(SecurityTestCase):
    def test_validation_errors_still_return_422_with_valid_token(self):
        bodies = {
            "invalid decision": {
                "decision": "reinstatement",
                "reason": "Valid reason.",
            },
            "unknown decision": {"decision": "delete", "reason": "Valid."},
            "blank reason": {"decision": "ban", "reason": "   "},
            "empty reason": {"decision": "ban", "reason": ""},
            "missing decision": {"reason": "Valid reason."},
            "missing reason": {"decision": "ban"},
            "extra user field": {
                "decision": "ban",
                "reason": "Valid reason.",
                "user_id": 1003,
            },
        }
        for label, body in bodies.items():
            with self.subTest(label):
                response = self.client.post(MODERATION_URL, json=body)
                self.assertEqual(response.status_code, 422, response.text)
        self.assert_moderation_left_no_trace()

    def test_missing_report_still_returns_404_with_valid_token(self):
        response = self.client.post(
            "/api/v1/reports/999999/moderation",
            json=VALID_MODERATION_BODY,
        )
        self.assertEqual(response.status_code, 404)
        self.assertIn(
            "Report 999999 does not exist.", response.json()["detail"]
        )

    def test_workflow_conflict_still_returns_409_with_valid_token(self):
        response = self.client.post(
            "/api/v1/reports/5002/moderation", json=VALID_MODERATION_BODY
        )
        self.assertEqual(response.status_code, 409)
        self.assertIn("resolved", response.json()["detail"])

    def test_read_endpoint_404_mapping_unchanged_with_valid_token(self):
        self.assertEqual(
            self.client.get("/api/v1/users/999999").status_code, 404
        )
        self.assertEqual(
            self.client.get("/api/v1/moderators/999999").status_code, 404
        )
        self.assertEqual(
            self.client.get("/api/v1/reports/999999").status_code, 404
        )


class ProtectedEndpointConfigurationFailureTests(SecurityTestCase):
    def test_missing_or_short_secret_returns_generic_500(self):
        for label, secret in (
            ("missing", None),
            ("short", "too-short"),
        ):
            with self.subTest(secret=label):
                with mock.patch.dict(os.environ, {}, clear=False):
                    if secret is None:
                        os.environ.pop(JWT_SECRET_ENV, None)
                    else:
                        os.environ[JWT_SECRET_ENV] = secret
                    with TestClient(
                        self.app,
                        headers=self.auth_headers,
                        raise_server_exceptions=False,
                    ) as client:
                        response = client.get("/api/v1/users")
                self.assertEqual(response.status_code, 500)
                self.assertEqual(response.text, "Internal Server Error")
                self.assertNotIn(JWT_SECRET_ENV, response.text)
                self.assertNotIn("too-short", response.text)
                self.assertNotIn("Traceback", response.text)

    def test_health_stays_public_when_signing_secret_is_missing(self):
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop(JWT_SECRET_ENV, None)
            health = self.anonymous_client.get(HEALTH_PATH)
            with TestClient(
                self.app,
                headers=self.auth_headers,
                raise_server_exceptions=False,
            ) as client:
                protected = client.get("/api/v1/users")

        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.json(), {"status": "ok"})
        self.assertEqual(protected.status_code, 500)
        self.assertEqual(protected.text, "Internal Server Error")


class RouteProtectionSweepTests(SecurityTestCase):
    def _operations(self):
        paths = self.app.openapi()["paths"]
        return sorted(
            (method.upper(), path)
            for path, operations in paths.items()
            for method in operations
        )

    def test_every_non_public_route_rejects_missing_token(self):
        operations = self._operations()
        self.assertEqual(
            {path for _, path in operations},
            PUBLIC_ROUTE_TEMPLATES | PROTECTED_ROUTE_TEMPLATES,
        )

        for method, path in operations:
            if path in PUBLIC_ROUTE_TEMPLATES:
                continue
            with self.subTest(method=method, path=path):
                body = (
                    VALID_MODERATION_BODY if method == "POST" else None
                )
                response = self.anonymous_client.request(
                    method, concrete_url(path), json=body
                )
                self.assert_401(response, NOT_AUTHENTICATED_DETAIL)


class InternalErrorDisclosureTests(SecurityTestCase):
    def test_unexpected_read_failure_returns_generic_500(self):
        sentinel = "internal-error-detail-sentinel"
        with mock.patch.object(
            user_repository, "list_users", side_effect=RuntimeError(sentinel)
        ):
            with TestClient(
                self.app,
                headers=self.auth_headers,
                raise_server_exceptions=False,
            ) as client:
                response = client.get("/api/v1/users")

        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.text, "Internal Server Error")
        self.assertNotIn(sentinel, response.text)
        self.assertNotIn("RuntimeError", response.text)
        self.assertNotIn("Traceback", response.text)


class RequestSessionSharingTests(SecurityTestCase):
    def test_auth_dependency_and_endpoint_share_one_session(self):
        observed = {}

        @self.app.get("/_test/shared-session")
        def probe(
            session: Session = Depends(get_session),
            current_moderator: Moderator = Depends(get_current_moderator),
        ):
            observed["same_session"] = (
                object_session(current_moderator) is session
            )
            observed["moderator_id"] = current_moderator.id
            return {"ok": True}

        response = self.client.get("/_test/shared-session")

        self.assertEqual(response.status_code, 200, response.text)
        self.assertTrue(observed["same_session"])
        self.assertEqual(observed["moderator_id"], ACTIVE_MODERATOR_ID)
