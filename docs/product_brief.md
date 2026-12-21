# Product Brief

## 1. Product Overview

The Trust & Safety Operations Platform is an internal web application for teams that receive, investigate and resolve user reports. It replaces the usual patchwork of spreadsheets, shared inboxes and disconnected moderation tools with a single system: a report queue, a user investigation view, a record of every enforcement decision and an audit trail behind all of it.

It solves the problem of moderation work being fast-moving but poorly recorded. The platform keeps the operational speed of a queue while producing the consistent, auditable history that Trust & Safety teams are asked to justify internally and externally.

## 2. Problem Statement

Trust & Safety teams at growing platforms are expected to handle a workload that grows faster than headcount. In practice they struggle with:

- Large volumes of reports arriving through inconsistent channels.
- Repeat offenders who are difficult to identify because their history is scattered.
- Inconsistent decisions, because moderators cannot see relevant prior context.
- Investigations managed manually in spreadsheets and chat threads.
- Little visibility into how long cases take or where they get stuck.
- Weak enforcement history, making appeals and audits hard to answer.
- Delays in resolving reports, which turns safety incidents into trust incidents.

The result is moderation that is slow, hard to defend and hard to improve.

## 3. Target Users

- **Moderator:** Reviews incoming reports, investigates the reported account, and records first-line decisions. Needs a clear queue and full context on one screen.
- **Senior Moderator:** Handles escalations and contested or complex cases, reviews moderator quality, and sets precedent. Needs the ability to see the whole case and override or escalate.
- **Administrator:** Manages moderators, roles and platform configuration. Ensures process is followed and access is controlled. Needs reliable records of who did what.
- **Trust & Safety Analyst:** Examines report trends, enforcement patterns and resolution times, and proposes policy or tooling changes. Needs data, not anecdotes.

## 4. Core Features

Implemented capabilities:

- **User and moderation history:** View an account's profile, current status and warning, suspension and ban history. Full account administration is not implemented.
- **Report management:** Receive reports with category, severity, description and status; list reports, filter them by status and view reports for a user.
- **Moderation actions:** Apply warnings, suspensions, bans or dismissals with an explicit reason, linked to the report and recorded as an append-only action history. Report assignment happens as part of the same moderation workflow.
- **Investigation notes:** Attach append-only, moderator-authored notes to a report, with author identity taken from the authenticated moderator.
- **Evidence references:** Attach append-only `url`, `text_reference` or `external_reference` records to a report. References are stored as untrusted text and are never fetched or resolved.
- **Case management:** Group reports into tracked investigation cases, assign or unassign active moderators under role rules, move cases through permitted status transitions, change priority and read an append-only case event history. Cases are managed independently from report moderation decisions.
- **Audit records:** Chronological, append-only moderation action history per user and case event history per case, each attributing every recorded action to a moderator.

Planned capabilities (not implemented yet):

- **Analytics:** Report volumes, category distribution, enforcement rates, repeat offenders and resolution times.
- **AI assistance (later):** Help prioritize reports, surface similar past cases and draft summaries for human review. AI never takes the final decision.
- **User management and account administration**, appeal workflows, notifications and broader frontend tooling.

## 5. Current MVP Scope

The implemented backend lets a moderator complete a single-report review cycle and a multi-report investigation workflow without leaving the API:

1. View users and their moderation history.
2. View submitted reports and review a single report in detail.
3. Process a pending report through the moderation workflow: assign the acting moderator, record a decision with a reason and append the audit action atomically.
4. View a user's moderation history after the decision.
5. Create an investigation case, associate existing reports, record notes and evidence references, assign the case under role permissions, update status and priority, and read the complete event history.

Reports represent incoming allegations. Cases group one or more reports for investigation. Notes and evidence support the investigation of a report. Moderation actions record enforcement decisions on the report's reported user. Case operations do not change report status or moderation history, and moderation decisions do not change case status, priority, assignee, events, notes, evidence or report associations.

Postponed until after the current backend scope: analytics dashboards, AI assistance, appeals workflow, notifications, advanced role management, bulk actions, a web frontend, and anything beyond basic assignment, decision, investigation and case management.

## 6. Technology Stack

| Technology | Purpose | Status |
|---|---|---|
| Python | Core backend programming | In use |
| FastAPI | REST API development | In use |
| PostgreSQL | Production-style relational database | Supported runtime database; live verification is opt-in |
| SQLite | Default local development and test database | In use |
| SQLAlchemy | Database modelling and integration | In use |
| Alembic | Versioned schema migrations | In use |
| unittest | Automated testing | In use |
| React | Frontend | Planned, not implemented |
| TypeScript | Type-safe frontend development | Planned, not implemented |
| Docker | Application packaging and deployment | Planned, not implemented |
| LLM APIs | AI moderation assistance | Planned for a later milestone, not implemented |

Technologies are introduced when the milestone that requires them begins, not before.

## 7. Success Criteria

The project is successful when:

- A moderator can take a pending report through review and record a decision end-to-end on seed data.
- Every enforcement action is attributable to a moderator, a report and a timestamp (audit trail).
- A user's moderation history is visible before a decision is made.
- The backend is covered by automated tests and documented through the API schema.
- A new developer can clone the repository, run it and understand the architecture from the documentation.
- The author can explain and defend every design decision in an interview.

## 8. Limitations

- All data is **fictional and synthetic**. No real Bigo Live user information, internal company data or confidential moderation procedures are used.
- This is an independent portfolio project, not a production Trust & Safety system.
- It does not implement legal, privacy or regulatory compliance requirements.
- Authentication and authorization will be simplified for demonstration purposes.
