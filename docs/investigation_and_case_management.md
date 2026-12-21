# Investigation and Case Management

The investigation note, report evidence and case-management API was added in
Sprint 6. The endpoint inventory and request examples live in
[README.md](../README.md#investigation-and-case-management-api). This document
records the security and transaction guarantees that the API currently
enforces and the limits of those guarantees.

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
- The role model comes from moderator rows; there is no role-management API.
- The standard suite uses SQLite. Live PostgreSQL behavior is covered only
  when the opt-in `TRUST_SAFETY_TEST_POSTGRESQL_URL` suite is configured.

These are application-level guarantees for the implemented operations. They do
not replace deployment controls such as network access, database privileges,
secret management, monitoring, backups or rate limiting.
