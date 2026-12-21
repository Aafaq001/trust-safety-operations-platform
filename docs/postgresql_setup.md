# PostgreSQL Setup and Verification

## 1. Purpose

PostgreSQL is the supported runtime database for the Trust & Safety
Operations Platform, while SQLite remains the default local development and
test database. This document explains how to:

- configure a dedicated, disposable PostgreSQL database without committing
  credentials;
- run Alembic migrations against it;
- run the opt-in live PostgreSQL integration tests and the normal test suite;
- and review what was actually verified against a real PostgreSQL server.

The live integration tests are destructive: they downgrade and recreate the
schema and truncate application tables. Only ever point them at a dedicated
database that contains nothing you need to preserve.

Verified environment (historical live runs, 2026-12-21): **PostgreSQL 18.7
hosted on Neon** using a disposable database, through SQLAlchemy's
`postgresql` dialect and the `psycopg` (v3) driver. No other PostgreSQL
version or provider has been tested.

Those recorded live runs used schema revision `0001_initial_schema` and
predate Sprint 6. Sprint 6 adds migration `0002_investigation_case_schema`,
investigation/case service tests, and HTTP API workflow tests to the opt-in
PostgreSQL module. At the close of Sprint 6 Part 6,
`TRUST_SAFETY_TEST_POSTGRESQL_URL` was unset in the development environment,
so the new PostgreSQL schema and API tests were skip-verified only and are not
claimed as live-verified against PostgreSQL.

## 2. Requirements

- Python virtual environment at `.venv` with `requirements.txt` installed:
  SQLAlchemy 2.x, Alembic 1.16 or newer (below 2.0), and
  `psycopg[binary]` 3.2 or newer (below 4.0).
- A reachable PostgreSQL server and a dedicated, disposable database for the
  integration tests. The database user must be able to create, alter, and
  drop tables in the target schema (verified with `has_schema_privilege` and
  a create/drop table check).
- A connection URL using the explicit `postgresql+psycopg://` scheme. Plain
  `postgresql://` and SQLite URLs are rejected by application configuration;
  the integration tests also reject SQLite and never fall back to it.
- No local PostgreSQL server, `psql`, or Docker is required for the normal
  SQLite test suite. Live verification was performed against a hosted
  PostgreSQL 18.7 instance.

Two environment variables are used and are read from the process environment
only (no automatic `.env` loading):

| Variable | Used by | Purpose |
| --- | --- | --- |
| `TRUST_SAFETY_DATABASE_URL` | Application, Alembic | Runtime database target; unset defaults to the local SQLite file `trust_safety.db` |
| `TRUST_SAFETY_TEST_POSTGRESQL_URL` | Live integration tests | Disposable PostgreSQL database for destructive live tests; when unset, live classes skip |

The test suite consults only `TRUST_SAFETY_TEST_POSTGRESQL_URL`; it never
reuses `TRUST_SAFETY_DATABASE_URL` as a fallback.

## 3. Database Configuration

`trust_safety.db.config.get_database_url()` reads
`TRUST_SAFETY_DATABASE_URL` on every lookup:

- unset: local SQLite file `trust_safety.db` in the repository root
  (git-ignored);
- `sqlite:///...`: that SQLite file;
- `postgresql+psycopg://...`: PostgreSQL through psycopg 3;
- blank or any other scheme (including plain `postgresql://`):
  `DatabaseConfigurationError`.

The URL is never printed or logged because it can contain credentials. Do not
put credentials in `.env`, `alembic.ini`, source code, documentation, or Git,
and do not persist the test URL with `setx`.

For a PowerShell session, enter the disposable URL with masked input and keep
it only in that session. The placeholder below is not a real credential:

```powershell
$secureUrl = Read-Host "Disposable PostgreSQL URL (postgresql+psycopg://...)" -AsSecureString
$env:TRUST_SAFETY_TEST_POSTGRESQL_URL = [System.Net.NetworkCredential]::new("", $secureUrl).Password
Remove-Variable secureUrl

# Application and Alembic can target the same disposable database for verification
$env:TRUST_SAFETY_DATABASE_URL = $env:TRUST_SAFETY_TEST_POSTGRESQL_URL
$env:PYTHONPATH = "src"

# When finished, clear both variables and close the session
Remove-Item Env:\TRUST_SAFETY_TEST_POSTGRESQL_URL -ErrorAction SilentlyContinue
Remove-Item Env:\TRUST_SAFETY_DATABASE_URL -ErrorAction SilentlyContinue
```

Expected URL shape (placeholders only):

```text
postgresql+psycopg://USERNAME:PASSWORD@HOST:PORT/DATABASE
```

For hosted providers, include any TLS/connection parameters required by the
provider in the URL. After verification, delete the disposable database (and
rotate or remove its credentials). The application never creates tables or
imports seed data automatically at startup.

## 4. Running Migrations

Alembic configuration lives in `alembic.ini`, and `migrations/env.py` resolves
the database URL through the same `get_database_url()` function. Two revisions
exist:

- `0001_initial_schema` creates `users`, `moderators`,
  `moderator_credentials`, `reports`, and `moderation_actions` with their
  unique, foreign-key, and CHECK constraints.
- `0002_investigation_case_schema` adds `investigation_notes`,
  `report_evidence`, `investigation_cases`, `case_reports`, and `case_events`
  with their foreign keys, unique constraints, indexes, and CHECK constraints,
  without modifying the five original tables.

From the repository root with the virtual environment active and
`TRUST_SAFETY_DATABASE_URL` pointing at the disposable PostgreSQL database:

```powershell
$env:PYTHONPATH = "src"
python -m alembic upgrade head
python -m alembic current
python -m alembic check
python -m alembic upgrade head
python -m alembic downgrade base
python -m alembic upgrade head
python -m alembic current
```

Destructive operation warning: `downgrade base` removes the application
tables. Verify the active target database before running it and never run it
against a database containing data you need to preserve.

Historical live results against PostgreSQL 18.7 (2026-12-21, disposable Neon
database, recorded before revision `0002_investigation_case_schema` existed):

| Command | Result |
| --- | --- |
| `upgrade head` | Exit 0; created all five tables plus `alembic_version` at `0001_initial_schema` |
| `current` | `0001_initial_schema (head)` |
| `check` | `No new upgrade operations detected.` (no drift) |
| `upgrade head` (repeat) | Exit 0; idempotent |
| `downgrade base` | Exit 0; application tables removed, revision table empty |
| `upgrade head` (after downgrade) | Exit 0; schema restored |
| `current` (final) | `0001_initial_schema (head)` |

The current head revision is `0002_investigation_case_schema`, which creates
all ten application tables. The same upgrade, downgrade, repeat-upgrade,
drift check, and CLI behavior against the current head is covered by
`tests/test_migrations.py` against temporary SQLite databases, and by the
opt-in `LivePostgreSQLAlembicMigrationTests` when
`TRUST_SAFETY_TEST_POSTGRESQL_URL` is set. The current head has not been
re-verified against a live PostgreSQL server in this environment.

## 5. PostgreSQL Integration Tests

The live tests live in `tests/test_postgresql_integration.py`. When
`TRUST_SAFETY_TEST_POSTGRESQL_URL` is unset, the eight live test classes skip
cleanly and the five configuration tests still run (`Ran 5 tests`,
`OK (skipped=8)`), so ordinary local test runs do not require PostgreSQL.
When the URL is set, the module contains 36 tests: 31 live tests across the
eight live classes plus the 5 configuration tests. A blank value or a URL
without the `postgresql+psycopg://` prefix is rejected; error messages never
echo the configured URL or credentials.

Run the live module against the disposable database:

```powershell
$env:PYTHONPATH = "src"
python -m unittest discover -s tests -p "test_postgresql_integration.py" -v
```

Destructive behavior: migration tests run `downgrade base` and `upgrade head`;
schema tests reset the schema to Alembic head in `setUpClass` and truncate
`case_events`, `case_reports`, `report_evidence`, `investigation_notes`,
`investigation_cases`, `moderation_actions`, `reports`,
`moderator_credentials`, `moderators`, and `users` with
`RESTART IDENTITY CASCADE` before each test and again through a per-test
cleanup registered before test session cleanups (so sessions close first and
truncation also runs when a test fails). `alembic_version` is never truncated.
Cleanup runs inside `engine.begin()`, so it commits on success and rolls back
on error. Each test is isolated and leaves no rows behind.

Coverage:

- `PostgreSQLTestConfigurationTests` (5 tests, always run): missing test
  variable requests skipping while ignoring the application database URL;
  SQLite test URLs rejected without echoing the value; plain `postgresql://`
  URLs rejected without echoing credentials; blank values rejected; a
  requested PostgreSQL engine resolves to the `postgresql`/`psycopg` dialect
  and never falls back to SQLite.
- `LivePostgreSQLConnectionTests` (3): environment configuration reads the
  PostgreSQL URL; engine connects with the `postgresql` dialect and
  `psycopg` driver and executes `SELECT 1`; engine disposal releases pooled
  connections and the engine remains reusable.
- `LivePostgreSQLAlembicMigrationTests` (4): `upgrade head` creates all ten
  expected tables and revision `0002_investigation_case_schema`; `current`
  reports the head revision; `check` reports no schema drift; repeated upgrade
  is idempotent and `downgrade base` followed by `upgrade head` round-trips
  cleanly.
- `LivePostgreSQLConstraintTests` (9): duplicate primary keys; duplicate
  usernames and emails; duplicate moderator credentials; invalid foreign keys
  across reports, credentials, and actions; self-reports; invalid report
  status; invalid moderation action; blank required fields (including
  whitespace-only reasons); inconsistent banned-user state.
- `LivePostgreSQLSeedImportTests` (4): seed counts 13 users, 5 moderators,
  16 reports, 0 actions with IDs 1001-1013, 2001-2005, 5001-5016 and valid
  relations; repository retrieval and filtering; importer does not commit the
  caller's transaction and rolled-back rows remain invisible to another
  session; importer rejects a non-empty database.
- `LivePostgreSQLModerationWorkflowTests` (2): a ban decision persists the
  resolved report, assigned moderator, and exactly one moderation action with
  the reason and UTC timestamp; a simulated audit-write failure rolls back
  the report state, assignment, and action completely.
- `LivePostgreSQLCaseManagementTests` (4): case lifecycle persists status,
  priority, assignment, all six event types with JSON details, and UTC
  timestamps; report association is unique across cases; case tables enforce
  foreign keys and the event-type CHECK constraint; failed event or duplicate
  association inserts roll back atomically.
- `LivePostgreSQLTimestampTests` (2): `created_at` is stored as PostgreSQL
  `timestamp with time zone` and round-trips a non-UTC aware value to the same
  UTC instant; naive timestamps are rejected with a `StatementError` wrapping
  `ValueError` and are not persisted.
- `LivePostgreSQLApiWorkflowTests` (3): the HTTP investigation/case workflow
  persists case fields, associations, five event records with UTC timestamps,
  notes and evidence, while leaving report moderation state untouched;
  conflicts return 409 and a simulated event-write failure returns a generic
  500 with all prior case state and events unchanged and retry succeeding; a
  case with two reports stays independent from per-report moderation decisions
  on its case state, events, associations, notes and evidence.

Historical recorded live results against PostgreSQL 18.7 (2026-12-21,
disposable Neon database, recorded before Sprint 6 schema revision `0002` and
before the case-management and API workflow classes were added):

- Integration module at that time: **29 tests run, 29 passed, 0 skipped**
  (24 live tests plus 5 configuration tests).
- Final database state after the verification sequence: tables
  `alembic_version`, `moderation_actions`, `moderator_credentials`,
  `moderators`, `reports`, `users`; `alembic_version` = `0001_initial_schema`;
  zero rows in all five application tables.

Current Sprint 6 status: `TRUST_SAFETY_TEST_POSTGRESQL_URL` is unset in this
environment. The module's five configuration tests pass and the eight live
classes skip. The updated migration head, truncation list, case-management
tests, and API workflow tests have not been executed against live PostgreSQL
here; they are implemented and their SQLite equivalents pass.

## 6. Running the Normal Test Suite

The ordinary suite continues to use temporary SQLite databases and does not
require PostgreSQL. With `TRUST_SAFETY_TEST_POSTGRESQL_URL` unset:

```powershell
$env:PYTHONPATH = "src"
python -m unittest discover -s tests
python -W error::DeprecationWarning -m unittest discover -s tests
```

With `TRUST_SAFETY_TEST_POSTGRESQL_URL` unset, the current SQLite suite runs
800 tests with 8 class-level skip entries for the live PostgreSQL classes
(`OK (skipped=8)`), both normally and with `-W error::DeprecationWarning`.

Historical live full-suite results against PostgreSQL 18.7 (2026-12-21,
disposable Neon database, recorded before Sprint 6 revision `0002`):

- Full suite, normal: **Ran 472 tests, OK** (0 failures, 0 errors, 0 skipped).
- Full suite with `-W error::DeprecationWarning`: **Ran 472 tests, OK**.
- `python -m pip check`: `No broken requirements found.`

Those live full-suite counts are historical. The current full suite has not
been run with the live PostgreSQL URL set in this environment.

The normal SQLite behavior, default database configuration, and URL validation
are unchanged.

## 7. Verified PostgreSQL Compatibility

The following behavior was executed and observed against PostgreSQL 18.7
(Neon, disposable database) on 2026-12-21 through SQLAlchemy's `postgresql`
dialect and the `psycopg` driver, before Sprint 6's second migration and
investigation/case API tests:

| Area | Verified behavior |
| --- | --- |
| Connection | Host reachable, authentication succeeded, `SELECT 1` returned 1 |
| Dialect / driver | SQLAlchemy dialect `postgresql`, driver `psycopg` (no SQLite fallback) |
| Server version | PostgreSQL 18.7 |
| Schema permissions | `has_schema_privilege(current_schema(), 'CREATE')` true; create/drop table succeeded |
| Engine lifecycle | Engine disposed cleanly; pooled connections checked in/out as expected |
| Alembic lifecycle | `upgrade head`, `current`, `check`, repeated `upgrade head`, `downgrade base`, `upgrade head`, final `current` all exit 0 |
| Schema and constraints | All five tables, unique constraints, foreign keys, CHECK constraints, self-report guard, banned-state consistency, and blank-field rejection enforced by PostgreSQL |
| Seed import | Counts 13 users / 5 moderators / 16 reports / 0 actions, preserved IDs and relations, repository queries correct |
| Transaction ownership | Seed importer does not commit the caller's session; uncommitted rows invisible to another session; rollback discards them; non-empty database rejected |
| Moderation workflow | Ban decision persists resolved report, assignment, and single action with reason and UTC timestamp; unchanged reports remain pending |
| Rollback atomicity | Simulated audit-write failure rolls back report status, assignment, and action; session remains active; seed counts unchanged |
| Timestamps | Stored as `timestamp with time zone`; aware values round-trip to same UTC instant; naive timestamps rejected and not persisted |
| Final state (historical) | Schema at `0001_initial_schema`; all five application tables empty after verification |

Sprint 6 PostgreSQL coverage is implemented in
`LivePostgreSQLCaseManagementTests` and `LivePostgreSQLApiWorkflowTests`, and
the live Alembic class now targets `0002_investigation_case_schema` and all
ten tables. Those additions were skip-verified only because
`TRUST_SAFETY_TEST_POSTGRESQL_URL` was unset; their SQLite equivalents pass.

## 8. Limitations

- Only PostgreSQL 18.7 on Neon has been tested. Other PostgreSQL major
  versions, other providers, self-hosted instances, and different TLS/proxy
  configurations are not verified.
- The recorded live PostgreSQL runs were performed on schema revision
  `0001_initial_schema`. Migration `0002_investigation_case_schema`, the
  investigation/case tables, the case-management live tests, and the live HTTP
  API workflow tests have not yet been verified against a live PostgreSQL
  server; they were skip-verified only during Sprint 6 Part 6 because
  `TRUST_SAFETY_TEST_POSTGRESQL_URL` was unset.
- Live tests require a dedicated disposable database and network access; they
  are not part of the default SQLite-only run and are skipped when
  `TRUST_SAFETY_TEST_POSTGRESQL_URL` is unset.
- The integration suite verifies constraints and transactional behavior through
  the application's synchronous SQLAlchemy/psycopg stack; it does not test
  concurrent transactions, isolation-level anomalies, connection-pool stress,
  failover, or backup/restore.
- The workflow does not implement concurrency control against two moderators
  racing for the same report; this remains a documented application
  limitation.
- Alembic migrations are applied explicitly; the application does not run
  migrations or seed import automatically at startup.
- No credentials, real connection URLs, local database files, or hosted
  provider project identifiers are stored in the repository or documentation.
