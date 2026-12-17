"""Password hashing and verification through pwdlib's Argon2 configuration."""

from __future__ import annotations

from pwdlib import PasswordHash
from pwdlib.exceptions import PwdlibError

_PASSWORD_HASH = PasswordHash.recommended()


def hash_password(password: str) -> str:
    """Return an Argon2 hash for a non-blank password.

    ``pwdlib`` generates a fresh random salt for every call. Raises
    ``ValueError`` when the password is empty or whitespace-only.
    """
    if not isinstance(password, str) or not password.strip():
        raise ValueError("password must contain non-whitespace text")
    return _PASSWORD_HASH.hash(password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Return ``True`` only when ``plain_password`` matches ``password_hash``.

    Blank plaintext passwords, non-string input and malformed or unknown
    hashes all return ``False`` instead of raising, so callers can treat every
    failure uniformly without leaking why verification failed.
    """
    if not isinstance(plain_password, str) or not plain_password.strip():
        return False
    if not isinstance(password_hash, str) or not password_hash.strip():
        return False
    try:
        return _PASSWORD_HASH.verify(plain_password, password_hash)
    except PwdlibError:
        return False
