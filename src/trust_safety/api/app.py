"""FastAPI application factory for the Trust & Safety platform.

The factory accepts an optional session factory so tests can point each app
at its own temporary database. Without an injected factory, the app creates
its own engine from the environment-driven database URL and disposes that
engine during shutdown through the lifespan handler. An injected session
factory and its engine stay owned by the caller and are never disposed here.

Creating an app never creates tables or imports seed data; schema setup and
seed import remain explicit, separate operations.
"""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import sessionmaker

from trust_safety.api.routes import (
    auth,
    cases,
    health,
    investigation,
    moderation,
    moderation_actions,
    moderators,
    reports,
    users,
)
from trust_safety.db.config import get_database_url
from trust_safety.db.database import make_engine, make_session_factory

APP_TITLE = "Trust & Safety Operations Platform"
APP_DESCRIPTION = (
    "HTTP API for the Trust & Safety operations platform. Moderation "
    "workflows are backed by the existing database services."
)
API_PREFIX = "/api/v1"


def create_app(session_factory: sessionmaker | None = None) -> FastAPI:
    """Build a FastAPI application bound to a session factory.

    When ``session_factory`` is omitted, the app creates and owns an engine
    for the configured database URL and disposes it on shutdown.
    """
    owned_engine = None
    if session_factory is None:
        owned_engine = make_engine(get_database_url())
        session_factory = make_session_factory(owned_engine)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        try:
            yield
        finally:
            if owned_engine is not None:
                owned_engine.dispose()

    app = FastAPI(
        title=APP_TITLE,
        description=APP_DESCRIPTION,
        version="0.1.0",
        lifespan=lifespan,
    )
    app.state.session_factory = session_factory
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://127.0.0.1:5173"],
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
    )
    app.include_router(health.router)
    app.include_router(auth.router, prefix=API_PREFIX)
    app.include_router(users.router, prefix=API_PREFIX)
    app.include_router(moderators.router, prefix=API_PREFIX)
    app.include_router(reports.router, prefix=API_PREFIX)
    app.include_router(moderation_actions.router, prefix=API_PREFIX)
    app.include_router(moderation.router, prefix=API_PREFIX)
    app.include_router(investigation.router, prefix=API_PREFIX)
    app.include_router(cases.router, prefix=API_PREFIX)
    return app
