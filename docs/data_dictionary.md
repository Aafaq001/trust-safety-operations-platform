# Data Dictionary

This document defines the entities the platform stores, their fields, constraints and relationships.

**Implementation status:** All four core entities and the moderator-credential table have SQLAlchemy ORM models in `src/trust_safety/db/models.py`, and the database enforces their structural constraints (types, enums, uniqueness, foreign keys, numeric ranges, self-report prevention). Seed users, moderators and reports are imported into the database through `src/trust_safety/seed_importer.py`, preserving IDs and relationships; there is no moderation-action seed file, so those rows are created through the action-history service. The assignment, decision and action-history services are database-backed and accept a caller-owned SQLAlchemy session; `workflow_service.process_report` composes them in a single transaction that commits all three changes or rolls them all back. Moderator credentials are never seeded: one Argon2 password hash per moderator is stored in `moderator_credentials` through the provisioning CLI (development setup; login is not implemented yet).

## Relationships at a glance

```text
Users 1 ──────< Reports (reporter_id)
Users 1 ──────< Reports (reported_user_id)
Users 1 ──────< Moderation actions
Moderators 1 ─< Moderation actions
Reports 1 ────< Moderation actions (optional link)
Moderators 1 ─< Reports (assigned_moderator_id, optional)
Moderators 1 ── 1 Moderator credential (optional until provisioned)
```

A report always has exactly one reporter and one reported user; those two must be different people. A moderation action always has one affected user and one moderator who performed it, and may reference the report that justified it. A moderator has at most one credential row, created only by the provisioning CLI.

---

## Entity 1: Users

An account on the platform that can be reported and moderated. In the seed data, users are also the reporters.

| Field | Type | Required | Example | Notes |
|---|---|---|---|---|
| id | Integer | Yes | 1001 | Primary key, assigned by the system |
| username | String | Yes | user_alpha | Unique, non-empty |
| country | String | Yes | Pakistan | Free text for now, normalized later |
| account_status | Enum | Yes | active | One of `active`, `suspended`, `banned` |
| warnings_count | Integer | Yes | 1 | Total warnings ever issued, `>= 0` |
| bans_count | Integer | Yes | 0 | Total bans ever issued, `>= 0` |
| is_banned | Boolean | Yes | false | Convenience flag; must be `true` only when `account_status` is `banned` |
| created_at | Datetime | Yes | 2026-08-01T09:00:00Z | ISO 8601, UTC |

**Design note:** account status is an enum rather than a boolean so the platform can distinguish `suspended` from `banned` without changing the schema later. `is_banned` exists only so common checks do not need to string-compare the status.

**Constraints:**
- `username` is unique and non-empty; both rules are enforced by the database.
- `warnings_count` and `bans_count` are never negative.
- `is_banned` must agree with `account_status` (`banned` ⇔ `is_banned = true`).

---

## Entity 2: Reports

A complaint submitted by one user against another. A report is the unit of work a moderator picks up.

| Field | Type | Required | Example | Notes |
|---|---|---|---|---|
| id | Integer | Yes | 5001 | Primary key |
| reporter_id | Integer | Yes | 1002 | Foreign key → `users.id` |
| reported_user_id | Integer | Yes | 1001 | Foreign key → `users.id` |
| category | Enum | Yes | harassment | See allowed values below |
| description | String | Yes | Repeated abusive messages in chat. | Free text; non-empty (enforced by the database) |
| severity | Enum | Yes | medium | One of `low`, `medium`, `high`, `critical` |
| status | Enum | Yes | pending | One of `pending`, `under_review`, `resolved`, `dismissed` |
| assigned_moderator_id | Integer | No | 2001 | Foreign key → `moderators.id`; the moderator currently handling the report. `NULL` while unassigned |
| created_at | Datetime | Yes | 2026-09-05T12:30:00Z | ISO 8601, UTC |

**Allowed categories:**

```text
harassment
spam
hate_speech
sexual_content
fraud
impersonation
```

**Allowed severities:** `low`, `medium`, `high`, `critical`

**Allowed statuses:** `pending`, `under_review`, `resolved`, `dismissed`

**Constraints:**
- `reporter_id` and `reported_user_id` must reference existing users.
- `reporter_id` must not equal `reported_user_id` (no self-reports).
- `category`, `severity` and `status` must be one of the allowed values.
- `assigned_moderator_id`, when present, must reference an existing moderator. That the moderator is active is a business rule enforced by the assignment service, not by the foreign key.
- A report has at most one active assignee. Reassigning a report replaces `assigned_moderator_id`; the history of assignment changes belongs in the audit log, not in overwritten report rows.
- The SQLAlchemy `Report` model includes this column; seed reports omit it and are treated as unassigned.

---

## Entity 3: Moderators

Employees who review reports and take enforcement actions. Implemented as seed data in `data/seed/moderators.json`.

| Field | Type | Required | Example | Notes |
|---|---|---|---|---|
| id | Integer | Yes | 2001 | Primary key |
| username | String | Yes | mod_sarah | Unique, non-empty login handle |
| display_name | String | Yes | Sarah Khan | Shown in the UI and audit trail |
| email | String | Yes | sarah@example.com | Work email, unique |
| role | Enum | Yes | moderator | One of `moderator`, `senior_moderator`, `administrator` |
| is_active | Boolean | Yes | true | Inactive moderators cannot be assigned work |
| created_at | Datetime | Yes | 2026-08-01T09:00:00Z | ISO 8601, UTC |

**Constraints:**
- `username` and `email` are unique.
- A moderator can be assigned many reports over time (one-to-many).
- Only active moderators can receive new assignments or record actions (enforced by the services, not by a foreign key).

---

## Entity 4: Moderation actions

The enforcement record: what was decided, by whom, against whom, why and when. This is the core of the audit trail. Rows are persisted in the database and created only through the action-history service, whose interface is append-only. When a report is processed through `workflow_service.process_report`, its decision and matching audit action are committed in the same transaction. If either operation fails, neither change is persisted.

| Field | Type | Required | Example | Notes |
|---|---|---|---|---|
| id | Integer | Yes | 9001 | Primary key |
| user_id | Integer | Yes | 1003 | Foreign key → `users.id` (who was actioned) |
| moderator_id | Integer | Yes | 2001 | Foreign key → `moderators.id` (who acted) |
| report_id | Integer | No | 5003 | Foreign key → `reports.id`, when a single report justified it |
| action | Enum | Yes | warning | One of `warning`, `suspension`, `ban`, `reinstatement`, `dismissal` |
| reason | String | Yes | Third harassment report in 30 days. | Non-empty; shown in history and appeals |
| created_at | Datetime | Yes | 2026-09-07T13:10:00Z | ISO 8601, UTC; never edited |

**Constraints:**
- `user_id` and `moderator_id` must reference existing records.
- `report_id`, when present, must reference an existing report.
- Actions are append-only: the service interface offers no updates or deletes. Corrections are new actions (e.g. `reinstatement`). The database schema does not itself block `UPDATE` or `DELETE`.
- `reason` is mandatory — an unexplained action is not auditable.

---

## Entity 5: Moderator credentials

Authentication material for moderators: exactly one salted Argon2id password hash per moderator. The credential is stored in a separate table so the seed data never carries a password or hash, and one moderator can never hold two competing credentials.

| Field | Type | Required | Example | Notes |
|---|---|---|---|---|
| id | Integer | Yes | 1 | Primary key, assigned by the system |
| moderator_id | Integer | Yes | 2001 | Foreign key → `moderators.id`; unique, so one credential per moderator |
| password_hash | String | Yes | `$argon2id$v=19$m=65536,...` | Argon2id hash produced by `pwdlib`; non-empty, enforced by the database; plaintext passwords are never stored |
| created_at | Datetime | Yes | 2026-09-10T10:00:00Z | ISO 8601, UTC |

**Constraints:**
- `moderator_id` references an existing moderator and is unique — a second credential for the same moderator is rejected by the database.
- `password_hash` must contain non-whitespace text.
- Rows are created only through the credential repository via the provisioning CLI, which itself rejects an unknown, inactive or already-provisioned moderator and stores only hashes.
- The credential repository only stores and retrieves hashes; it never hashes or verifies passwords. Hashing lives in `trust_safety.auth.password`.
- There is no seed file for credentials; `data/seed/moderators.json` never contains a `password` field.

---

## Enumerated values summary

| Enum | Values |
|---|---|
| account_status | active, suspended, banned |
| report category | harassment, spam, hate_speech, sexual_content, fraud, impersonation |
| report severity | low, medium, high, critical |
| report status | pending, under_review, resolved, dismissed |
| moderator role | moderator, senior_moderator, administrator |
| moderation action | warning, suspension, ban, reinstatement, dismissal |

---

## Timestamp convention

Every `created_at` column uses the ORM `UTCDateTime` type and follows one rule: **timezone-aware UTC**.

- Application code must pass timezone-aware datetimes; naive datetimes are rejected rather than guessed.
- Values are converted to UTC before storage and returned with `timezone.utc`.
- SQLite has no timezone-aware type, so it persists the normalized UTC value and the type re-attaches UTC on read. PostgreSQL stores a true `TIMESTAMP WITH TIME ZONE`.
- Seed JSON uses ISO 8601 with a `Z` suffix (for example `2026-08-01T09:00:00Z`), matching the same UTC convention.

---

## Database enforcement

The ORM models (`src/trust_safety/db/models.py`) enforce these rules in the database itself (added in Sprint 3, extended with the credential table in Sprint 4 Part 4):

- Unique `users.username`, `moderators.username` and `moderators.email`.
- Unique `moderator_credentials.moderator_id`, referencing an existing moderator (one credential per moderator).
- `users.username`, `moderators.username`, `reports.description` and `moderator_credentials.password_hash` are nonblank (empty or whitespace-only values are rejected).
- Allowed values for account status, moderator role, report category, report severity, report status and moderation action.
- `reporter_id != reported_user_id` (no self-reports).
- `warnings_count >= 0` and `bans_count >= 0`.
- `is_banned` agrees with `account_status` (`banned` ⇔ `is_banned = true`).
- Every foreign key references an existing record; SQLite connections enable `PRAGMA foreign_keys=ON`.
- Moderation `reason` is not empty or whitespace-only.
- `created_at` values are timezone-aware UTC (see Timestamp convention).
- Appending new moderation actions is a service rule, not a database rule: the schema does not prevent `UPDATE` or `DELETE` statements.

These rules remain enforced by application services, because they depend on workflow context rather than a single row:

- Only active moderators may receive assignments or record actions.
- Report transitions: only `pending` reports can be assigned, only the assigned moderator can decide, only `under_review` reports accept a decision.
- Action history is append-only: the service offers no update or delete operations.
