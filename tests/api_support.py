"""Shared fixture for authenticated API integration tests.

A temporary SQLite database is seeded through the real importer and wrapped
in the real FastAPI app; no repository function is mocked. Every test gets a
signing secret in the environment, an authenticated client for active seed
moderator 2001 and an anonymous client for unauthenticated checks.
"""

import os
import secrets
from unittest import mock

from fastapi.testclient import TestClient

from repository_support import RepositoryTestCase

from trust_safety.api.app import create_app
from trust_safety.auth.token import JWT_SECRET_ENV, create_access_token
from trust_safety.seed_importer import import_seed_data

ACTIVE_MODERATOR_ID = 2001
OTHER_ACTIVE_MODERATOR_ID = 2002
INACTIVE_MODERATOR_ID = 2004
TEST_JWT_SECRET = "test-secret-" + secrets.token_urlsafe(48)


def bearer_headers(moderator_id=ACTIVE_MODERATOR_ID, *, token=None):
    """Return an Authorization header carrying a freshly signed token."""
    if token is None:
        token = create_access_token(moderator_id)
    return {"Authorization": f"Bearer {token}"}


class ApiTestCase(RepositoryTestCase):
    """Real database, real repositories and real app over HTTP."""

    def setUp(self):
        super().setUp()
        patcher = mock.patch.dict(os.environ, {JWT_SECRET_ENV: TEST_JWT_SECRET})
        patcher.start()
        self.addCleanup(patcher.stop)

        import_seed_data(self.session)
        self.session.commit()
        self.app = create_app(self.Session)

        self.auth_headers = bearer_headers(ACTIVE_MODERATOR_ID)
        self.client = TestClient(self.app, headers=self.auth_headers)
        self.addCleanup(self.client.close)
        self.anonymous_client = TestClient(self.app)
        self.addCleanup(self.anonymous_client.close)

    def headers_for(self, moderator_id):
        """Return Authorization headers for another moderator identity."""
        return bearer_headers(moderator_id)

    def client_for(self, moderator_id, **client_kwargs):
        """Return an authenticated client for another moderator identity."""
        client = TestClient(
            self.app, headers=self.headers_for(moderator_id), **client_kwargs
        )
        self.addCleanup(client.close)
        return client
