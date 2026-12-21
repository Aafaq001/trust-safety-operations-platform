"""Tests for the FastAPI application factory and health endpoint."""

import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import inspect, text  # noqa: E402
from sqlalchemy.engine import Engine, make_url  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402

from api_support import ApiTestCase  # noqa: E402
import trust_safety.api.app as app_module  # noqa: E402
from trust_safety.api.app import create_app  # noqa: E402
from trust_safety.db.config import (  # noqa: E402
    DATABASE_URL_ENV,
    DatabaseConfigurationError,
)
from trust_safety.db.database import (  # noqa: E402
    create_tables,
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


class ApplicationDatabaseLifecycleTests(unittest.TestCase):
    """Configured database URL and engine ownership around create_app()."""

    EXPECTED_TABLES = {
        "users",
        "moderators",
        "moderator_credentials",
        "reports",
        "moderation_actions",
        "investigation_notes",
        "report_evidence",
        "investigation_cases",
        "case_reports",
        "case_events",
    }

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.db_path = Path(self.tmp.name) / "app.db"
        self.database_url = f"sqlite:///{self.db_path.as_posix()}"
        env_patcher = mock.patch.dict(
            os.environ, {DATABASE_URL_ENV: self.database_url}
        )
        env_patcher.start()
        self.addCleanup(env_patcher.stop)

        self.created_engines = []
        real_make_engine = make_engine

        def recording_make_engine(url):
            engine = real_make_engine(url)
            self.created_engines.append(engine)
            self.addCleanup(engine.dispose)
            return engine

        factory_patcher = mock.patch.object(
            app_module, "make_engine", recording_make_engine
        )
        factory_patcher.start()
        self.addCleanup(factory_patcher.stop)

    def record_dispose_calls(self):
        calls = []
        real_dispose = Engine.dispose

        def recording_dispose(engine, close=True):
            calls.append(engine)
            return real_dispose(engine, close=close)

        patcher = mock.patch.object(Engine, "dispose", recording_dispose)
        patcher.start()
        self.addCleanup(patcher.stop)
        return calls

    def test_app_without_injected_factory_uses_configured_url(self):
        app = create_app()

        self.assertEqual(len(self.created_engines), 1)
        engine = self.created_engines[0]
        self.assertEqual(engine.url, make_url(self.database_url))
        self.assertEqual(engine.dialect.name, "sqlite")
        self.assertIsInstance(app.state.session_factory, sessionmaker)
        with app.state.session_factory() as session:
            self.assertIs(session.get_bind(), engine)

    def test_app_with_injected_factory_uses_that_exact_factory(self):
        engine = make_engine(self.database_url)
        self.addCleanup(engine.dispose)
        factory = make_session_factory(engine)

        app = create_app(factory)

        self.assertIs(app.state.session_factory, factory)
        self.assertEqual(self.created_engines, [])

    def test_shutdown_disposes_internally_owned_engine(self):
        app = create_app()
        engine = self.created_engines[0]
        dispose_calls = self.record_dispose_calls()

        with TestClient(app) as client:
            response = client.get("/health")
            self.assertEqual(response.status_code, 200)
            self.assertEqual(dispose_calls, [])

        self.assertEqual(dispose_calls, [engine])

    def test_shutdown_does_not_dispose_injected_engine(self):
        engine = make_engine(self.database_url)
        self.addCleanup(engine.dispose)
        factory = make_session_factory(engine)
        app = create_app(factory)
        dispose_calls = self.record_dispose_calls()

        with TestClient(app) as client:
            response = client.get("/health")
            self.assertEqual(response.status_code, 200)

        self.assertEqual(dispose_calls, [])
        create_tables(engine)
        with factory() as session:
            self.assertEqual(session.execute(text("SELECT 1")).scalar(), 1)

    def test_health_stays_up_with_unreachable_configured_database(self):
        url = "postgresql+psycopg://ts_user:secret@127.0.0.1:1/trust_safety"
        with mock.patch.dict(os.environ, {DATABASE_URL_ENV: url}):
            app = create_app()

        engine = self.created_engines[0]
        self.assertEqual(engine.dialect.name, "postgresql")
        self.assertEqual(engine.dialect.driver, "psycopg")

        with TestClient(app) as client:
            response = client.get("/health")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})

    def test_app_creation_does_not_create_tables_or_import_seeds(self):
        app = create_app()

        self.assertFalse(self.db_path.exists())

        with TestClient(app) as client:
            self.assertEqual(client.get("/health").status_code, 200)

        self.assertFalse(self.db_path.exists())

        engine = self.created_engines[0]
        create_tables(engine)
        self.assertEqual(
            set(inspect(engine).get_table_names()), self.EXPECTED_TABLES
        )
        with app.state.session_factory() as session:
            for table in sorted(self.EXPECTED_TABLES):
                count = session.execute(
                    text(f"SELECT COUNT(*) FROM {table}")
                ).scalar()
                self.assertEqual(count, 0, table)

    def test_app_startup_does_not_apply_schema_migrations(self):
        self.db_path.touch()
        app = create_app()

        with TestClient(app) as client:
            self.assertEqual(client.get("/health").status_code, 200)

        self.assertEqual(
            inspect(self.created_engines[0]).get_table_names(), []
        )

    def test_invalid_configured_url_fails_app_creation(self):
        for value in (
            "",
            "   ",
            "postgresql://ts_user:topsecret@localhost/trust_safety",
        ):
            with self.subTest(value=repr(value)):
                with mock.patch.dict(
                    os.environ, {DATABASE_URL_ENV: value}
                ):
                    with self.assertRaises(DatabaseConfigurationError) as ctx:
                        create_app()
                self.assertIn(DATABASE_URL_ENV, str(ctx.exception))
                self.assertNotIn("topsecret", str(ctx.exception))
        self.assertEqual(self.created_engines, [])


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
        "/api/v1/reports/{report_id}/notes",
        "/api/v1/notes/{note_id}",
        "/api/v1/reports/{report_id}/evidence",
        "/api/v1/evidence/{evidence_id}",
        "/api/v1/cases",
        "/api/v1/cases/{case_id}",
        "/api/v1/cases/{case_id}/reports",
        "/api/v1/cases/{case_id}/assignment",
        "/api/v1/cases/{case_id}/status",
        "/api/v1/cases/{case_id}/priority",
        "/api/v1/cases/{case_id}/events",
    }
    EXPECTED_METHODS = {
        "/health": {"get"},
        LOGIN_PATH: {"post"},
        "/api/v1/users": {"get"},
        "/api/v1/users/{user_id}": {"get"},
        "/api/v1/users/{user_id}/reports": {"get"},
        "/api/v1/users/{user_id}/moderation-actions": {"get"},
        "/api/v1/moderators": {"get"},
        "/api/v1/moderators/{moderator_id}": {"get"},
        "/api/v1/reports": {"get"},
        "/api/v1/reports/{report_id}": {"get"},
        MODERATION_PATH: {"post"},
        "/api/v1/reports/{report_id}/notes": {"get", "post"},
        "/api/v1/notes/{note_id}": {"get"},
        "/api/v1/reports/{report_id}/evidence": {"get", "post"},
        "/api/v1/evidence/{evidence_id}": {"get"},
        "/api/v1/cases": {"get", "post"},
        "/api/v1/cases/{case_id}": {"get"},
        "/api/v1/cases/{case_id}/reports": {"post"},
        "/api/v1/cases/{case_id}/assignment": {"delete", "patch"},
        "/api/v1/cases/{case_id}/status": {"patch"},
        "/api/v1/cases/{case_id}/priority": {"patch"},
        "/api/v1/cases/{case_id}/events": {"get"},
    }
    READ_PATHS = {
        path for path, methods in EXPECTED_METHODS.items() if "get" in methods
    }
    EXPECTED_TAGS = {"Health", "Authentication", "Users", "Moderators",
                     "Reports", "Moderation Actions", "Moderation",
                     "Investigation", "Cases"}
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

    def test_only_documented_methods_are_exposed(self):
        paths = self.schema()["paths"]
        for path, item in paths.items():
            methods = {key for key in item if key in self.HTTP_METHODS}
            self.assertEqual(methods, self.EXPECTED_METHODS[path], path)

    def test_every_documented_read_endpoint_is_registered(self):
        paths = self.schema()["paths"]
        for path in self.READ_PATHS:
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
