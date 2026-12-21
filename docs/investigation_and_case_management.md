# Investigation and Case Management

The investigation note, report evidence and case-management API was added in
Sprint 6. This document explains the concepts, workflow rules, API reference and
a concise worked example, then records the security and transaction guarantees
that the API currently enforces and the limits of those guarantees. The full
endpoint inventory with request examples also lives in
[README.md](../README.md#investigation-and-case-management-api).

## Core Concepts

| Concept | What it represents | Relationships | Mutability |
|---|---|---|---|
| Report | An incoming allegation against a user, with category, severity, description and moderation status. | May have many investigation notes and evidence references, and belongs to at most one case. | Status and report assignment are changed only by the existing moderation workflow. |
| Investigation note | An internal observation attached to one report. | Belongs to one report and records its author moderator. | Append-only through the application; no edit or delete API. |
| Report evidence | A structured reference that supports a report: `url`, `text_reference` or `external_reference`. | Belongs to one report and records the submitting moderator. | Append-only through the application; no edit or delete API. |
| Investigation case | A container that groups related reports for investigation, with its own status, priority, creator and optional assignee. | Created by one moderator; can contain multiple reports; has many case events. | Mutable only through the permitted case operations described below. |
| Case report association | The link that adds an existing report to a case. | Links one case and one report; a report can be associated with at most one case. | Created through the case API; no update, removal or transfer operation in this milestone. |
| Case event | An audit record of one successful case-management operation. | Belongs to one case and records the acting moderator. | Append-only through the application; only a read endpoint exists. |
| Moderation action | An enforcement decision such as warning, suspension, ban or dismissal, with a mandatory reason. | Records the affected user, acting moderator and optional report. | Append-only history managed by the existing moderation workflow. |

A report is an incoming allegation; a case is an investigation container that
groups related reports; notes and evidence support the investigation; and
moderation actions are enforcement decisions. These are separate records and
separate workflows.

### Case management versus moderation decisions

Case management never silently changes moderation state:

- Creating a case, adding a report to a case, assigning a case, changing case
  status or changing case priority leaves the underlying report's status and
  assigned moderator unchanged and creates no moderation action.
- Closing or resolving a case does not close, dismiss or resolve its reports,
  does not create moderation actions and does not ban users.
- The moderation workflow changes report status and assignment according to
  its own rules and appends to the moderation action history. It does not
  change the case's status, priority, assignee, notes, evidence, associations
  or case event history.
- A report can be added to a case before or after it is moderated. Adding an
  already-moderated report does not erase its moderation status or history.
- A moderation decision on a report in an open case does not automatically
  close or otherwise change that case; a moderator must update the case
  explicitly if needed.

## Case Management Workflow

### Associating reports with cases

- Creating a case starts it in `open` status with no associated reports and
  records a `case_created` event. Report association is always a separate
  operation.
- `POST /api/v1/cases/{case_id}/reports` accepts `{"report_id": <positive integer>}`.
  The case and report must exist; the authenticated moderator is recorded as
  `added_by_moderator_id` and the association records `added_at` in UTC.
- One report may belong to at most one case. Adding a report that is already in
  that case or in another case returns `409` and creates no association or
  event. The service checks this first, and the database unique constraint on
  `case_reports.report_id` remains the final protection.
- A successful association records a `report_added` event with
  `{"report_id": <id>}`. It does not change the case's status, priority or
  assignment, and it does not change the report's status or assigned moderator.
- Closed cases may still receive reports in this milestone. There is no API to
  remove a report from a case or transfer it to another case.
- The API has no separate endpoint that lists a case's associated reports. A
  case's `report_added` events record which reports were associated, and each
  report remains readable through `GET /api/v1/reports/{report_id}`.

### Case statuses and allowed transitions

A new case starts in `open` status. The allowed transitions are:

| Current status | Allowed next statuses |
|---|---|
| `open` | `investigating` |
| `investigating` | `pending_review`, `resolved` |
| `pending_review` | `investigating`, `resolved` |
| `resolved` | `investigating`, `closed` |
| `closed` | `investigating` |

Additional rules:

- Setting the current status again is a no-op: it returns `200` and records no
  event.
- Any transition not listed in the table is rejected with `409` and leaves the
  case and its event history unchanged.
- A case must have at least one associated report before it can be moved to
  `resolved` or `closed`; otherwise the request returns `409`.
- Reopening a `resolved` or `closed` case moves it to `investigating`.

### Case priority values

Allowed priorities are `low`, `normal`, `high` and `critical`. A new case
defaults to `normal`. Priority is independent of status: any priority can be
set while the case is in any status. Setting the current priority again is a
no-op that returns `200` and records no event.

### Moderator assignment and role restrictions

- A regular moderator may assign an unassigned case to themselves and may
  unassign their own assigned case. They cannot assign a case to another
  moderator, take over another moderator's case or unassign another
  moderator's case.
- Senior moderators and administrators may assign, reassign, take over and
  unassign cases across active moderators, independently of the current
  assignee.
- The assignment request contains only `target_moderator_id`; the acting
  moderator and role come from the authenticated session, never from the
  request body or headers.
- Missing target moderators return `404`, inactive target moderators return
  `409`, and unauthorized assignments return `403`. Assigning the current
  assignee or unassigning an unassigned case is a no-op with no event.
- Full authorization and error guarantees are in
  [Security and Transaction Guarantees](#security-and-transaction-guarantees).

### Case event history

Every successful case mutation creates exactly one case event in the same
transaction as the case change or report association. Events are returned in
chronological order by `GET /api/v1/cases/{case_id}/events`.

| Event type | Details object |
|---|---|
| `case_created` | `{"title": "<title>", "status": "open", "priority": "<priority>"}` |
| `report_added` | `{"report_id": <report id>}` |
| `case_assigned` | `{"previous_assigned_moderator_id": <id or null>, "assigned_moderator_id": <id>}` |
| `case_unassigned` | `{"previous_assigned_moderator_id": <id>, "assigned_moderator_id": null}` |
| `status_changed` | `{"previous_status": "<status>", "new_status": "<status>"}` |
| `priority_changed` | `{"previous_priority": "<priority>", "new_priority": "<priority>"}` |

- Each event records the case ID, the acting moderator ID and a UTC
  `created_at` timestamp.
- Reading resources, note operations and evidence operations create no case
  events.
- Rejected requests, failed requests and no-op operations create no event.
- Events are append-only through the application and API; there is no endpoint
  to create, edit or delete an event. This is not a database-level immutability
  guarantee; direct database operators can still modify rows.

## API Endpoint Reference

All endpoints below require an active authenticated moderator using
`Authorization: Bearer <access_token>`. Request bodies are JSON and reject
unknown fields. Path IDs are integers; zero or negative path IDs reach the
service and return `404`. Successful mutations return the created or updated
resource.

| Method | Path | Request body | Success |
|---|---|---|---|
| `POST` | `/api/v1/reports/{report_id}/notes` | `{"content": "<nonblank text>"}` | `201`, created note |
| `GET` | `/api/v1/reports/{report_id}/notes` | none | `200`, notes oldest first |
| `GET` | `/api/v1/notes/{note_id}` | none | `200`, one note |
| `POST` | `/api/v1/reports/{report_id}/evidence` | `{"evidence_type": "url" \| "text_reference" \| "external_reference", "reference": "<nonblank text>", "description": "<nonblank text>"}` | `201`, created evidence record |
| `GET` | `/api/v1/reports/{report_id}/evidence` | none | `200`, evidence oldest first |
| `GET` | `/api/v1/evidence/{evidence_id}` | none | `200`, one evidence record |
| `POST` | `/api/v1/cases` | `{"title": "<nonblank text>", "description": "<nonblank text or null>", "priority": "low" \| "normal" \| "high" \| "critical"}`; `description` and `priority` are optional | `201`, created case |
| `GET` | `/api/v1/cases` | none | `200`, all cases newest first |
| `GET` | `/api/v1/cases/{case_id}` | none | `200`, one case |
| `POST` | `/api/v1/cases/{case_id}/reports` | `{"report_id": <positive integer>}` | `201`, report association |
| `PATCH` | `/api/v1/cases/{case_id}/assignment` | `{"target_moderator_id": <positive integer>}` | `200`, updated case |
| `DELETE` | `/api/v1/cases/{case_id}/assignment` | none | `200`, updated case |
| `PATCH` | `/api/v1/cases/{case_id}/status` | `{"status": "open" \| "investigating" \| "pending_review" \| "resolved" \| "closed"}` | `200`, updated case |
| `PATCH` | `/api/v1/cases/{case_id}/priority` | `{"priority": "low" \| "normal" \| "high" \| "critical"}` | `200`, updated case |
| `GET` | `/api/v1/cases/{case_id}/events` | none | `200`, case events chronological |

Common error responses are `401` for missing, invalid, expired or orphaned
tokens, `403` for inactive moderators or unauthorized assignments, `404` for
missing records, `409` for workflow conflicts, `422` for malformed input and
`500` for unexpected server failures. See
[API error response policy](#7-api-error-response-policy) for details.

## Workflow Example

Assume the caller has a valid access token for active moderator `2001`
(`mod_sarah`) and that seeded report `5001` exists in `pending` status with no
assigned moderator. Every response includes UTC timestamps.

1. Create a case:

   ```text
   POST /api/v1/cases
   Authorization: Bearer <token>
   {"title": "Coordinated abuse investigation", "description": "Review related reports.", "priority": "normal"}
   -> 201 with case id 6001, status "open", priority "normal", assigned_moderator_id null, created_by_moderator_id 2001
   ```

   Event: `case_created` with title, `open` status and `normal` priority.

2. Add report `5001` to case `6001`:

   ```text
   POST /api/v1/cases/6001/reports
   {"report_id": 5001}
   -> 201 with the report association (added_by_moderator_id 2001)
   ```

   Event: `report_added` with `{"report_id": 5001}`. Report `5001` remains
   `pending` and unassigned.

3. Add a note and evidence to report `5001`:

   ```text
   POST /api/v1/reports/5001/notes
   {"content": "Observed a repeated pattern across related reports."}
   -> 201

   POST /api/v1/reports/5001/evidence
   {"evidence_type": "url", "reference": "https://evidence.invalid/report/5001", "description": "Reference to a fictional evidence resource."}
   -> 201
   ```

   Neither call creates a case event.

4. Assign the case to moderator `2001`:

   ```text
   PATCH /api/v1/cases/6001/assignment
   {"target_moderator_id": 2001}
   -> 200 with assigned_moderator_id 2001
   ```

   Event: `case_assigned` from `null` to `2001`.

5. Move the case to `investigating` and set priority to `high`:

   ```text
   PATCH /api/v1/cases/6001/status
   {"status": "investigating"}
   -> 200

   PATCH /api/v1/cases/6001/priority
   {"priority": "high"}
   -> 200
   ```

   Events: `status_changed` from `open` to `investigating`, then
   `priority_changed` from `normal` to `high`.

6. Read the results:

   ```text
   GET /api/v1/cases/6001
   GET /api/v1/cases/6001/events
   GET /api/v1/reports/5001
   GET /api/v1/reports/5001/notes
   GET /api/v1/reports/5001/evidence
   ```

   The case has status `investigating`, priority `high` and assignee `2001`.
   Its event history has these five events in order: `case_created`,
   `report_added`, `case_assigned`, `status_changed`, `priority_changed`.
   Report `5001` is still `pending` and unassigned.

If moderator `2001` later submits
`POST /api/v1/reports/5001/moderation` with a decision such as `warning`, the
report's moderation status and moderation action history change according to
the existing moderation workflow. Case `6001` keeps its status, priority,
assignee, associations, notes, evidence and five-event history. Closing the
case later requires a permitted transition and at least one associated report,
and still does not itself change report moderation state.

## Security and Transaction Guarantees

### 1. Authentication and actor identity source

Every investigation and case endpoint requires
`Authorization: Bearer <access_token>` for an active moderator. The shared
`get_current_moderator` dependency validates the HS256 token and reloads the
moderator row from the database on every request.

- A missing, malformed, invalid or expired token returns `401` with
  `WWW-Authenticate: Bearer`.
- A token whose moderator no longer exists returns `401`.
- A token for an inactive moderator returns `403`.
- The actor ID used by services and recorded in case events comes only from
  `current_moderator.id`.

Request schemas use `extra="forbid"`. Client-supplied actor, creator,
assignee, event, ID and timestamp fields are rejected with `422` where they are
not part of the operation. Query parameters and HTTP headers that claim a
different moderator are ignored; they cannot change the authenticated actor or
the persisted event attribution.

### 2. Role-based assignment restrictions

Assignment permissions are enforced in `case_management_service`, not in the
route:

- A regular moderator may assign an unassigned case to themselves and may
  unassign their own case.
- A regular moderator cannot assign a case to another moderator, take over
  another moderator's case, or unassign another moderator's case.
- Senior moderators and administrators may assign, reassign, take over and
  unassign cases independently of the current assignee.
- An inactive authenticated actor is rejected with `403`.
- A missing target moderator returns `404`.
- An inactive target moderator returns `409`.
- Assigning the current assignee and unassigning an unassigned case are no-ops
  and create no event.

The assignment request supplies only `target_moderator_id`; the role is read
from the authenticated moderator's database row.

### 3. Service-level authorization

The case-management service is authoritative for the permission matrix,
status transitions, assignment ownership and inactive-actor checks. Routes
validate HTTP shape and map service exceptions to status codes; they do not
reimplement these rules.

Notes, evidence and cases can be created by any active moderator, and notes and
evidence can be added to any existing report. There is no per-report ownership
restriction for those operations in this milestone. Creating a case records the
authenticated moderator as its creator.

Direct service calls cannot bypass the role and ownership rules: a caller that
passes an actor ID still receives the same authorization, existence and
active-status checks. However, a direct service call is not an authentication
boundary. The service trusts that its caller obtained the actor ID from an
authenticated request. Internal callers must uphold that contract; the HTTP
dependency is what proves who the actor is.

### 4. Transaction ownership and atomicity

`get_session` creates one session per request and closes it when the request
finishes. It never commits or rolls back. The investigation and case routes own
the request-level transaction: each successful mutation calls `commit()` once
after the service returns. Services and repositories only add and flush; they
never commit, roll back or close the caller's session.

The six multi-step case operations are atomic:

1. Create a case and its `case_created` event.
2. Associate a report and its `report_added` event.
3. Assign a case and its `case_assigned` event.
4. Unassign a case and its `case_unassigned` event.
5. Change status and its `status_changed` event.
6. Change priority and its `priority_changed` event.

If event creation fails after the state change, the request returns a generic
`500` and the dependency closes the session without committing, so the state
change and event are both rolled back. If the state write fails, no event is
recorded. Note and evidence creation likewise commit once on success and leave
no row on failure. A failed request does not poison the next request because
each request receives a new session.

The existing moderation workflow remains a deliberate exception: it owns its
internal `session.begin()` transaction, while session creation and closing
still belong to the caller.

### 5. Append-only case event behavior

Case events are created only by successful service mutations. Rejected and
no-op operations create no event, and the repositories expose no update or
delete function for events. The API exposes only a read endpoint for event
history.

This is an application-level guarantee. A database administrator or another
process with direct database access can still modify or delete rows; the
schema itself does not prevent that.

### 6. Evidence reference handling

Evidence records accept `url`, `text_reference` or `external_reference`.
`reference` and `description` must contain non-whitespace text and are stored
verbatim as untrusted text.

The API does not fetch, resolve, preview, download or execute a reference. It
makes no outbound HTTP or DNS request for a URL. Responses are JSON, not HTML,
so the API does not render stored text as markup. Clients that display
evidence must treat it as untrusted data. No file-upload or content-sniffing
path exists in this milestone.

### 7. API error response policy

| Situation | Status |
|---|---|
| Missing, invalid or expired token; moderator no longer exists | `401` with `WWW-Authenticate: Bearer` |
| Inactive authenticated moderator | `403` |
| Assignment authorization failure | `403` |
| Missing case, report, note, evidence or target moderator | `404` |
| Invalid transition, duplicate or cross-case report association, resolve/close without a report, inactive target, invalid service input | `409` |
| Malformed JSON, blank required text, invalid enum value, extra field, wrong type, non-positive `report_id` or `target_moderator_id` in a request body | `422` |
| Unexpected server or database failure | `500` |

Path IDs are parsed as integers. Zero and negative path IDs reach the service
and return `404` with no database side effects; non-positive body IDs are
rejected by the schema with `422`. Known service errors return their own
`detail` message. Unexpected exceptions
are not translated: FastAPI returns the plain body `Internal Server Error`
without a traceback, SQL statement, file path, configuration value or
exception text. For example, if two requests race past the duplicate-report
pre-check, the database unique constraint still prevents a second association,
but the race surfaces as a generic `500` rather than a `409`.

The OpenAPI contract documents the bearer security requirement and the
`401`/`403`/`404`/`409`/`422`/`500` responses for the operations where they
apply.

### 8. Known limitations

- Internal service invocation trusts the actor ID supplied by its caller. The
  service enforces permissions for that ID, but only the HTTP authentication
  dependency proves that the caller is that moderator.
- There is no rate limiting, refresh-token flow, token denylist or immediate
  token revocation. A token remains valid until it expires, unless its
  moderator is deleted or deactivated and the row is re-checked per request.
- There is no optimistic locking or row-level coordination for concurrent case
  updates. Concurrent assignment or status requests can both pass validation;
  the final committed state is last-write-wins, and each successful request
  records its own event.
- Append-only event behavior is enforced by the application and repository
  API, not by a database trigger or privilege separation.
- Evidence references are not fetched or verified for reachability, safety or
  content. Storing a URL does not imply that the resource exists or is
  trustworthy.
- Notes and evidence have no per-report ownership rule; any active moderator
  can add them to any existing report.
- There is no API endpoint that lists a case's associated reports directly and
  no operation to remove or transfer a report association; report IDs
  associated with a case are recorded in its `report_added` events.
- The role model comes from moderator rows; there is no role-management API.
- The standard suite uses SQLite. Live PostgreSQL behavior is covered only
  when the opt-in `TRUST_SAFETY_TEST_POSTGRESQL_URL` suite is configured.

These are application-level guarantees for the implemented operations. They do
not replace deployment controls such as network access, database privileges,
secret management, monitoring, backups or rate limiting.
