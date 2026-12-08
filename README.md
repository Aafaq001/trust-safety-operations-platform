# Trust & Safety Operations Platform

A full-stack Trust & Safety operations and moderation management platform.

## Overview

Trust & Safety teams receive reports, investigate accounts and enforce policy, but the work is usually spread across spreadsheets, shared inboxes and disconnected tools. This platform centralizes that workflow: reports arrive in one queue, each is investigated against the user's full moderation history, decisions are recorded with a reason, and every action leaves an audit trail.

It is built as a portfolio project around a real operational problem the author knows from professional experience.

## Features

Planned capabilities — none of these are implemented yet:

- User management
- Report management
- Moderation case management
- Enforcement history
- Moderation analytics
- AI-assisted moderation

## Technology Stack

- Python
- FastAPI
- PostgreSQL
- SQLAlchemy
- React
- TypeScript
- pytest
- Docker

## Project Architecture

```text
trust-safety-operations-platform/
│
├── data/
│   └── seed/            Synthetic starting data (users, reports)
├── docs/                Product brief and data dictionary
├── src/
│   └── trust_safety/    Application code (src layout)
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

## Running the tests

```powershell
python -m unittest discover -s tests -v
```

## Screenshots

Screenshots will be added when the frontend is available.

## Project Status

Currently in Sprint 1: data loading and retrieval. The repository contains the
project structure, product documentation, data model, synthetic seed data, a
Python development environment, and a tested JSON data-access layer
(`src/trust_safety/data_loader.py`). No API exists yet.

## Disclaimer

This project uses fictional synthetic data. It is an independent portfolio project and does not use any real user information, internal company data or confidential moderation procedures.
