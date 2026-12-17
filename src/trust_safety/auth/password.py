"""Password hashing through pwdlib's recommended Argon2 configuration."""

from __future__ import annotations

from pwdlib import PasswordHash

_PASSWORD_HASH = PasswordHash.recommended()


def hash_password(password: str) -> str:
    """Return an Argon2 hash for a non-blank password.

    ``pwdlib`` generates a fresh random salt for every call. Raises
    ``ValueError`` when the password is empty or whitespace-only.
    """
    if not isinstance(password, str) or not password.strip():
        raise ValueError("password must contain non-whitespace text")
    return _PASSWORD_HASH.hash(password)
