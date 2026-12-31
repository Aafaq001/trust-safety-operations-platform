"""Explicit one-shot import of synthetic seed data.

This command is only invoked manually against an empty, already-migrated
database. It owns the transaction: the existing importer flushes rows and never
commits, while this CLI commits once after the complete import succeeds and
rolls back on any failure.

Usage (from inside the backend container):

    python -m trust_safety.seed_cli
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from sqlalchemy.orm import Session, sessionmaker

from trust_safety.data_loader import DataLoadError, DEFAULT_DATA_DIR
from trust_safety.db.config import DatabaseConfigurationError, get_database_url
from trust_safety.db.database import make_engine, make_session_factory
from trust_safety.seed_importer import SeedImportError, import_seed_data


def _rollback_quietly(session: Session) -> None:
    try:
        session.rollback()
    except Exception:
        pass


def main(
    argv: list[str] | None = None,
    session_factory: sessionmaker | None = None,
    data_dir: Path | str = DEFAULT_DATA_DIR,
) -> int:
    """Import seed data into an empty database and return the exit code."""
    parser = argparse.ArgumentParser(
        prog="python -m trust_safety.seed_cli",
        description=(
            "Explicitly import synthetic seed data into an empty migrated "
            "database. This command never runs automatically."
        ),
    )
    parser.parse_args(argv)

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
            counts = import_seed_data(session, data_dir=data_dir)
            session.commit()
        except SeedImportError as error:
            _rollback_quietly(session)
            print(f"Error: {error}", file=sys.stderr)
            return 1
        except DataLoadError as error:
            _rollback_quietly(session)
            print(f"Error: Unable to load seed data: {error}", file=sys.stderr)
            return 1
        except Exception:
            # Keep database errors, which may contain connection details, out of output.
            _rollback_quietly(session)
            print(
                "Error: Seed import failed. Check the configured database "
                "connection and seed data, then try again.",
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

    print(
        "Seed import complete: "
        f"users={counts['users']}, "
        f"moderators={counts['moderators']}, "
        f"reports={counts['reports']}, "
        f"moderation_actions={counts['moderation_actions']}."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
