# Trust & Safety Operations Platform

A full-stack Trust & Safety operations and moderation management platform.

## Overview

Trust & Safety teams receive reports, investigate accounts and enforce policy, but the work is usually spread across spreadsheets, shared inboxes and disconnected tools. This platform centralizes that workflow: reports arrive in one queue, each is investigated against the user's full moderation history, decisions are recorded with a reason, and every action leaves an audit trail.

It is built as a portfolio project around a real operational problem the author knows from professional experience.

## Features

Implemented so far:

- User, report and moderator data loading from JSON seed data (initial import only)
- Report assignment to active moderators
- Moderation decisions with mandatory reasons
- Append-only moderation action history persisted in the database
- SQLAlchemy repository layer and one-time seed data import
- Database-backed moderation services with caller-owned transactions
- Atomic moderation workflow: assignment, decision and audit action commit or roll back together
- FastAPI application foundation with a `/health` liveness endpoint
- Read-only REST API (v1) for users, moderators, reports and moderation history

Longer-term planned capabilities (not implemented yet):

- User management and account administration
- Expanded report and case management
- Moderation analytics
- AI-assisted moderation

## Technology Stack

In use:

- Python
- SQLAlchemy 2.x (SQLite for local development)
- FastAPI
- Uvicorn
- `httpx2` (API tests)
- `unittest`

Planned (not implemented yet):

- PostgreSQL
- React
- TypeScript
- Docker

## Project Architecture

```text
trust-safety-operations-platform/
│
├── data/
│   └── seed/            Synthetic starting data (users, reports, moderators)
├── docs/                Product brief and data dictionary
├── src/
│   └── trust_safety/
│       ├── api/         FastAPI app factory, session dependency and routes
│       ├── data_loader.py
│       ├── db/          Database engine, session factory and ORM models
│       ├── main.py      ASGI entry point exposing `app`
│       ├── repositories/  Database access for users, moderators, reports, actions
│       ├── seed_importer.py  One-time JSON seed import into the database
│       └── services/    Assignment, decision, action-history and workflow rules
├── tests/               Automated tests
├── .gitignore
├── README.md
└── requirements.txt
```

The `src` layout keeps importable application code out of the repository root, so tests and tooling can import the package without picking up unrelated files.

## Installation

From the repository root:

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

`requirements.txt` installs SQLAlchemy, FastAPI, Uvicorn with the standard
extras, and `httpx2` for Starlette's test client.

## Running the API

Start the development server from the repository root:

```powershell
uvicorn trust_safety.main:app --app-dir src --reload
```

Then open:

- Health check: `http://127.0.0.1:8000/health` → `{"status": "ok"}`
- Interactive Swagger documentation: `http://127.0.0.1:8000/docs`

The app factory does not create tables or import seed data at startup. The
database is created explicitly with the init command in the Database section,
and seed data is loaded with the importer. Read endpoints return data only
after the local database has been initialized and seeded.

### Read API endpoints

All data endpoints are read-only and live under `/api/v1`. Responses are
validated by Pydantic schemas, not raw ORM objects.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/v1/users` | List all users, ordered by ID |
| GET | `/api/v1/users/{user_id}` | Retrieve one user |
| GET | `/api/v1/users/{user_id}/reports` | Reports where the user is reporter or reported user |
| GET | `/api/v1/users/{user_id}/moderation-actions` | The user's audit actions, oldest first |
| GET | `/api/v1/moderators` | List all moderators, including inactive ones |
| GET | `/api/v1/moderators/{moderator_id}` | Retrieve one moderator |
| GET | `/api/v1/reports` | List all reports, ordered by ID; optional `?status=` filter |
| GET | `/api/v1/reports/{report_id}` | Retrieve one report |

The `status` filter accepts exactly `pending`, `under_review`, `resolved` and
`dismissed`. An invalid value returns HTTP `422`; omitting it returns every
report. Missing records return `404` with a JSON `detail` such as
`{"detail": "User not found"}`. No write endpoints exist yet.

Example responses:

```json
GET /api/v1/users/1001
{
  "id": 1001,
  "username": "user_alpha",
  "country": "Pakistan",
  "account_status": "active",
  "warnings_count": 1,
  "bans_count": 0,
  "is_banned": false,
  "created_at": "2026-08-01T09:00:00Z"
}

GET /api/v1/reports/5001
{
  "id": 5001,
  "reporter_id": 1002,
  "reported_user_id": 1001,
  "category": "harassment",
  "description": "Repeated abusive messages in chat after being asked to stop.",
  "severity": "medium",
  "status": "pending",
  "assigned_moderator_id": null,
  "created_at": "2026-09-05T12:30:00Z"
}
```

The seed data contains no moderation actions, so
`/api/v1/users/{user_id}/moderation-actions` returns `[]` until actions are
recorded. Moderation workflow endpoints (assign, decide) are not implemented
yet.

## Running the data layer

The loader finds `data/seed/` relative to its own file, so it works from any
working directory. From the repository root:

```powershell
$env:PYTHONPATH = "src"
python -c "from trust_safety.data_loader import get_reports_for_user; print(get_reports_for_user(1003))"
```

Return-value contract: `get_user_by_id` / `get_report_by_id` return `None` when
the record does not exist, `get_reports_for_user` returns an empty list, and
`load_users` / `load_reports` raise `DataLoadError` for missing, unreadable or
malformed files.

## Business services

Trust & Safety rules live in `src/trust_safety/services/`, separate from data
access:

| Service | Public functions | Purpose |
|---|---|---|
| `assignment_service` | `assign_report(session, report_id, moderator_id)` | Assign a pending report to an active moderator |
| `decision_service` | `make_decision(session, report_id, moderator_id, decision, reason)` | Set warning, suspension, ban or dismissal on an assigned report |
| `action_history_service` | `record_moderation_action(...)`, `get_actions_for_user(session, user_id)` | Append audit records and read a user's history, oldest first |
| `workflow_service` | `process_report(session, report_id, moderator_id, decision, reason)` | Run assignment, decision and audit recording in one transaction |

Each function takes a caller-supplied SQLAlchemy `Session`. The three
lower-level services read and write through the repositories, call `flush()`
so violations surface immediately, and never `commit()` or close the session —
the caller decides whether to commit or roll back. `workflow_service.process_report`
is the deliberate exception: it owns its transaction with `session.begin()` and
commits or rolls it back, while session creation and closing still belong to
the caller. A rejected call writes nothing. The JSON seed files are only an
import source; they are never modified by services.

### Transactional workflow

`workflow_service.process_report` composes the three lower-level services in a
single `with session.begin():` block and returns a frozen
`ModerationWorkflowResult(report, action)`. It writes no business rules of its
own: assignment, decision and audit validation stay in their services.

| Responsibility | Owner |
|---|---|
| Create and close the session | Caller |
| Start, commit or roll back the workflow transaction | `workflow_service` |
| Validate assignment | `assignment_service` |
| Validate decision | `decision_service` |
| Validate audit action | `action_history_service` |

```python
session = SessionFactory()
try:
    result = process_report(
        session,
        report_id=5001,
        moderator_id=2001,
        decision="ban",
        reason="Confirmed coordinated abuse.",
    )
finally:
    session.close()
```

The workflow commits all three changes together on success. Any exception —
including an audit-history write failure after the report was already updated
— rolls back the whole transaction, and the original exception propagates
unchanged. `process_report` requires a session with no active transaction;
passing one that already has one raises SQLAlchemy's `InvalidRequestError`
rather than silently committing or rolling it back.

The workflow does not implement concurrency control: atomicity prevents
partial writes, but it does not stop two moderators from racing to assign the
same report.

## Database

`src/trust_safety/db/` contains the SQLAlchemy 2.x foundation: a database URL,
an engine factory, a session factory, a shared declarative base and four ORM
models (`User`, `Moderator`, `Report`, `ModerationAction`) with foreign keys
and CHECK constraints. Local development uses SQLite at `trust_safety.db` in
the repository root, which is git-ignored. The models avoid SQLite-only SQL so
PostgreSQL can be used later. Timestamps are timezone-aware UTC through the
`UTCDateTime` column type; naive datetimes are rejected.

Initialize the local database (creates the four tables):

```powershell
$env:PYTHONPATH = "src"
python -c "from trust_safety.db.database import make_engine, create_tables; create_tables(make_engine())"
```

**Database-backed services are implemented.** The assignment, decision and
action-history services read and write rows through the repository layer; the
seed data is imported once and then lives in the database.

Run the service tests:

```powershell
python -m unittest discover -s tests -p "test_*_service.py" -v
python -m unittest discover -s tests -p "test_moderation_workflows.py" -v
```

`tests/test_workflow_service.py` proves the transaction boundary: successful
ban and dismissal workflows, fresh-session persistence, rejected validation
calls, active-transaction rejection, and an injected audit-write failure that
restores the report to `pending` with no assigned moderator and no action row.

Run the database tests:

```powershell
python -m unittest discover -s tests -p "test_database.py" -v
python -m unittest discover -s tests -p "test_models.py" -v
```

## Repositories and seed import

`src/trust_safety/repositories/` is the database access layer. Each function
takes a caller-supplied SQLAlchemy `Session`, uses `select()` queries and
`flush()` — never `commit()` — so the caller controls the transaction.
Repositories store and retrieve rows; eligibility and workflow rules stay in
the services.

| Module | Functions |
|---|---|
| `user_repository` | `create_user`, `get_user_by_id`, `get_user_by_username`, `list_users` |
| `moderator_repository` | `create_moderator`, `get_moderator_by_id`, `get_moderator_by_username`, `list_moderators` |
| `report_repository` | `create_report`, `get_report_by_id`, `list_reports`, `get_reports_for_user`, `get_reports_by_status` |
| `moderation_action_repository` | `create_moderation_action`, `get_action_by_id`, `get_actions_for_user`, `list_actions` |

Username lookups are case-sensitive. `list_moderators` includes inactive
moderators; choosing who may act is a service rule. The action repository has
no update or delete functions.

### Importing the seed data

`trust_safety.seed_importer.import_seed_data(session, data_dir=...)` imports
the 13 users, 5 moderators and 16 reports, preserving their seed IDs and
converting ISO `Z` timestamps into aware UTC datetimes. It is a one-time
import: if any of the four tables already contains rows it raises
`SeedImportError` instead of merging or overwriting. Moderation actions have no
seed file and are not imported.

The importer never commits. The caller owns the transaction and rolls back on
failure. One reproducible way to try it on a disposable database:

```powershell
$env:PYTHONPATH = "src"
python -c "from trust_safety.db.database import make_engine, create_tables, make_session_factory; from trust_safety.seed_importer import import_seed_data; e = make_engine('sqlite:///./scratch_import.db'); create_tables(e); s = make_session_factory(e)(); print(import_seed_data(s)); s.commit(); s.close()"
```

Run the repository and importer tests:

```powershell
python -m unittest discover -s tests -p "test_seed_importer.py" -v
python -m unittest discover -s tests -p "test_*_repository.py" -v
```

The services consume the imported data through the repositories; the JSON
loader remains only as the initial data source and for schema-independent
inspection.

Run a single test module:

```powershell
python -m unittest discover -s tests -p "test_action_history_service.py" -v
```

## Running the tests

```powershell
python -m unittest discover -s tests -v
```

API tests live in `tests/test_api_app.py` (factory, health, docs, OpenAPI
contract), `tests/test_api_dependencies.py` (session dependency lifecycle) and
the read-endpoint integration suites `tests/test_api_users.py`,
`tests/test_api_moderators.py`, `tests/test_api_reports.py` and
`tests/test_api_moderation_actions.py`. The integration suites run against a
temporary SQLite database seeded through the real importer and never touch the
local `trust_safety.db`.

## Integration testing

`tests/test_moderation_workflows.py` exercises the complete moderation
workflow against a temporary SQLite database seeded through the real importer —
nothing is mocked. It assigns a pending report to an active moderator, records
a decision, appends the matching moderation action and reads the user's
moderation history. Failure-path tests prove that a rejected assignment,
decision or action recording leaves the report and the action table untouched.

Persistence is verified with fresh sessions: a committed assignment, decision
or action is visible to a new session, while a rollback restores the previous
state. The seed JSON files are never written by any workflow (verified with
SHA-256 digests before and after). The transaction boundary itself is covered
separately in `tests/test_workflow_service.py`.

## Screenshots

Screenshots will be added when the frontend is available.

## Project Status

Currently in Sprint 4, Part 2: read API. The repository contains the project
structure, product documentation, data model, synthetic seed data, a tested
JSON data-access layer used as the initial import source, the SQLAlchemy
engine, session factory and ORM models, a repository layer for all four
entities, a one-time importer that loads the seed data into SQLite,
database-backed services for report assignment, moderation decisions and
append-only action history, a workflow service that runs all three in one
database transaction, and a FastAPI application with a health endpoint and
read-only v1 endpoints for users, moderators, reports and moderation history.
Moderation workflow endpoints (assign, decide) and authentication are not
implemented yet.

## Disclaimer

This project uses fictional synthetic data. It is an independent portfolio project and does not use any real user information, internal company data or confidential moderation procedures.
