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

- **User management:** View an account's profile, current status, and full warning, suspension and ban history.
- **Report management:** Receive reports with category, severity, description and status; filter and prioritize them.
- **Case management:** Turn reports into tracked cases, assign them to moderators, record investigation notes, and track status and resolution time.
- **Moderation actions:** Apply warnings, suspensions and bans with an explicit reason, linked to the report and case that justified them.
- **Audit logs:** A chronological, immutable record of every significant action and who took it.
- **Analytics:** Report volumes, category distribution, enforcement rates, repeat offenders and resolution times.
- **AI assistance (later):** Help prioritize reports, surface similar past cases and draft summaries for human review. AI never takes the final decision.

## 5. Initial MVP Scope

The first functional version must let a moderator complete one full review cycle without leaving the system:

1. View users and their moderation history.
2. View submitted reports.
3. Review a single report in detail.
4. Assign a report to a moderator.
5. Record a moderation decision (with reason).
6. View a user's moderation history after the decision.

Postponed until after the MVP: analytics dashboards, AI assistance, appeals workflow, notifications, advanced role management, bulk actions, and anything beyond basic assignment and decision.

## 6. Technology Stack

| Technology | Purpose |
|---|---|
| Python | Core backend programming |
| FastAPI | REST API development |
| PostgreSQL | Production-style relational database |
| SQLAlchemy | Database modelling and integration |
| pytest | Automated testing |
| React | Frontend |
| TypeScript | Type-safe frontend development |
| Docker | Application packaging and deployment |
| LLM APIs | AI moderation assistance (later milestone) |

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
