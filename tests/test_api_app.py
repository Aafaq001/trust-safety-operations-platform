"""Tests for the FastAPI application factory and health endpoint."""

import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from api_support import ApiTestCase  # noqa: E402
from trust_safety.api.app import create_app  # noqa: E402
from trust_safety.db.database import (  # noqa: E402
    make_engine,
    make_session_factory,
)


class ApplicationFactoryTests(unittest.TestCase):
    def test_create_app_returns_a_fastapi_instance(self):
        app = create_app()
        self.assertIsInstance(app, FastAPI)
        self.assertIsNotNone(app.state.session_factory)

    def test_two_apps_keep_their_own_session_factories(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            factory_a = make_session_factory(
                make_engine(f"sqlite:///{(root / 'a.db').as_posix()}")
            )
            factory_b = make_session_factory(
                make_engine(f"sqlite:///{(root / 'b.db').as_posix()}")
            )

            app_a = create_app(factory_a)
            app_b = create_app(factory_b)

            self.assertIs(app_a.state.session_factory, factory_a)
            self.assertIs(app_b.state.session_factory, factory_b)
            self.assertIsNot(
                app_a.state.session_factory, app_b.state.session_factory
            )
            for app in (app_a, app_b):
                with TestClient(app) as client:
                    self.assertEqual(client.get("/health").status_code, 200)

    def test_app_has_meaningful_title_and_description(self):
        app = create_app()
        self.assertIn("Trust & Safety", app.title)
        self.assertTrue(app.description)

    def test_entry_point_app_is_configured(self):
        from trust_safety.main import app

        self.assertIsInstance(app, FastAPI)
        with TestClient(app) as client:
            self.assertEqual(client.get("/health").status_code, 200)


class HealthEndpointTests(unittest.TestCase):
    def setUp(self):
        self.app = create_app()
        self.client = TestClient(self.app)

    def tearDown(self):
        self.client.close()

    def test_health_responds_with_http_200(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)

    def test_health_response_is_exact_json(self):
        response = self.client.get("/health")
        self.assertEqual(response.headers["content-type"], "application/json")
        self.assertEqual(response.json(), {"status": "ok"})

    def test_health_works_without_database_tables(self):
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "no_tables.db"
            engine = make_engine(f"sqlite:///{db_path.as_posix()}")
            self.addCleanup(engine.dispose)
            app = create_app(make_session_factory(engine))

            with TestClient(app) as client:
                response = client.get("/health")

            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json(), {"status": "ok"})
            self.assertFalse(db_path.exists())


class DocumentationEndpointTests(unittest.TestCase):
    def test_openapi_documentation_responds(self):
        app = create_app()
        with TestClient(app) as client:
            docs = client.get("/docs")
            schema = client.get("/openapi.json")

        self.assertEqual(docs.status_code, 200)
        self.assertEqual(schema.status_code, 200)
        self.assertIn("/health", schema.json()["paths"])


class ReadApiIntegrationTests(ApiTestCase):
    EXPECTED_PATHS = {
        "/health",
        "/api/v1/users",
        "/api/v1/users/{user_id}",
        "/api/v1/users/{user_id}/reports",
        "/api/v1/users/{user_id}/moderation-actions",
        "/api/v1/moderators",
        "/api/v1/moderators/{moderator_id}",
        "/api/v1/reports",
        "/api/v1/reports/{report_id}",
    }
    EXPECTED_TAGS = {"Health", "Users", "Moderators", "Reports",
                     "Moderation Actions"}
    HTTP_METHODS = {
        "get", "put", "post", "delete", "options", "head", "patch", "trace",
    }

    def schema(self):
        response = self.client.get("/openapi.json")
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_health_still_works_with_read_api_registered(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})

    def test_swagger_contains_all_read_endpoints(self):
        paths = self.schema()["paths"]
        self.assertEqual(set(paths.keys()), self.EXPECTED_PATHS)

        tags = {
            tag
            for item in paths.values()
            for operation in item.values()
            if isinstance(operation, dict)
            for tag in operation.get("tags", [])
        }
        self.assertEqual(tags, self.EXPECTED_TAGS)

    def test_no_write_operations_are_exposed(self):
        paths = self.schema()["paths"]
        for path, item in paths.items():
            for key in item:
                if key in self.HTTP_METHODS:
                    self.assertEqual(key, "get", path)
