# Trust & Safety Operations Platform

A full-stack Trust & Safety operations and moderation management platform.

## Overview

Trust & Safety teams receive reports, investigate accounts and enforce policy, but the work is usually spread across spreadsheets, shared inboxes and disconnected tools. This platform centralizes that workflow: reports arrive in one queue, each is investigated against the user's full moderation history, decisions are recorded with a reason, and every action leaves an audit trail.

It is built as a portfolio project around a real operational problem the author knows from professional experience.

## Features

Implemented so far:

- User, report and moderator data loading from JSON seed data
- Report assignment to active moderators
- Moderation decisions with mandatory reasons
- Append-only moderation action history (in memory)
- SQLAlchemy repository layer and one-time seed data import

Longer-term planned capabilities (not implemented yet):

- User management and account administration
- Expanded report and case management
- Moderation analytics
- AI-assisted moderation

## Technology Stack

In use:

- Python
- SQLAlchemy 2.x (SQLite for local development)
- `unittest`

Planned (not implemented yet):

- FastAPI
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
│       ├── data_loader.py
│       ├── db/          Database engine, session factory and ORM models
│       ├── repositories/  Database access for users, moderators, reports, actions
│       ├── seed_importer.py  One-time JSON seed import into the database
│       └── services/    Assignment, decision and action-history rules
├── tests/               Automated tests
├── .gitignore
├── README.md
└── requirements.txt
```

The `src` layout keeps importable application code out of the repository root, so tests and tooling can import the package without picking up unrelated files.

## Installation

Installation instructions will be added as the application develops.

Development environment so far:

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
```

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
| `assignment_service` | `assign_report` | Assign a pending report to an active moderator |
| `decision_service` | `make_decision` | Record warning, suspension, ban or dismissal on an assigned report |
| `action_history_service` | `record_moderation_action`, `get_actions_for_user` | Append audit records and read a user's history, oldest first |

Current limitation: the services operate on in-memory data. Moderation action
history is not persisted between program executions, and the seed JSON files
are never written.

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

**Database-backed business services are not implemented yet.** The assignment,
decision and action-history services still read the JSON seed data; the ORM
models only define the schema that later parts will use.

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

The business services still use the JSON loaders; wiring them to the database
happens in a later part.

Run a single test module:

```powershell
python -m unittest discover -s tests -p "test_action_history_service.py" -v
```

## Running the tests

```powershell
python -m unittest discover -s tests -v
```

## Integration testing

`tests/test_moderation_workflows.py` exercises the complete moderation
workflow with the real service implementations: assign a pending report to an
active moderator, record a decision, append the matching moderation action,
and read the user's moderation history. Failure-path tests prove that a
rejected assignment, decision or action recording leaves the report, the
action collection and the seed files untouched.

The services are in-memory and normally load their own data, so the
integration tests load the seed data once and patch each service module's
`load_*` references to return the same shared collections. Only the
data-loading boundary is replaced — never the services themselves. This
mirrors how a persistent repository will inject shared state in a later
sprint; database persistence does not exist yet, and the seed JSON files are
never written (verified with SHA-256 digests).

## Screenshots

Screenshots will be added when the frontend is available.

## Project Status

Currently in Sprint 3, Part 2: repositories and seed import. The repository
contains the project structure, product documentation, data model, synthetic
seed data, a tested JSON data-access layer, in-memory services for report
assignment, moderation decisions and append-only action history, the SQLAlchemy
engine, session factory and ORM models, a repository layer for all four
entities, and a one-time importer that loads the seed data into SQLite. The
business services still read JSON, there is no API, and no Sprint 2 service
uses the database yet.

## Disclaimer

This project uses fictional synthetic data. It is an independent portfolio project and does not use any real user information, internal company data or confidential moderation procedures.
