# Trust & Safety Operations Platform

A full-stack Trust & Safety operations and moderation management platform.

## Overview

Trust & Safety teams receive reports, investigate accounts and enforce policy, but the work is usually spread across spreadsheets, shared inboxes and disconnected tools. This platform centralizes that workflow: reports arrive in one queue, each is investigated against the user's full moderation history, decisions are recorded with a reason, and every action leaves an audit trail.

It is built as a portfolio project around a real operational problem the author knows from professional experience.

## Local setup paths

Choose the workflow that matches what you want to do:

- **Run the complete local application with Docker Compose:** start with [Fresh-checkout prerequisites](#fresh-checkout-prerequisites), then follow the [Complete operational procedure](#complete-operational-procedure). This containerized path does not require local Python or Node.js installations; see [Full-stack Docker Compose deployment](#full-stack-docker-compose-deployment) for the full guide, including [Explicit seed import procedure](#explicit-seed-import-procedure), [Operational failure handling](#operational-failure-handling), [Stop, restart and safe reset](#stop-restart-and-safe-reset) and [Deployment limitations](#deployment-limitations).
- **Develop or test locally without containers:** follow [Installation](#installation) and [Running the API](#running-the-api) for the Python backend, or [Frontend development](#frontend-development) for the Node.js frontend. Local development reads process environment variables and defaults to a local SQLite database; it is separate from the Docker Compose runtime configuration described below.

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
- REST API (v1) for users, moderators, reports, moderation history, investigation notes, evidence references and investigation cases, protected by bearer-token authentication
- Moderation workflow write endpoint (`POST /api/v1/reports/{report_id}/moderation`) that reuses the transactional workflow service and derives the acting moderator from the access token
- Investigation and case-management endpoints for notes, evidence, case creation, report association, assignment, status, priority and append-only event history
- Security and transaction-integrity regression coverage for authentication, actor attribution, mass assignment, input validation, evidence safety, error disclosure and all six multi-step case operations
- End-to-end SQLite integration coverage for complete investigation/case workflows, role-based ownership, conflict and rollback recovery, constraints, and case-management/moderation independence across HTTP, services, repositories and the database
- Opt-in live PostgreSQL API workflow tests for the investigation/case endpoints (skip when `TRUST_SAFETY_TEST_POSTGRESQL_URL` is unset)
- Moderator credential storage: one Argon2 password hash per moderator in a separate table, provisioned through a CLI setup command (no plaintext passwords stored or seeded)
- Moderator login endpoint (`POST /api/v1/auth/token`): verifies the stored Argon2 hash and returns a signed, 30-minute JWT bearer token; every other `/api/v1` endpoint requires that token
- React + TypeScript operations dashboard shell, centralized fetch API client, moderator login/logout, session restoration and protected routes backed by the existing bearer-token API
- Read-only Report Queue and Report Details integration backed by TanStack Query: URL-driven status filters, report table and summary views, and independently loaded reporter/reported-user profiles
- Investigation Workspace, Case Management and Case Details integration backed by TanStack Query: URL-driven report selection, report-gated notes and evidence, newest-first case table, case summaries and chronological activity timelines with event-derived associated report links
- Frontend write workflows for adding investigation notes and evidence references, creating investigation cases, associating existing reports with cases, assigning or unassigning case moderators, updating case status or priority, and recording moderation decisions from Report Details, with accessible validation, fixed safe error messages, in-page confirmation, and success-only query invalidation
- Read-only Operations Dashboard and Moderation History integration backed by TanStack Query: independent summary, breakdown and recent-record sections with per-section loading/error/retry states and no false zeros, plus URL-driven user selection, newest-first moderation action tables, report links, reinstatement support and safe unknown-action fallbacks
- Full-stack local Docker Compose deployment connecting pinned PostgreSQL 18.7, a one-shot Alembic migration service, the FastAPI backend, the production Nginx frontend and an explicit opt-in transactional seed-import command on one private bridge network with one named persistent database volume

Longer-term planned capabilities (not implemented yet):

- User management and account administration
- Further report and case management enhancements
- Moderation analytics
- AI-assisted moderation
- Further frontend write workflows beyond notes, evidence references, case creation, report association, case operational controls and moderation decisions

## Technology Stack

In use:

- Python
- SQLAlchemy 2.x (SQLite for local development and tests; PostgreSQL as runtime database)
- Alembic (schema migrations)
- `psycopg[binary]` (PostgreSQL driver)
- FastAPI
- Uvicorn
- `httpx2` (API tests)
- `pwdlib` with Argon2id (password hashing and verification)
- PyJWT (signed HS256 access tokens)
- `unittest`
- React 19, TypeScript and Vite 8 (frontend)
- React Router 7 (client-side routing)
- TanStack Query 5.108.9 (frontend server-state caching)
- Vitest, jsdom and Testing Library (frontend tests)
- ESLint (frontend linting)
- Docker and Docker Compose (local full-stack orchestration)

Planned (not implemented yet):

- Production deployment and hosting

## Project Architecture

```text
trust-safety-operations-platform/
│
├── data/
│   └── seed/            Synthetic starting data (users, reports, moderators)
├── docs/                Product brief, data dictionary, PostgreSQL setup and investigation/case documentation
├── src/
│   └── trust_safety/
│       ├── api/         FastAPI app factory, session dependency, schemas and routes
│       ├── auth/        Password hashing/verification and JWT token utilities
│       ├── data_loader.py
│       ├── db/          Database URL config, engine, session factory and ORM models
│       ├── main.py      ASGI entry point exposing `app`
│       ├── provisioning.py  CLI that sets a moderator's password hash
│       ├── repositories/  Database access for users, moderators, credentials, reports, actions, notes, evidence, cases and case events
│       ├── seed_cli.py  Explicit one-shot transactional seed import command (`python -m trust_safety.seed_cli`)
│       ├── seed_importer.py  One-time JSON seed import into the database
│       └── services/    Moderation, authentication, investigation, evidence and case-management rules
├── docker/              Backend production Dockerfile
├── migrations/          Alembic environment and versioned schema revisions
├── tests/               Automated tests
├── compose.yaml         Full-stack local Compose orchestration (PostgreSQL, migrate, backend, frontend, opt-in seed-import)
├── frontend/            React + TypeScript operations dashboard (Sprint 7)
│   ├── src/
│   │   ├── app/         App entry, router configuration and providers wrapper
│   │   ├── components/  Layout components and UI primitives
│   │   ├── features/    Auth UI/route protection; report, user, moderator, moderation-history, dashboard, investigation and case API services, query hooks, components and presentation utilities
│   │   ├── lib/         Runtime configuration, native fetch API client, auth events, entity ID and response validation, safe timestamp formatting, query client and query keys
│   │   ├── pages/       Route-level pages: Dashboard, Report Queue, Report Details, Investigation Workspace, Case Management, Case Details and Moderation History (with write forms on Report Details, Investigation Workspace, Case Management and Case Details)
│   │   ├── services/    sessionStorage token storage and AuthProvider state with query-cache isolation
│   │   ├── styles/      Global stylesheet
│   │   ├── test/        Vitest setup plus routing, API client, storage, auth, report, investigation, case, cache and integration tests
│   │   ├── types/       Vite environment typings
│   │   └── main.tsx     Browser bootstrap
│   ├── .env.example     Frontend API base URL example (no secrets)
│   └── package.json     Frontend scripts and dependencies
├── alembic.ini          Alembic config (database URL comes from env var)
├── .env.example         Environment-variable names and placeholder values (no real secrets)
├── .gitignore
├── README.md
└── requirements.txt
```

The `src` layout keeps importable application code out of the repository root, so tests and tooling can import the package without picking up unrelated files. The separate `frontend/` application never imports Python modules and no frontend code lives inside `src/trust_safety/`.

## Installation

These local Python steps are for backend development, running commands and tests directly, and are not required for the Docker Compose deployment (see [Fresh-checkout prerequisites](#fresh-checkout-prerequisites)). From the repository root:

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

`requirements.txt` installs SQLAlchemy, Alembic for schema migrations, the
`psycopg[binary]` PostgreSQL driver, FastAPI, Uvicorn with the standard
extras, `httpx2` for Starlette's test client, `pwdlib[argon2]` for Argon2id
password hashing, and PyJWT for signing access tokens.

## Running the API

Start the development server from the repository root:

```powershell
uvicorn trust_safety.main:app --app-dir src --reload
```

Then open:

- Health check: `http://127.0.0.1:8000/health` → `{"status": "ok"}`
- Interactive Swagger documentation: `http://127.0.0.1:8000/docs`

The app factory does not create tables or import seed data at startup. The
database URL is selected by `TRUST_SAFETY_DATABASE_URL`, which defaults to
the local SQLite file at the repository root; see the Database section for
SQLite and PostgreSQL configuration. The database is created explicitly with
the init command in the Database section, and seed data is loaded with the
importer. Read endpoints return data only after the database has been
initialized and seeded, and the moderation write endpoint requires those
tables as well.

### Read API endpoints

The read endpoints live under `/api/v1`. Responses are validated by Pydantic
schemas, not raw ORM objects. The moderation workflow write endpoint is
documented in [Moderation API](#moderation-api-write-endpoint), the
investigation and case endpoints in
[Investigation and case management API](#investigation-and-case-management-api),
and the login endpoint in
[Authentication (development setup)](#authentication-development-setup).
Every read endpoint requires an active moderator's bearer token:
`Authorization: Bearer <access_token>`. Requests without a valid token receive
`401` with a `WWW-Authenticate: Bearer` header, and tokens belonging to
inactive moderators receive `403`. `/health` and the login endpoint remain
public.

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
`{"detail": "User not found"}`. Other authenticated endpoints are listed in
[Investigation and case management API](#investigation-and-case-management-api);
the existing workflow write endpoint remains
`POST /api/v1/reports/{report_id}/moderation`, and the login endpoint is
`POST /api/v1/auth/token`.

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
`/api/v1/users/{user_id}/moderation-actions` returns `[]` until the moderation
workflow runs. Separate report-assignment and decision endpoints are not
implemented; both steps run together through the moderation workflow endpoint.
Case assignment is a separate case-management operation described below.

### Moderation API (write endpoint)

`POST /api/v1/reports/{report_id}/moderation` executes the complete moderation
workflow — assignment, decision and audit record — by calling
`workflow_service.process_report()`. The route holds no business rules: the
caller is authenticated first, Pydantic validates the request, the workflow
service applies every rule and owns the workflow transaction, and the route
translates known service exceptions into HTTP status codes. It never commits
or closes the session; the `get_session` dependency closes it after the
request. The read-only transaction opened by the authentication lookup is
rolled back before the workflow starts, because the workflow requires a
session with no active transaction.

The request must include `Authorization: Bearer <access_token>` for an active
moderator. The acting moderator is taken from that token only.

Request body (`ModerationRequest`):

```json
{
  "decision": "ban",
  "reason": "Confirmed repeated harassment after prior warnings."
}
```

| Field | Type | Validation |
|---|---|---|
| `decision` | string | one of `warning`, `suspension`, `ban`, `dismissal` |
| `reason` | string | must contain non-whitespace text |

`reinstatement` is a supported historical audit action type, but it is not a
valid decision, so the request schema rejects it. The schema also forbids extra
fields: a client cannot supply `user_id`, a separate `action`, an action ID, a
timestamp or a `moderator_id`. Sending `moderator_id` in the body returns `422`
instead of changing identity. The acting moderator comes only from the bearer
token, the affected user is derived from the report by the workflow, and the
action ID and timestamp are generated by the system.

Successful response (`200 OK`, `ModerationWorkflowResponse`): the final report
and the newly created audit action. The status is `200` rather than `201`
because the endpoint executes a workflow and returns its combined result; it
does not expose a separate addressable action resource.

```json
POST /api/v1/reports/5001/moderation
{
  "report": {
    "id": 5001,
    "reporter_id": 1002,
    "reported_user_id": 1001,
    "category": "harassment",
    "description": "Repeated abusive messages in chat after being asked to stop.",
    "severity": "medium",
    "status": "resolved",
    "assigned_moderator_id": 2001,
    "created_at": "2026-09-05T12:30:00Z"
  },
  "action": {
    "id": 1,
    "user_id": 1001,
    "moderator_id": 2001,
    "report_id": 5001,
    "action": "ban",
    "reason": "Confirmed repeated harassment after prior warnings.",
    "created_at": "2026-12-17T17:55:26.643038Z"
  }
}
```

Decision outcomes: `warning`, `suspension` and `ban` set the report status to
`resolved`; `dismissal` sets it to `dismissed`. The authenticated moderator is
recorded as the report's `assigned_moderator_id` and as the audit action's
`moderator_id`, and the audit action's `user_id` is the report's
`reported_user_id`.

Error handling:

| Situation | HTTP status |
|---|---|
| Missing, invalid or expired bearer token; moderator no longer exists | `401` (with `WWW-Authenticate: Bearer`) |
| Authenticated moderator is inactive | `403` |
| Missing, blank, mistyped or extra request fields (including `moderator_id`); invalid decision; malformed JSON | `422` (the workflow service is never called) |
| Report does not exist (`ReportNotFoundError`) | `404` |
| Moderator does not exist (`ModeratorNotFoundError`) | `404` |
| Report already assigned, under review, resolved or dismissed; moderator inactive (`AssignmentError`) | `409` |
| Decision rejected by business rules (`DecisionError`) | `409` |
| Audit validation cannot find the affected user, moderator or report (`ActionUserNotFoundError`, `ActionModeratorNotFoundError`, `ActionReportNotFoundError`) | `404` |
| Audit action violates a business rule (`InvalidModerationActionError`) | `409` |
| Unexpected failure such as a database error or audit write failure | `500` |

Authentication is checked before the workflow runs: a request without a valid
token returns `401` and an inactive moderator returns `403`, so the workflow's
own moderator checks remain as defense in depth. Known business errors carry
the service's own message in `detail`:

```json
POST /api/v1/reports/5002/moderation
HTTP 409
{"detail": "Report 5002 has status 'resolved' and cannot be assigned."}
```

Unexpected exceptions are not translated: they propagate and FastAPI returns a
plain `500 Internal Server Error`, never a `404` or `400`.

The operation's OpenAPI contract declares the bearer security scheme and the
`200`, `401`, `403`, `404`, `409`, `422` and `500` responses, so the same
status codes and the authorization requirement are visible in `/docs`.

Transactional behavior: the workflow service runs assignment, decision and
audit recording in one `with session.begin():` block. On success all three
changes commit together. On failure — including an audit write failure after
the report was already updated — everything rolls back. `tests/test_api_moderation.py`
proves this through HTTP: the audit write fails, the API returns `500`, and a
fresh database session still sees report 5001 as `pending`, unassigned, with no
action row.

Manual example (PowerShell, against a seeded local database):

```powershell
$token = "<paste the access_token returned by POST /api/v1/auth/token>"
$headers = @{ Authorization = "Bearer $token" }
$body = @{
    decision = "ban"
    reason = "Confirmed repeated harassment after prior warnings."
} | ConvertTo-Json

Invoke-RestMethod -Method POST `
    -Uri "http://127.0.0.1:8000/api/v1/reports/5001/moderation" `
    -Headers $headers -ContentType "application/json" -Body $body
```

This writes to the database: report 5001 becomes `resolved`, the authenticated
moderator is assigned and one audit action is created for user 1001. Repeating
the same request returns `409` because the report is no longer pending. Use a
fresh database or re-import the seed data before repeating the example.

Security: the acting moderator is never taken from the request body. The token
identifies the moderator, the moderator row is re-checked on every request,
inactive moderators are refused with `403`, and `moderator_id` in the body is
rejected as an unexpected field with `422`.

## Investigation and case management API

These endpoints reuse the Sprint 6 services; the routes validate HTTP shape,
authenticate the moderator and commit the request's transaction, but they do
not reimplement business rules. Every endpoint requires an active moderator's
bearer token, just like the existing API. [docs/investigation_and_case_management.md](docs/investigation_and_case_management.md)
documents the core concepts, case workflow rules, the full endpoint reference,
a worked example, and the implemented security, atomicity and append-only
guarantees with their limits.

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/v1/reports/{report_id}/notes` | Create a note authored by the authenticated moderator |
| GET | `/api/v1/reports/{report_id}/notes` | List a report's notes, oldest first |
| GET | `/api/v1/notes/{note_id}` | Retrieve one note |
| POST | `/api/v1/reports/{report_id}/evidence` | Store a `url`, `text_reference` or `external_reference` record |
| GET | `/api/v1/reports/{report_id}/evidence` | List a report's evidence, oldest first |
| GET | `/api/v1/evidence/{evidence_id}` | Retrieve one evidence record |
| POST | `/api/v1/cases` | Create an `open` case; creator comes from the token |
| GET | `/api/v1/cases` | List cases newest first |
| GET | `/api/v1/cases/{case_id}` | Retrieve one case |
| POST | `/api/v1/cases/{case_id}/reports` | Associate a report with a case |
| PATCH | `/api/v1/cases/{case_id}/assignment` | Assign or reassign to an active moderator |
| DELETE | `/api/v1/cases/{case_id}/assignment` | Remove the current assignment |
| PATCH | `/api/v1/cases/{case_id}/status` | Apply a permitted status transition |
| PATCH | `/api/v1/cases/{case_id}/priority` | Change priority |
| GET | `/api/v1/cases/{case_id}/events` | Read the append-only case event history |

**Identity:** every actor ID is derived from the JWT-authenticated moderator.
Request bodies reject actor, creator, assignee, status, association-actor and
timestamp fields as unexpected (`422`) where those values are not part of the
operation. Assignment receives only `target_moderator_id`; the service decides
whether the authenticated moderator may perform it.

**Validation and errors:** request schemas use `extra="forbid"` and reject
blank required text and invalid enum values with `422`. Missing records return
`404`, assignment authorization failures return `403`, and state conflicts
(duplicate association, invalid transition, resolve/close without a report,
inactive target moderator) return `409`. An inactive authenticated moderator is
rejected by the shared authentication dependency with `403`. Unexpected errors
propagate to FastAPI's generic `500` response.

**Transactions:** the services never commit. Each successful mutating route
commits once after the service returns, so a case mutation and its generated
event, or a report association and its `report_added` event, persist together.
A rejected service call or failed event write leaves the session to its
dependency, which closes it without committing, so no partial rows remain.

**Append-only behavior:** note and evidence endpoints have no edit or delete
operations. Evidence references are stored as untrusted text and are never
fetched, resolved or previewed. Case events are created only by successful
service mutations; there is no endpoint to create, edit or delete an event.
No database model, migration or moderation-workflow behavior changed in this
API milestone.

## Frontend development

The `frontend/` directory contains the Sprint 7 React and TypeScript operations
dashboard. Part 1 provides the application shell, client-side routing,
centralized API base URL configuration and placeholder pages. Part 2 adds the
centralized native `fetch` API client, moderator login/logout, session
restoration and protected routing. Part 3 adds read-only Report Queue and
Report Details integration through TanStack Query, including URL-driven status
filtering and independently loaded reporter/reported-user profiles. Part 4 adds
read-only Investigation Workspace, Case Management and Case Details integration
through TanStack Query, including URL-driven report selection, report-gated
notes and evidence, the newest-first case table, chronological case activity
timelines and event-derived associated report links. Part 5 adds read-only
Operations Dashboard and Moderation History integration through TanStack
Query, with independent Dashboard sections, status/priority breakdowns, recent
reports and cases, Dashboard shortcuts, URL-driven moderation user selection,
newest-first moderation action tables and safe handling of failures and
unknown action values. Part 6 adds application-wide integration, authentication
and error-recovery suites; accessibility, responsive-layout and real-browser
verification; release screenshots captured from the running application with
synthetic data; and this release-readiness documentation. Sprint 8 Part 5 adds
the moderation decision workflow to Report Details using the existing
transactional moderation endpoint and Part 1 write service, with in-page
confirmation and success-only query invalidation. Sprint 8 Part 6 adds
cross-feature write-workflow integration, failure-isolation and authentication
lifecycle suites, keyboard and responsive verification against the running
application, pending-state live-region announcements found during those checks,
and final Sprint 8 release-readiness documentation. No backend code, existing
API contracts, dependencies, authentication mechanisms or lockfiles changed in
the Sprint 7 Parts 1–6 or Sprint 8 frontend work.

The local Node.js workflow in this section is for frontend development, tests and builds on the host. It is not required for the Docker Compose deployment, which builds and serves the frontend inside containers; see [Full-stack Docker Compose deployment](#full-stack-docker-compose-deployment).

### Frontend stack

- React 19 and TypeScript with strict checking
- Vite 8 for development and production builds
- React Router 7 using `createBrowserRouter` and a reusable `ProtectedRoute`
- TanStack Query 5.108.9 for server-state caching and mutation workflows, installed as an
  exact dependency
- Native browser `fetch` behind a centralized API client (no Axios; feature
  code does not call `fetch` directly)
- React Context authentication provider (no token exposed in React state or context)
- Plain CSS for a restrained internal-tool layout (no UI framework)
- Vitest, jsdom and Testing Library for tests
- ESLint with TypeScript, React Hooks and React Refresh rules

### Frontend installation and commands

From the repository root:

```powershell
cd frontend
npm install
npm run dev
```

The development server binds to `http://127.0.0.1:5173` with `strictPort: true`
(configured in `frontend/vite.config.ts`), which matches the backend CORS
allow-list. Open `http://127.0.0.1:5173` rather than `localhost`. If port 5173
is already in use, Vite exits instead of silently switching ports. The other
commands are:

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite development server at `http://127.0.0.1:5173` |
| `npm run build` | Type-check and build production assets into `frontend/dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run typecheck` | Run TypeScript in strict no-emit mode |
| `npm run lint` | Run ESLint |
| `npm test` | Run the Vitest test suite once |
| `npm run test:watch` | Run Vitest in watch mode |

`frontend/package-lock.json` is committed and should stay in sync with
`package.json`. `node_modules/`, `frontend/dist/`, `frontend/coverage/` and
local `.env` files are git-ignored; `.env.example` remains tracked.

### Frontend configuration

Copy `frontend/.env.example` to `frontend/.env` only when overriding the
backend URL. The default already works with the local backend at
`http://127.0.0.1:8000`:

```text
VITE_API_BASE_URL=http://127.0.0.1:8000
```

`frontend/src/lib/config.ts` reads `import.meta.env.VITE_API_BASE_URL`, trims
whitespace, removes trailing slashes and exports one centralized
`API_BASE_URL` constant used by the API client. Unset, blank or whitespace-only
values fall back to the local development default `http://127.0.0.1:8000`.

The production frontend container builds with `VITE_API_BASE_URL=/` (the
Dockerfile default). A value of `/` selects same-origin mode: `API_BASE_URL`
becomes an empty base and the API client resolves requests against
`window.location.origin`, so the browser calls `/api/v1/...` on the container's
own origin and Nginx proxies those requests to the backend. Paths and query
strings are preserved unchanged. Local development should keep using the
absolute `http://127.0.0.1:8000` default (or leave the variable unset), which
matches the backend CORS allow-list and the Vite dev server on port 5173.

Vite substitutes `VITE_API_BASE_URL` at build time; it is embedded in the
compiled browser bundle and is not read from container runtime environment
variables. Changing it requires rebuilding the bundle or image. Every `VITE_`
variable is exposed to browser code, so never put secrets, JWT signing keys,
passwords, database URLs or private credentials in `.env`, `.env.example`,
build arguments or frontend environment variables.

### Frontend production container

`frontend/Dockerfile` builds the production SPA in a multi-stage image and
serves only the compiled static files through Nginx:

- Builder stage: pinned
  `node:24.14.1-bookworm-slim@sha256:b506e7321f176aae77317f99d67a24b272c1f09f1d10f1761f2773447d8da26c`.
  It copies `package.json` and `package-lock.json`, runs
  `npm ci --no-audit --no-fund`, copies the `frontend/` context and runs
  `npm run build` with `ARG`/`ENV VITE_API_BASE_URL=/`.
- Runtime stage: pinned
  `nginxinc/nginx-unprivileged:1.30.6-alpine@sha256:f5116ed4606f3eb015dd4a8e28cb9b351476dc0ad4bc6e9f93b19cec130cdf03`.
  It copies only `/app/dist` to `/usr/share/nginx/html` and
  `frontend/nginx/default.conf` to `/etc/nginx/conf.d/default.conf`. It runs as
  non-root UID/GID `101:101` (`nginx:nginx`), listens on port `8080`, keeps the
  image entrypoint `/docker-entrypoint.sh` and runs `nginx -g "daemon off;"`.
- `frontend/.dockerignore` excludes local dependencies, build output, test
  coverage, caches, Git metadata, environment files, logs and editor files from
  the build context.

Build and run from the repository root:

```powershell
docker build --pull -f frontend/Dockerfile -t trust-safety-frontend:part3 ./frontend
docker run --rm -p 127.0.0.1:8080:8080 trust-safety-frontend:part3
```

The build context is `./frontend` so `frontend/.dockerignore` applies; the root
`.dockerignore` excludes `frontend/` for the backend image and is unchanged.
The standalone container serves the SPA at `http://127.0.0.1:8080`. To use the
`/api/` proxy, attach a backend container reachable as `backend:8000` on the
same user-defined Docker network (for example with the network alias
`backend`). Nginx uses `resolver 127.0.0.11` with a variable upstream so the
`backend` hostname is resolved per request: static serving starts even when no
backend exists, and `/api/` fails until a backend is reachable.

Nginx behavior in `frontend/nginx/default.conf`:

- `location /api/` proxies to `http://backend:8000$request_uri`, preserving the
  original path and query string, and forwards `Host`, `X-Real-IP`,
  `X-Forwarded-For` and `X-Forwarded-Proto`. `/health` is not proxied; it falls
  through to the SPA fallback like any other non-API route.
- `location /assets/` serves built assets with
  `Cache-Control: public, max-age=31536000, immutable`; a missing asset returns
  Nginx's own 404 response rather than `index.html`.
- `location /` uses `try_files $uri $uri/ /index.html`, so direct browser
  navigation to `/login`, `/reports`, `/reports/101`, `/investigations`,
  `/cases`, `/cases/458`, `/moderation` and unknown client-side routes returns
  the SPA shell for React Router.

Verification completed for this part:

- Frontend quality gates from `frontend/`: `npm ci`, `npm run test` (897 tests
  in 42 files passed), `npm run typecheck`, `npm run lint` and `npm run build`
  all passed.
- The built image is `trust-safety-frontend:part3` with image ID
  `sha256:14bf104a98f63af6036d9281198f1244557cf6870558a2b5e38e6701de599a8e`,
  11 layers and reported size 90.8 MB disk / 25.7 MB content. Its configuration
  has `User=101:101`, `ExposedPorts=8080/tcp`, `WorkingDir=/`,
  `Entrypoint=["/docker-entrypoint.sh"]`, `Cmd=["nginx", "-g", "daemon off;"]`.
  A running container reported `uid=101(nginx) gid=101(nginx) groups=101(nginx)`.
- Runtime contents are the compiled `index.html`, `assets/index-DdU1IhX5.js`,
  `assets/index-qSxeSpwa.css`, the base image's `50x.html` and the custom Nginx
  configuration. No `node`, `npm`, `npx`, `yarn`, `pnpm`, `git`, Python,
  compilers, `node_modules`, frontend tests, `.git`, `.env*`, Vite caches or
  `*.map` source maps were present. The installed `default.conf` SHA-256 matched
  `frontend/nginx/default.conf`.
- Static checks passed for `/`, `/index.html` and the SPA routes above (HTTP 200
  React shell), built CSS/JS (HTTP 200 with the immutable cache header) and
  `/assets/missing-part3.js` (HTTP 404). `/health` returned the SPA HTML, not a
  backend response. `nginx -t` succeeded.
- With the Part 2 backend image running on a temporary user-defined network with
  alias `backend` and a dummy runtime configuration, `/api/v1/reports`,
  `/api/v1/reports?status=open&limit=1` and `/api/v1/moderators` were proxied to
  FastAPI and returned the expected unauthenticated HTTP 401 JSON response
  (`{"detail":"Not authenticated"}`, `www-authenticate: Bearer`); backend logs
  showed the forwarded requests and preserved query string, and Nginx logs
  contained only expected 200/401/404 access entries with no configuration or
  upstream errors. The entrypoint emits one informational line because the
  custom read-only `default.conf` is not the packaged template; this is benign.
- Temporary verification containers and network were removed. The locally built
  image was retained.

Known limitations at Part 3 completion (before Sprint 9 Part 4): no Docker Compose stack, PostgreSQL container,
migration service, backend image changes, CORS configuration, backend `/ready`
endpoint, runtime frontend secrets or public deployment were included then. The
full-stack Compose stack now supplies the PostgreSQL container, migrations and
backend network alias as documented in
[Full-stack Docker Compose deployment](#full-stack-docker-compose-deployment);
the standalone Part 3 image commands above remain useful for frontend-only
image work. The frontend container itself is a static SPA server; without a
backend reachable as `backend:8000` on the same user-defined network, `/api/`
requests cannot complete, and authentication remains required (401 without a
valid token).

### Routes and application shell

| Route | Access | Page |
| --- | --- | --- |
| `/login` | Public (redirects to `/` when already authenticated) | Sign in |
| `/` | Protected | Operations Dashboard |
| `/reports` | Protected | Report Queue |
| `/reports/:reportId` | Protected | Report Details |
| `/investigations` | Protected | Investigation Workspace |
| `/cases` | Protected | Case Management |
| `/cases/:caseId` | Protected | Case Details |
| `/moderation` | Protected | Moderation History |
| `*` | Protected shell | Page Not Found |

`/login` renders a standalone sign-in page outside `AppShell`, with no sidebar
or protected navigation. Unauthenticated visits to any protected route redirect
to `/login` and preserve the safe internal destination (path, query and hash)
for return after sign-in.

Every protected page renders inside `AppShell`, with a persistent sidebar
(`Trust & Safety Operations`), a skip link to the main content, a semantic
`<main>` landmark, keyboard-accessible `NavLink` navigation that exposes
`aria-current="page"` on the active section, a **Sign out** button in the
sidebar footer, and a responsive layout for desktop, tablet and narrow mobile
widths (verified down to 390x844). Detail
routes keep their parent navigation link active. Unknown routes stay inside the
protected shell and render Not Found for authenticated moderators.

The `/reports` route loads the read-only Report Queue and `/reports/:reportId`
loads a single report with its reporter and reported-user profiles plus the
moderation decision workflow. `/investigations` loads the Investigation
Workspace with URL-driven report selection plus report notes and evidence
creation, `/cases` loads the Case Management table with case creation,
`/cases/:caseId` loads a single case with case operational controls, report
association, its activity timeline and event-derived associated report links,
`/` loads the read-only Operations Dashboard, and `/moderation` loads read-only
Moderation History with URL-driven user selection. Every page loads backend
data without mocking or fabricating it. Detail routes validate positive
safe-integer IDs and show explicit invalid-ID or not-found states without
requesting data for invalid IDs; Moderation History likewise removes invalid
`user_id` values before any history request.

### API client and authentication

**API client.** `frontend/src/lib/api/apiClient.ts` wraps native `fetch` using
the centralized `API_BASE_URL`. It supports `GET`, `POST`, `PATCH` and `DELETE`
requests, JSON bodies (`{ kind: "json", value }`) and
`application/x-www-form-urlencoded` bodies (`{ kind: "form", value }`), plus
query parameters encoded with `URLSearchParams`. Public `get`, `post`, `patch`
and `del` helpers all delegate to the same internal `request()` pipeline;
`del` sends `DELETE` without a body. Request paths must be relative
API paths; absolute URLs, protocol-relative paths, backslashes, query/fragment
strings inside the path and cross-origin URLs are rejected before any request.
Protected requests inject `Authorization: Bearer <token>` from `sessionStorage`
unless `auth: false` is passed for public requests such as login.

Responses, empty bodies and errors are normalized:

- `204`/`205` and empty `2xx` bodies resolve to `undefined`; invalid JSON
  throws an `ApiError`.
- Non-2xx responses throw a typed `ApiError` with HTTP status, safe message,
  optional backend `detail` for `4xx` responses and a safe request path. `5xx`
  responses always use a generic message and never expose raw backend details.
- Network failures throw `ApiNetworkError`; malformed login or session
  verification responses throw `ApiContractError`.
- The client never logs requests or tokens, never retries automatically, and
  error messages or paths never include tokens, passwords or headers. Login is
  a single `POST` and is never retried.

**Login and session restoration.** `authApi.login()` sends
`POST /api/v1/auth/token` with a JSON `{"username", "password"}` body and
validates the `{"access_token", "token_type": "bearer"}` response. The login
page (`/login`, outside `AppShell`) provides accessible required username and
password fields, trims the username without trimming the password, disables
submission while signing in, shows safe errors, clears the password after
success and redirects to a validated internal destination. The backend
authentication contract is unchanged.

After login and on startup when a stored token exists, the provider verifies
the session with `GET /api/v1/moderators`. A successful verification is
required before the app becomes authenticated, so protected content is never
rendered while verification is pending. Only the token is stored — never the
username or password — and the token is not placed in React state or exposed
through the authentication context. Logout or a newer login attempt invalidates
any in-flight login before it can store a token or alter a newer session.

**Token storage.** The token lives in `window.sessionStorage` under the fixed
key `trust_safety_access_token`. `getToken`, `setToken`, `clearToken` and
`hasToken` reject blank or whitespace-only tokens and never log or expose the
value. Storage failure is distinguished from an absent token: unavailable
storage surfaces a safe "Browser storage unavailable" state with a retry action
instead of silently treating the user as logged out.

**Session expiry and access denial.**

- A protected request that receives `401` emits an unauthorized event tied to
  the current authentication generation. The provider clears the token and
  query cache only if the event belongs to the active session (a stale response
  from an earlier login cannot clear a newer session), then redirects to
  `/login` while preserving the safe internal destination and showing a
  session-expired notice.
- `403` is treated as access denied, not as an expired token: it does not emit
  the unauthorized event or cause a redirect loop. A login or restoration
  `403` shows the inactive-account access-denied alert on `/login` (the
  backend's `403` case for an inactive moderator).
- If verification fails because the backend is unreachable or returns `5xx`,
  the token is kept, the user is not marked authenticated, protected content is
  not rendered, and an "Unable to verify your session" screen offers retry or
  sign out.
- Signing out clears the stored token, authentication state and query cache and
  returns to `/login`.

**Safe return destinations.** Return paths are accepted only as internal
single-slash paths. Absolute URLs (`https://example.com`), protocol-relative
paths (`//example.com`), backslashes, control characters and `/login` paths are
rejected and fall back to `/`. Authenticated visits to `/login` redirect to `/`.

**Token storage limitation.** Because the token is stored in `sessionStorage`,
it lasts for the lifetime of the browser tab and is cleared when the tab
closes; login is not persistent across browser sessions. `sessionStorage` is
readable by any JavaScript running in the same origin, so a successful XSS
attack could steal the token. HttpOnly cookies, Content Security Policy and a
strict production deployment are not part of this milestone.

### Report read integration

Sprint 7 Part 3 connects the Report Queue and Report Details pages to the
existing read-only backend endpoints; no backend code, schema, route or write
operation changed.

**TanStack Query setup.** `@tanstack/react-query` `5.108.9` is installed
exactly and recorded in `package.json` and `package-lock.json`. One singleton
`QueryClient` is created outside React in
`frontend/src/lib/query/queryClient.ts`, with `retry: false`,
`refetchOnWindowFocus: false`, `staleTime: 30_000` (30 seconds) and
`gcTime: 5 * 60_000` (5 minutes). `AppProviders` nests
`QueryClientProvider` around `AuthProvider` and the application. Feature-level
tests create fresh clients through `createQueryClient()`. Application-level
integration tests use the production `QueryClient` through `AppProviders` and
clear its cache before and after each test, after unmounting the application,
to prevent cached data from leaking between tests. No component calls `fetch`
directly and no server data is copied into component state.

**Query keys and services.** `frontend/src/lib/query/queryKeys.ts` centralizes
deterministic, credential-free keys for all report lists, filtered status
lists, report details, users and user details. Report status filtering uses
the four backend values `pending`, `under_review`, `resolved` and `dismissed`.
The report and user services use the established `apiClient` with bearer
authentication:

| Service | Backend endpoint |
| --- | --- |
| `reportsApi.listReports(status?)` | `GET /api/v1/reports` or `GET /api/v1/reports?status=<status>` |
| `reportsApi.getReport(reportId)` | `GET /api/v1/reports/{report_id}` |
| `usersApi.getUser(userId)` | `GET /api/v1/users/{user_id}` |
| `reportsApi.moderateReport(reportId, request)` | `POST /api/v1/reports/{report_id}/moderation` |

Entity IDs must be positive safe integers and are rejected before any request
is sent. Invalid runtime status filters are rejected safely. Response bodies
are shape-validated against the existing report and user contracts; malformed
responses throw `ApiContractError` instead of rendering partial or untrusted
data, and `ApiError`/`ApiNetworkError` propagate with safe messages.

`reportsApi.moderateReport(reportId, { decision, reason })` is the Sprint 8
Part 1 moderation write service. It accepts only the four supported decisions
(`warning`, `suspension`, `ban`, `dismissal`), rejects blank reasons before
fetching, sends only `decision` and `reason`, and validates a complete
`{ report, action }` response including the report ID and action fields.
`usersApi` remains read-only. Sprint 8 Part 5 calls this write service only
through the `useModerateReport` mutation hook behind the Report Details
moderation decision form; the service itself is unchanged.

The query hooks `useReports(status?)`, `useReport(reportId)` and
`useUser(userId)` wrap those services. Report and user detail hooks are
disabled for invalid IDs so no request is made. Duplicate requests for the same
user ID share one cache entry and one in-flight request.

**Report Queue (`/reports`).** The page reads the optional `status` query
parameter, validates it against the four supported statuses and treats
anything else as an unfiltered view by normalizing the URL back to `/reports`.
Filter controls are real links (`/reports` and `/reports?status=<status>`) with
`aria-current="true"` on the active filter, so filtering is URL-driven and
survives reloads and navigation. The backend performs the filtering. The page
provides loading, safe error with Retry, and Refresh states (Refresh is
disabled while fetching); empty results have distinct messages for the
unfiltered and filtered cases. The semantic table shows report ID (linked to
`/reports/{id}`), category, severity badge, status badge, reporter ID, reported
user ID, assigned moderator ID or `Unassigned`, and a `<time>` element with
both the raw ISO timestamp and a localized readable label. Status and severity
are always shown as text labels, not color alone, and the table sits in a
keyboard-focusable horizontal scroll region for narrow screens.

**Report Details (`/reports/:reportId`).** Non-positive or non-numeric route
parameters render an "Invalid report ID" state with a back link and make no
request. Valid IDs load the report summary (report ID, category, full
description, severity, status, creation timestamp and assigned moderator ID or
`Unassigned`). A missing report (`404`) shows a distinct "Report not found"
state; other failures show a safe error with Retry. The reporter and
reported-user profiles are loaded independently from `reporter_id` and
`reported_user_id` after the report loads, each with its own loading, not-found
and error/retry state, and each displays username, user ID, country, account
status, warning count, ban count and banned status. The two profiles have
distinct headings, descriptions and visual accents, and a link returns to the
Report Queue. After the report loads, Report Details also renders the
moderation decision form described under
[Moderation decision workflow](#moderation-decision-workflow-sprint-8-part-5).

**Authentication cache isolation.** `AuthProvider` obtains the existing
`QueryClient` via `useQueryClient()` and calls `queryClient.clear()` when: a
validated new login attempt begins; logout runs; a current-generation
unauthorized (`401`) event arrives; stored-session verification returns
`401`/`403`; or post-login verification returns `401`/`403`. Existing
`attemptRef`, `mountedRef` and auth-generation guards still run first, so a
stale login attempt or stale unauthorized event cannot clear a newer session's
cache. The token, query client and cached data are never exposed through
`AuthContext`; cached server data is in-memory only and contains no
authentication material.

**Known Part 3 limitations.** Report lists are not paginated, filtering is
limited to the backend `status` parameter, and no report assignment, decision,
edit, delete or other write operation is available in the UI. At the close of
Part 3, Dashboard, Moderation History, mutation workflows and non-report
integration beyond Part 4 were not available in the UI. There are no WebSocket
updates, AI features or persisted query cache, and query-cache retention
follows the in-memory `staleTime`/`gcTime` defaults until cleared or the page
reloads.

### Investigation and case read integration

Sprint 7 Part 4 connects the Investigation Workspace, Case Management and Case
Details pages to the existing read-only backend endpoints; no backend code,
schema, route, dependency or write operation changed. Services use only the
established `apiClient` (never direct `fetch`), no server data is copied into
component state, and that milestone added no mutation controls. Sprint 8 Parts
2 and 3 later added the write workflows described below.

**Query keys and cache behavior.** `frontend/src/lib/query/queryKeys.ts`
preserves the existing report and user keys and adds deterministic,
credential-free keys: `queryKeys.investigation.notes(reportId)`,
`queryKeys.investigation.evidence(reportId)`, `queryKeys.cases.list()`,
`queryKeys.cases.detail(caseId)` and `queryKeys.cases.events(caseId)` under the
`investigation` and `cases` key groups. Lists, details and timelines use
separate cache entries, and each detail key is scoped by entity ID. The existing
authentication cache isolation in `AuthProvider` is unchanged: logout, a new
login attempt, current-generation unauthorized events, stored-session
verification failures and post-login verification failures clear every cached
report, user, investigation and case entry through the same `queryClient.clear()`
path, while stale login attempts and stale unauthorized events cannot clear a
newer session's cache.

**Services and hooks.** Read services validate responses strictly before
returning them:

| Service | Backend endpoint |
| --- | --- |
| `investigationApi.listInvestigationNotes(reportId)` | `GET /api/v1/reports/{report_id}/notes` (oldest first) |
| `investigationApi.listReportEvidence(reportId)` | `GET /api/v1/reports/{report_id}/evidence` (oldest first) |
| `casesApi.listCases()` | `GET /api/v1/cases` (newest first) |
| `casesApi.getCase(caseId)` | `GET /api/v1/cases/{case_id}` |
| `casesApi.getCaseEvents(caseId)` | `GET /api/v1/cases/{case_id}/events` (chronological) |

Sprint 8 Part 1 adds the corresponding write services to the same feature
modules, using the centralized `apiClient`:

| Service | Backend endpoint |
| --- | --- |
| `investigationApi.createInvestigationNote(reportId, request)` | `POST /api/v1/reports/{report_id}/notes` |
| `investigationApi.createReportEvidence(reportId, request)` | `POST /api/v1/reports/{report_id}/evidence` |
| `casesApi.createCase(request)` | `POST /api/v1/cases` |
| `casesApi.addReportToCase(caseId, request)` | `POST /api/v1/cases/{case_id}/reports` |
| `casesApi.assignCase(caseId, request)` | `PATCH /api/v1/cases/{case_id}/assignment` |
| `casesApi.unassignCase(caseId)` | `DELETE /api/v1/cases/{case_id}/assignment` (no body) |
| `casesApi.updateCaseStatus(caseId, request)` | `PATCH /api/v1/cases/{case_id}/status` |
| `casesApi.updateCasePriority(caseId, request)` | `PATCH /api/v1/cases/{case_id}/priority` |

Write services validate identifiers and request values before fetching, send
only the fields accepted by the backend (never an actor identity field), and
validate returned notes, evidence, associations and cases, including that
returned case and association IDs match the requested case and report. A blank
or whitespace-only case description is rejected before fetching, while an
omitted description is excluded from the request payload and explicit `null`
is accepted; `unassignCase` sends no request body. Backend authorization and
state-transition rules remain authoritative. Part 1 intentionally added no
React mutation hooks, query invalidation or UI controls. Sprint 8 Part 2 builds
investigation note and evidence creation on the two investigation write
services, Part 3 built case creation and report association on
`casesApi.createCase` and `casesApi.addReportToCase`, Part 4 builds case
assignment, unassignment, status and priority controls on
`casesApi.assignCase`, `casesApi.unassignCase`, `casesApi.updateCaseStatus`
and `casesApi.updateCasePriority`, and Part 5 builds the moderation decision
workflow on `reportsApi.moderateReport`.

Entity IDs must be positive safe integers and are rejected before any request
is sent. Invalid or missing records, non-array list responses, invalid IDs,
blank required timestamps and malformed response shapes throw
`ApiContractError` instead of rendering partial or untrusted data.
Case statuses are restricted to `open`, `investigating`, `pending_review`,
`resolved` and `closed`; priorities to `low`, `normal`, `high` and `critical`;
evidence types to `url`, `text_reference` and `external_reference`. Unexpected
values are rejected rather than cast or normalized. Missing reports or cases
propagate `404` and require authentication like every other `/api/v1` endpoint.
The hooks `useInvestigationNotes`, `useReportEvidence`, `useCases`, `useCase`
and `useCaseEvents` wrap these services; the four detail-oriented hooks are
disabled for invalid IDs so no request starts. API list order is preserved.

**Safe timestamp rendering.** A shared defensive timestamp formatter
(`frontend/src/lib/format/timestamp.ts`) is used for report, investigation and
case timestamps. If a stored or malformed timestamp cannot be formatted, the UI
shows a safe fallback (`Timestamp unavailable`) instead of throwing or crashing.

**Investigation Workspace (`/investigations`).** Report selection is driven by
the optional `report_id` query parameter (`?report_id=5001`). The report selector
lists reports from `useReports()` and updates the URL on selection or clearing;
a valid `report_id` restores the workspace on reload or direct navigation. A
missing, non-numeric or unsafe `report_id` is treated as no selection and
removed from the URL with `replace: true`, preserving unrelated query
parameters, and no report data is requested. The selector's own loading, empty
and error/retry states do not block inspecting a valid report chosen directly
through the URL.

Once a valid report ID is selected, the report is loaded before any notes or
evidence components mount: notes (`GET /api/v1/reports/{report_id}/notes`) and
evidence (`GET /api/v1/reports/{report_id}/evidence`) requests cannot start
until the report request succeeds. The selected report shows the existing
report summary and a link to `/reports/{id}`; a `404` shows a distinct "Report
not found" state and other failures show a safe retryable error. Notes and
evidence each have independent loading, error/retry and empty states and remain
in API order. Evidence references are rendered as escaped plain text only:
there are no automatic links, iframes, previews, fetches or execution, so
untrusted references cannot become active content.

**Investigation write workflows (Sprint 8 Part 2).** A signed-in moderator can
now add investigation notes and evidence references for the selected report.
Two clearly separated forms render inside the existing Investigation Workspace
panels: `InvestigationNoteForm` in the notes section and `ReportEvidenceForm`
in the evidence section. Both forms identify the selected report in visible
text and in their accessible form names, are keyed by report ID so drafts and
pending submissions cannot leak into a newly selected report, and only mount
after a valid selected report has loaded. The note form has a multiline "Note
content" field and an "Add note" button. The evidence form has an "Evidence
type" select limited to the exact supported values `url`, `text_reference` and
`external_reference` (displayed as URL, Text reference and External reference),
plus "Reference" and "Description" fields and an "Add evidence" button. Client
validation rejects blank or whitespace-only required fields before invoking a
mutation, without inventing character limits. Local field validation marks only
the failing control `aria-invalid` and links that control to its own field
message with `aria-describedby`; server and general submission errors stay in
the form-level `role="alert"` region without marking fields invalid. Evidence
references remain plain text: there are no uploads, URL fetching, previews,
edit or delete controls.

The focused hooks `useCreateInvestigationNote` and
`useCreateReportEvidence` use the existing TanStack Query setup and call the
Part 1 `investigationApi.createInvestigationNote` and
`investigationApi.createReportEvidence` services. Each mutation takes the
target `reportId` in its variables, exposes pending/success/error state through
`useMutation`, and performs no optimistic update or manual cache insertion. On
success, the note hook invalidates only
`queryKeys.investigation.notes(reportId)` with `exact: true`; the evidence hook
invalidates only `queryKeys.investigation.evidence(reportId)` with
`exact: true`. Unrelated reports, cases, dashboard data and moderation history
are not invalidated, and a failed mutation invalidates nothing. The original
submitted report ID stays bound to an in-flight mutation even if the workspace
selection changes before it resolves.

Both forms disable duplicate submission while pending, expose an `aria-busy`
pending state and show a success confirmation in an accessible `role="status"`
live region before clearing only that form's fields; the existing notes or
evidence list refreshes through the invalidation above. On failure, all entered
values remain in the form and an accessible `role="alert"` message uses only
safe fixed text: the existing global 401 session-expiry lifecycle is preserved,
403 explains that the operation is not permitted, 404 explains that the report
was not found, 409 explains a conflict with the current report state, 422 uses
a safe validation message, network failures explain that the server is
unreachable, and unexpected failures use a generic message. Raw response bodies
or structured FastAPI 422 details are never displayed, and success is never
claimed before the mutation resolves.

**Case write workflows (Sprint 8 Part 3).** A signed-in moderator can create a
case from `/cases` and associate an existing report with a case from
`/cases/:caseId`. The create-case form (`CaseCreateForm`) renders in its own
"Create case" section above the existing case table toolbar. It has a required
"Title" text field, a required "Priority" select limited to `low`, `normal`,
`high` and `critical` with visible Low, Normal, High and Critical labels
(defaulting to `normal`, which is always sent explicitly), and an optional
"Description" textarea. Title and description have no invented length limits.
Blank or whitespace-only titles are rejected before any mutation; a blank or
whitespace-only optional description is omitted from the request rather than
sent as `""`, while a nonblank description is preserved exactly. The
`ReportAssociationForm` renders between the case summary and activity timeline
only after the case loads successfully, and identifies the route case ID in
visible text and its accessible form name; the case ID comes only from the
validated route parameter, never from an editable field. Its required numeric
"Report ID" field accepts only positive safe integers: empty, whitespace, zero,
negative, decimal, non-numeric, leading-zero and out-of-safe-range values are
rejected locally before any mutation, without rounding or truncation. The
request body contains only `{ report_id: parsedReportId }`.

The focused hooks `useCreateCase` and `useAddReportToCase` use the existing
TanStack Query setup and call the Part 1 `casesApi.createCase` and
`casesApi.addReportToCase` services. Mutation variables for association carry
both `caseId` and `request`, so an in-flight association remains bound to its
original case ID. Neither hook performs optimistic updates or manual cache
insertion. On success, `useCreateCase` invalidates only
`queryKeys.cases.list()` with `exact: true`. On success, `useAddReportToCase`
invalidates `queryKeys.cases.detail(caseId)`, `queryKeys.cases.events(caseId)`
and `queryKeys.cases.list()` with `exact: true`, allowing the existing
event-derived "Associated reports" list to refresh through the activity query.
No query is invalidated on failure.

Both forms prevent duplicate submissions while pending, expose `aria-busy` and
disable their submit button during a request, and preserve entered values on
failure. Case creation shows no success claim before the server confirms; after
the mutation resolves it navigates to `/cases/{newCaseId}` as the accessible
outcome. Report association clears its field and shows a `role="status"`
confirmation only after the mutation resolves. Field-level local validation
errors mark only the failing control `aria-invalid` and link it with
`aria-describedby` to its own `role="alert"` field message, clearing on edit;
server and general submission failures stay in a form-level `role="alert"`
without marking fields invalid. A feature-owned error mapper
(`frontend/src/features/cases/utils/caseWriteErrors.ts`) preserves the existing
global 401 session-expiry lifecycle and uses safe fixed messages for 403
permission denial, 404 missing case or report, 409 conflict or
already-associated report, 422 validation, network failure and unexpected
failure. Raw response bodies and structured FastAPI validation details are
never rendered. No assignment, unassignment, status update, priority update,
case deletion, report-selection dropdown or note/evidence edit/delete controls
were added in Part 3.

**Case operational controls (Sprint 8 Part 4).** A signed-in moderator can
manage assignment, status and priority from a "Case operations" panel rendered
on `/cases/:caseId` after the case loads. The panel is keyed by case ID so
drafts and pending requests cannot leak across cases and contains three focused
forms plus a separate unassignment control; it uses only the existing Part 1
case write services and existing `CASE_STATUSES`, `CASE_STATUS_LABELS`,
`CASE_PRIORITIES` and `CASE_PRIORITY_LABELS` constants. No backend,
`casesApi.ts`, API-client, query-key or QueryClient changes were made.

`CaseAssignmentForm` loads moderators with the existing `useModerators()` hook
and offers only active moderators (`is_active`) as targets, labeled with
display name, username and moderator ID. The current assignee remains visible
in the case summary; if that moderator is inactive, the form notes that they
are inactive and excludes them from selectable options. Loading, moderator-query
failure with retry, and empty-active states are distinct, so a failed moderator
request is never shown as an empty list. A blank or unknown target is rejected
locally before mutation. On submit the form sends exactly `{ target_moderator_id
}` through `useAssignCase({ caseId, request })`, prevents duplicate submissions,
disables its controls while pending and preserves the selected target on
failure. A separate unassignment form calls `useUnassignCase({ caseId })` and is
independent of the moderators query, so it remains usable when the moderator
list is loading or has failed.

Role-based authorization is not implemented in React: the UI does not inspect
the signed-in role to hide, disable or pre-block assignment or unassignment
controls. Regular-moderator restrictions and senior/administrator privileges are
enforced only by the backend; a rejected request shows a safe permission message
without claiming success.

`CaseStatusForm` shows the current status badge and offers all five values from
`CASE_STATUSES` in a labeled select, sending exactly `{ status }` through
`useUpdateCaseStatus({ caseId, request })`. It does not implement the backend
transition matrix or the associated-report prerequisite in the frontend:
selecting an invalid transition or resolving/closing without an associated report
submits normally and a backend `409` is shown as a safe conflict message. When
`closed` is selected for a case that is not already closed, an accessible
in-page confirmation region appears before any request is sent, explaining that
the case will be closed and offering explicit "Confirm close" and "Cancel"
buttons. Cancel discards the pending close, resets the selection to the current
status and makes no API call; "Confirm close" submits the ordinary status
mutation. A server rejection keeps the safe alert, confirmation state and usable
form, and no browser-native `window.confirm` dialog is used. Assignment,
unassignment and priority changes have no confirmation dialogs.

`CasePriorityForm` shows the current priority badge and offers all four values
from `CASE_PRIORITIES` in a labeled select, sending exactly `{ priority }`
through `useUpdateCasePriority({ caseId, request })`. It is independent of case
status and never disabled based on status.

All four mutation hooks (`useAssignCase`, `useUnassignCase`,
`useUpdateCaseStatus`, `useUpdateCasePriority`) use `useMutation` with variables
carrying `caseId` (and `request` where applicable) so each in-flight mutation
remains bound to its original case ID. They perform no optimistic updates or
manual cache writes. Only after the server confirms success, each hook
invalidates exactly `queryKeys.cases.detail(caseId)`,
`queryKeys.cases.events(caseId)` and `queryKeys.cases.list()` with `exact: true`,
awaiting all three invalidations so the summary and activity refresh without
invalidating unrelated cases or accepting manually inserted events. Failures
invalidate nothing and leave the server-confirmed state unchanged.

Every form disables duplicate submission while pending, exposes `aria-busy`,
shows success in a `role="status"` region only after server confirmation, and
shows fixed safe errors in a `role="alert"` region. The existing feature-owned
mapper `frontend/src/features/cases/utils/caseWriteErrors.ts` was reused and
extended with an optional operation-specific 404 message; it preserves the
global 401 session-expiry lifecycle and maps 403 permission denial, 404 missing
case or selected moderator, 409 conflict with current state, 422 validation,
network failure and unexpected failure to safe fixed text without exposing raw
FastAPI details, response bodies or exceptions. Field-level local validation
marks only the failing target select `aria-invalid` and links it with
`aria-describedby`; server, 403, 409, network and unexpected errors never mark
unrelated controls invalid. No moderation decisions, report reassignment, case
deletion or editing, note/evidence editing or deletion, case-report
removal/transfer, direct event insertion or WebSocket updates were added.

**Case Management (`/cases`).** The page uses `useCases()` and renders a
semantic, keyboard-scrollable table preserving the backend's newest-first
order. Columns show Case ID (linked to `/cases/{id}`), title, description (or a
safe empty fallback), status badge, priority badge, assigned moderator ID (or
`Unassigned`), creator moderator ID, and created/updated timestamps. Status and
priority values are always shown with text labels, not color alone. The page
provides loading, empty, safe error with Retry, and manual Refresh states
(disabled while fetching). It also renders the create-case form described
above. Case creation is the only write control on this page; assignment,
unassignment, status and priority changes are available on Case Details, and
there are no case editing or deletion controls.

**Case Details and Activity (`/cases/:caseId`).** Non-positive or non-numeric
route parameters render an "Invalid case ID" state with a back link to `/cases`
and make no request. Valid IDs load the case summary (ID, title, description,
status and priority badges, assigned moderator or `Unassigned`, creator
moderator ID and timestamps); a missing case (`404`) shows "Case not found" and
other failures show a safe error with Retry. After the case loads, the case
operations panel (assignment/unassignment, status with in-page close confirmation
and priority) and the report-association form keyed by the route case ID render.
The activity timeline mounts only after the case request succeeds, so the
case-events request cannot start early. The timeline preserves chronological API
order and labels all six
event types: `case_created` (title, status, priority), `report_added` (report
ID), `case_assigned` and `case_unassigned` (`previous_assigned_moderator_id`
and `assigned_moderator_id`, with `null` shown as `Unassigned`),
`status_changed` (previous/new status) and `priority_changed` (previous/new
priority). Malformed event detail values render safe `Unavailable`/`Unassigned`
fallbacks; unknown event types show a generic labeled event with a safe
no-details fallback, and no raw JSON details are dumped. Activity has
independent loading, error/retry and empty states, so a case remains visible if
its events fail.

Associated reports are derived only from events with `event_type ===
"report_added"` and a valid positive safe-integer `details.report_id`; malformed
IDs and unrelated event types are ignored, and valid IDs are deduplicated while
preserving chronological order. Each associated report links to
`/reports/{id}`. After a successful association, the activity query invalidates
and the newly recorded `report_added` event supplies the updated associated
reports list; the UI never inserts a fabricated association into the cache.
Events and associations are rendered only after the case succeeds and the
activity query succeeds.

**Known Part 4 limitations.** At the close of Sprint 7 Part 4, investigation
and case integration was read-only: there was no UI for creating or editing
notes, creating or uploading evidence, creating cases, associating reports,
assigning or unassigning cases, changing status or priority, or viewing
moderation history. Sprint 8 Part 2 later added note and evidence reference
creation for the selected report, Sprint 8 Part 3 added case creation and report
association, Sprint 8 Part 4 added case assignment, unassignment, status and
priority controls, and Sprint 8 Part 5 later added moderation decisions to
Report Details. Editing or deleting notes or evidence, uploads, URL fetching
or previews, case editing or deletion, report reassignment and account
enforcement remain unavailable. Case status transitions and associated-report
prerequisites are enforced only by the backend; the frontend does not implement
a transition matrix or role-based permission gating. Evidence references are
plain text only. Investigation report selection uses the existing reports list
and is not paginated or searchable; case lists and timelines are not paginated.
Unknown event types use a generic fallback without detailed fields. Dashboard
and Moderation History remained placeholders at that point; there are no
WebSockets, AI features or persisted/offline query cache.

### Moderation decision workflow (Sprint 8 Part 5)

Sprint 8 Part 5 adds the moderation decision workflow to Report Details using
the existing transactional endpoint and API service
`reportsApi.moderateReport(reportId, request)` (`POST
/api/v1/reports/{report_id}/moderation`). No backend route, service, schema,
model, migration, test, `reportsApi`, API-client, query-key, QueryClient,
authentication or dependency code changed. The workflow records a moderation
action and updates the report's workflow status; **it does not enforce a
suspension or ban on the user's account**, and the UI states that limitation
explicitly in the form, confirmation and success feedback.

**Hook and invalidation.** `useModerateReport`
(`frontend/src/features/reports/hooks/useModerateReport.ts`) wraps
`reportsApi.moderateReport` with `useMutation`. Variables are
`{ reportId, request }`, and the report ID is taken
from the mutation variables, so concurrent in-flight mutations remain bound to
their original report IDs. The hook performs no optimistic updates and no
manual cache writes. Only after the server confirms success, it awaits exactly
two invalidations:

- `queryClient.invalidateQueries({ queryKey: queryKeys.reports.all })` — a
  partial invalidation (no `exact`) of the `["reports"]` key group, which
  invalidates report lists and details.
- `queryClient.invalidateQueries({ queryKey: queryKeys.moderationHistory.user(
  data.report.reported_user_id), exact: true })` — only the returned report's
  reported-user moderation history.

Failures invalidate nothing. Unrelated users' moderation histories, user
profiles and unrelated query keys are not invalidated, and moderation history
is never seeded or manually updated in the cache.

**Decision form and semantics.** `ModerationDecisionForm` is rendered on
`/reports/:reportId` after the report summary and keyed by report ID. It offers
a labeled `Decision` select with an empty `Select a decision` placeholder and
the four supported options — Warning, Suspension, Ban and Dismissal — with no
preselection, plus a labeled required `Reason` textarea. Local validation
rejects an empty decision and a blank or whitespace-only reason before any
request, while preserving the exact entered reason (including surrounding
whitespace and line breaks) for both display and the request payload. The form
sends exactly `{ decision, reason }`; no actor ID, assignment target or other
identity field is accepted from the user.

Submitting a locally valid form does not call the API. It opens an accessible
in-page confirmation region showing the report ID, selected decision, exact
reason, and the resulting report status: Warning, Suspension and Ban map to
`resolved`; Dismissal maps to `dismissed`. The confirmation explains that the
action will be added to the reported user's moderation history and does not
directly change the user's account status. Explicit **Confirm decision** and
**Cancel** buttons are provided; no browser-native confirmation dialog is
used. Cancel closes the confirmation without an API call and preserves the
selected decision and reason so the form remains editable. No request is sent
until **Confirm decision** is activated.

While the mutation is pending, the decision select, reason textarea, confirm and
cancel controls and the review button are disabled, the form exposes
`aria-busy="true"`, duplicate submission is prevented, and pending feedback is
announced in a `role="status"` region. On failure the confirmation closes, the
safe error appears in a `role="alert"` region, the selected decision and exact
reason are preserved and the form returns to a usable editable state; no
success message or status is shown and nothing is invalidated. On success only
after server acceptance and awaited invalidations, the returned response is
authoritative: the returned action (preferably its action ID) and returned
report status drive the success message, the inputs reset, and success is
announced in a `role="status"` region with the explicit non-enforcement note.

**Backend ownership and safe errors.** The frontend does not hide, disable or
pre-block the form based on report status or assignment, does not inspect the
current moderator's role or ownership, implements no eligibility matrix and
never supplies an actor identity. The backend remains authoritative for active
moderator authorization, report existence, eligibility (pending and unassigned
report), decision/reason validation and atomic assignment, status and audit
action creation. A `409` response is shown as the authoritative workflow state
conflict and rejects the decision without partial changes.

`frontend/src/features/reports/utils/moderationWriteErrors.ts` maps failures to
fixed safe messages: `401` preserves the global session-expiry lifecycle
("Your session has expired. Please sign in again."); `403` moderator not
permitted; `404` report or related record not found; `409` report state
conflict; `422` decision or reason validation; `ApiNetworkError` unreachable
server; `ApiContractError` unexpected malformed response; and any other failure
to a generic safe message. Raw FastAPI `detail`, validation bodies, response
bodies or stack traces are never rendered. Local field errors mark only the
failing field with `aria-invalid` and `aria-describedby`; server errors are
form-level alerts and never mark unrelated controls invalid. No reinstatement
option, separate report assignment control, account suspension/ban enforcement,
account counters/flags, role-based gating, action editing/deletion or AI
moderation was added.

**Tests and synthetic harness.** New suites cover the hook
(`moderationHooks.test.tsx`, 4 tests: exact call and pending/success/error,
exact invalidation set/order and no manual cache writes, no failure
invalidation, concurrent report-ID binding), the form
(`moderationDecisionForm.test.tsx`, 19 tests: all four decisions, no
preselection, local validation, exact payload/reason, confirmation for every
decision, cancel, confirm, duplicate prevention, pending/success accessibility,
failure preservation and the full safe-error matrix with raw details hidden) and
application integration (`moderationIntegration.test.tsx`, 15 tests using real
routes, providers, authentication lifecycle and singleton QueryClient: all four
decision outcomes, refreshed report details, server-driven moderation history,
queue filter updates, cancel, synthetic `409`, intercepted `403`/`404`/`422`/
`500`, `401` session-expiry redirect and cache/token clear, and malformed
response rejection). The shared `applicationHarness.tsx` gained a synthetic
`POST /api/v1/reports/{reportId}/moderation` handler that resolves the acting
moderator from the authenticated test moderator rather than the request body,
requires an active moderator, report existence, a pending unassigned report,
one of the four decisions and a non-blank reason, and atomically assigns the
report, updates its status and appends the audit action served by the history
endpoint; validation failures occur before mutation and return raw sentinel
details that tests assert remain hidden.

### Dashboard and Moderation History read integration

Sprint 7 Part 5 connects the Operations Dashboard and Moderation History pages
to existing read-only backend endpoints; no backend code, schema, route,
dependency or write operation changed. Both features reuse the existing
`Report`, `User`, `Moderator` and `InvestigationCase` types and the established
`apiClient` (never direct `fetch`). No server data is copied into React state,
and no mutation controls were added.

**Query keys and shared cache.** `frontend/src/lib/query/queryKeys.ts`
preserves every existing report, user, investigation and case key. It adds
`queryKeys.users.list()` without changing `users.detail(userId)`, adds a
`moderators` group with `all` and `list()`, and adds a `moderationHistory`
group with `all` and `user(userId)`. The Dashboard and Moderation History user
selector uses the same `users.list()` key and `useUsers()` hook, so they share
one cache entry and one in-flight request when both are mounted. The existing
single `QueryClient` and `AuthProvider` cache-clearing lifecycle are unchanged.
Authentication regression tests seed and verify the new list and moderation
history keys are cleared on logout, a new login attempt, current-generation
unauthorized events, stored-session verification failures and post-login
verification failures while stale-session guards remain intact.

**Services and hooks.** New and extended read-only services validate response
shapes strictly:

| Service | Backend endpoint | Notes |
| --- | --- | --- |
| `usersApi.listUsers()` | `GET /api/v1/users` | Existing `getUser(userId)` is unchanged |
| `moderatorsApi.listModerators()` | `GET /api/v1/moderators` | Includes inactive moderators; no filtering |
| `moderationHistoryApi.listUserModerationActions(userId)` | `GET /api/v1/users/{user_id}/moderation-actions` | Backend order is oldest first |

Entity IDs must be positive safe integers and are rejected before any request
is sent. Non-array responses and malformed records throw `ApiContractError`.
Moderation action records require valid `id`, `user_id` and `moderator_id`,
`report_id` as a positive safe integer or `null`, a non-blank `action`, a
string `reason` and a non-blank `created_at`. Known backend actions are
`warning`, `suspension`, `ban`, `reinstatement` and `dismissal`; historical
`reinstatement` is supported. Unknown non-empty action strings are accepted at
the API boundary for forward compatibility rather than rejected, so historical
or newer records are never dropped. The hooks `useUsers()`, `useModerators()`
and `useModerationHistory(userId)` wrap these services; the moderation history
hook is disabled for invalid IDs and is scoped per user ID in the cache.

**Operations Dashboard (`/`).** The page mounts four independent queries:
`useReports()`, `useCases()`, `useUsers()` and `useModerators()`. Summary cards
show total, pending, under-review, resolved and dismissed reports; open cases,
active investigations (`investigating`) and critical-priority cases; total
users; and total moderators. Report and case counts are calculated separately,
so resolved cases are never treated as resolved reports. Additional sections
show the report status breakdown for all four statuses, the case status
breakdown for all five statuses, the case priority breakdown for all four
priorities, five recent reports and five recent cases. Recent records are
derived from copied arrays and sorted deterministically by parsed timestamp
descending with report/case ID descending as the tie-breaker, leaving cached
query arrays untouched; timestamps render through the shared safe formatter
and malformed values show `Timestamp unavailable`. Recent report and case rows
link to `/reports/{id}` and `/cases/{id}`.

Each Dashboard source has its own loading, error and retry state. A failed
query never erases successful results from another source, and affected
metrics, breakdown values and recent sections show `Unavailable` instead of a
misleading zero. Each affected area offers its own Retry control (disabled
while retrying). The Dashboard shortcuts link only to implemented pages:
pending reports to `/reports?status=pending`, under-review reports to
`/reports?status=under_review`, Case Management to `/cases` and Investigation
Workspace to `/investigations`.

**Moderation History (`/moderation`).** Selection is driven by the optional
`user_id` URL parameter (`/moderation?user_id=1001`). A valid positive
safe-integer ID loads that user's moderation history and restores the selection
on reload or direct navigation. Without a selection, the page shows an
instructional empty state and makes no history request. Missing, non-numeric
or unsafe `user_id` values are treated as invalid: all `user_id` occurrences
are removed from the URL with `replace: true`, unrelated query parameters are
preserved, an "Invalid user ID" notice is shown, and no history request is
issued. Repeated parameters such as
`/moderation?user_id=1001&user_id=1002` are also invalid and have every
occurrence removed. Selecting or clearing a user updates the URL while
preserving unrelated parameters.

The user selector lists users from `useUsers()` with its own loading, empty and
error/retry states. A valid URL selection still loads moderation history even
when the user-list request fails or is still loading. The selector preserves
the selected ID visibly with a fallback option (`loading user details...`,
`user list unavailable` or `not found in user list`) until the matching user
record is available, instead of appearing unselected. User-list failures and
history failures are independently visible and retryable; a history `404`
shows a distinct "User not found" state without retrying, while other history
failures show a safe error with Retry. An empty successful history shows a
selected-user empty state.

The moderation table displays Action ID, Action, Affected user, Moderator,
Report, Reason and Created. Although the backend returns actions oldest first,
the table copies the array and displays newest first by parsed timestamp
descending with action ID descending as the tie-breaker; backend records and
the cached array are not modified. A positive `report_id` links to
`/reports/{id}`, and a `null` report shows `Not linked`. Known actions use
human-readable labels and consistent semantic badge tones; unknown non-blank
actions render a safe humanized neutral-toned fallback rather than crashing or
hiding the record. Timestamps use the shared safe formatter.

**Known Sprint 7 Part 5 limitations.** At that milestone, Dashboard and
Moderation History were read-only: there were no moderation decisions,
assignments, user administration or other mutations. The Dashboard reads
existing list endpoints and computes
counts client-side; there is no aggregation endpoint and report/case/user list
responses are not paginated. Moderation History uses the existing per-user
endpoint; there is no global moderation history endpoint, search or pagination,
and the selector is a simple native select. Report `dismissed` status and case
statuses/priorities remain separate concepts. There are no chart libraries,
WebSockets, AI features or persisted/offline query cache.

### Local development CORS

The FastAPI app in `src/trust_safety/api/app.py` allows the exact local Vite
development origin `http://127.0.0.1:5173` so browser requests from the
frontend can reach the API:

```python
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5173"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)
```

No wildcard origin is used, credentials are disabled, and authentication
behavior is unchanged. Preflight and actual requests from unapproved origins
(including `http://localhost:5173` and `https://example.com`) do not receive
CORS allow headers. `tests/test_api_cors.py` adds 7 backend tests covering
allowed-origin preflight and actual requests, unapproved-origin rejection, no
wildcard origin and no allow-credentials header.

### Frontend and backend workflow

1. Prepare and start the backend from the repository root as described in
   [Authentication (development setup)](#authentication-development-setup):
   set `TRUST_SAFETY_JWT_SECRET`, initialize and seed the database, provision a
   moderator credential if needed, and run
   `uvicorn trust_safety.main:app --app-dir src --reload`.
2. In a second terminal run `cd frontend` and `npm run dev`, then open
   `http://127.0.0.1:5173`. Sign in at `/login` with the provisioned moderator
   username and password. The frontend calls `POST /api/v1/auth/token` with
   JSON credentials, stores the returned token in tab-scoped `sessionStorage`,
   and verifies the session with `GET /api/v1/moderators` before showing the
   protected dashboard.
3. Run frontend checks from `frontend/` with `npm run typecheck`,
   `npm run lint`, `npm test` and `npm run build`. Run backend tests with the
   Python commands in [Running the tests](#running-the-tests). Neither test
   suite requires the other side to be running.

### Current frontend limitations

- Dashboard, Report Queue and Moderation History remain read-only; they do not
  fabricate data, and there are no mutation controls on those pages. Report
  Details supports recording moderation decisions through the existing
  moderation workflow endpoint, but moderation decisions record an action and
  change report status only; they do not enforce account suspension or banning,
  change account counters/flags or provide reinstatement.
- The Investigation Workspace supports adding investigation notes and evidence
  references for the selected report, but not editing or deleting them.
- Case Management supports creating cases; Case Details supports associating an
  existing report by ID and managing case assignment/unassignment, status (with
  in-page close confirmation) and priority through backend-authoritative
  controls. There are no UI controls for case editing or deletion, separate
  report assignment or reassignment, moderation reinstatement, or note/evidence
  editing or deletion. The frontend does not perform role-based permission
  checks or implement the status transition matrix or moderation eligibility
  matrix; backend authorization, transition and workflow rules are
  authoritative (including `409` conflicts). Evidence references are plain text
  only, there are no uploads, URL fetching or previews, and timestamps that
  cannot be formatted show a safe fallback.
- The Dashboard computes counts from existing unpaginated list endpoints rather
  than an aggregation endpoint. Moderation History uses the per-user history
  endpoint with a native select and has no global history view, search or
  pagination.
- There is no pagination, WebSockets, AI features or persisted/offline query
  cache.
- There is no token refresh, persistent login, password reset, registration or
  role-based UI permission handling.
- CORS allows only `http://127.0.0.1:5173`; configurable origins for other
  environments and production deployment are not implemented.
- `sessionStorage` tokens are tab-scoped and readable by same-origin
  JavaScript (see the token storage limitation above).

Frontend tests live in `frontend/src/test/` and run with Vitest, jsdom and
Testing Library using mocked `fetch`, jsdom `sessionStorage` and
`createMemoryRouter` with the real application routes and providers; they do
not require the Python backend. Forty-two test files cover environment
configuration (3 tests), routing and shell behavior including Dashboard,
report, moderation-history, investigation and case integration (23), the API
client (24), token storage (6), the authentication provider (20),
login/protected routing flows (36), the reports service (59), users service
(16), moderators service (9), moderation-history service (21), investigation
service (67), cases service (141), query keys (7), report/user hooks (20),
moderation-history and shared user/moderator hooks (15), investigation hooks
(26), case hooks (44), the Report Queue page (12), Report Details page and
profile cards (16), Investigation Workspace page (50), Case Management page
(30, including create-case workflow and long-token wrapping regression), Case
Details page (38, including report-association workflow), case operations
component suite (45), Moderation History page (22), Dashboard page (5), case
presentation utilities (10), moderation action presentation and sorting (9),
Dashboard metrics and recent-record utilities (7), authentication cache
isolation (11), QueryClient setup (2), the three Sprint 7 Part 6 integration
suites below (26), the Sprint 8 Part 2 write-workflow integration suite (3),
the Sprint 8 Part 3 case-write integration suite (6), the Sprint 8 Part 4
case-operations integration suite (9), the Sprint 8 Part 5 moderation mutation
hook suite (4), moderation decision form suite (19), moderation workflow
integration suite (15), and the three Sprint 8 Part 6 write-workflow
integration suites (11) for 887 tests total. Sprint 8 Part 1
expanded the API client, report, investigation and case service test files with
the mutation transport and service coverage; Part 2 expanded investigation hook
coverage, the Investigation Workspace component suite (including 28
write-workflow tests) and added the real-provider integration suite below; Part
3 expanded case hook coverage, the Case Management and Case Details component
suites (including 33 write-workflow tests) and added the case-write integration
suite; Part 4 expanded case hook coverage (16 new tests across assignment,
unassignment, status and priority mutations), added the case operations
component suite (45 tests) and added the case-operations integration suite (9
tests); Part 5 expanded report hook coverage with moderation mutation tests (4)
and added the moderation decision form (19 tests) and moderation workflow
integration (15 tests) suites; Part 6 added the three write-workflow suites
below and pending-state status assertions in the existing investigation and
case component suites.

Sprint 7 Part 6 adds three application integration suites that share
`frontend/src/test/applicationHarness.tsx`: `applicationIntegration.test.tsx`
(4 cross-feature navigation and data-association workflows),
`applicationAuthIntegration.test.tsx` (9 authentication, session and
cache-isolation regressions, including stale unauthorized events and stale
login attempts against a newer authenticated session) and
`applicationErrorRecovery.test.tsx` (13 independent failure/retry checks plus
separate 401 lifecycle coverage). Each suite renders the real `appRoutes` in a
memory router with the production providers and singleton `QueryClient`,
unmounts the application and clears the query cache before and after every
test, and never runs tests concurrently against the shared client.

Sprint 8 Part 2 adds `investigationWriteIntegration.test.tsx` (3 tests), which
renders the real application routes, providers, authentication lifecycle and
singleton `QueryClient` against the same shared harness. It covers adding a
note and an evidence reference through the workspace forms with refreshed
lists, a failed write preserving the draft and existing data without
refetching, and a 401 response following the existing session-expiry redirect
and cache/token clear. The harness now supports synthetic POST handlers for
report notes and evidence with deterministic IDs and validation responses,
plus request recording for assertions; no production or external service is
used.

Sprint 8 Part 3 adds `caseWriteIntegration.test.tsx` (6 tests), which renders
the real application routes, providers, authentication lifecycle and singleton
`QueryClient` against the same shared harness. It covers creating a case from
`/cases` with navigation to `/cases/{id}`, list refresh and the created
activity event; associating a report from `/cases/:caseId` with refreshed
detail/activity queries and event-derived associated report links; failed
creation and failed association preserving form values with no query
invalidation or refetch; and 401 session-expiry redirects with token,
session-storage and cache clearing for both workflows. The harness now also
supports synthetic `POST /api/v1/cases` and
`POST /api/v1/cases/{caseId}/reports` handlers with deterministic IDs and
timestamps, validation responses, missing-record 404s and duplicate-association
409s, while recording requests and unexpected calls for assertions; no
production or external service is used.

Sprint 8 Part 4 adds `caseOperationsIntegration.test.tsx` (9 tests), which
renders the real application routes, providers, authentication lifecycle and
singleton `QueryClient` against the same shared harness. It covers assigning a
case and refreshing summary/activity, unassigning a preassigned case, updating
status and priority with refreshed summary and new activity events, a failed 403
assignment preserving original state without invalidation/refetch, a report-less
resolve rejected with 409, a stale missing moderator rejected with 404, 401
session-expiry handling for an operational mutation, and the in-page
close-confirmation flow including cancel and confirm. The harness now also
supports synthetic `PATCH /api/v1/cases/{caseId}/assignment`,
`DELETE /api/v1/cases/{caseId}/assignment`, `PATCH /api/v1/cases/{caseId}/status`
and `PATCH /api/v1/cases/{caseId}/priority` handlers modeling success, no-op
updates, role authorization (403), missing records (404), status/report/inactive
target conflicts (409) and validation failures (422) with deterministic event
IDs; no production or external service is used.

Sprint 8 Part 5 adds `moderationHooks.test.tsx` (4 tests),
`moderationDecisionForm.test.tsx` (19 tests) and
`moderationIntegration.test.tsx` (15 tests). Together they cover all four
decisions, no preselection, local validation, exact reason preservation, the
confirmation/cancel/confirm flow, duplicate prevention, pending/success/error
accessibility, failure-state preservation, every safe error mapping, exact
success-only query invalidation, report-detail and queue refreshes, server-fed
moderation history and the `401` session-expiry lifecycle through real routes,
providers, authentication and singleton `QueryClient`. The shared harness now
also supports a synthetic `POST /api/v1/reports/{reportId}/moderation` handler
modeling actor resolution from the authenticated test moderator, active-moderator
authorization, report existence, pending-and-unassigned eligibility, four
decisions, non-blank reasons, atomic assignment/status/action append and
deterministic action IDs; no production or external service is used.

Sprint 8 Part 6 adds `writeWorkflowIntegration.test.tsx` (1 long cross-feature
workflow test), `writeWorkflowRecovery.test.tsx` (8 failure-isolation and
recovery tests) and `writeWorkflowAuthIntegration.test.tsx` (2 authentication
and cache-isolation tests), all through real application routes, providers,
authentication and the production singleton `QueryClient` against the shared
synthetic harness. The integrated test uses explicit waits for loaded case and
report summaries and a 15-second timeout under full-suite load.

### Final integration and release readiness (Sprint 8 Part 6)

Sprint 8 Part 6 verifies the Sprint 8 frontend write workflows working
together through the real application. It is an integration and
release-readiness milestone: no backend route, service, schema, model,
migration or business rule changed; no frontend product feature, dependency,
lockfile, authentication mechanism, optimistic update, manual cache write or
API contract was added or changed. **Sprint 8 completes the approved frontend
write workflows within current backend capabilities.**

**Supported write workflows.** A signed-in moderator can add investigation
notes and evidence references for a selected report, create a case, associate
an existing report with a case, assign or unassign a case, change a case's
status (with in-page close confirmation) and priority, and record a moderation
decision on Report Details. Moderation records an audit action and changes
report workflow status (`resolved` or `dismissed`); it does not suspend or ban
the user account, change account status/counters/flags or reinstate an
account. Backend permissions, status-transition rules, moderation eligibility,
concurrent conflicts and validation remain authoritative.

**Cross-feature integration coverage.** `writeWorkflowIntegration.test.tsx`
renders the real application routes, authentication lifecycle, providers and
singleton `QueryClient` against the synthetic API and completes all workflows
without reloading the document:

- Investigation: adds a note and an evidence reference for report 101 through
  the Investigation Workspace forms, with only the affected lists refreshed
  after server confirmation and the report/user data left unchanged.
- Case creation and association: creates case 458 from `/cases`, navigates to
  `/cases/458`, associates report 101, refreshes case detail/activity queries
  and shows the event-derived associated report link and report-added event.
- Case operational controls: assigns case 458, updates its priority, moves it
  through Investigating, Pending review and Resolved, then closes it through
  the in-page confirmation, refreshing summary, activity and list state from
  the server and recording ordered events 912–919.
- Moderation: records a warning decision for report 101 through in-page
  confirmation, updates report details to Resolved with moderator 2001, shows
  the new action in Moderation History, and updates the pending and resolved
  Report Queue filters.
- Cross-feature independence: moderation changes leave the case, case events,
  user records, report notes/evidence and other users' moderation history
  unchanged; case associations and operations leave report 101, users and
  moderation state unchanged until the moderation workflow runs.

**Error recovery and cache invalidation.** `writeWorkflowRecovery.test.tsx`
covers rejected note and evidence writes, case-creation conflict, association
conflict, assignment rejection, status rejection, priority rejection and
moderation `409`. Every failure shows a fixed safe message in an accessible
alert without raw server detail, preserves the draft and usable fields, avoids
server-error `aria-invalid` marking, leaves cached and synthetic server data
and event history unchanged, invalidates no query and recovers on retry
without a full reload. Across the Sprint 8 write workflows, query
invalidation and UI refresh happen only after server-confirmed success; there
are no optimistic updates or manual cache mutations.

**Authentication and cache isolation.** `writeWorkflowAuthIntegration.test.tsx`
verifies that integrated writes send the bearer token from the existing auth
lifecycle, that a `401` response clears the token and cached data and redirects
to `/login`, and that a late `401` from a stale in-flight write cannot clear or
corrupt a newer authenticated session. No authentication mechanism changed and
no token is stored in React state or logged.

**Manual keyboard, browser and responsive checks (2026-12-31).** The real
local stack (FastAPI, Vite and a disposable SQLite database seeded with
synthetic data, signed in as a locally provisioned synthetic moderator) was
exercised in installed Google Chrome (headless) driven through the Chrome
DevTools Protocol. Actual keyboard input, clicks, requests and rendered DOM
were checked; requests were temporarily held or aborted at the browser network
layer only to observe pending states and duplicate-prevention behavior.

- Keyboard: every write-form field has an associated label; blank submissions
  produce field-level `role="alert"` errors with `aria-invalid="true"` and
  `aria-describedby`, while focus stays on the submit control and other fields
  remain enabled; corrected fields clear their errors. Enter/Space activate
  review, confirm, cancel, update, associate, assign, unassign and create
  controls. Confirmation panels render accurate content and warnings and remain
  keyboard operable. Pending states disable submission/confirmation controls,
  set `aria-busy="true"` and announce a polite status message; repeated
  Enter/Space or form-submit attempts while pending produced one request.
  Successes are announced through `role="status"` regions, and actual successful
  writes were completed for moderation (reports 5001 and 5015), investigation
  note/evidence (report 5009) and case creation, association, assignment,
  unassignment, priority and status/close controls (case 1, events 1–11).
- Pending-state correction: keyboard verification found that pending messages
  in seven write forms (investigation note, evidence, case creation,
  assignment/unassignment, priority, status/close and report association) were
  shown only visually and not announced through a live status region. They now
  render `role="status" aria-live="polite"` messages (`Adding note...`,
  `Adding evidence...`, `Creating case...`, `Assigning case...`,
  `Unassigning case...`, `Updating priority...`, `Updating status...`,
  `Closing case...` and `Associating report...`), with assertions added to the
  existing component suites; moderation already had a pending status region.
  Observed focus behavior: after a validation failure focus stays on the
  submit button; opening or canceling the moderation/case-close confirmation
  moves active focus to the document body, and the next Tab reaches the Back
  link or usable controls. No focus trap is implemented.
- Responsive: 20 area/viewport checks (Report Details moderation confirmation
  with a long reason, investigation note/evidence forms, case creation, case
  operational controls and case close confirmation at 1440x900, 1024x768,
  768x1024 and 390x844) found no page-level horizontal overflow, no clipped
  controls, no overlapping interactive elements, no buttons unreachable by
  hit-testing, no missing labels and no clipped text. The moderation
  confirmation reason had matching scroll and client widths and 15.69:1
  contrast at all four viewports. Captured screenshots were visually reviewed
  for all five areas at 390x844 plus selected 1024x768 and 1440x900 views.

**Final verification results (2026-12-31).**

- Frontend: `npm test` passed all **887 tests in 42 files**.
  `npm run typecheck`, `npm run lint` and `npm run build` all passed; the
  Vite production build transformed 174 modules and its `dist/` output is not
  tracked.
- Backend: `python -m unittest discover -s tests` passed **807 tests** with
  **8 skipped**, and the same command with `-W error::DeprecationWarning`
  passed **807 tests** with **8 skipped**. `TRUST_SAFETY_DATABASE_URL` and
  `TRUST_SAFETY_TEST_POSTGRESQL_URL` were unset; the 8 skipped tests are the
  opt-in live PostgreSQL classes, so live PostgreSQL is not claimed as
  verified. No backend files changed.
- Scope check: no backend, dependency, lockfile, generated artifact, local
  environment or secret file changed. The working tree is clean and local
  `main` matches `origin/main`.

**Sprint 8 Part 6 limitations and unverified areas.** Manual browser checks
used installed Google Chrome (headless via CDP) with device-metrics emulation;
no screen-reader pass, automated axe-style audit, non-Chromium browser,
physical mobile device or pixel-diff review of every viewport was performed.
Text inputs for investigation note/evidence, case creation and report
association remain editable while their write is pending, although submit
controls are disabled, forms set `aria-busy`, duplicate requests are prevented
and only one request was observed; assignment, status, priority and moderation
controls disable their inputs while pending. Confirmation panels do not trap
focus (focus falls back to the document body on open/cancel before the next
Tab). Moderation continues to change report workflow status and record an
audit action only; account suspension/ban enforcement, reinstatement and
backend-only capabilities remain outside the frontend scope. Live PostgreSQL
migration/test verification and production deployment are not covered by this
milestone.

### Release readiness (Sprint 7 Part 6)

Sprint 7 Part 6 completes final frontend integration and release-readiness
verification. It changes no backend source, API contract, database schema,
migration, dependency, authentication behavior or approved feature scope. One
responsive defect found during the audit was fixed in a separate commit: long
unbroken Case Management tokens now wrap inside their cells while the Title
column keeps a readable minimum width, covered by the long-token regression
test in `caseManagement.test.tsx`.

**Frontend architecture.** The frontend is a React 19 and strict TypeScript
single-page application built with Vite 8. `frontend/src/app/router.tsx`
exports the real `appRoutes` table; production uses `createBrowserRouter`,
while integration tests use `createMemoryRouter` with the same routes,
providers and production `QueryClient`. `/login` renders outside the shell,
and protected routes render inside `AppShell` with the sidebar navigation,
skip link and main landmark. Feature code lives under
`frontend/src/features/`, with shared API, query and presentation utilities
under `frontend/src/lib/`. Server state is fetched only through the centralized
native-`fetch` API client, cached through one TanStack Query `QueryClient`
(`retry: false`, `refetchOnWindowFocus: false`, `staleTime: 30_000`,
`gcTime: 5 * 60_000`) with deterministic query keys and independent
loading/error/retry states; server data is not copied into component state.
`AuthProvider` keeps the token out of React state and context, stores it only
in tab-scoped `sessionStorage`, verifies sessions with the backend, and clears
the query cache through the guarded authentication lifecycle described above.

**Setup and environment.** Backend setup and environment variables are
documented in [Authentication (development setup)](#authentication-development-setup);
use a disposable SQLite database for local walkthroughs. From the repository
root, install and start the frontend:

```powershell
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173` and sign in with a locally provisioned moderator.
The only frontend environment variable is optional `VITE_API_BASE_URL` in
`frontend/.env`, which defaults to `http://127.0.0.1:8000`; copy
`frontend/.env.example` only when overriding it. In the production container
build, `VITE_API_BASE_URL=/` selects same-origin `/api/...` requests behind
Nginx. Vite embeds this value at build time. Every `VITE_` variable is exposed
to browser code, so never put secrets, JWT signing keys, passwords, database
URLs or private credentials in frontend environment files. Run
`npm test`, `npm run typecheck`, `npm run lint` and `npm run build` from
`frontend/`; the command table is above.

**Completed pages and write scope after Sprint 8 Part 5.** All implemented
pages load real backend data without mocking or fabricating it. Through Sprint
7 Part 6 the frontend intentionally called read endpoints only. Sprint 8 Part 2
later added note and evidence reference creation to `/investigations`, Sprint 8
Part 3 added case creation to `/cases` and report association to
`/cases/:caseId`, Sprint 8 Part 4 added case assignment, unassignment, status
and priority controls to `/cases/:caseId`, and Sprint 8 Part 5 added the
moderation decision workflow to `/reports/:reportId`. Dashboard, Report Queue
and Moderation History remain read-only, and earlier backend write capabilities
without UI controls remain backend-only unless noted above.

| Route | Page | Implemented behavior |
| --- | --- | --- |
| `/login` | Sign in | Public login outside the shell; validates session and returns to a safe internal destination |
| `/` | Operations Dashboard | Independent reports, cases, users and moderators reads; client-derived summary counts, breakdowns, recent records and shortcuts |
| `/reports` | Report Queue | URL-driven `status` filtering over `GET /api/v1/reports` with Refresh and detail links |
| `/reports/:reportId` | Report Details | Report summary, independently loaded reporter and reported-user profiles, and moderation decision form with in-page confirmation |
| `/investigations` | Investigation Workspace | URL-driven report selection with report-gated notes and evidence in API order, plus note and evidence reference creation forms |
| `/cases` | Case Management | Newest-first case table with status/priority badges and detail links, plus a create-case form |
| `/cases/:caseId` | Case Details | Case summary, case operations panel (assignment/unassignment, status with in-page close confirmation, priority), report-association form, chronological activity timeline and event-derived associated report links |
| `/moderation` | Moderation History | URL-driven user selection over the per-user moderation-actions endpoint with newest-first action table and report links |

**Final verification results (2026-12-23).**

- Frontend: `npm test` passed all **459 tests in 32 files**.
  `npm run typecheck`, `npm run lint` and `npm run build` all passed.
- Backend regression: `python -m unittest discover -s tests` passed **807
  tests** with **8 skipped**; the same command with
  `-W error::DeprecationWarning` also passed 807 tests with 8 skipped. The 8
  skipped tests are the opt-in live PostgreSQL classes because
  `TRUST_SAFETY_TEST_POSTGRESQL_URL` was unset; live PostgreSQL is not claimed
  as verified here. No backend files changed.
- Real-browser functional walkthrough: **49/49 checks passed** in Chrome
  against the actual running FastAPI backend and Vite frontend using a
  disposable SQLite database seeded with synthetic walkthrough data. It
  verified protected-route redirect and return, token only in
  `sessionStorage` with `localStorage` empty, Dashboard derived values, report
  filtering and details, investigation notes/evidence, case table/details/
  events/associated report links, moderation user switching and linked report
  navigation, invalid/unknown ID handling, and sign-out clearing protected UI
  and storage without reloading the document.
- Session-expiration walkthrough: with a valid token retained in the browser,
  the backend was restarted with a temporary different JWT signing secret. The
  next request returned `401`; the existing authentication lifecycle cleared
  the token and cached/protected data, redirected to `/login`, and showed
  "Your session has expired. Sign in again." Re-login under the rotated secret
  succeeded (9/9 checks), and after restoring the original backend
  configuration a fresh login and Dashboard load succeeded (2/2 checks).
- Accessibility and responsive audit: **142/142 keyboard checks passed** in
  the running application, and **52/52 viewport/route measurements** (13
  routes at 1440x900, 1024x768, 768x1024 and 390x844) showed no page-level
  horizontal overflow, no main scroll overflow and no overflowing table cells.
  Table wrappers intentionally scroll horizontally, are keyboard focusable
  (`tabIndex=0`) and scrolled with `ArrowRight`. Keyboard checks covered the
  skip link, visible focus outlines, tab order, Enter/Space activation, native
  select arrow-key changes, table-region scrolling, navigation without reload
  and sign-out focus/storage behavior. No keyboard traps were found.
- Recorded keyboard observations: the skip link moves focus to `<main>` (whose
  own focus outline is intentionally removed) and the next Tab reaches the
  first main action; after SPA sidebar navigation focus remains on the
  activated navigation link; after sign-out focus is on the document body and
  the next Tab enters the sign-in form.
- Verification limits: manual browser and responsive checks used Chrome; no
  screen-reader pass, automated axe-style audit or non-Chromium browser run
  was performed. The final Case Management wrapping fix was visually inspected
  at 1440x900; other viewport combinations were verified with DOM/layout
  measurements rather than full visual review.

**Known release limitations.** The UI is partially writable: it supports
creating investigation notes and evidence references, creating cases,
associating existing reports, managing case assignment/unassignment, status and
priority, and recording moderation decisions (warning, suspension, ban or
dismissal) on Report Details within backend-enforced permissions and workflow
rules. A moderation decision records an audit action and changes report
workflow status (`resolved` or `dismissed`); it does not enforce account
suspension or banning, change user account status/counters/flags or provide
reinstatement. There are no controls for separate report assignment or
reassignment, editing or deleting notes or evidence, case editing or deletion,
moderation action editing/deletion, or other case mutations. The frontend does
not implement role-based permission gating, a status-transition matrix or a
moderation eligibility matrix; the backend remains authoritative (including
`409` conflicts). There are no file uploads or evidence
hosting (evidence references are escaped plain text), no pagination or infinite
scroll, no
real-time/WebSocket updates
(refreshes are manual or query retries), and no AI moderation features.
Dashboard metrics are derived client-side from existing list endpoints rather
than an aggregation endpoint; Moderation History uses the existing per-user
endpoint with a native select and has no global view, search or pagination.
Authentication remains tab-scoped and `sessionStorage`-based without token
refresh, persistent login, password reset, registration or role-based UI
permissions; CORS is configured only for the exact local Vite origin, and
HttpOnly cookies, CSP and production deployment hardening are out of scope.
Live PostgreSQL integration tests remain opt-in and were not run in this
environment.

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
| `investigation_note_service` | `create_investigation_note`, `get_investigation_note`, `get_notes_for_report` | Append and read investigation notes with active-actor and report validation |
| `report_evidence_service` | `create_report_evidence`, `get_report_evidence`, `get_evidence_for_report` | Append and read untrusted evidence references |
| `case_management_service` | `create_case`, `add_report_to_case`, `assign_case`, `unassign_case`, `update_case_status`, `update_case_priority`, `get_case`, `get_cases`, `get_case_events` | Create and manage investigation cases with append-only case events |

Each function takes a caller-supplied SQLAlchemy `Session`. The lower-level
services and `case_management_service` read and write through the repositories,
call `flush()` so violations surface immediately, and never `commit()`,
`rollback()` or close the session — the caller decides whether to commit or
roll back. The API routes are that caller: a successful mutation is
committed once at the request boundary. `workflow_service.process_report`
remains the deliberate exception: it owns its transaction with
`session.begin()` and commits or rolls it back, while session creation and
closing still belong to the caller. A rejected call writes nothing. The JSON
seed files are only an import source; they are never modified by services.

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

### Case management services

`case_management_service` implements the Sprint 6 Part 3 case-management
rules on the existing investigation schema. It never commits, rolls back or
closes the caller's session; every successful mutation records a matching
append-only `CaseEvent` in that same transaction, and rejected or no-op
operations record none.

- **Lifecycle:** `open → investigating`; `investigating → pending_review` or
  `resolved`; `pending_review → investigating` or `resolved`; `resolved →
  investigating` or `closed`; `closed → investigating`. Same-status requests
  are no-ops. A case needs at least one associated report before it can be
  resolved or closed; reopening a resolved or closed case moves it to
  `investigating`.
- **Reports:** creating a case does not associate a report automatically.
  Adding a report checks that the report exists and belongs to no other case,
  records a `report_added` event, and does not change case or report status.
  Reports cannot be removed or transferred.
- **Assignment:** active regular moderators may assign unassigned cases to
  themselves and unassign their own cases, but cannot assign to another
  moderator or take over/reassign another moderator's case. Senior moderators
  and administrators may assign, unassign, reassign or take over across active
  moderators. Inactive actors and inactive targets are rejected; assigning to
  the current assignee and unassigning an unassigned case are no-ops.
- **Events:** case history is read oldest-first and exposes no update or delete
  functions. Assignment changes use the existing schema-approved event types
  `case_assigned` and `case_unassigned` with
  `previous_assigned_moderator_id`/`assigned_moderator_id` details; a combined
  `assignment_changed` type is not permitted by the existing database CHECK
  constraint.
- **Scope:** no case status or priority change alters report statuses, creates
  moderation actions or bans users. FastAPI routes and client-facing schemas
  remain outside Part 3.

## Database

`src/trust_safety/db/` contains the SQLAlchemy 2.x foundation: environment
driven URL configuration (`config.py`), an engine factory, a session factory,
a shared declarative base and ten ORM models (`User`, `Moderator`,
`ModeratorCredential`, `Report`, `ModerationAction`, `InvestigationNote`,
`ReportEvidence`, `InvestigationCase`, `CaseReport`, `CaseEvent`) with
foreign keys and CHECK constraints. Timestamps are timezone-aware UTC through the
`UTCDateTime` column type; naive datetimes are rejected. SQLite is the fast
local development and test database; PostgreSQL is the supported runtime
database. The models avoid SQLite-only SQL.

### Database URL configuration

The application selects its database from the `TRUST_SAFETY_DATABASE_URL`
environment variable:

| Situation | Result |
| --- | --- |
| Variable not set | Default SQLite file `trust_safety.db` in the repository root (git-ignored), unchanged from earlier setup |
| `sqlite:///...` | That SQLite database file is used |
| `postgresql+psycopg://...` | PostgreSQL is used through the psycopg 3 (`psycopg[binary]`) driver |
| Empty or whitespace-only value | `DatabaseConfigurationError` with a clear message; the app does not fall back silently |
| Any other value, including plain `postgresql://` | `DatabaseConfigurationError`; the explicit `postgresql+psycopg://` scheme is required so psycopg2 is never pulled in silently |

The variable is read from the process environment on every lookup; no `.env`
file is loaded automatically. The URL is never printed or logged because
PostgreSQL URLs can contain credentials.

```powershell
# SQLite (also what you get when the variable is unset)
$env:TRUST_SAFETY_DATABASE_URL = "sqlite:///C:/data/trust_safety.db"

# PostgreSQL through psycopg 3 (placeholders only; never commit real credentials)
$env:TRUST_SAFETY_DATABASE_URL = "postgresql+psycopg://USERNAME:PASSWORD@localhost:5432/trust_safety"
```

PostgreSQL URLs are accepted and select the `postgresql` dialect with the
`psycopg` driver without connecting at engine creation time, so no running
PostgreSQL server is needed to configure or start the app or to call
`/health`. Database queries against PostgreSQL require a reachable server and
a migrated schema; see [Schema migrations (Alembic)](#schema-migrations-alembic)
and [docs/postgresql_setup.md](docs/postgresql_setup.md).

### Engine lifecycle

When `create_app()` is called without an injected session factory, the
application creates an engine from the configured URL and disposes of that
engine during FastAPI shutdown (lifespan). When tests inject their own
session factory, that engine stays owned by the caller and the application
never disposes of it. Application startup never creates tables or imports
seed data.

### Schema migrations (Alembic)

Schema changes are versioned in `migrations/` and applied with Alembic.
`alembic.ini` stores no database URL: `migrations/env.py` reads the same
`TRUST_SAFETY_DATABASE_URL` configuration (defaulting to the local SQLite
file) through `get_database_url()`, so the API and migrations target the same
database and no credentials are committed.

The initial revision `0001_initial_schema` creates the five original tables
with the same columns, unique constraints, foreign keys and CHECK constraints
as the ORM models. Revision `0002_investigation_case_schema` adds the five
investigation and case-management tables without modifying
`0001_initial_schema` or the original tables. From the repository root with
the virtual environment active:

```powershell
# Apply all pending migrations
python -m alembic upgrade head

# Show the revision currently applied to the configured database
python -m alembic current

# Roll back the most recent migration
python -m alembic downgrade -1

# Create a new revision after changing models (review the generated file)
python -m alembic revision --autogenerate -m "describe the change"
```

The application never runs migrations automatically at startup; applying
migrations is an explicit development or deployment step. Once the virtual
environment is active, `alembic upgrade head` is equivalent to
`python -m alembic upgrade head`. Running migrations against PostgreSQL
requires a reachable PostgreSQL server and `TRUST_SAFETY_DATABASE_URL` set to
a `postgresql+psycopg://...` URL.

The automated tests continue to build temporary SQLite databases with
`create_tables()` so the existing test workflow stays fast. A separate
migration test module applies the real Alembic revisions to temporary SQLite
databases and checks that the migrated schema matches the models. Live
PostgreSQL integration tests are opt-in and require a dedicated disposable
database via `TRUST_SAFETY_TEST_POSTGRESQL_URL`; see
[docs/postgresql_setup.md](docs/postgresql_setup.md).

For a quick local SQLite setup you can still create the ten tables directly
with `create_tables()` (this does not record an Alembic revision):

```powershell
$env:PYTHONPATH = "src"
python -c "from trust_safety.db.config import get_database_url; from trust_safety.db.database import make_engine, create_tables; create_tables(make_engine(get_database_url()))"
```

For a versioned schema that Alembic tracks, run `python -m alembic upgrade head`
instead.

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
python -m unittest discover -s tests -p "test_db_config.py" -v
python -m unittest discover -s tests -p "test_migrations.py" -v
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
| `credential_repository` | `create_credential`, `get_credential_by_moderator_id` |
| `investigation_case_repository` | `create_case`, `get_case_by_id`, `get_cases`, `update_case` |
| `case_report_repository` | `create_case_report`, `get_case_report_by_report_id`, `get_reports_for_case` |
| `case_event_repository` | `create_case_event`, `get_events_for_case` |

Username lookups are case-sensitive. `list_moderators` includes inactive
moderators; choosing who may act is a service rule. The action repository and
case event repository have no update or delete functions.

### Importing the seed data

`trust_safety.seed_importer.import_seed_data(session, data_dir=...)` imports
the 13 users, 5 moderators and 16 reports, preserving their seed IDs and
converting ISO `Z` timestamps into aware UTC datetimes. It is a one-time
import: if any of the four checked tables already contains rows it raises
`SeedImportError` instead of merging or overwriting. Moderation actions have no
seed file and are not imported, and the seed JSON never contains passwords or
password hashes.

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
inspection. In the full-stack Compose deployment, the same importer is invoked
only through the explicit `docker compose --profile seed run --rm seed-import`
command described in
[Full-stack Docker Compose deployment](#full-stack-docker-compose-deployment).

Run a single test module:

```powershell
python -m unittest discover -s tests -p "test_action_history_service.py" -v
```

## Moderator credential provisioning (development setup)

Moderator passwords are stored only as salted Argon2id hashes in the
`moderator_credentials` table — one credential per moderator, linked by foreign
key. The seed JSON files contain no passwords or hashes; credentials are
provisioned explicitly with a development-only CLI command, after the
moderator exists in the database:

```powershell
$env:PYTHONPATH = "src"
python -m trust_safety.provisioning 2001
```

The command validates the moderator first (it must exist, be active and not
already have a credential), then prompts for `Password:` and
`Confirm password:` without echoing what you type. It rejects blank passwords
and mismatched confirmation, stores only the Argon2 hash, and commits only
after a successful insert. An unknown, inactive or already-provisioned
moderator exits with an error and creates nothing.

This is a development setup procedure for an existing moderator — not an
account-registration feature, and no password is ever written to seed data,
logs or the repository. The credential is used by the login endpoint described
in the next section.

Run the credential tests:

```powershell
python -m unittest discover -s tests -p "test_credential_repository.py" -v
python -m unittest discover -s tests -p "test_password.py" -v
python -m unittest discover -s tests -p "test_provisioning.py" -v
```

## Authentication (development setup)

Moderator login exchanges a username and password for a signed JWT bearer
token. Hashing/verification lives in `trust_safety.auth.password`, token
creation/validation in `trust_safety.auth.token`, and the login rules in
`trust_safety.services.auth_service`; the route itself only translates HTTP.

This is a development-grade authentication implementation: passwords are
stored only as Argon2id hashes, tokens are signed HS256 JWTs that expire after
30 minutes, and the moderator row is re-checked on every request. Rate
limiting, refresh tokens, token revocation, role-based permissions and timing
side-channel mitigation are outside this milestone.

### 1. Install the dependencies

```powershell
python -m pip install -r requirements.txt
```

`requirements.txt` includes `pwdlib[argon2]` (Argon2id hashing and
verification) and `PyJWT` (access tokens). See [Installation](#installation)
for creating and activating the virtual environment first.

### 2. Configure the environment variable

**Required environment variable** (shown in `.env.example`):

| Variable | Purpose |
|---|---|
| `TRUST_SAFETY_JWT_SECRET` | HMAC signing secret for access tokens; at least 32 characters |

The secret is read from the environment on every token operation. If it is
missing, blank or shorter than 32 characters, login, token validation and
protected endpoints fail with a generic `500 Internal Server Error` and never
fall back to a default key. `.env` and other `.env.*` files are git-ignored,
so only the variable name in `.env.example` is committed — never a real
secret; the `CHANGE_ME` placeholder is rejected as insecure.

### 3. Generate a development JWT secret

The API does not load `.env` files automatically; set the variable in the
shell or your process manager. For local development, generate a secret and
set it in the current PowerShell session:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(48))"
$env:TRUST_SAFETY_JWT_SECRET = "<paste the generated value here>"
```

### 4. Provision a moderator credential

Initialize and seed the local database first (see [Database](#database) and
[Importing the seed data](#importing-the-seed-data)), then set a development
password for an existing active moderator:

```powershell
$env:PYTHONPATH = "src"
python -m trust_safety.provisioning 2001
```

Only the Argon2 hash is stored; the seed JSON files never contain passwords.
See
[Moderator credential provisioning (development setup)](#moderator-credential-provisioning-development-setup)
for the validation rules and tests.

### 5. Start the API

```powershell
uvicorn trust_safety.main:app --app-dir src --reload
```

- Interactive Swagger documentation: `http://127.0.0.1:8000/docs`
- Health check: `http://127.0.0.1:8000/health` → `{"status": "ok"}`

### 6. Log in

```text
POST /api/v1/auth/token
{
  "username": "mod_sarah",
  "password": "<the password you provisioned for this moderator>"
}
```

Illustrative response (not a real token):

```json
{
  "access_token": "<signed-jwt-access-token>",
  "token_type": "bearer"
}
```

PowerShell example:

```powershell
$body = @{ username = "mod_sarah"; password = "<your-provisioned-password>" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8000/api/v1/auth/token" -ContentType "application/json" -Body $body
```

- **Token contents:** only `sub` (the moderator ID as a string) and `exp`
  (issued time plus 30 minutes). No email, username or password is placed in
  the token, and the response never contains a password hash.
- **Algorithm:** tokens are signed with HS256. Validation accepts only HS256
  and ignores the algorithm named in the incoming token.
- **Failures:** wrong password, unknown username, a moderator without a
  credential, blank input and an inactive account all return `401` with the
  same `{"detail": "Invalid username or password."}` body and a
  `WWW-Authenticate: Bearer` header, so the response does not reveal which
  check failed. Missing or extra request fields return `422`.

### 7. Use the access token in Swagger UI

Swagger UI documents the API's real contract: the OpenAPI security scheme is
`HTTPBearer` (`type: http`, `scheme: bearer`), not an OAuth2 login flow. You
obtain a token from the JSON login endpoint and paste it into Swagger's
Authorize dialog:

1. Start the API with `TRUST_SAFETY_JWT_SECRET` set and open
   `http://127.0.0.1:8000/docs`.
2. Expand `POST /api/v1/auth/token`, click **Try it out**, replace the example
   JSON body with your username and the password you provisioned, and click
   **Execute**. Copy the `access_token` value from the response body (the
   PowerShell example above returns the same value).
3. Click **Authorize** (the padlock button near the top of the page). The
   dialog lists the `HTTPBearer (http, Bearer)` scheme.
4. Paste the token value into the **Value** field — just the token, without
   the word `Bearer`; Swagger UI adds the `Authorization: Bearer <token>`
   header itself. Click **Apply credentials**, confirm the scheme shows
   **Authorized**, and click **Close**.
5. Expand a protected operation such as `GET /api/v1/reports`, click
   **Try it out**, then **Execute**. A `200` response with JSON confirms the
   workflow. Operations that require the token show a padlock icon.
6. Access tokens expire 30 minutes after login. After expiry, log in again and
   repeat steps 2–4 to replace the token in Swagger UI. A missing, invalid or
   expired token returns `401`; a token for an inactive moderator returns
   `403`.

### 8. Which endpoints require authentication

Public (no token needed):

- `GET /health` — liveness check
- `POST /api/v1/auth/token` — login (issues tokens)

Require `Authorization: Bearer <access_token>` for an active moderator:

- `GET /api/v1/users`, `GET /api/v1/users/{user_id}`,
  `GET /api/v1/users/{user_id}/reports`,
  `GET /api/v1/users/{user_id}/moderation-actions`
- `GET /api/v1/moderators`, `GET /api/v1/moderators/{moderator_id}`
- `GET /api/v1/reports`, `GET /api/v1/reports/{report_id}`
- `POST /api/v1/reports/{report_id}/moderation` — derives the acting moderator
  from the token and rejects `moderator_id` in the request body with `422`
- `POST`/`GET /api/v1/reports/{report_id}/notes`, `GET /api/v1/notes/{note_id}`,
  `POST`/`GET /api/v1/reports/{report_id}/evidence`,
  `GET /api/v1/evidence/{evidence_id}` — investigation notes and evidence
  references
- `POST`/`GET /api/v1/cases`, `GET /api/v1/cases/{case_id}`,
  `POST /api/v1/cases/{case_id}/reports`,
  `PATCH`/`DELETE /api/v1/cases/{case_id}/assignment`,
  `PATCH /api/v1/cases/{case_id}/status`,
  `PATCH /api/v1/cases/{case_id}/priority`,
  `GET /api/v1/cases/{case_id}/events` — investigation cases, associations,
  assignment, status, priority and event history

Request example:

```text
GET /api/v1/reports
Authorization: Bearer YOUR_ACCESS_TOKEN
```

Missing, malformed, invalid or expired tokens, and tokens whose moderator no
longer exists, return `401` with a `WWW-Authenticate: Bearer` header. Tokens
belonging to inactive moderators return `403`. Error responses never include
raw JWT decoding errors or internal exception details. The OpenAPI contract in
`/docs` marks every protected operation with the `HTTPBearer` security
requirement and the `401`/`403` responses.

### 9. Why `/health` remains public

`/health` is a liveness probe for local checks, load balancers, process
managers and uptime monitoring. Those callers usually have no moderator
credentials, and monitoring must keep working even when token configuration is
broken. The endpoint returns only the static value `{"status": "ok"}`, never
touches the database, exposes no data and has no authentication dependency, so
it also stays available while the signing secret is missing or invalid. The
login endpoint must likewise stay public because it is how a caller obtains a
token. Every data-bearing or state-changing endpoint requires authentication.

Run the authentication and CORS tests:

```powershell
python -m unittest discover -s tests -p "test_password.py" -v
python -m unittest discover -s tests -p "test_token.py" -v
python -m unittest discover -s tests -p "test_auth_service.py" -v
python -m unittest discover -s tests -p "test_api_auth.py" -v
python -m unittest discover -s tests -p "test_api_security.py" -v
python -m unittest discover -s tests -p "test_api_cors.py" -v
```

## Full-stack Docker Compose deployment

`compose.yaml` connects the existing components into one reproducible local full-stack deployment without adding product endpoints or changing application behavior:

```text
Browser
  -> http://127.0.0.1:8080 (frontend Nginx container)
       -> static React SPA
       -> /api/ proxy to backend:8000 (FastAPI/Uvicorn container)
                              -> postgres:5432 (PostgreSQL 18.7 container)

migrate (one-shot alembic upgrade head) -> postgres
seed-import (opt-in profile "seed") -> postgres
  with ./data/seed mounted read-only at /app/data/seed
```

- **Network:** one application bridge network, `trust-safety-app-network`; all five services attach to it.
- **Volume:** one named volume, `trust-safety-postgres-data`, mounted into PostgreSQL only.
- **Host exposure:** only the frontend publishes a host port, `127.0.0.1:8080:8080`. PostgreSQL and the backend remain reachable only inside the app network.
- **Secrets:** PostgreSQL credentials and the JWT signing secret are injected at runtime from the local `.env`; no secret is placed in a Dockerfile, build argument, frontend `VITE_` variable, image layer or committed file.

**Deployment guide:** [Fresh-checkout prerequisites](#fresh-checkout-prerequisites) · [Complete operational procedure](#complete-operational-procedure) · [Explicit seed import procedure](#explicit-seed-import-procedure) · [Operational failure handling](#operational-failure-handling) · [Stop, restart and safe reset](#stop-restart-and-safe-reset) · [Deployment limitations](#deployment-limitations) · [Verification results](#verification-results)

### Fresh-checkout prerequisites

- **Windows with Docker Desktop:** Docker Desktop installed and running with Linux containers enabled. All stack services run as Linux containers.
- **Docker Compose v2:** use `docker compose`, not legacy `docker-compose`. From PowerShell:
  ```powershell
  docker compose version
  docker info --format "{{.OSType}}"
  ```
  Expected: a Compose v2 or later version (this repository was verified with Docker Compose v5.8.1) and `linux`. Start Docker Desktop before continuing if it is not running. The first build needs Docker to pull or use the pinned base images declared by `compose.yaml` and the Dockerfiles.
- **Repository checkout:** open PowerShell at the repository root and confirm the key files exist:
  ```powershell
  Set-Location C:\path\to\trust-safety-operations-platform
  Test-Path compose.yaml, .env.example
  ```
  Expected: `True` for both paths.
- **Required environment file:** copy `.env.example` to `.env` and replace all required placeholders as described in step 1 of the [Complete operational procedure](#complete-operational-procedure). Do not start the stack with missing or placeholder values.
- **Configuration validation:** use only `docker compose config --quiet` for validation. It exits silently with code 0 when the required variables are present; plain `docker compose config` prints resolved secrets.

**Local development versus Docker Compose:** the Docker Compose path is self-contained; a developer does not need Python or Node.js installed on the host to build or run the containers. The local Python setup in [Installation](#installation) and the local Node.js setup in [Frontend development](#frontend-development) are separate development and test workflows. The backend running on the host reads process environment variables directly, does not load `.env` automatically, and defaults to SQLite when `TRUST_SAFETY_DATABASE_URL` is unset. Compose instead supplies its own runtime environment from `.env`; the containerized backend uses the PostgreSQL URL constructed from `POSTGRES_*`.

### Compose services and startup order

| Service | Image / build | Command | Depends on | Restart | Host port | Started by default |
| --- | --- | --- | --- | --- | --- | --- |
| `postgres` | `postgres:18.7-bookworm@sha256:d010eedf02d9fddccef1645e12d6ea4154b2b412606e130bc2149740613fcbc0` | official PostgreSQL entrypoint | none | `unless-stopped` | none | yes |
| `migrate` | `trust-safety-backend:part4` | `alembic upgrade head` | `postgres` healthy | `"no"` | none | yes (one-shot) |
| `backend` | builds `.` with `docker/backend.Dockerfile` as `trust-safety-backend:part4` | existing image CMD (Uvicorn on port 8000) | `postgres` healthy, `migrate` completed successfully | `unless-stopped` | none | yes |
| `frontend` | builds `./frontend` with `Dockerfile` as `trust-safety-frontend:part4` | existing Nginx entrypoint/CMD on port 8080 | `backend` healthy | `unless-stopped` | `127.0.0.1:8080->8080` | yes |
| `seed-import` | `trust-safety-backend:part4` | `python -m trust_safety.seed_cli` | `postgres` healthy, `migrate` completed successfully | `"no"` | none | **no** (profile `seed` only) |

The resulting startup order is:

1. `postgres` starts and becomes healthy.
2. `migrate` runs `alembic upgrade head` and exits with code 0.
3. `backend` starts only after migrations complete successfully and becomes healthy through the existing backend image healthcheck.
4. `frontend` starts only after the backend is healthy.

`seed-import` is never part of the default startup path; its profile must be selected explicitly. The existing backend and frontend Dockerfiles, healthcheck, Nginx configuration and `/api/` proxy behavior are reused unchanged.

The verified clean-checkout build command is `docker compose up --build -d`. On a fresh checkout without local application images, Compose may first log `Image trust-safety-backend:part4 Pulling` and a non-fatal `pull access denied` message before `Building`; both application images are then built and tagged locally before any service starts. The command exits `0` when the stack is ready. Wait for it to finish; do not interrupt it or change `compose.yaml` to suppress that message. BuildKit cache reuse is acceptable for a clean checkout; a cache-free rebuild is not required.

### PostgreSQL container, volume and persistence

- Pinned official image: `postgres:18.7-bookworm@sha256:d010eedf02d9fddccef1645e12d6ea4154b2b412606e130bc2149740613fcbc0`. No floating tag is used.
- Verified container version: `PostgreSQL 18.7 (Debian 18.7-1.pgdg12+5)`.
- The named volume `trust-safety-postgres-data` is mounted at `/var/lib/postgresql`, not `/var/lib/postgresql/data`. PostgreSQL 18 uses `/var/lib/postgresql/18/docker` as `PGDATA`, so the parent directory is the correct persistence mount.
- Health check: `pg_isready -U "$${POSTGRES_USER}" -d "$${POSTGRES_DB}"` with a 5-second interval, 5-second timeout, 10 retries and 10-second start period.
- No host port is published for PostgreSQL.

The database survives container and network removal. `docker compose down` without `-v` removes the application containers and network but keeps the named PostgreSQL volume. A later `docker compose up -d` reattaches that volume, re-runs the idempotent migration to head, and serves the existing data and provisioned credentials; the empty-database guard continues to reject another seed import.

**Data-loss warning:** `docker compose down -v` permanently deletes the `trust-safety-postgres-data` volume and all database data, including imported records and provisioned credentials. Use it only for a deliberate local reset, never during a persistence check.

### Complete operational procedure

Follow these steps from PowerShell at the repository root, in order. Do not print secret values, paste `.env` contents, or share output from plain `docker compose config`.

1. **Prepare `.env`.** Copy the tracked template and keep the result local:
   ```powershell
   Copy-Item .env.example .env
   ```
   Replace every `CHANGE_ME` placeholder. Required variables:

   | Variable | Purpose |
   | --- | --- |
   | `POSTGRES_DB` | PostgreSQL database name created and used by the Compose stack; embedded in the runtime database URL. Use a local-only value such as `trust_safety`. |
   | `POSTGRES_USER` | PostgreSQL role created and used by the stack; used by the healthcheck and runtime database URL. Use a local-only value such as `trust_safety`. |
   | `POSTGRES_PASSWORD` | PostgreSQL role password; embedded in the runtime database URL. Generate a 32-byte hexadecimal value (64 characters) to avoid URL-encoding ambiguity. |
   | `TRUST_SAFETY_JWT_SECRET` | Backend HMAC signing secret for moderator access tokens; at least 32 characters and distinct from the database password. Injected into the backend only and never sent to the frontend. |

   Generate the two secrets with PowerShell without printing them (no local Python required):
   ```powershell
   function New-SecretHex([int]$ByteCount) {
     $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
     try {
       $bytes = New-Object byte[] $ByteCount
       $rng.GetBytes($bytes)
       ([BitConverter]::ToString($bytes)).Replace("-", "").ToLowerInvariant()
     } finally {
       $rng.Dispose()
     }
   }

   New-SecretHex 32 | Set-Clipboard   # paste into POSTGRES_PASSWORD
   New-SecretHex 48 | Set-Clipboard   # paste into TRUST_SAFETY_JWT_SECRET
   ```
   Run the two generator commands separately and paste each clipboard value into the matching `.env` entry; the first produces 64 hexadecimal characters and the second 96, so the values are distinct. Piping to `Set-Clipboard` avoids printing values in the terminal. If Python is already installed, the optional Python one-liners in the `.env.example` comments also generate suitable values.

   `.env` is ignored by Git and must never be committed, pasted or shared. The `.env.example` file contains only placeholders. Compose uses required interpolation (`${VAR:?message}`) for all four variables and constructs the same runtime URL for `migrate`, `backend` and `seed-import`:
   ```text
   postgresql+psycopg://<POSTGRES_USER>:<POSTGRES_PASSWORD>@postgres:5432/<POSTGRES_DB>
   ```
   The URL and `TRUST_SAFETY_JWT_SECRET` are injected at runtime only; the frontend receives no runtime environment variables or build arguments, and no secret is baked into an image.

2. **Validate the `.env` through Compose without displaying secrets:**
   ```powershell
   docker compose config --quiet
   ```
   Exit code `0` with no output means the required variables are present and the file is valid. A missing or empty variable exits non-zero and names the variable to fix. Interpolation checks presence only: `CHANGE_ME` is non-empty and must still be replaced.

3. **Build and start the stack:**
   ```powershell
   docker compose up --build -d
   ```
   This is the verified clean-checkout command. Wait for exit code `0`. It builds the backend and frontend images from the current checkout, creates the network and named volume, then starts services in dependency order. A fresh checkout may print the non-fatal `pull access denied` lookup message described in [Compose services and startup order](#compose-services-and-startup-order); both images then build. BuildKit cache reuse is allowed.

4. **Inspect service status and logs:**
   ```powershell
   docker compose ps -a
   docker compose logs migrate
   docker compose logs backend
   ```
   Healthy steady state: `postgres` is running and healthy; `migrate` exited with code 0; `backend` is running and healthy; `frontend` is running and publishes `127.0.0.1:8080->8080/tcp`; `seed-import` is not started and does not appear unless explicitly run.

5. **Verify PostgreSQL health and migration completion.** In `docker compose ps -a`, `postgres` must show `(healthy)` before `migrate` exits 0. On a fresh volume, `docker compose logs migrate` shows the Alembic upgrade lines ending at `0002_investigation_case_schema`; if `migrate` is not `Exited (0)`, see [Operational failure handling](#operational-failure-handling).

6. **Verify the database revision:**
   ```powershell
   docker compose exec backend alembic current
   ```
   Expected revision line: `0002_investigation_case_schema (head)`.

7. **Verify backend health:**
   ```powershell
   docker compose ps backend
   ```
   Expected: running with `(healthy)`. Backend health does not require seed data; the database is initially empty after migrations.

8. **Open the frontend:** browse to `http://127.0.0.1:8080`. The login page should load through the Nginx frontend container.

9. **Verify the frontend API proxy:**
   ```powershell
   curl.exe -i http://127.0.0.1:8080/api/v1/reports
   ```
   Expected: HTTP `401`, `WWW-Authenticate: Bearer`, and JSON body `{"detail":"Not authenticated"}`. Receiving the React HTML shell or an Nginx 404 instead means the proxy path is not working. `/health` is a backend-only route and is not proxied by Nginx.

10. **Optionally load seed data and provision the example moderator.** Provisioning needs an existing moderator row, and normal startup creates an empty database. If this volume was not seeded before, run the [Explicit seed import procedure](#explicit-seed-import-procedure) now. Then provision a development password for moderator `2001` (`mod_sarah`):
    ```powershell
    docker compose exec backend python -m trust_safety.provisioning 2001
    ```
    Type the password twice at the hidden prompts; only the Argon2 hash is stored. Skip provisioning if credential `2001` already exists from earlier use of the persisted volume.

11. **Log in through the frontend.** Open `http://127.0.0.1:8080/login` and sign in as `mod_sarah` with the password provisioned in step 10. The operations dashboard should load authenticated data through the same-origin proxy.

12. **Make an authenticated API request without printing secrets.** This optional PowerShell check prompts for the password, keeps the token in a local variable, prints only the report count, and then clears the variables:
    ```powershell
    $credential = Get-Credential -UserName "mod_sarah" -Message "Enter the provisioned development password"
    $body = @{
      username = $credential.UserName
      password = $credential.GetNetworkCredential().Password
    } | ConvertTo-Json
    $session = Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8080/api/v1/auth/token" -ContentType "application/json" -Body $body
    $headers = @{ Authorization = "Bearer $($session.access_token)" }
    $reports = Invoke-RestMethod -Method Get -Uri "http://127.0.0.1:8080/api/v1/reports" -Headers $headers
    "Authenticated report count: $(@($reports).Count)"
    Remove-Variable credential, body, session, headers, reports -ErrorAction SilentlyContinue
    ```
    Expected report count after seed import: `16`. Do not echo `$body`, `$credential` or `$session.access_token`, do not add the token to repository files, and close the terminal when finished. Tokens expire after 30 minutes; invalid credentials or missing or expired tokens return `401` JSON from the proxy.

### Migration behavior

The `migrate` service uses the same `trust-safety-backend:part4` image as the backend, runs only `alembic upgrade head` with the same `TRUST_SAFETY_DATABASE_URL` as the backend, waits for PostgreSQL to become healthy, uses `restart: "no"`, and exits successfully only after migrations reach head. It does not seed data, start Uvicorn or call `create_all()`. The backend waits for `migrate` with `condition: service_completed_successfully` rather than running migrations at application startup.

```powershell
docker compose exec backend alembic current
# 0002_investigation_case_schema (head)
```

Re-running the stack applies the same idempotent migration command; when the revision is already at head it exits 0 without changing data. Migrations remain a separate explicit service and are never started by `backend` startup.

### Explicit seed import procedure

**Normal `docker compose up --build -d` (and `docker compose up -d`) does not import seed data.** Seed import is an optional, deliberate operator action. The only Compose path for loading synthetic seed data is the command below, run after the stack and migrations are healthy and only when the database is empty:

```powershell
docker compose --profile seed run --rm seed-import
```

Seed-import properties:

- **Profile-only service:** `seed-import` is available only through the `seed` profile. Normal startup does not create or start it.
- **Migrations first:** the database must already be migrated. The service waits for `postgres` healthy and `migrate` completed successfully; do not run it against an unmigrated database.
- **Empty database required:** `trust_safety.seed_importer.import_seed_data` checks its application tables first. If any checked table already contains rows, it raises `SeedImportError` and performs no merge, overwrite or delete.
- **Transactional:** `trust_safety.seed_cli` owns one transaction, commits once only after the complete import succeeds, and rolls back on any import or commit failure before closing the session and disposing the engine.
- **One-time successful import:** a successful first import is not repeatable against the populated database. A second attempt exits with code 1, reports that the `users` table already contains rows, does not print a traceback, and leaves existing records unchanged.
- **No automatic recovery:** a failed or duplicate import is not automatically recoverable through retry or database reset. The command does not retry itself, merge data or reset the stack. A duplicate attempt leaves existing data intact; a failed transaction rolls back its own changes. Inspect the error and database state before deciding what to do; deliberate data deletion requires the destructive [intentional full reset](#intentional-full-reset) described below and is not a backup or recovery procedure.

Expected output for the first successful import:

```text
Seed import complete: users=13, moderators=5, reports=16, moderation_actions=0.
```

`seed-import` uses the same backend image, mounts `./data/seed` read-only at `/app/data/seed` (the importer's default data directory inside the container), runs `python -m trust_safety.seed_cli`, and exits with code 0 after a complete import. The `--rm` flag removes the one-shot container after the attempt, so inspect the command's own output for failure details.

`trust_safety.seed_cli` does not duplicate importer logic: it reads the database URL through `get_database_url()`, creates the engine and session through the existing `make_engine()` and `make_session_factory()`, calls the unchanged `import_seed_data(session)`, and owns the transaction. It commits once only after the complete import succeeds, rolls back on any import or commit failure, closes the session, disposes the engine, and exits non-zero with safe error messages that never print the database URL or credentials.

The seed JSON is still excluded from the backend runtime image by the root `.dockerignore`; it exists in the Compose flow only through the read-only bind mount on `seed-import`. It never runs during FastAPI startup, image build, Alembic migrations or normal `docker compose up`.

The two commands are intentionally distinct:

- `docker compose up --build -d` starts PostgreSQL, one-shot migrations, backend and frontend. It does not import seed data.
- `docker compose --profile seed run --rm seed-import` performs one explicit transactional seed import attempt and must not be run on every startup.

### Moderator credential provisioning and login verification

After seed import, provision a moderator password through the backend container. For example, moderator `2001` is the active synthetic seed moderator `mod_sarah`:

```powershell
docker compose exec backend python -m trust_safety.provisioning 2001
```

The command prompts interactively for `Password:` and `Confirm password:` without echo, stores only the Argon2 hash, and exits without writing when validation fails. Seed JSON never contains passwords or password hashes.

With the stack healthy, open `http://127.0.0.1:8080/login`. The login flow uses the same-origin `/api/` proxy through Nginx:

- `POST http://127.0.0.1:8080/api/v1/auth/token` with JSON username/password returns `200` and a bearer token.
- `GET http://127.0.0.1:8080/api/v1/reports` with `Authorization: Bearer <token>` returns `200` and the 16 imported reports.
- The same request without a token returns `401` JSON `{"detail":"Not authenticated"}`, not React HTML or an Nginx 404.
- Invalid login credentials return `401` JSON `{"detail":"Invalid username or password."}`.

Do not print tokens or passwords, paste them into commands or reports, or store them in the repository.

### Persistence across restarts

Persistence was verified with the real Compose stack and the named volume:

1. Import seed data, provision the moderator, and verify authenticated API access through `http://127.0.0.1:8080`.
2. Record table counts and row fingerprints for `users`, `moderators` and `reports`.
3. Run `docker compose down` without `-v`; containers and network are removed while `trust-safety-postgres-data` remains.
4. Run `docker compose up -d`; PostgreSQL becomes healthy, migrations exit 0 at head, backend becomes healthy and frontend starts.
5. Re-check the same fingerprints and log in again through the Nginx proxy; all records and the provisioned credential remain.

The volume was intentionally removed only after all persistence checks and verification were complete, using `docker compose down -v`; this was a separate cleanup step, not part of the persistence test.

### Operational failure handling

The commands below inspect failures; they do not automatically restore data, repair migrations, reseed or recover credentials. Use them before making any restart or reset decision.

#### Missing or invalid required environment variables

- Compose interpolation (`${VAR:?message}`) rejects a missing or empty `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` or `TRUST_SAFETY_JWT_SECRET` before starting containers.
  ```powershell
  docker compose config --quiet
  ```
- A non-zero exit identifies the required variable; edit `.env` to supply a real non-empty value and rerun validation. Never share plain `docker compose config` or `--format json` output, because it renders resolved credentials.
- Interpolation checks presence, not suitability: `CHANGE_ME` is non-empty and must still be replaced. A JWT secret shorter than 32 characters (including `CHANGE_ME`) is not rejected by Compose interpolation; login and protected endpoints fail at runtime with generic `500` responses instead, so correct the value in `.env` before relying on authentication.
- Changing `POSTGRES_*` values in `.env` after the named volume has already been initialized may not update the existing PostgreSQL role credentials; PostgreSQL initializes those values when the data directory is first created (configuration-derived PostgreSQL image behavior, not runtime-tested here). No verified in-place credential-repair procedure is documented. Only use the destructive [intentional full reset](#intentional-full-reset) if deleting existing data is acceptable.

#### PostgreSQL never becomes healthy

```powershell
docker compose ps -a
docker compose logs postgres
```

- `postgres` must become healthy before `migrate` or `backend` starts; those services remain gated on `condition: service_healthy`.
- Inspect the status and PostgreSQL logs for the underlying failure, then correct its cause. Do not delete the named volume or run `docker compose down -v` as a troubleshooting step, because that destroys existing application data.

#### Migration failure

```powershell
docker compose ps -a
docker compose logs migrate
docker compose logs backend
```

- A failed `migrate` service exits non-zero and is not in the healthy steady state. `backend` is gated on `condition: service_completed_successfully`, so it and the frontend do not start normally; the backend log command may show no new entries when the backend was never started.
- Inspect `docker compose logs migrate` for the failing revision or database error. Do not bypass the migration service or manually edit the schema without understanding the failure. After correcting the underlying cause, rerunning the documented startup command (`docker compose up --build -d` or `docker compose up -d`) is how Compose retries the one-shot migration; this is not an automatic rollback and is not a guaranteed recovery from an incompatible or partially applied migration.

#### Backend health failure

```powershell
docker compose ps -a
docker compose logs backend
docker compose logs migrate
docker compose logs postgres
```

- If the backend stays unhealthy, `frontend` is not started because it depends on `condition: service_healthy` for the backend.
- Inspect backend logs, the migrated revision, and database status. Fix the underlying configuration or application failure; the dependency gate is not bypassed automatically. The container restart policy may restart the backend, but it does not repair a bad configuration or guarantee recovery.

#### Seed import failure or non-empty database

```powershell
docker compose --profile seed run --rm seed-import
docker compose ps -a
```

- The single-shot command prints its safe error to the terminal. Because `--rm` removes the container after the attempt, check that terminal output rather than expecting a retained `seed-import` container.
- A non-empty application database is rejected by the empty-database guard with exit code 1 and unchanged data. An import or commit failure rolls back the CLI transaction, as described in [Explicit seed import procedure](#explicit-seed-import-procedure).
- A failed or duplicate import has no automatic retry, merge, database reset or rollback-to-previous-data procedure. Do not treat `docker compose down -v` as recovery: it permanently deletes the database and is only for intentional reset. There is no backup to restore.

#### Volume retention versus intentional deletion

```powershell
docker compose down
docker volume ls --filter name=trust-safety-postgres-data
docker compose down -v
```

- `docker compose down` removes containers and the app network but retains `trust-safety-postgres-data` and all persisted application data. Use it for a normal stop or restart.
- `docker compose down -v` removes the named volume itself and permanently deletes all database data, including imported records and provisioned credentials. It is a deliberate reset command, never a routine troubleshooting step or part of a restart.

### Stop, restart and safe reset

#### Stop without deleting persistent data

```powershell
docker compose down
```

This stops and removes the application containers and network while retaining the named PostgreSQL volume `trust-safety-postgres-data`. Imported records, moderation and investigation data, and provisioned credentials remain on the volume for the next start. It does not delete data.

#### Restart the existing deployment

```powershell
docker compose up -d
```

This recreates the containers and network, reattaches the retained volume, reruns the idempotent one-shot migration check to head, and preserves existing database records. It does not rebuild application images.

- **Rebuild when:** backend or frontend source, a Dockerfile, dependency lockfiles or frontend build-time configuration changed, or the application images do not exist yet on a clean checkout. Use the documented clean-checkout command `docker compose up --build -d`.
- **No rebuild needed when:** only restarting unchanged images after `docker compose down`, a host reboot or a Docker Desktop restart. Use `docker compose up -d`.

#### Intentional full reset

```powershell
docker compose down -v
```

**Destructive warning:** `-v` removes the named PostgreSQL volume `trust-safety-postgres-data` and permanently deletes all application data on it, including seed data, moderation actions, investigation and case records, and provisioned moderator credentials. Containers and the app network are removed too. This is not a routine troubleshooting command, not a backup, and not a recovery procedure.

For an operator who intentionally wants a fresh database, the safe reset/redeploy sequence is:

```powershell
docker compose down -v
docker compose up --build -d
docker compose ps -a
docker compose exec backend alembic current
```

Wait for each command to finish successfully. `down -v` deletes the old local data, `up --build -d` initializes a new PostgreSQL volume and runs migrations to `0002_investigation_case_schema (head)`, and the stack returns to the healthy steady state with an empty application database. Seed import and moderator provisioning remain optional and must be repeated explicitly only if wanted on the fresh volume. This is intentional data deletion and reinitialization, not a backup, restore or disaster-recovery procedure; nothing from the deleted volume survives.

### Deployment limitations

This is a local Docker Compose deployment only. It does not provide:

- Public production hosting.
- TLS or HTTPS termination (the frontend is served over local HTTP at `127.0.0.1:8080`).
- Automated database backups.
- A tested backup or restore procedure.
- Disaster recovery.
- Cloud deployment.
- High availability or production operational monitoring.

It also does not provide a production secrets manager, Kubernetes orchestration or multi-host deployment; required secrets live in the ignored local `.env`. Do not interpret this local Compose guide as production readiness beyond the verified local Windows/Docker Desktop environment.

### Verification results

Verification completed locally for Sprint 9 Part 4:

- `docker compose config --quiet` exited 0 with a prepared `.env`; removing required values failed with clear required-variable interpolation errors. The rendered configuration contained five services, one network and one named volume; only `frontend` published a host port.
- PostgreSQL ran the pinned `postgres:18.7-bookworm@sha256:d010eedf...` image, version `18.7 (Debian 18.7-1.pgdg12+5)`, with `PGDATA=/var/lib/postgresql/18/docker` and volume `trust-safety-postgres-data` mounted at `/var/lib/postgresql`; `pg_isready` reported healthy and no host port was published.
- `docker compose up --build -d` built both images and started services in the required order: PostgreSQL healthy -> `migrate` exited 0 -> backend healthy -> frontend started. Initial migration logs showed `Running upgrade  -> 0001_initial_schema` and `0001_initial_schema -> 0002_investigation_case_schema`; `docker compose exec backend alembic current` reported `0002_investigation_case_schema (head)`.
- The backend image healthcheck passed, no backend host port was published, `backend` received only the database URL and JWT secret as application runtime environment, and the runtime database URL matched `migrate` and `seed-import` (compared by hash without printing values). The backend image contained no `data/seed` directory and no JWT/database URL environment variables.
- Frontend responses through `127.0.0.1:8080`: `/` and SPA routes `/login`, `/reports`, `/reports/101`, `/investigations`, `/cases`, `/cases/458`, `/moderation` returned 200 React HTML; unauthenticated `/api/v1/reports` returned 401 JSON `{"detail":"Not authenticated"}`; valid login through the proxy returned 200 with a bearer token; authenticated `/api/v1/reports` returned 200 with 16 reports; invalid login returned 401.
- First `docker compose --profile seed run --rm seed-import` exited 0 with `users=13, moderators=5, reports=16, moderation_actions=0`; the second attempt exited 1 with the empty-database guard message, no traceback and unchanged counts. Normal `docker compose up` never created or started `seed-import`.
- Provisioning moderator `2001` succeeded (`Credential created for moderator 2001.`), and login plus protected API requests through the Nginx proxy returned the expected results. No password or token was written to repository files or logs.
- Persistence: after `docker compose down` (no `-v`) and `docker compose up -d`, the named volume remained, table fingerprints matched exactly before and after, and login plus `/api/v1/reports` still returned 16 records. The final `docker compose down -v` cleanup intentionally removed containers, network and volume after the persistence test was complete.
- Backend tests: `tests/test_seed_cli.py` passed all 13 CLI tests. Full backend suite passed with `python -m unittest discover -s tests` (828 tests, 8 opt-in PostgreSQL skips) and with `-W error::DeprecationWarning` as an error. Pytest 9.2.0 was installed only in the local ignored virtual environment to run the mentor-requested `python -m pytest` commands; `828 passed, 31 skipped, 851 subtests passed` in both normal and `-W error::DeprecationWarning` modes. Pytest is not a project dependency and no `requirements.lock` change was made.
- Frontend regression: no frontend source changes; the Part 3 production image was used as-is. From `frontend/`: `npm test` passed 897 tests across 42 files and `npm run typecheck` passed.

The live opt-in PostgreSQL integration suite was not run against the Compose application database; use a separate disposable database/container if running that destructive suite. Seeding is an explicit one-time import into an empty database only, with no merge, overwrite, reset endpoint or automatic startup seeding; see [Explicit seed import procedure](#explicit-seed-import-procedure). Deployment limitations are listed under [Deployment limitations](#deployment-limitations).

**Clean-checkout audit (Sprint 9 Part 5, Stage 5.1):** starting from baseline `476f8161b27c6174c1d07cc594043494cc0e119f`, the locally built application images were removed while the pinned base image and BuildKit cache were retained, and no stack containers, network or named volume existed. Running the documented `docker compose up --build -d` exited `0`: a non-fatal `pull access denied` lookup message for `trust-safety-backend:part4` appeared before both application images were built and tagged locally (cached BuildKit layers reused; not a cache-free rebuild), then PostgreSQL started healthy, `migrate` exited 0 on a newly initialized volume, backend became healthy and frontend started. `alembic current` reported `0002_investigation_case_schema (head)`; before any explicit seed command the database had `users=0` and `reports=0`; only the frontend published a host port (`127.0.0.1:8080`); backend ran as UID/GID `10001`, frontend as `101`, and the backend image contained no `/app/data/seed`; local secret values were absent from image configuration and history. The audit stack and its fresh empty volume were removed with `docker compose down -v`. No deployment configuration defect was found and no Compose or Dockerfile changes were proposed; Stage 5.1 was reviewed and formally signed off as passed and closed. Stage 5.2 changed README documentation only; final release verification remains for Stage 5.3 and has not been run.

## Running the tests

```powershell
python -m unittest discover -s tests -v
```

API tests live in `tests/test_api_app.py` (factory, health, docs, OpenAPI
contract including the bearer security scheme), `tests/test_api_dependencies.py`
(session dependency lifecycle), the read-endpoint integration suites
`tests/test_api_users.py`, `tests/test_api_moderators.py`,
`tests/test_api_reports.py` and `tests/test_api_moderation_actions.py`,
`tests/test_api_moderation.py` (moderation workflow write endpoint: success,
other decisions, validation, business-rule failures and transaction rollback
through HTTP), `tests/test_investigation_api.py` (note and evidence creation,
identity, listing, retrieval, validation and 404s through HTTP),
`tests/test_case_api.py` (case creation, report association, assignment
permissions, all status transitions, priority, event history, OpenAPI,
authentication and event-failure rollback through HTTP), and
`tests/test_api_security.py` (missing, malformed, invalid,
expired and unusable-subject tokens; inactive and removed moderators; public
health and login; moderation identity derivation and impersonation attempts;
shared request session; a sweep over every non-public operation in the
OpenAPI contract confirming it rejects a missing token; generic `500` bodies
for unexpected read failures; `/health` staying public when the signing
secret is missing; moderator read endpoints never exposing credential data;
and no passwords, hashes or tokens in captured logs). `tests/test_api_cors.py`
adds 7 tests covering allowed-origin preflight and actual requests for the
local frontend origin and rejection of unapproved origins without a wildcard
or credentials. The tests authenticate
through the seeded active
moderators with tokens signed under a temporary test secret. The credential
storage suite lives in `tests/test_credential_repository.py`,
`tests/test_password.py` and `tests/test_provisioning.py` (plus
`ModeratorCredentialModelTests` in `tests/test_models.py`). Authentication is
covered by `tests/test_password.py` (hashing, verification), `tests/test_token.py`
(token creation, expiry, tampering, wrong secret, algorithm confusion, secret
configuration), `tests/test_auth_service.py` (login service success and generic
failures) and `tests/test_api_auth.py` (HTTP login, validation, generic 401s
and missing-secret 500). The integration suites run against a temporary SQLite
database seeded through the real importer and never touch the local
`trust_safety.db`.

The investigation and case-management suites live in
`tests/test_case_management_service.py`,
`tests/test_investigation_case_repository.py`,
`tests/test_case_report_repository.py`,
`tests/test_case_event_repository.py`,
`tests/test_investigation_note_repository.py`,
`tests/test_investigation_note_service.py`,
`tests/test_report_evidence_repository.py`,
`tests/test_report_evidence_service.py` and
`tests/test_investigation_schema.py`, with their HTTP coverage in
`tests/test_investigation_api.py` and `tests/test_case_api.py`. The Part 5
regression suites add 24 tests (18 security, 6 transaction integrity) in
`tests/test_api_security_regressions.py` and
`tests/test_api_transaction_integrity.py`, sharing helpers in
`tests/case_regression_support.py`. They cover stale identities, query/header
impersonation, mass assignment, path and type validation, evidence safety,
generic error disclosure, commit-once behavior, all six case rollback paths,
state-write failures, unique-constraint races and request-session recovery.

The Part 6 integration suites add 9 tests:

- `tests/test_investigation_case_workflows.py` (6 tests): complete case
  lifecycle across HTTP, services, repositories and the database; all status
  transitions and invalid transitions; multiple report associations and
  uniqueness conflicts; multi-case ownership and role attribution; failed
  request rollback and recovery; and SQLite foreign-key, unique and CHECK
  constraints. Shared HTTP/snapshot helpers live in
  `tests/workflow_integration_support.py`.
- `tests/test_case_moderation_integration.py` (3 tests): investigation
  followed by moderation, moderation followed by investigation, and two
  reports in one case with distinct moderation outcomes, proving case and
  moderation state stay independent.

The opt-in live PostgreSQL suites in
`tests/test_postgresql_integration.py` also cover case lifecycle events,
unique report-to-case association, foreign keys, JSON details, UTC timestamps,
atomic rollback, and three HTTP investigation/case workflows via
`LivePostgreSQLApiWorkflowTests` when `TRUST_SAFETY_TEST_POSTGRESQL_URL` is
set. With the variable unset, the module runs its 5 configuration tests and
skips the 8 live classes (`OK (skipped=8)`); the live PostgreSQL additions are
not claimed as live-verified in this environment.

The Sprint 9 Part 4 seed CLI suite lives in `tests/test_seed_cli.py` (13 tests):
successful import/commit with exact counts, non-empty database rejection with
existing data unchanged, rollback on importer failure and on commit failure,
database configuration and connection errors with safe output and no credential
leakage, session closure and engine disposal, and confirmation that importing
the CLI or starting the FastAPI app never executes seed import. Run it with:

```powershell
python -m unittest discover -s tests -p "test_seed_cli.py" -v
```

The full backend suite now runs 828 tests with 8 opt-in PostgreSQL skips in this
environment. Pytest is not listed in the repository requirements; the repository
test command remains `python -m unittest discover -s tests`.

Frontend tests run separately from `frontend/` with `npm test` (Vitest). They
mock `fetch`, use jsdom `sessionStorage` and `createMemoryRouter`, and do not
require the Python backend. See [Frontend development](#frontend-development).

## Manual security verification

These are the results of following the setup in
[Authentication (development setup)](#authentication-development-setup) on a
disposable SQLite database seeded through the importer, with a development
credential provisioned for moderator 2001 (`mod_sarah`) and the development
server started with Uvicorn. The local development database was not used.

| Test | Expected | Observed |
|---|---|---|
| Open `/health` without a token | `200` | `200`, `{"status":"ok"}` |
| Open `/api/v1/reports` without a token | `401` | `401`, `WWW-Authenticate: Bearer`, `{"detail":"Not authenticated"}` |
| Log in with valid credentials | `200` | `200`, bearer token returned |
| Log in with invalid credentials | `401` | `401`, `WWW-Authenticate: Bearer`, `{"detail":"Invalid username or password."}` |
| Open reports using a valid token | `200` | `200`, all 16 seeded reports returned |
| Process a report using a valid token | `200` | `200`, report 5001 `resolved`, assigned moderator 2001, one `ban` action |
| Process a report without a token | `401` | `401`, report 5004 left `pending` and unassigned |
| Try sending `moderator_id` in the request body | `422` | `422`, report 5004 left `pending` and unassigned |
| Use a token for an inactive moderator | `403` | `403`, `{"detail":"Moderator account is inactive."}` |

Database records were checked directly in SQLite after the run:

- `reports` row 5001: `status = resolved`, `assigned_moderator_id = 2001`.
- `moderation_actions`: one row — `user_id = 1001`, `moderator_id = 2001`,
  `report_id = 5001`, `action = ban`, with the submitted reason.
- `reports` row 5004: still `pending` with `assigned_moderator_id = NULL`.
- `moderator_credentials`: one row for moderator 2001 storing only an
  `$argon2id$` hash, never the plaintext password.
- Table counts: 13 users, 5 moderators, 16 reports, 1 action, 1 credential.

The Swagger UI workflow in
[Using the access token in Swagger UI](#7-use-the-access-token-in-swagger-ui)
was also exercised interactively: after logging in through the JSON endpoint,
pasting the token into the `HTTPBearer` Authorize dialog showed the scheme as
**Authorized**, and executing `GET /api/v1/users` from `/docs` returned `200`
with the seeded user JSON while the network log showed one `200` request
carrying the bearer header. On the same server, `/openapi.json` declared
`HTTPBearer` (`type: http`, `scheme: bearer`) with a security requirement on
all protected operations registered at that time (nine) and no security
requirement on `/health` or `/api/v1/auth/token`.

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

Sprint 6 Part 6 adds cross-layer integration coverage for the investigation and
case workflows in `tests/test_investigation_case_workflows.py` and
`tests/test_case_moderation_integration.py`. The tests drive the real FastAPI
application and seeded SQLite database over HTTP, then verify persisted state
with fresh SQLAlchemy sessions and the repositories: case state, report
associations, notes, evidence, complete event timelines, and moderation action
history. They cover every documented case status transition, role-based
ownership and assignment limits, duplicate/cross-case association conflicts,
constraint enforcement, injected event-write failure with full rollback and
retry recovery, and independence between case management and report moderation
in both orders. The only simulation is the deliberate injected failure used to
prove rollback; the opt-in live PostgreSQL variants use the same HTTP workflows
against a disposable database when `TRUST_SAFETY_TEST_POSTGRESQL_URL` is set.
See [docs/investigation_and_case_management.md](docs/investigation_and_case_management.md)
and [docs/postgresql_setup.md](docs/postgresql_setup.md).

## Screenshots

The `docs/screenshots/` directory contains screenshots captured from the
actual running frontend (`http://127.0.0.1:5173`) against the running local
FastAPI backend, using a disposable SQLite database populated with synthetic
walkthrough data. No production data, real credentials, tokens or secrets are
shown. Captures used a 1440x900 desktop viewport; full-page images vary in
height.

| File | Screen |
| --- | --- |
| [00-login.png](docs/screenshots/00-login.png) | Sign in page (`/login`) |
| [01-dashboard.png](docs/screenshots/01-dashboard.png) | Operations Dashboard (`/`) with synthetic summary metrics, breakdowns and recent records |
| [02-report-queue.png](docs/screenshots/02-report-queue.png) | Report Queue (`/reports`) with filter controls and report table |
| [03-report-details.png](docs/screenshots/03-report-details.png) | Report Details with reporter and reported-user profiles |
| [04-investigation-workspace.png](docs/screenshots/04-investigation-workspace.png) | Investigation Workspace with selected report, notes and evidence states |
| [05-case-management.png](docs/screenshots/05-case-management.png) | Case Management table at 1440x900, showing long-token wrapping inside cells and the horizontally scrollable table |
| [06-case-details.png](docs/screenshots/06-case-details.png) | Case Details with chronological activity timeline and associated report links |
| [07-moderation-history.png](docs/screenshots/07-moderation-history.png) | Moderation History with selected user and newest-first action table |

The screenshots show the read-only frontend implemented through Sprint 7
Part 6; the Sprint 8 Part 2 note and evidence forms, Part 3 case creation and
report association forms, Part 4 case operational controls, and Part 5
moderation decision workflow were added later and are not shown.

## Project Status

Sprint 9, Part 5, Stages 5.1 and 5.2 (Deployment Configuration Audit and Operational Documentation): Stage 5.1 audited the deployment configuration starting from approved Part 4 baseline `476f8161b27c6174c1d07cc594043494cc0e119f`, validated Compose interpolation and rendered settings, and reproduced a clean-checkout build with local application images removed and no stack resources present. `docker compose up --build -d` exited 0, built both application images before dependent services started (with cached BuildKit layers reused), completed migrations to `0002_investigation_case_schema (head)` on a fresh PostgreSQL volume, and left the database unseeded until an explicit command; no deployment defect was found and no configuration changes were proposed. Stage 5.1 was reviewed and formally signed off as passed and closed. Stage 5.2 updated `README.md` only: added local setup paths, fresh-checkout prerequisites, a complete PowerShell operational procedure, explicit seed-import properties and limitations, consolidated operational failure handling for all six scenarios, distinct stop/restart/destructive-reset procedures, explicit deployment limitations, clean-checkout audit evidence, and current project-status accuracy; obsolete Part 3 statements now identify the later Compose deployment. No `compose.yaml`, Dockerfile, Nginx configuration, backend or frontend source, database model or migration, authentication or authorization behavior, seed-import behavior, dependency, lockfile or environment configuration semantics changed. Stage 5.2 awaits mentor review; Stage 5.3 final release verification has not begun.

Sprint 9, Part 4 (Full-Stack Docker Compose Orchestration): starting from
approved Part 3 baseline `ad942efb36295ddcd1fd60732d8140707616a2db`, added
`compose.yaml` to orchestrate pinned PostgreSQL 18.7
(`postgres:18.7-bookworm@sha256:d010eedf02d9fddccef1645e12d6ea4154b2b412606e130bc2149740613fcbc0`)
with its named volume at `/var/lib/postgresql`, a one-shot `migrate` service
using the existing backend image and `alembic upgrade head`, the backend image
built from `docker/backend.Dockerfile`, the existing frontend production image
built from `./frontend/Dockerfile`, and an opt-in `seed-import` service under
the `seed` profile. One private bridge network `trust-safety-app-network` and
one named volume `trust-safety-postgres-data` connect the stack; only the
frontend publishes `127.0.0.1:8080:8080`, and PostgreSQL and backend publish no
host ports. Added explicit startup guards so PostgreSQL becomes healthy before
migrations run, migrations exit successfully before the backend starts, and the
backend becomes healthy before the frontend starts. Added
`src/trust_safety/seed_cli.py` (`python -m trust_safety.seed_cli`) without
duplicating importer logic: it uses `get_database_url()`, `make_engine()`,
`make_session_factory()` and the unchanged `import_seed_data()`, owns the
single commit, rolls back on import/commit failure, closes the session, disposes
the engine, prints the imported counts and returns non-zero with safe errors.
The `seed-import` service mounts `./data/seed` read-only at `/app/data/seed`;
the backend image continues to exclude seed JSON. Extended `.env.example` with
Compose PostgreSQL variables and required-interpolation guidance without
committing `.env` or embedding secrets in images/frontend configuration. Added
13 focused CLI tests in `tests/test_seed_cli.py`; the full backend suite passes
with 828 tests and 8 opt-in PostgreSQL skips under normal and
warnings-as-errors runs, and the mentor-requested pytest commands pass with 828
passed, 31 skipped and 851 subtests passed after a local-only pytest install
(no dependency or lockfile changes). Frontend regression passed with 897 Vitest
tests across 42 files and typecheck, with no frontend source changes. Compose
verification confirmed PostgreSQL 18.7 readiness, migration exit 0 to
`0002_investigation_case_schema (head)`, backend/frontend health and proxy
behavior (401 unauthenticated JSON, 200 login and 16 authenticated reports),
explicit seed import counts `users=13, moderators=5, reports=16,
moderation_actions=0`, safe rejection of a second import with unchanged data,
moderator provisioning and login, and exact database fingerprint persistence
across `docker compose down` without `-v` followed by `docker compose up -d`.
After verification, containers, network and the named volume were deliberately
removed with `docker compose down -v`; local images and the ignored `.env`
remain. No Dockerfile, Nginx configuration, backend endpoint/feature, seed
importer semantics, CORS or dependency changes were made. Part 4 was reviewed
and formally signed off at commit
`476f8161b27c6174c1d07cc594043494cc0e119f`; Part 5 followed, and no production
hosting or deployment outside the local Compose stack is included.

Sprint 9, Part 3 (Frontend Production Image and Nginx Serving): starting from
commit `3159e16ba6f1e7b580066205e0b949585cb24cb1`, added same-origin API
configuration (`VITE_API_BASE_URL=/` maps to an empty base and
`window.location.origin` in the API client while preserving the local
`http://127.0.0.1:8000` default and existing path/query validation), config and
API-client tests for same-origin mode, a multi-stage production frontend
container with pinned Node 24.14.1 and non-root Nginx 1.30.6 Alpine base images,
a `frontend/.dockerignore`, and an Nginx config serving port 8080 with SPA
fallback, immutable `/assets/` caching, missing-asset 404 and `/api/` proxy to
`backend:8000` with original URI and forwarding headers. Documented the image
architecture, local-versus-production API base distinction, build/run commands,
Vite build-time environment behavior, browser-visible `VITE_` warning,
verification results and limitations in the root README. The frontend now has
897 Vitest tests across 42 files, with passing `npm ci`, `npm run test`,
`npm run typecheck`, `npm run lint` and `npm run build`. Docker verification
passed for static routes, asset caching/404, runtime contents, non-root identity,
image config/history secret scan, and proxy behavior with the Part 2 backend on
a temporary user-defined network; temporary containers and network were removed
and the image `trust-safety-frontend:part3` was retained locally. No root
`.dockerignore`, `requirements.lock`, backend, migration, dependency, CORS or
Compose changes were made. Part 3 was reviewed and formally signed off at commit
`ad942efb36295ddcd1fd60732d8140707616a2db`; Part 4 followed.

Sprint 8, Part 5 (Moderation Decision Workflow): added `useModerateReport` over
the existing `reportsApi.moderateReport` service with `{ reportId, request }`
variables, no optimistic updates or manual cache writes, and exact
success-only invalidation of `queryKeys.reports.all` (partial, no `exact`) and
`queryKeys.moderationHistory.user(data.report.reported_user_id)` with
`exact: true` (nothing is invalidated on failure). Added
`ModerationDecisionForm` to `/reports/:reportId` after the report summary:
labeled Decision select (Warning, Suspension, Ban, Dismissal; empty placeholder,
no preselection), labeled required Reason textarea with local trim validation
that preserves the exact entered reason, and an accessible in-page confirmation
showing report ID, decision, reason, resulting status (`resolved` for
warning/suspension/ban, `dismissed` for dismissal) and an explicit statement
that the action is added to moderation history but does not directly change the
user's account status. Confirm only after explicit confirmation; Cancel
preserves inputs and makes no request. Pending disables controls, sets
`aria-busy`, prevents duplicates and announces status; failure shows a safe
`role="alert"`, closes confirmation and preserves inputs; success waits for API
acceptance and awaited invalidations, uses the returned report/action
authoritatively (including action ID) and announces status. Added
report-specific `moderationWriteErrors.ts` with fixed safe messages for
401/403/404/409/422, network, malformed response and unexpected failures while
preserving the global 401 session-expiry lifecycle and never exposing raw
details; local field errors alone set `aria-invalid`/`aria-describedby`. The
form does not gate on report status, assignment, role or ownership and sends no
actor identity; backend authorization, pending-and-unassigned eligibility,
atomic assignment/status/action creation and 409 conflicts remain
authoritative. Added 4 moderation mutation-hook tests, 19 moderation decision
form tests, 15 real-provider moderation integration tests and a synthetic
moderation endpoint in the shared harness (actor derived from the authenticated
test moderator, active check, report existence, pending-and-unassigned
eligibility, four decisions, non-blank reason, atomic mutation, deterministic
action ID and served history). The frontend now has 876 Vitest tests across 39
files, with passing `npm test`, `npm run typecheck`, `npm run lint` and
`npm run build`. No backend, `reportsApi`, API-client, authentication,
query-key, QueryClient, route, dependency or lockfile changes were made. Part 5
remains within the authorized scope: no reinstatement, separate report
assignment, actual account suspension/ban enforcement, account status or
counters/flags, role-based gating in React, optimistic updates, manual cache
writes, action editing/deletion or WebSockets. Part 4 was reviewed and formally
signed off at commit `41a43dab22cd32d8c630e63285423efa24a7ab43`; Part 5
followed. At Part 5 completion, Part 5 was implemented and locally verified and
awaited mentor review; the subsequent Part 6 work is recorded below.

Sprint 8, Part 4 (Case Operational Controls): added `useAssignCase`,
`useUnassignCase`, `useUpdateCaseStatus` and `useUpdateCasePriority` mutation
hooks over the existing Part 1 case write services, with `caseId`-bound
variables, pending/success/error state, no optimistic updates or manual cache
writes, and exact success-only invalidation of `cases.detail(caseId)`,
`cases.events(caseId)` and `cases.list()` (nothing is invalidated on failure).
Added `CaseOperationsPanel` to `/cases/:caseId` with `CaseAssignmentForm` (active
moderators only via `useModerators`, display name/username/ID labels,
inactive-current-assignee note, loading/error/retry/empty states, blank-target
validation and a separate unassignment control independent of the moderator
query), `CaseStatusForm` (all five statuses, exact `{ status }` payload, no
frontend transition matrix or report prerequisite, and an accessible in-page
close confirmation with Confirm close/Cancel for non-closed cases), and
`CasePriorityForm` (all four priorities, exact `{ priority }` payload,
independent of status). Extended the existing `caseWriteErrors.ts` mapper with an
optional operation-specific 404 message and kept fixed safe messages separate
from local field validation. No role-based checks are implemented in React;
backend 403/404/409/422 responses are handled safely. Added 16 case
mutation-hook tests, 45 case operations component tests and 9 real-provider
application integration tests, with synthetic assignment/unassignment/status/
priority handlers (success, no-op, 403, 404, 409 and 422) in the shared harness.
The frontend now has 838 Vitest tests across 36 files, with passing `npm test`,
`npm run typecheck`, `npm run lint` and `npm run build`. No backend,
`casesApi.ts`, API-client, authentication/authorization, token-storage,
query-key, QueryClient, route, dependency or lockfile changes were made. Part 4
remains within the authorized scope: no moderation decisions, report
reassignment, case deletion/editing, note/evidence edit/delete, report
removal/transfer, role gating in React, browser-native confirmation dialogs,
manual event insertion or WebSockets. Part 3 was reviewed and formally signed
off at commit `f974b48a428f8c50ee0ff4a1894598bf55b2dace`; Part 4 followed. At
Part 4 completion, Part 4 was implemented and locally verified and awaited
mentor review; the subsequent Part 5 work is recorded above.

Sprint 8, Part 3 (Case Creation and Report Association): added
`useCreateCase` and `useAddReportToCase` mutation hooks over the existing Part
1 case write services, with exact success-only invalidation
(`cases.list()` for creation; `cases.detail(caseId)`, `cases.events(caseId)`
and `cases.list()` for association), no optimistic updates or manual cache
writes, and association variables bound to the original case ID. Added a
create-case form on `/cases` (required non-whitespace title, priority selector
defaulting to `normal`, optional description omitted when blank, draft
preservation on failure, and navigation to `/cases/{id}` only after server
confirmation) and a report-association form on `/cases/:caseId` (numeric
positive-safe-integer Report ID validation, route-derived case ID, success
confirmation and refreshed event-derived associated-report list). Added a
feature-owned safe error mapper (`caseWriteErrors.ts`) preserving the global
401 lifecycle and fixed messages for 403/404/409/422/network/unexpected
failures without raw response details; local field errors remain separate from
form-level alerts. Added 7 case mutation-hook tests, 13 Case Management
create-form tests, 20 Case Details association tests and 6 real-provider
application integration tests, with synthetic POST handlers for cases and
case-report associations in the shared harness. The frontend now has 768
Vitest tests across 34 files, with passing `npm test`, `npm run typecheck`,
`npm run lint` and `npm run build`. No backend, Part 1 service, API-client,
authentication, token-storage, query-key definition, QueryClient, route,
dependency or lockfile changes were made. At that milestone, moderation,
assignment, unassignment, status/priority update, case edit/delete and
note/evidence edit/delete workflows remained unimplemented. Part 3 was reviewed
and formally signed off at commit
`f974b48a428f8c50ee0ff4a1894598bf55b2dace`; Part 4 followed.

Sprint 8, Part 2 (Investigation Write Workflows): added
`useCreateInvestigationNote` and `useCreateReportEvidence` mutation hooks over
the existing Part 1 investigation write services, with per-report variables,
pending/success/error state, no optimistic updates or manual cache writes, and
`exact` invalidation of only `investigation.notes(reportId)` or
`investigation.evidence(reportId)` on success (nothing is invalidated on
failure). Added report-bound, report-keyed note and evidence forms inside the
Investigation Workspace with accessible labels, safe client non-whitespace
validation, duplicate-submission prevention, pending/success/error
announcements, draft preservation on failure and report-switch isolation.
Errors map 401 to the existing global session-expiry lifecycle and use safe
fixed messages for 403, 404, 409, 422, network and unexpected failures without
displaying raw response bodies or structured validation details. Added 6
mutation-hook tests, 28 workspace write-workflow tests and 3 real-provider
application integration tests (with synthetic POST support added to the shared
harness). The frontend now has 722 Vitest tests across 33 files, with passing
`npm test`, `npm run typecheck`, `npm run lint` and `npm run build`. No
backend, Part 1 service, API-client, authentication, token-storage, query-key
definition, QueryClient, route, dependency or lockfile changes were made, and
case and moderation workflows remained read-only at that milestone. Editing or
deleting notes or evidence, uploads, URL fetching, previews, case writes and
moderation decisions were out of scope for Part 2. Part 2 was reviewed and
formally signed off at commit `c0a9bce6b82d9474d49498fcdc6d3aad3619a585`;
Part 3 followed.

Sprint 8, Part 1 (Mutation Infrastructure): added centralized `apiClient.patch`
and `apiClient.del` helpers that delegate to the existing request pipeline
without changing authentication, error normalization or 401/session-expiry
behavior. Added typed write services for report moderation, investigation
notes and evidence, case creation, report association, case assignment and
unassignment, and case status and priority updates. Services validate
identifiers and request values before fetching, send only backend-accepted
fields, never submit actor identity, and validate response shapes and matching
IDs; all failures propagate as the existing typed API errors. Added focused
transport and service tests covering payloads, validation, contract failures,
HTTP 403/404/409/422, network errors and authenticated 401 notifications. The
frontend now has 685 Vitest tests across 32 files, with passing typecheck, lint
and production build. No backend, query-key, QueryClient, authentication,
React component, route, style, dependency or lockfile changes were made. No
mutation hooks or UI write workflows were added; at Part 1 completion, Part 1
awaited mentor review, and the subsequent Part 2 work is recorded below.

Sprint 7, Part 6 (Final Frontend Integration and Release Readiness): added
three real-router integration suites sharing
`frontend/src/test/applicationHarness.tsx`: cross-feature application
workflows (4 tests), authentication and session regressions including stale
events/login attempts (9 tests), and independent error recovery plus separate
401 lifecycle coverage (13 tests). Fixed a responsive Case Management defect
in a separate commit so long unbroken case tokens wrap inside cells with a
readable Title minimum width, backed by a regression test. Completed
accessibility, responsive and real-browser verification: 142/142 keyboard
checks, 52/52 viewport/route measurements across 13 routes and four viewports,
49/49 functional browser checks, and a signing-secret rotation session-expiry
walkthrough followed by restoration and re-verification. Added eight actual
application screenshots with synthetic data and updated release-readiness,
setup, architecture, limitation and screenshot documentation. The frontend now
has 459 Vitest tests across 32 files, with passing typecheck, lint and
production build. The full backend regression suite passes with 807 tests and
8 opt-in PostgreSQL skips both normally and with DeprecationWarning treated as
an error; no backend, schema, migration, dependency or security changes were
made. At Part 6 completion, Part 6 awaited mentor review and final Sprint 7
sign-off; the subsequent Sprint 8 and Sprint 9 work is recorded above.

Sprint 7, Part 5 (Dashboard and Moderation History Read Integration): added
shared user and moderator list services and hooks plus centralized
`moderators` and `moderationHistory` query-key groups without changing
existing keys. Implemented the read-only Operations Dashboard with independent
report, case, user and moderator sources, the required summary metrics, all
report status, case status and case priority breakdowns, deterministic
newest-first recent reports and cases, per-section loading/error/Unavailable
and Retry states with no false zeros, safe timestamps and implemented-page
shortcuts. Implemented the read-only Moderation History page with URL-driven
user selection, invalid and repeated `user_id` normalization, visible selected
ID fallback labels, independent user-list and history states, distinct
not-found handling, newest-first moderation action tables with report links,
reinstatement support and safe unknown-action fallbacks. Extended
authentication cache and routing regression coverage for the new keys and
pages while preserving stale-session guards. The frontend now has 432 Vitest
tests across 29 files, with passing typecheck, lint and production build. The
full backend regression suite passes with 807 tests and 8 opt-in PostgreSQL
skips; no backend files changed and no new dependencies were added. No
mutation controls, pagination, WebSockets, AI features, chart libraries or
Dashboard/moderation-history aggregation endpoints were added. Part 5 was
reviewed and formally approved before Sprint 7 Part 6 began.

Sprint 7, Part 4 (Investigation Workspace and Case Management Read
Integration): added strict read-only investigation and case services, hooks and
centralized query keys with defensive timestamp formatting. Added the
URL-driven Investigation Workspace with report-gated notes and evidence, the
newest-first Case Management table, and Case Details with chronological activity
timelines covering all six event types plus event-derived associated report
links. Extended routing and authentication cache-isolation tests to cover the
new keys while preserving stale-session guards. The frontend now has 334 Vitest
tests across 22 files, with passing typecheck, lint and production build. The
full backend regression suite passes with 807 tests and 8 opt-in PostgreSQL
skips; no backend files changed and no new dependencies were added. No mutation
controls, pagination, WebSockets or AI features were added, and evidence
references remain plain text. Dashboard and Moderation History remained
placeholders at the close of Part 4. Part 4 was reviewed and formally approved
before Sprint 7 Part 5 began.

Sprint 7, Part 3 (Report Queue and Report Details Read Integration): installed
`@tanstack/react-query` `5.108.9` as an exact dependency and configured a
singleton `QueryClient` and provider stack. Added read-only query keys, report
and user services and hooks, URL-driven Report Queue filtering, Report Details
with report summary plus independent reporter/reported-user profiles, and
query-cache clearing across login, logout, session-expiry, stored-session
failure and post-login verification failure while preserving stale-session
guards. The frontend now has 191 Vitest tests across 14 files, with passing
typecheck, lint and production build. The full backend regression suite passes
with 807 tests and 8 opt-in PostgreSQL skips; no backend files changed. No
mutations, pagination, WebSockets, AI features or dashboard/case/investigation/
moderation-history integration were added. Part 3 was reviewed and formally
approved before Sprint 7 Part 4 began.

Sprint 7, Part 2 (API Client and Authentication): added the centralized native
`fetch` API client (`frontend/src/lib/api/`) with typed errors and a
session-generation unauthorized event registry; tab-scoped `sessionStorage`
token storage and an `AuthProvider` with session restoration, retry, expiry and
access-denied handling; the public `/login` page, reusable protected routing and
safe return-destination validation; sidebar sign-out; and the narrowly
authorized local CORS middleware for `http://127.0.0.1:5173` with 7 backend
CORS tests in `tests/test_api_cors.py`. The frontend now has 99 Vitest tests
across six files, with passing typecheck, lint and production build. The full
backend regression suite passes with 807 tests and
8 opt-in PostgreSQL skips. No backend authentication behavior,
other backend functionality, new frontend dependencies, TanStack Query or
feature-data integration changed. Part 2 was reviewed and formally approved
before Sprint 7 Part 3 began.

Sprint 7, Part 1 (Frontend Architecture and Project Setup): added the
`frontend/` React and TypeScript application built with Vite and React Router.
It includes the operations shell (persistent sidebar, page header, skip link,
semantic landmarks and responsive layout), placeholder pages for all seven
routes plus Not Found, centralized `VITE_API_BASE_URL` configuration, strict
TypeScript, ESLint, and 21 Vitest/Testing Library tests covering route
rendering, sidebar clicks, keyboard navigation, `aria-current="page"`, Not
Found recovery, configuration normalization and landmarks. No backend files,
API requests, authentication, TanStack Query provider or unused feature
directories were added. Frontend build, typecheck, lint and tests pass; the
backend regression suite remains at 800 tests with 8 opt-in PostgreSQL skips.
Part 1 was reviewed and formally approved before Sprint 7 Part 2 began.

Sprint 6, Part 6 (Integration Testing and Documentation): end-to-end integration
coverage and completed backend documentation for the investigation and case
management workflow. Adds `tests/test_investigation_case_workflows.py` (6
workflow, role, constraint and recovery tests), shared helpers in
`tests/workflow_integration_support.py`, `tests/test_case_moderation_integration.py`
(3 cross-feature independence tests), and 3 opt-in HTTP workflow tests in
`LivePostgreSQLApiWorkflowTests` inside `tests/test_postgresql_integration.py`.
Updates [docs/investigation_and_case_management.md](docs/investigation_and_case_management.md),
[docs/data_dictionary.md](docs/data_dictionary.md),
[docs/product_brief.md](docs/product_brief.md),
[docs/postgresql_setup.md](docs/postgresql_setup.md) and this README. No model,
migration, production-code, dependency, authentication, seed, moderation or
endpoint changes were made. The full SQLite suite passes with 800 tests and 8
opt-in PostgreSQL skips, normally and with deprecation warnings as errors.
`TRUST_SAFETY_TEST_POSTGRESQL_URL` was unset, so the Part 6 PostgreSQL migration
and API workflow tests are skip-verified only and not claimed as live-verified.
Part 6 was reviewed and formally approved; Sprint 6 is complete.

Sprint 6, Part 5 (Authorization, Transaction Integrity, and Security):
security and correctness regression hardening for the existing investigation
and case backend, with no new product functionality. Adds 24 tests covering
stale identities, impersonation attempts, the full assignment-target role
matrix, mass assignment, positive-ID validation, nested/wrong input types,
evidence safety, generic `500` disclosure across every new operation,
commit-once request boundaries, rollback of all six multi-step case
operations, state-write failures, unique-association races and session
recovery. Documents the guarantees and their limits in
[docs/investigation_and_case_management.md](docs/investigation_and_case_management.md#security-and-transaction-guarantees)
and corrects one stale transaction-ownership docstring. No model, migration,
dependency, router, service, schema or seed changes. The full SQLite suite
passes with 791 tests and 7 opt-in PostgreSQL skips, normally and with
deprecation warnings as errors.

Sprint 6, Part 4 (Investigation and Case Management API): authenticated FastAPI
endpoints for investigation notes, report evidence, case creation and reads,
case-report association, assignment and unassignment, status and priority
updates, and append-only case event history. Request schemas reject unexpected
fields; actor identity comes only from the authenticated moderator; service
exceptions map to 401/403/404/409/422/500; and successful mutations commit at
the request boundary so their events persist atomically. Covered by
`tests/test_investigation_api.py` and `tests/test_case_api.py` (80 new HTTP
tests) plus updated OpenAPI and route-protection sweeps; the full SQLite suite
passes with 767 tests and 7 opt-in PostgreSQL skips after the error-mapping
correction. No model, migration, frontend or moderation-workflow changes.

Sprint 6, Part 3 (Case Management Services): database-backed case-management
service layer in `src/trust_safety/services/case_management_service.py` with
repositories for investigation cases, case-report associations and append-only
case events. Implements case creation, report association, assignment and
unassignment permissions, explicit status transitions, priority changes,
deterministic reads and immutable `CaseEvent` recording for each successful
mutation. Uses the approved Part 1 schema without migration changes;
assignment changes use the existing `case_assigned` and `case_unassigned`
event types. Covered by SQLite repository and service tests, with opt-in live
PostgreSQL integration tests added for these operations. FastAPI routes and
client-facing schemas are not part of Part 3.

Sprint 5, Part 3 (Live PostgreSQL integration and verification): opt-in live
PostgreSQL integration tests in `tests/test_postgresql_integration.py` cover
connection/dialect/disposal, the full Alembic lifecycle, schema constraints,
seed import and transaction ownership, moderation workflow and rollback
atomicity, and UTC timestamp behavior. Verified against a disposable
PostgreSQL 18.7 (Neon) database: 29 integration tests passed, the full suite
passed normally and with deprecation warnings as errors (472 tests each),
Alembic upgrade/current/check/repeat/downgrade/re-upgrade all succeeded, the
final schema was at `0001_initial_schema` with empty application tables, and
`pip check` reported no broken requirements. See
[docs/postgresql_setup.md](docs/postgresql_setup.md).

Sprint 5, Part 2 (Alembic schema migrations): versioned schema management in
`migrations/` with the initial revision `0001_initial_schema` creating all
five tables and their constraints. `alembic.ini` contains no credentials and
the migration environment resolves the database through the same
`TRUST_SAFETY_DATABASE_URL` configuration as the API. Upgrade, downgrade,
repeat-upgrade, autogenerate drift check and CLI behavior are covered by
tests on temporary SQLite databases. The existing SQLite test workflow and
the explicit (non-automatic) startup behavior are unchanged. At the close of
Part 2, migrations had not yet been run against a live PostgreSQL server; that
live verification was subsequently completed in Part 3 (see above and
[docs/postgresql_setup.md](docs/postgresql_setup.md)).

Sprint 5, Part 1 (PostgreSQL readiness): environment-driven database URL
configuration (`TRUST_SAFETY_DATABASE_URL`, defaulting to the local SQLite
file), `psycopg[binary]` PostgreSQL driver support, and application-owned
engine disposal during shutdown. SQLite remains the default local and test
database; a PostgreSQL URL selects the `postgresql` dialect with the
`psycopg` driver without requiring a live server yet. At the close of Part 1,
verification against a live PostgreSQL server was not implemented; it was
subsequently completed in Part 3 (see above and
[docs/postgresql_setup.md](docs/postgresql_setup.md)).

Sprint 4, Part 4 (Checkpoints 1–4 complete): API hardening, authentication and
authorization. The repository contains the project structure, product
documentation, data model, synthetic seed data, a tested JSON data-access
layer used as the initial import source, the SQLAlchemy engine, session
factory and ORM models, a repository layer for all persisted entities
(including moderator credentials), a one-time importer that loads the seed
data into SQLite, database-backed services for report assignment, moderation
decisions and append-only action history, a workflow service that runs all
three in one database transaction, Argon2 password-hash storage provisioned
through a CLI setup command, password verification and signed 30-minute HS256
access tokens with a login endpoint (`POST /api/v1/auth/token`), and a FastAPI
application with a public health endpoint, read-only v1 endpoints for users,
moderators, reports and moderation history, and a moderation workflow endpoint
(`POST /api/v1/reports/{report_id}/moderation`) that exposes the transactional
workflow over HTTP. All `/api/v1` read endpoints and the moderation endpoint
require a bearer token for an active moderator; the moderation endpoint
derives the acting moderator from the token and rejects `moderator_id` in the
request body. Setup, provisioning, login, Swagger UI token usage and manual
verification results are documented above. Separate assign/decide endpoints,
concurrency control, rate limiting, refresh tokens, token revocation,
role-based permissions and timing side-channel mitigation are not implemented
(outside this milestone).

## Disclaimer

This project uses fictional synthetic data. It is an independent portfolio project and does not use any real user information, internal company data or confidential moderation procedures.
