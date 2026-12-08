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

## Screenshots

Screenshots will be added when the frontend is available.

## Project Status

Currently in Sprint 0: foundation and project setup. The repository contains the project structure, product documentation, data model, synthetic seed data and a Python development environment. No application functionality exists yet.

Next milestone: Sprint 1 — Python backend core (data loading, user and report logic, first API, tests).

## Disclaimer

This project uses fictional synthetic data. It is an independent portfolio project and does not use any real user information, internal company data or confidential moderation procedures.
