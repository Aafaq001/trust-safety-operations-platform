"""Shared fixture for read-API integration tests.

A temporary SQLite database is seeded through the real importer and wrapped
in the real FastAPI app; no repository function is mocked.
"""

from fastapi.testclient import TestClient

from repository_support import RepositoryTestCase

from trust_safety.api.app import create_app
from trust_safety.seed_importer import import_seed_data


class ApiTestCase(RepositoryTestCase):
    """Real database, real repositories and real app over HTTP."""

    def setUp(self):
        super().setUp()
        import_seed_data(self.session)
        self.session.commit()
        self.app = create_app(self.Session)
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)
