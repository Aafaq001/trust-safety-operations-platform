"""Tests for password hashing and verification through pwdlib (Argon2)."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from pwdlib import PasswordHash  # noqa: E402

from trust_safety.auth.password import (  # noqa: E402
    hash_password,
    verify_password,
)

VERIFIER = PasswordHash.recommended()
PASSWORD = "correct horse battery staple"


class PasswordHashingTests(unittest.TestCase):
    def test_hash_is_argon2_and_matches_the_password(self):
        hashed = hash_password(PASSWORD)

        self.assertNotEqual(hashed, PASSWORD)
        self.assertNotIn(PASSWORD, hashed)
        self.assertTrue(hashed.startswith("$argon2"))
        self.assertTrue(VERIFIER.verify(PASSWORD, hashed))
        self.assertFalse(VERIFIER.verify("wrong password", hashed))

    def test_each_hash_uses_a_fresh_salt(self):
        self.assertNotEqual(hash_password(PASSWORD), hash_password(PASSWORD))

    def test_empty_or_whitespace_passwords_are_rejected(self):
        for value in ("", "   ", "\t\n"):
            with self.subTest(value=repr(value)):
                with self.assertRaises(ValueError):
                    hash_password(value)

    def test_non_string_passwords_are_rejected(self):
        for value in (None, 12345, b"bytes"):
            with self.subTest(value=repr(value)):
                with self.assertRaises(ValueError):
                    hash_password(value)


class PasswordVerificationTests(unittest.TestCase):
    def setUp(self):
        self.hashed = hash_password(PASSWORD)

    def test_correct_password_verifies(self):
        self.assertIs(verify_password(PASSWORD, self.hashed), True)

    def test_wrong_password_does_not_verify(self):
        self.assertIs(verify_password("wrong password", self.hashed), False)
        self.assertIs(
            verify_password(PASSWORD + " ", self.hashed), False
        )

    def test_verification_accepts_hashes_from_pwdlib_directly(self):
        external_hash = VERIFIER.hash(PASSWORD)
        self.assertIs(verify_password(PASSWORD, external_hash), True)

    def test_blank_plaintext_returns_false_without_raising(self):
        for value in ("", "   ", "\t\n"):
            with self.subTest(value=repr(value)):
                self.assertIs(verify_password(value, self.hashed), False)

    def test_malformed_or_unknown_hashes_return_false(self):
        for bad_hash in (
            "",
            "   ",
            "not-a-hash",
            "$argon2id$broken",
            "$unknown$v=1$abc",
        ):
            with self.subTest(hash=bad_hash):
                self.assertIs(verify_password(PASSWORD, bad_hash), False)

    def test_non_string_inputs_return_false_without_raising(self):
        cases = [
            (None, self.hashed),
            (12345, self.hashed),
            (PASSWORD, None),
            (PASSWORD, 12345),
        ]
        for plain, hashed in cases:
            with self.subTest(plain=plain, hashed=hashed):
                self.assertIs(verify_password(plain, hashed), False)


if __name__ == "__main__":
    unittest.main()
