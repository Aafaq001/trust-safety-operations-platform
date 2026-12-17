"""FastAPI application factory for the Trust & Safety platform.

The factory accepts an optional session factory so tests can point each app
at its own temporary database. Creating an app never creates tables or
imports seed data; schema setup and seed import remain explicit,
separate operations.
"""

from __future__ import annotations

from fastapi import FastAPI
from sqlalchemy.orm import sessionmaker

from trust_safety.api.routes.health import router as health_router
from trust_safety.db.database import make_engine, make_session_factory

APP_TITLE = "Trust & Safety Operations Platform"
APP_DESCRIPTION = (
    "HTTP API for the Trust & Safety operations platform. Moderation "
    "workflows are backed by the existing database services."
)


def create_app(session_factory: sessionmaker | None = None) -> FastAPI:
    """Build a FastAPI application with its own session factory."""
    if session_factory is None:
        session_factory = make_session_factory(make_engine())

    app = FastAPI(
        title=APP_TITLE,
        description=APP_DESCRIPTION,
        version="0.1.0",
    )
    app.state.session_factory = session_factory
    app.include_router(health_router)
    return app
