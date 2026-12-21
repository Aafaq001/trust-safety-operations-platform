# Data Dictionary

This document defines the entities the platform stores, their fields, constraints and relationships.

**Implementation status:** All four core entities, the moderator-credential table and the five Sprint 6 investigation/case tables have SQLAlchemy ORM models in `src/trust_safety/db/models.py`, and the database enforces their structural constraints (types, enums, uniqueness, foreign keys, numeric ranges, self-report prevention, nonblank text checks and case defaults). Seed users, moderators and reports are imported into the database through `src/trust_safety/seed_importer.py`, preserving IDs and relationships; there is no moderation-action seed file, so those rows are created through the action-history service. The assignment, decision and action-history services are database-backed and accept a caller-owned SQLAlchemy session; `workflow_service.process_report` composes them in a single transaction that commits all three changes or rolls them all back. Moderator credentials are never seeded: one Argon2 password hash per moderator is stored in `moderator_credentials` through the provisioning CLI, and the JSON login endpoint verifies it and issues a bearer token.

The Sprint 6 investigation and case-management schema (`investigation_notes`, `report_evidence`, `investigation_cases`, `case_reports`, `case_events`) is implemented in the ORM models and Alembic revision `0002_investigation_case_schema`, which follows the unchanged `0001_initial_schema` revision. Repositories and services were added in Sprint 6 Parts 2–3, authenticated FastAPI endpoints in Part 4, security and transaction-integrity coverage in Part 5, and cross-layer HTTP workflow and moderation-integration coverage in Part 6. Notes, evidence and case events are append-only through the application interfaces: the services and API expose no update or delete operations, and actor IDs always come from the authenticated moderator. The database schema does not itself block `UPDATE` or `DELETE` statements by privileged operators.

## Relationships at a glance

```text
Users 1 ──────< Reports (reporter_id)
Users 1 ──────< Reports (reported_user_id)
Users 1 ──────< Moderation actions
Moderators 1 ─< Moderation actions
Reports 1 ────< Moderation actions (optional link)
Moderators 1 ─< Reports (assigned_moderator_id, optional)
Moderators 1 ── 1 Moderator credential (optional until provisioned)

Reports 1 ────< Investigation notes
Moderators 1 ─< Investigation notes (moderator_id)
Reports 1 ────< Report evidence
Moderators 1 ─< Report evidence (submitted_by_moderator_id)
Moderators 1 ─< Investigation cases (created_by_moderator_id)
Moderators 1 ─< Investigation cases (assigned_moderator_id, optional)
Investigation cases 1 ─< Case reports >─ 1 Reports
Moderators 1 ─< Case reports (added_by_moderator_id)
Investigation cases 1 ─< Case events
Moderators 1 ─< Case events (moderator_id)
```

A report always has exactly one reporter and one reported user; those two must be different people. A moderation action always has one affected user and one moderator who performed it, and may reference the report that justified it. A moderator has at most one credential row, created only by the provisioning CLI.

An investigation note belongs to exactly one report and has one author moderator. A report-evidence record belongs to one report and records the moderator who submitted it. An investigation case has one creator, may have zero or one current assignee, and can contain many reports; each report can be associated with at most one case because `case_reports.report_id` is unique. Case events belong to one case and record one actor moderator. A report, a moderation action and an investigation case are distinct concepts: a case is a container for related reports, not an enforcement decision, and closing a case must not automatically change report statuses, create moderation actions or ban users.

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
- Investigation notes, evidence references, and at most one case association reference reports (see Entities 6–10). Creating or closing a case does not change a report's status.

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

## Entity 6: Investigation notes

Internal observations or findings recorded by a moderator while investigating a report. Notes are attached to a report and are available only through authenticated endpoints under `/api/v1`.

| Field | Type | Required | Example | Notes |
|---|---|---|---|---|
| id | Integer | Yes | 7001 | Primary key, assigned by the system |
| report_id | Integer | Yes | 5001 | Foreign key → `reports.id`; the report under investigation |
| moderator_id | Integer | Yes | 2001 | Foreign key → `moderators.id`; author of the note |
| content | Text | Yes | Consistent pattern of promotional replies across related reports. | Internal note text; non-empty, enforced by the database |
| created_at | Datetime | Yes | 2026-09-12T09:15:00Z | ISO 8601, UTC; never edited |

**Constraints and indexes:**
- `report_id` and `moderator_id` must reference existing records.
- `content` must contain non-whitespace text; empty and whitespace-only values are rejected by the database.
- There is no `updated_at` field: a note is a historical record with a single creation timestamp.
- Notes are append-only in the application layer: the note service and API expose no update or delete methods, and notes are never silently overwritten. The API creates a note under the authenticated moderator and returns it; this is not database-level immutability, so privileged database operators can still modify or delete rows directly.
- Index `ix_investigation_notes_report_id_created_at_id` on `(report_id, created_at, id)` supports chronological listing of a report's notes.

---

## Entity 7: Report evidence

Structured references to evidence relevant to a report. The `reference` column stores a pointer or identifier, not the evidence payload itself.

| Field | Type | Required | Example | Notes |
|---|---|---|---|---|
| id | Integer | Yes | 8001 | Primary key, assigned by the system |
| report_id | Integer | Yes | 5001 | Foreign key → `reports.id`; the report the evidence supports |
| submitted_by_moderator_id | Integer | Yes | 2001 | Foreign key → `moderators.id`; moderator who recorded the evidence |
| evidence_type | Enum | Yes | url | One of `url`, `text_reference`, `external_reference` |
| reference | Text | Yes | https://example.invalid/evidence/123 | Pointer or identifier; non-empty, enforced by the database |
| description | Text | Yes | Reference to a fictional evidence resource. | Why the reference is relevant; non-empty, enforced by the database |
| created_at | Datetime | Yes | 2026-09-12T09:20:00Z | ISO 8601, UTC; never edited |

**Allowed evidence types:** `url`, `text_reference`, `external_reference`

**Constraints and indexes:**
- `report_id` and `submitted_by_moderator_id` must reference existing records.
- `evidence_type` must be one of the allowed values, enforced by a database CHECK constraint.
- `reference` and `description` must contain non-whitespace text; empty and whitespace-only values are rejected by the database.
- `reference` stores a reference, not binary evidence. File uploads, object storage, screenshot processing, automatic URL fetching and external crawling are out of scope; references and descriptions are untrusted input, are not rendered as trusted HTML, and must not be logged if sensitive.
- Evidence records are append-only in the application layer: the evidence service and API expose no update or delete operations. The API stores references and descriptions as untrusted text and never fetches, resolves or previews them; the schema does not block direct `UPDATE` or `DELETE` by privileged database operators.
- Index `ix_report_evidence_report_id_created_at_id` on `(report_id, created_at, id)` supports chronological listing of a report's evidence.

---

## Entity 8: Investigation cases

A container for one or more related reports. A case is not itself a moderation decision; creating, progressing or closing a case is separate from the existing moderation-action workflow.

| Field | Type | Required | Example | Notes |
|---|---|---|---|---|
| id | Integer | Yes | 6001 | Primary key, assigned by the system |
| title | String(200) | Yes | Coordinated suspicious account activity | Non-empty, enforced by the database |
| description | Text | No | Investigation into related fictional reports. | Optional; `NULL` is valid, but empty or whitespace-only strings are rejected by the database |
| status | Enum | Yes | open | One of `open`, `investigating`, `pending_review`, `resolved`, `closed`; database default `open` |
| priority | Enum | Yes | normal | One of `low`, `normal`, `high`, `critical`; database default `normal` |
| assigned_moderator_id | Integer | No | 2002 | Foreign key → `moderators.id`; current assignee, `NULL` while unassigned |
| created_by_moderator_id | Integer | Yes | 2001 | Foreign key → `moderators.id`; creator, always recorded even when unassigned |
| created_at | Datetime | Yes | 2026-09-12T09:00:00Z | ISO 8601, UTC |
| updated_at | Datetime | Yes | 2026-09-12T10:30:00Z | ISO 8601, UTC; records the latest case-level update |

**Allowed statuses:** `open`, `investigating`, `pending_review`, `resolved`, `closed`

**Allowed priorities:** `low`, `normal`, `high`, `critical`

**Defaults:**
- `status` defaults to `open`.
- `priority` defaults to `normal`.
- `assigned_moderator_id` defaults to `NULL`.
- `created_by_moderator_id` is always required.

**Constraints and indexes:**
- `title` must contain non-whitespace text; empty and whitespace-only values are rejected by the database.
- `description` may be `NULL`; empty and whitespace-only strings are rejected by a database CHECK constraint (`description IS NULL OR length(trim(description)) > 0`), and the case creation schema applies the same rule.
- `status` and `priority` must be one of their allowed values, enforced by database CHECK constraints; both columns are `NOT NULL` with database defaults `open` and `normal`.
- `assigned_moderator_id` and `created_by_moderator_id` must reference existing moderators when present/required. The database does not check whether a moderator is active; active-actor and active-target checks are enforced by `case_management_service` and the authenticated API boundary.
- Index `ix_investigation_cases_assigned_moderator_id` on `assigned_moderator_id` supports queries for cases assigned to a particular moderator.
- `case_management_service` (Sprint 6 Part 3) enforces the explicit status-transition matrix: `open → investigating`; `investigating → pending_review | resolved`; `pending_review → investigating | resolved`; `resolved → investigating | closed`; `closed → investigating`. Same-status and same-priority requests, repeated assignment to the current assignee, and unassignment of an unassigned case are no-ops that record no event.
- A case must have at least one associated report before it can be `resolved` or `closed`; this is enforced by `case_management_service`, not a database trigger. Reopening a `resolved` or `closed` case moves it to `investigating`.
- Active regular moderators, senior moderators and administrators may create cases and change status or priority. A regular moderator may assign an unassigned case to themselves and unassign their own case, but cannot assign a case to another moderator or take over/reassign another moderator's case. Senior moderators and administrators may assign, unassign, reassign or take over across active moderators. Inactive actors are rejected; inactive target moderators are rejected.
- Every successful case mutation records a matching `case_event` in the same transaction; rejected operations create no event. Closing a case does not change report statuses, create moderation actions or ban users.

---

## Entity 9: Case reports

Associations between investigation cases and reports. A case may contain multiple reports; a report may belong to only one case at a time.

| Field | Type | Required | Example | Notes |
|---|---|---|---|---|
| id | Integer | Yes | 6501 | Primary key, assigned by the system |
| case_id | Integer | Yes | 6001 | Foreign key → `investigation_cases.id` |
| report_id | Integer | Yes | 5001 | Foreign key → `reports.id`; unique across the table |
| added_by_moderator_id | Integer | Yes | 2001 | Foreign key → `moderators.id`; moderator who associated the report |
| added_at | Datetime | Yes | 2026-09-12T09:05:00Z | ISO 8601, UTC |

**Constraints and indexes:**
- `case_id`, `report_id` and `added_by_moderator_id` must reference existing records.
- Named unique constraint `uq_case_reports_report_id` on `report_id`: a report may belong to at most one case, and the same report cannot be added to a case twice. `case_management_service` checks for an existing association first and raises `CaseReportAlreadyLinkedError` or `ReportAlreadyInAnotherCaseError`; the unique constraint remains the database-level protection, and a concurrent integrity violation is allowed to propagate so the caller rolls back the transaction.
- Index `ix_case_reports_case_id` on `case_id` supports listing reports in a case; report lookup is served by the unique constraint index on `report_id`.
- A case must have at least one associated report before it can be resolved or closed; `case_management_service` enforces this rule. Adding a report does not change case status or report status, and closed cases may still receive reports.
- Association rows are created through `case_management_service`; this milestone exposes no application operation to update, remove or transfer a `case_reports` row. Removing reports from cases and transferring reports between cases are out of scope for Sprint 6.

---

## Entity 10: Case events

An immutable record of a case-management operation: who did what to which case, structured details, and when. Events supply the case activity history.

| Field | Type | Required | Example | Notes |
|---|---|---|---|---|
| id | Integer | Yes | 6801 | Primary key, assigned by the system |
| case_id | Integer | Yes | 6001 | Foreign key → `investigation_cases.id` |
| moderator_id | Integer | Yes | 2001 | Foreign key → `moderators.id`; actor who performed the operation |
| event_type | Enum | Yes | status_changed | One of the event types below |
| details | JSON | Yes | `{"previous_status": "open", "new_status": "investigating"}` | Structured JSON object describing the event |
| created_at | Datetime | Yes | 2026-09-12T09:10:00Z | ISO 8601, UTC; never edited |

**Allowed event types and details schema:**

| Event type | Details object |
|---|---|
| `case_created` | `{"title": "Coordinated suspicious account activity", "status": "open", "priority": "normal"}` |
| `report_added` | `{"report_id": 5001}` |
| `case_assigned` | `{"previous_assigned_moderator_id": null, "assigned_moderator_id": 2002}` |
| `case_unassigned` | `{"previous_assigned_moderator_id": 2002, "assigned_moderator_id": null}` |
| `status_changed` | `{"previous_status": "open", "new_status": "investigating"}` |
| `priority_changed` | `{"previous_priority": "normal", "new_priority": "critical"}` |

Creating a case never automatically associates a report; report association is a separate operation that records a `report_added` event. Assignment changes use the existing schema-approved event types `case_assigned` and `case_unassigned` with the `previous_assigned_moderator_id` and `assigned_moderator_id` detail keys; the database CHECK constraint does not permit a combined `assignment_changed` event type, so none is emitted or accepted.

**Constraints and audit rules:**
- `case_id` and `moderator_id` must reference existing records.
- `event_type` must be one of the allowed values, enforced by a database CHECK constraint.
- `details` is required and stored with portable SQLAlchemy `JSON` (`JSON` on PostgreSQL, JSON-backed text on SQLite). The type uses `none_as_null=True`, so a Python `None` is bound as SQL `NULL` and rejected by the `NOT NULL` constraint; an empty object is distinct from SQL `NULL`.
- Event details must be a JSON object, not a scalar or array, and must follow the per-type schema above. The database JSON type does not guarantee object shape on both supported databases, so `case_management_service` constructs every details object itself and validates its shape.
- Events are append-only in the application layer: no endpoint or service method updates or deletes an event, and no client-supplied actor ID is accepted. Event creation is not exposed as an API endpoint. The schema does not provide database-level immutability; privileged database operators can still modify or delete rows directly.
- `case_management_service` creates the corresponding event for every successful case mutation in the same caller-owned transaction; no-op operations and rejected requests create no event. If event creation fails, the request boundary rolls back so the mutation and event are undone together. The event's actor identity is the explicit actor moderator ID passed to the service, which the API derives only from the authenticated moderator.
- Notes and evidence have their own records and timestamps; their full content is not duplicated in case events.
- Index `ix_case_events_case_id_created_at_id` on `(case_id, created_at, id)` supports deterministic chronological history queries.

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
| evidence_type | url, text_reference, external_reference |
| case status | open, investigating, pending_review, resolved, closed |
| case priority | low, normal, high, critical |
| case event type | case_created, report_added, case_assigned, case_unassigned, status_changed, priority_changed |

---

## Timestamp convention

Every `created_at`, `updated_at` and `added_at` column uses the ORM `UTCDateTime` type and follows one rule: **timezone-aware UTC**.

- Application code must pass timezone-aware datetimes; naive datetimes are rejected rather than guessed.
- Values are converted to UTC before storage and returned with `timezone.utc`.
- SQLite has no timezone-aware type, so it persists the normalized UTC value and the type re-attaches UTC on read. PostgreSQL stores a true `TIMESTAMP WITH TIME ZONE` (the Alembic migration declares `DateTime(timezone=True)` for every new timestamp column).
- Seed JSON uses ISO 8601 with a `Z` suffix (for example `2026-08-01T09:00:00Z`), matching the same UTC convention.

---

## Database enforcement

The ORM models (`src/trust_safety/db/models.py`) enforce these rules in the database itself (added in Sprint 3, extended with the credential table in Sprint 4 Part 4 and the investigation/case schema in Sprint 6 Part 1):

- Unique `users.username`, `moderators.username` and `moderators.email`.
- Unique `moderator_credentials.moderator_id`, referencing an existing moderator (one credential per moderator).
- Unique `case_reports.report_id` via named constraint `uq_case_reports_report_id` (a report belongs to at most one case and cannot be associated twice).
- `users.username`, `moderators.username`, `reports.description`, `moderator_credentials.password_hash`, `investigation_notes.content`, `report_evidence.reference`, `report_evidence.description` and `investigation_cases.title` are nonblank (empty or whitespace-only values are rejected).
- `investigation_cases.description` allows `NULL` but rejects empty or whitespace-only strings.
- Allowed values for account status, moderator role, report category, report severity, report status, moderation action, evidence type, case status, case priority and case event type are enforced by named CHECK constraints.
- `reporter_id != reported_user_id` (no self-reports).
- `warnings_count >= 0` and `bans_count >= 0`.
- `is_banned` agrees with `account_status` (`banned` ⇔ `is_banned = true`).
- `investigation_cases.status` and `priority` are `NOT NULL` with database defaults `open` and `normal`; `created_by_moderator_id`, `created_at` and `updated_at` are required. `assigned_moderator_id`, `description` and other explicitly optional fields are nullable.
- `case_events.details` is `NOT NULL` JSON with `none_as_null=True`; explicit SQL `NULL` values are rejected. The object-shape requirement is a service-layer rule.
- Every foreign key references an existing record; SQLite connections enable `PRAGMA foreign_keys=ON`. This includes the new references: notes → reports/moderators, evidence → reports/moderators, cases → moderators (assignee and creator), case reports → cases/reports/moderators, and case events → cases/moderators.
- Moderation `reason` and investigation note `content` are not empty or whitespace-only.
- `created_at`, `updated_at` and `added_at` values are timezone-aware UTC (see Timestamp convention).
- Query indexes are defined for report note/evidence chronology, case assignment lookup, case-report listing and case-event chronology: `ix_investigation_notes_report_id_created_at_id`, `ix_report_evidence_report_id_created_at_id`, `ix_investigation_cases_assigned_moderator_id`, `ix_case_reports_case_id`, `ix_case_events_case_id_created_at_id`.
- Appending new moderation actions, investigation notes, evidence records and case events is a service rule, not a database rule: the schema does not prevent `UPDATE` or `DELETE` statements, and privileged database operators can modify rows directly. Database-level immutability is not claimed for these tables.

These rules remain enforced by application services, because they depend on workflow context rather than a single row:

- Only active moderators may receive assignments or record actions.
- Report transitions: only `pending` reports can be assigned, only the assigned moderator can decide, only `under_review` reports accept a decision.
- Action history is append-only: the service offers no update or delete operations.
- Investigation notes and evidence references are append-only through the implemented services and API (no edit or delete operations) and are not visible through public or unauthenticated endpoints.
- Case management (Sprint 6 Parts 3–4, `case_management_service` and the `/api/v1/cases` routes): only active moderators may act or be assigned; explicit status transitions only; same-status/same-priority, repeated assignment and repeated unassignment are no-ops; a case cannot be resolved or closed without at least one associated report; duplicate report associations and invalid transitions are rejected; regular moderators cannot assign to another moderator or take over/reassign another's case, while senior moderators and administrators can; no report removal or transfer is supported. The API derives every actor from the authenticated moderator and does not duplicate the service's authorization rules.
- Case audit history: every successful case-management mutation creates the matching `case_event` in the same caller-owned transaction using the explicit actor moderator ID; rejected and no-op operations create none. Services never commit, roll back or close the caller's session, so if event creation fails the caller rolls back the mutation and event together. No service or endpoint updates or deletes case events.
