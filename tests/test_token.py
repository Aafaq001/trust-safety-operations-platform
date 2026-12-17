"""Tests for JWT access-token creation and validation."""

import base64
import json
import os
import secrets
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import jwt  # noqa: E402

from trust_safety.auth.token import (  # noqa: E402
    ACCESS_TOKEN_LIFETIME,
    JWT_ALGORITHM,
    JWT_SECRET_ENV,
    MIN_SECRET_LENGTH,
    TokenConfigurationError,
    TokenError,
    create_access_token,
    decode_access_token,
    get_jwt_secret,
)

TEST_SECRET = "test-secret-" + secrets.token_urlsafe(48)
OTHER_SECRET = "other-secret-" + secrets.token_urlsafe(48)


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


class TokenTestCase(unittest.TestCase):
    def setUp(self):
        patcher = mock.patch.dict(
            os.environ, {JWT_SECRET_ENV: TEST_SECRET}
        )
        patcher.start()
        self.addCleanup(patcher.stop)

    def raw_token(self, claims, secret=None, algorithm=JWT_ALGORITHM):
        return jwt.encode(
            claims,
            TEST_SECRET if secret is None else secret,
            algorithm=algorithm,
        )


class TokenCreationTests(TokenTestCase):
    def test_token_round_trips_the_moderator_id(self):
        token = create_access_token(2001)

        self.assertIsInstance(token, str)
        self.assertEqual(token.count("."), 2)
        self.assertEqual(decode_access_token(token), 2001)

    def test_tokens_for_different_moderators_round_trip_separately(self):
        self.assertEqual(decode_access_token(create_access_token(2001)), 2001)
        self.assertEqual(decode_access_token(create_access_token(2005)), 2005)

    def test_payload_contains_only_subject_and_expiration(self):
        before = int(datetime.now(timezone.utc).timestamp())
        token = create_access_token(2001)
        after = int(datetime.now(timezone.utc).timestamp())

        payload = jwt.decode(
            token, TEST_SECRET, algorithms=[JWT_ALGORITHM]
        )
        self.assertEqual(set(payload), {"sub", "exp"})
        self.assertEqual(payload["sub"], "2001")
        self.assertIsInstance(payload["exp"], int)
        self.assertGreaterEqual(payload["exp"], before + 30 * 60)
        self.assertLessEqual(payload["exp"], after + 30 * 60)

    def test_lifetime_is_thirty_minutes_by_default(self):
        self.assertEqual(ACCESS_TOKEN_LIFETIME, timedelta(minutes=30))
        now = datetime.now(timezone.utc).replace(microsecond=0)
        token = create_access_token(2001, now=now)

        payload = jwt.decode(
            token, TEST_SECRET, algorithms=[JWT_ALGORITHM]
        )
        self.assertEqual(payload["exp"], int(now.timestamp()) + 30 * 60)

    def test_configured_algorithm_is_hs256(self):
        self.assertEqual(JWT_ALGORITHM, "HS256")
        header = jwt.get_unverified_header(create_access_token(2001))
        self.assertEqual(header["alg"], "HS256")

    def test_invalid_moderator_ids_are_rejected(self):
        for value in (0, -1, True, False, "2001", None, 2001.0):
            with self.subTest(value=repr(value)):
                with self.assertRaises(ValueError):
                    create_access_token(value)

    def test_naive_now_is_rejected(self):
        with self.assertRaises(ValueError):
            create_access_token(2001, now=datetime(2026, 1, 1, 12, 0))


class TokenValidationTests(TokenTestCase):
    def test_expired_token_is_rejected(self):
        token = create_access_token(2001, expires_delta=timedelta(seconds=-1))

        with self.assertRaises(TokenError) as caught:
            decode_access_token(token)
        self.assertEqual(
            str(caught.exception), "Invalid or expired access token."
        )

    def test_token_issued_in_the_past_is_rejected(self):
        now = datetime.now(timezone.utc) - timedelta(minutes=31)
        token = create_access_token(2001, now=now)

        with self.assertRaises(TokenError):
            decode_access_token(token)

    def test_tampered_signature_is_rejected(self):
        token = create_access_token(2001)
        header, payload, signature = token.split(".")
        replacement = "A" if signature[-1] != "A" else "B"
        tampered = ".".join(
            [header, payload, signature[:-1] + replacement]
        )

        with self.assertRaises(TokenError):
            decode_access_token(tampered)

    def test_tampered_payload_is_rejected(self):
        token = create_access_token(2001)
        header, payload, signature = token.split(".")
        claims = json.loads(
            base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4))
        )
        claims["sub"] = "2002"
        forged_payload = _b64url(json.dumps(claims).encode("utf-8"))
        forged = ".".join([header, forged_payload, signature])

        with self.assertRaises(TokenError):
            decode_access_token(forged)

    def test_token_signed_with_a_different_secret_is_rejected(self):
        other_process_token = self.raw_token(
            {
                "sub": "2001",
                "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
            },
            secret=OTHER_SECRET,
        )

        with self.assertRaises(TokenError):
            decode_access_token(other_process_token)

        original_token = create_access_token(2001)
        with mock.patch.dict(os.environ, {JWT_SECRET_ENV: OTHER_SECRET}):
            with self.assertRaises(TokenError):
                decode_access_token(original_token)

    def test_token_signed_with_another_algorithm_is_rejected(self):
        token = self.raw_token(
            {
                "sub": "2001",
                "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
            },
            algorithm="HS512",
        )

        with self.assertRaises(TokenError):
            decode_access_token(token)

    def test_unsigned_alg_none_token_is_rejected(self):
        header = _b64url(json.dumps({"alg": "none", "typ": "JWT"}).encode())
        payload = _b64url(
            json.dumps(
                {
                    "sub": "2001",
                    "exp": int(
                        (
                            datetime.now(timezone.utc)
                            + timedelta(minutes=5)
                        ).timestamp()
                    ),
                }
            ).encode()
        )
        unsigned = f"{header}.{payload}."

        with self.assertRaises(TokenError):
            decode_access_token(unsigned)

    def test_tokens_missing_required_claims_are_rejected(self):
        future = datetime.now(timezone.utc) + timedelta(minutes=5)
        for claims in ({"sub": "2001"}, {"exp": future}):
            with self.subTest(claims=claims):
                token = self.raw_token(claims)
                with self.assertRaises(TokenError):
                    decode_access_token(token)

    def test_invalid_subject_values_are_rejected(self):
        future = datetime.now(timezone.utc) + timedelta(minutes=5)
        for subject in (
            "0",
            "02001",
            "abc",
            "20 01",
            "2001.0",
            "-2001",
            "\u0662\u0660\u0660\u0661",
            "",
            None,
            2001,
        ):
            with self.subTest(subject=repr(subject)):
                token = self.raw_token({"sub": subject, "exp": future})
                with self.assertRaises(TokenError):
                    decode_access_token(token)

    def test_blank_or_non_string_tokens_are_rejected(self):
        for token in ("", "   ", None, 12345):
            with self.subTest(token=repr(token)):
                with self.assertRaises(TokenError):
                    decode_access_token(token)


class TokenConfigurationTests(TokenTestCase):
    def test_missing_secret_fails_safely(self):
        token = create_access_token(2001)
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop(JWT_SECRET_ENV, None)
            with self.assertRaises(TokenConfigurationError):
                create_access_token(2001)
            with self.assertRaises(TokenConfigurationError):
                decode_access_token(token)

    def test_short_secret_is_rejected(self):
        too_short = "x" * (MIN_SECRET_LENGTH - 1)
        with mock.patch.dict(os.environ, {JWT_SECRET_ENV: too_short}):
            with self.assertRaises(TokenConfigurationError):
                create_access_token(2001)

    def test_whitespace_only_secret_is_rejected(self):
        with mock.patch.dict(os.environ, {JWT_SECRET_ENV: "   " * 20}):
            with self.assertRaises(TokenConfigurationError):
                create_access_token(2001)

    def test_secret_shorter_than_minimum_after_trimming_is_rejected(self):
        padded = "  " + "x" * (MIN_SECRET_LENGTH - 1) + "  "
        with mock.patch.dict(os.environ, {JWT_SECRET_ENV: padded}):
            with self.assertRaises(TokenConfigurationError):
                create_access_token(2001)

    def test_minimum_length_secret_is_accepted(self):
        with mock.patch.dict(
            os.environ, {JWT_SECRET_ENV: "x" * MIN_SECRET_LENGTH}
        ):
            token = create_access_token(2001)
            self.assertEqual(decode_access_token(token), 2001)

    def test_example_placeholder_secret_is_rejected(self):
        env_example = Path(__file__).resolve().parents[1] / ".env.example"
        assignments = [
            line.split("=", 1)[1].strip()
            for line in env_example.read_text(encoding="utf-8").splitlines()
            if line.strip().startswith(f"{JWT_SECRET_ENV}=")
        ]
        self.assertEqual(
            len(assignments), 1, ".env.example must define the secret once"
        )
        placeholder = assignments[0]
        self.assertLess(len(placeholder), MIN_SECRET_LENGTH)

        token = create_access_token(2001)
        with mock.patch.dict(os.environ, {JWT_SECRET_ENV: placeholder}):
            with self.assertRaises(TokenConfigurationError):
                get_jwt_secret()
            with self.assertRaises(TokenConfigurationError):
                create_access_token(2001)
            with self.assertRaises(TokenConfigurationError):
                decode_access_token(token)

    def test_change_me_placeholder_is_rejected(self):
        with mock.patch.dict(os.environ, {JWT_SECRET_ENV: "CHANGE_ME"}):
            with self.assertRaises(TokenConfigurationError):
                get_jwt_secret()


if __name__ == "__main__":
    unittest.main()
