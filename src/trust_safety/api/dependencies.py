"""Request-scoped database session dependency.

The dependency manages session lifecycle only: one session per request,
closed when the request finishes or raises. It never commits or rolls back;
transaction boundaries belong to the services (``workflow_service.process_report``
owns its own).
"""

from __future__ import annotations

from collections.abc import Generator

from fastapi import Request
from sqlalchemy.orm import Session


def get_session(request: Request) -> Generator[Session, None, None]:
    """Yield a session from the app's factory and always close it."""
    session_factory = request.app.state.session_factory
    session = session_factory()
    try:
        yield session
    finally:
        session.close()
