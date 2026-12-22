"""CORS integration tests for the local frontend development origin."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from api_support import ApiTestCase  # noqa: E402

ALLOWED_ORIGIN = "http://127.0.0.1:5173"
UNAPPROVED_ORIGIN = "https://example.com"
UNAPPROVED_LOCAL_ORIGIN = "http://localhost:5173"


class CorsTests(ApiTestCase):
    def assert_allowed_origin(self, response):
        self.assertEqual(
            response.headers.get("access-control-allow-origin"),
            ALLOWED_ORIGIN,
        )
        self.assertNotIn("access-control-allow-credentials", response.headers)

    def test_preflight_allows_login_json_post_from_frontend_origin(self):
        response = self.anonymous_client.options(
            "/api/v1/auth/token",
            headers={
                "Origin": ALLOWED_ORIGIN,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type",
            },
        )

        self.assertEqual(response.status_code, 200)
        self.assert_allowed_origin(response)
        self.assertIn(
            "POST", response.headers.get("access-control-allow-methods", "")
        )
        self.assertIn(
            "content-type",
            response.headers.get("access-control-allow-headers", "").lower(),
        )

    def test_preflight_allows_authorization_header_for_protected_reads(self):
        response = self.anonymous_client.options(
            "/api/v1/moderators",
            headers={
                "Origin": ALLOWED_ORIGIN,
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "authorization",
            },
        )

        self.assertEqual(response.status_code, 200)
        self.assert_allowed_origin(response)
        self.assertIn(
            "GET", response.headers.get("access-control-allow-methods", "")
        )
        self.assertIn(
            "authorization",
            response.headers.get("access-control-allow-headers", "").lower(),
        )

    def test_actual_public_request_includes_allowed_origin(self):
        response = self.anonymous_client.get(
            "/health", headers={"Origin": ALLOWED_ORIGIN}
        )

        self.assertEqual(response.status_code, 200)
        self.assert_allowed_origin(response)

    def test_actual_protected_request_includes_allowed_origin(self):
        response = self.client.get(
            "/api/v1/moderators", headers={"Origin": ALLOWED_ORIGIN}
        )

        self.assertEqual(response.status_code, 200)
        self.assert_allowed_origin(response)

    def test_preflight_rejects_unapproved_origins(self):
        for origin in (UNAPPROVED_ORIGIN, UNAPPROVED_LOCAL_ORIGIN):
            with self.subTest(origin=origin):
                response = self.anonymous_client.options(
                    "/api/v1/auth/token",
                    headers={
                        "Origin": origin,
                        "Access-Control-Request-Method": "POST",
                        "Access-Control-Request-Headers": "content-type",
                    },
                )

                self.assertEqual(response.status_code, 400)
                self.assertIsNone(
                    response.headers.get("access-control-allow-origin")
                )
                self.assertNotIn(
                    "access-control-allow-credentials", response.headers
                )

    def test_actual_request_from_unapproved_origin_has_no_allow_origin(self):
        for origin in (UNAPPROVED_ORIGIN, UNAPPROVED_LOCAL_ORIGIN):
            with self.subTest(origin=origin):
                response = self.anonymous_client.get(
                    "/health", headers={"Origin": origin}
                )

                self.assertEqual(response.status_code, 200)
                self.assertIsNone(
                    response.headers.get("access-control-allow-origin")
                )

    def test_cors_is_not_configured_with_a_wildcard_origin(self):
        response = self.anonymous_client.get(
            "/health", headers={"Origin": UNAPPROVED_ORIGIN}
        )

        self.assertNotEqual(
            response.headers.get("access-control-allow-origin"), "*"
        )
