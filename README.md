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

Currently in Sprint 3, Part 1: the database foundation. The repository
contains the project structure, product documentation, data model, synthetic
seed data, a tested JSON data-access layer, in-memory services for report
assignment, moderation decisions and append-only action history, and the
SQLAlchemy engine, session factory and ORM models with database-enforced
constraints. The business services do not use the database yet, there is no
API, and action history is still not persisted between program executions.

## Disclaimer

This project uses fictional synthetic data. It is an independent portfolio project and does not use any real user information, internal company data or confidential moderation procedures.
