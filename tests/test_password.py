"""Tests for password hashing through pwdlib (Argon2)."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from pwdlib import PasswordHash  # noqa: E402

from trust_safety.auth.password import hash_password  # noqa: E402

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


if __name__ == "__main__":
    unittest.main()
