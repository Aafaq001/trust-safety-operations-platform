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


class ApiContractTests(ApiTestCase):
    MODERATION_PATH = "/api/v1/reports/{report_id}/moderation"
    LOGIN_PATH = "/api/v1/auth/token"
    EXPECTED_PATHS = {
        "/health",
        LOGIN_PATH,
        "/api/v1/users",
        "/api/v1/users/{user_id}",
        "/api/v1/users/{user_id}/reports",
        "/api/v1/users/{user_id}/moderation-actions",
        "/api/v1/moderators",
        "/api/v1/moderators/{moderator_id}",
        "/api/v1/reports",
        "/api/v1/reports/{report_id}",
        MODERATION_PATH,
    }
    EXPECTED_TAGS = {"Health", "Authentication", "Users", "Moderators",
                     "Reports", "Moderation Actions", "Moderation"}
    HTTP_METHODS = {
        "get", "put", "post", "delete", "options", "head", "patch", "trace",
    }

    def schema(self):
        response = self.client.get("/openapi.json")
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_health_still_works_with_api_registered(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})

    def test_swagger_contains_all_endpoints(self):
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

    def test_only_login_and_moderation_endpoints_accept_writes(self):
        paths = self.schema()["paths"]
        write_paths = {self.MODERATION_PATH, self.LOGIN_PATH}
        for path, item in paths.items():
            methods = {key for key in item if key in self.HTTP_METHODS}
            expected = {"post"} if path in write_paths else {"get"}
            self.assertEqual(methods, expected, path)

    def test_existing_read_endpoints_remain_registered(self):
        paths = self.schema()["paths"]
        read_paths = self.EXPECTED_PATHS - {
            self.MODERATION_PATH,
            self.LOGIN_PATH,
        }
        for path in read_paths:
            self.assertIn("get", paths[path], path)

    def test_moderation_operation_documents_request_and_response(self):
        operation = self.schema()["paths"][self.MODERATION_PATH]["post"]

        self.assertEqual(operation["tags"], ["Moderation"])
        request_body = operation["requestBody"]
        self.assertTrue(request_body["required"])
        self.assertEqual(
            request_body["content"]["application/json"]["schema"],
            {"$ref": "#/components/schemas/ModerationRequest"},
        )
        self.assertEqual(
            set(operation["responses"]),
            {"200", "401", "403", "404", "409", "422", "500"},
        )
        for status_code in ("401", "403", "404", "409", "500"):
            description = operation["responses"][status_code]["description"]
            self.assertIsInstance(description, str)
            self.assertTrue(description.strip(), status_code)
        self.assertEqual(
            operation["responses"]["200"]["content"]["application/json"][
                "schema"
            ],
            {"$ref": "#/components/schemas/ModerationWorkflowResponse"},
        )

    def test_moderation_request_schema_contract(self):
        schemas = self.schema()["components"]["schemas"]
        request_schema = schemas["ModerationRequest"]

        self.assertEqual(
            set(request_schema["properties"]),
            {"decision", "reason"},
        )
        self.assertEqual(
            set(request_schema["required"]),
            {"decision", "reason"},
        )
        self.assertNotIn("moderator_id", request_schema["properties"])
        self.assertEqual(
            request_schema["properties"]["decision"]["enum"],
            ["warning", "suspension", "ban", "dismissal"],
        )
        self.assertFalse(request_schema["additionalProperties"])

    def test_bearer_security_scheme_is_documented(self):
        security_schemes = self.schema()["components"]["securitySchemes"]
        self.assertEqual(set(security_schemes), {"HTTPBearer"})
        scheme = security_schemes["HTTPBearer"]
        self.assertEqual(scheme["type"], "http")
        self.assertEqual(scheme["scheme"], "bearer")
        self.assertNotIn("flows", scheme)

    def test_protected_operations_require_bearer_token(self):
        paths = self.schema()["paths"]
        protected = self.EXPECTED_PATHS - {"/health", self.LOGIN_PATH}
        for path in protected:
            for method, operation in paths[path].items():
                if method not in self.HTTP_METHODS:
                    continue
                with self.subTest(method=method.upper(), path=path):
                    self.assertEqual(
                        operation.get("security"),
                        [{"HTTPBearer": []}],
                    )
                    responses = operation["responses"]
                    for status_code in ("401", "403"):
                        self.assertIn(status_code, responses)
                        description = responses[status_code]["description"]
                        self.assertIsInstance(description, str)
                        self.assertTrue(description.strip(), status_code)

    def test_health_and_login_stay_public(self):
        paths = self.schema()["paths"]
        for path, method in (("/health", "get"), (self.LOGIN_PATH, "post")):
            with self.subTest(method=method.upper(), path=path):
                self.assertNotIn("security", paths[path][method])

    def test_moderation_response_schema_reuses_report_and_action_schemas(self):
        schemas = self.schema()["components"]["schemas"]
        workflow_schema = schemas["ModerationWorkflowResponse"]

        self.assertEqual(set(workflow_schema["properties"]), {"report", "action"})
        self.assertEqual(
            workflow_schema["properties"]["report"],
            {"$ref": "#/components/schemas/ReportResponse"},
        )
        self.assertEqual(
            workflow_schema["properties"]["action"],
            {"$ref": "#/components/schemas/ModerationActionResponse"},
        )

    def test_login_operation_documents_request_and_response(self):
        operation = self.schema()["paths"][self.LOGIN_PATH]["post"]

        self.assertEqual(operation["tags"], ["Authentication"])
        request_body = operation["requestBody"]
        self.assertTrue(request_body["required"])
        self.assertEqual(
            request_body["content"]["application/json"]["schema"],
            {"$ref": "#/components/schemas/LoginRequest"},
        )
        self.assertEqual(
            set(operation["responses"]),
            {"200", "401", "422", "500"},
        )
        for status_code in ("401", "500"):
            description = operation["responses"][status_code]["description"]
            self.assertIsInstance(description, str)
            self.assertTrue(description.strip(), status_code)
        self.assertEqual(
            operation["responses"]["200"]["content"]["application/json"][
                "schema"
            ],
            {"$ref": "#/components/schemas/TokenResponse"},
        )

    def test_login_schemas_contract(self):
        schemas = self.schema()["components"]["schemas"]

        request_schema = schemas["LoginRequest"]
        self.assertEqual(
            set(request_schema["properties"]), {"username", "password"}
        )
        self.assertEqual(
            set(request_schema["required"]), {"username", "password"}
        )
        self.assertFalse(request_schema["additionalProperties"])

        response_schema = schemas["TokenResponse"]
        self.assertEqual(
            set(response_schema["properties"]), {"access_token", "token_type"}
        )
        self.assertEqual(
            response_schema["properties"]["token_type"]["const"], "bearer"
        )
        for name, schema in schemas.items():
            properties = schema.get("properties", {})
            self.assertNotIn("password_hash", properties, name)
            if name != "LoginRequest":
                self.assertNotIn("password", properties, name)
