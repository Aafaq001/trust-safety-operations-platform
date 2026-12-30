"""Development credential provisioning for an existing active moderator.

This is a setup procedure for local development, not an account-registration
feature. An operator runs it with database access, types a password without
echo, and only the Argon2 hash is stored. Seed JSON never contains passwords.

Usage (from the repository root, with the database initialized and seeded):

    $env:PYTHONPATH = "src"
    python -m trust_safety.provisioning 2001
"""

from __future__ import annotations

import argparse
import getpass
import sys

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from trust_safety.auth.password import hash_password
from trust_safety.db.config import DatabaseConfigurationError, get_database_url
from trust_safety.db.database import make_engine, make_session_factory
from trust_safety.db.models import Moderator, ModeratorCredential
from trust_safety.repositories import credential_repository, moderator_repository


class CredentialProvisioningError(Exception):
    """Raised when a credential cannot be provisioned."""


def validate_provisionable_moderator(
    session: Session, moderator_id: int
) -> Moderator:
    """Return the moderator when a credential may be provisioned for them."""
    moderator = moderator_repository.get_moderator_by_id(session, moderator_id)
    if moderator is None:
        raise CredentialProvisioningError(
            f"Moderator {moderator_id} does not exist."
        )
    if not moderator.is_active:
        raise CredentialProvisioningError(
            f"Moderator {moderator_id} is inactive and cannot receive "
            "credentials."
        )
    if (
        credential_repository.get_credential_by_moderator_id(
            session, moderator_id
        )
        is not None
    ):
        raise CredentialProvisioningError(
            f"Moderator {moderator_id} already has a credential."
        )
    return moderator


def provision_credential(
    session: Session, moderator_id: int, password: str
) -> ModeratorCredential:
    """Validate and store one Argon2 hash for ``moderator_id``.

    Nothing is written when validation fails. Flushes through the repository;
    the caller commits only after this returns successfully.
    """
    validate_provisionable_moderator(session, moderator_id)
    if not isinstance(password, str) or not password.strip():
        raise CredentialProvisioningError(
            "Password must contain non-whitespace text."
        )
    password_hash = hash_password(password)
    return credential_repository.create_credential(
        session, moderator_id, password_hash
    )


def _rollback_quietly(session: Session) -> None:
    try:
        session.rollback()
    except Exception:
        pass


def main(
    argv: list[str] | None = None,
    session_factory: sessionmaker | None = None,
) -> int:
    """Provision a credential from the command line; return the exit code."""
    parser = argparse.ArgumentParser(
        prog="python -m trust_safety.provisioning",
        description=(
            "Development setup: set a password for an existing active "
            "moderator. This is not a registration feature."
        ),
    )
    parser.add_argument(
        "moderator_id",
        type=int,
        help="ID of an existing active moderator",
    )
    args = parser.parse_args(argv)

    engine = None
    session = None
    try:
        try:
            if session_factory is None:
                engine = make_engine(get_database_url())
                session_factory = make_session_factory(engine)
            session = session_factory()
        except DatabaseConfigurationError as error:
            print(f"Error: {error}", file=sys.stderr)
            return 1
        except Exception:
            # Connection exceptions may embed the configured database URL.
            print(
                "Error: Unable to initialize the configured database.",
                file=sys.stderr,
            )
            return 1

        try:
            validate_provisionable_moderator(session, args.moderator_id)
            password = getpass.getpass("Password: ")
            confirmation = getpass.getpass("Confirm password: ")
            if password != confirmation:
                raise CredentialProvisioningError("Passwords do not match.")
            provision_credential(session, args.moderator_id, password)
            session.commit()
        except CredentialProvisioningError as error:
            _rollback_quietly(session)
            print(f"Error: {error}", file=sys.stderr)
            return 1
        except IntegrityError:
            _rollback_quietly(session)
            print(
                f"Error: Moderator {args.moderator_id} already has a credential.",
                file=sys.stderr,
            )
            return 1
        except Exception:
            # Keep database errors, which may contain connection details, out of output.
            _rollback_quietly(session)
            print(
                "Error: Database operation failed. Check the configured "
                "database connection and try again.",
                file=sys.stderr,
            )
            return 1
    finally:
        try:
            if session is not None:
                session.close()
        finally:
            if engine is not None:
                engine.dispose()

    print(f"Credential created for moderator {args.moderator_id}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
