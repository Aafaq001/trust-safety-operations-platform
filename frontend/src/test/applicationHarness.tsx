import { render } from "@testing-library/react";
import { createMemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import { App } from "../app/App";
import { appRoutes } from "../app/router";
import type { Moderator } from "../features/auth/types/auth";
import type {
  CaseEvent,
  CaseReport,
  CaseStatus,
  InvestigationCase,
} from "../features/cases/types/case";
import {
  isCasePriority,
  isCaseStatus,
} from "../features/cases/types/case";
import type {
  InvestigationNote,
  ReportEvidence,
} from "../features/investigation/types/investigation";
import type { ModerationAction } from "../features/moderation-history/types/moderationAction";
import { isModerationDecision } from "../features/reports/types/moderation";
import type { Report } from "../features/reports/types/report";
import type { User } from "../features/users/types/user";
import { isValidEntityId } from "../lib/api/identifiers";
import { TEST_MODERATOR, jsonResponse } from "./testAuth";
import {
  makeCase,
  makeCaseEvent,
  makeCaseReport,
  makeInvestigationNote,
  makeModerationAction,
  makeReport,
  makeReportEvidence,
  makeUser,
} from "./testFixtures";

export interface SyntheticBackendData {
  reports: Report[];
  cases: InvestigationCase[];
  users: User[];
  moderators: Moderator[];
  investigationNotes: Record<number, InvestigationNote[]>;
  reportEvidence: Record<number, ReportEvidence[]>;
  caseEvents: Record<number, CaseEvent[]>;
  moderationActions: Record<number, ModerationAction[]>;
}

export interface SyntheticRequest {
  method: string;
  path: string;
  search: string;
  url: URL;
  headers: Headers;
  body: BodyInit | null | undefined;
}

export interface SyntheticFetchCall extends SyntheticRequest {
  pathWithSearch: string;
}

type Interceptor = (
  request: SyntheticRequest,
) => Response | Promise<Response> | undefined;

export function createSyntheticData(): SyntheticBackendData {
  return {
    reports: [
      makeReport({
        id: 101,
        reporter_id: 11,
        reported_user_id: 22,
        category: "harassment",
        description: "Synthetic report 101: repeated abusive messages.",
        severity: "high",
        status: "pending",
        assigned_moderator_id: null,
        created_at: "2026-08-10T09:30:00Z",
      }),
      makeReport({
        id: 102,
        reporter_id: 11,
        reported_user_id: 22,
        category: "spam",
        description: "Synthetic report 102: repeated promotional posts.",
        severity: "medium",
        status: "pending",
        assigned_moderator_id: 2001,
        created_at: "2026-08-11T09:00:00Z",
      }),
      makeReport({
        id: 103,
        reporter_id: 11,
        reported_user_id: 22,
        category: "abuse",
        description: "Synthetic report 103: resolved abuse report.",
        severity: "low",
        status: "resolved",
        assigned_moderator_id: 2002,
        created_at: "2026-08-14T09:00:00Z",
      }),
      makeReport({
        id: 104,
        reporter_id: 1001,
        reported_user_id: 1002,
        category: "fraud",
        description: "Synthetic report 104: fraudulent account activity.",
        severity: "critical",
        status: "under_review",
        assigned_moderator_id: 2001,
        created_at: "2026-08-13T09:00:00Z",
      }),
    ],
    cases: [
      makeCase({
        id: 456,
        title: "Coordinated harassment review",
        description: "Synthetic case 456 description.",
        status: "investigating",
        priority: "high",
        created_at: "2026-08-12T09:00:00Z",
        updated_at: "2026-08-12T09:20:00Z",
      }),
      makeCase({
        id: 457,
        title: "Synthetic critical fraud case",
        description: "Synthetic case 457 description.",
        status: "open",
        priority: "critical",
        created_at: "2026-08-13T09:00:00Z",
        updated_at: "2026-08-13T09:00:00Z",
      }),
    ],
    users: [
      makeUser({
        id: 11,
        username: "reporter_eleven",
        country: "United Kingdom",
        account_status: "active",
        warnings_count: 1,
        bans_count: 0,
        is_banned: false,
      }),
      makeUser({
        id: 22,
        username: "reported_twenty_two",
        country: "Canada",
        account_status: "restricted",
        warnings_count: 2,
        bans_count: 1,
        is_banned: true,
      }),
      makeUser({
        id: 1001,
        username: "synthetic_kai",
        country: "Germany",
        account_status: "active",
        warnings_count: 1,
        bans_count: 0,
        is_banned: false,
      }),
      makeUser({
        id: 1002,
        username: "synthetic_mira",
        country: "Spain",
        account_status: "suspended",
        warnings_count: 3,
        bans_count: 1,
        is_banned: true,
      }),
      makeUser({
        id: 1003,
        username: "synthetic_noah",
        country: "Japan",
        account_status: "active",
        warnings_count: 0,
        bans_count: 0,
        is_banned: false,
      }),
    ],
    moderators: [
      TEST_MODERATOR,
      {
        ...TEST_MODERATOR,
        id: 2002,
        username: "mod_daniel",
        display_name: "Daniel Diaz",
        email: "daniel.diaz@example.com",
      },
    ],
    investigationNotes: {
      101: [makeInvestigationNote()],
      102: [
        makeInvestigationNote({
          id: 702,
          report_id: 102,
          content: "Synthetic note for report 102 only.",
        }),
      ],
    },
    reportEvidence: {
      101: [makeReportEvidence()],
      102: [
        makeReportEvidence({
          id: 802,
          report_id: 102,
          reference: "https://example.com/evidence/2",
          description: "Synthetic evidence for report 102 only.",
        }),
      ],
    },
    caseEvents: {
      456: [
        makeCaseEvent(),
        makeCaseEvent({
          id: 902,
          case_id: 456,
          event_type: "report_added",
          details: { report_id: 101 },
          created_at: "2026-08-12T09:05:00Z",
        }),
        makeCaseEvent({
          id: 903,
          case_id: 456,
          event_type: "status_changed",
          details: { previous_status: "open", new_status: "investigating" },
          created_at: "2026-08-12T09:10:00Z",
        }),
        makeCaseEvent({
          id: 904,
          case_id: 456,
          event_type: "report_added",
          details: { report_id: 102 },
          created_at: "2026-08-12T09:15:00Z",
        }),
        makeCaseEvent({
          id: 905,
          case_id: 456,
          event_type: "priority_changed",
          details: { previous_priority: "normal", new_priority: "high" },
          created_at: "2026-08-12T09:20:00Z",
        }),
      ],
      457: [
        makeCaseEvent({
          id: 911,
          case_id: 457,
          details: { title: "Synthetic critical fraud case" },
        }),
      ],
    },
    moderationActions: {
      1001: [
        makeModerationAction({
          id: 301,
          user_id: 1001,
          report_id: 101,
          action: "warning",
          reason: "Synthetic warning for user 1001.",
          created_at: "2026-08-14T12:00:00Z",
        }),
        makeModerationAction({
          id: 302,
          user_id: 1001,
          report_id: null,
          action: "content_removed",
          reason: "Synthetic content removal for user 1001.",
          created_at: "2026-08-15T12:00:00Z",
        }),
      ],
      1002: [
        makeModerationAction({
          id: 303,
          user_id: 1002,
          report_id: 104,
          action: "ban",
          reason: "Synthetic ban for user 1002.",
          created_at: "2026-08-16T12:00:00Z",
        }),
      ],
      1003: [],
    },
  };
}

function findById<T extends { id: number }>(items: T[], id: number) {
  return items.find((item) => item.id === id);
}

function nextId(items: Array<{ id: number }>): number {
  return items.reduce((max, item) => Math.max(max, item.id), 0) + 1;
}

function parseJsonObjectBody(
  body: BodyInit | null | undefined,
): Record<string, unknown> | null {
  if (typeof body !== "string") {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}

const SYNTHETIC_EVIDENCE_TYPES = new Set([
  "url",
  "text_reference",
  "external_reference",
]);

const SYNTHETIC_STATUS_TRANSITIONS: Record<
  CaseStatus,
  readonly CaseStatus[]
> = {
  open: ["investigating"],
  investigating: ["pending_review", "resolved"],
  pending_review: ["investigating", "resolved"],
  resolved: ["investigating", "closed"],
  closed: ["investigating"],
};

const SYNTHETIC_ASSIGNMENT_OVERRIDE_ROLES = new Set([
  "senior_moderator",
  "administrator",
]);

export function createSyntheticApi(options: {
  data?: SyntheticBackendData;
  intercept?: Interceptor;
} = {}) {
  const data = options.data ?? createSyntheticData();
  const calls: SyntheticFetchCall[] = [];
  const unexpectedRequests: string[] = [];
  let nextCaseReportId = 951;
  const SYNTHETIC_WRITE_TIMESTAMP = "2026-08-18T12:00:00Z";

  function appendCaseEvent(
    caseId: number,
    eventType: string,
    details: Record<string, unknown>,
  ): CaseEvent {
    const allEvents = Object.values(data.caseEvents).flat();
    const event = makeCaseEvent({
      id: nextId(allEvents),
      case_id: caseId,
      moderator_id: TEST_MODERATOR.id,
      event_type: eventType,
      details,
      created_at: SYNTHETIC_WRITE_TIMESTAMP,
    });
    data.caseEvents[caseId] = [...(data.caseEvents[caseId] ?? []), event];
    return event;
  }

  function hasAssociatedReport(caseId: number): boolean {
    return (data.caseEvents[caseId] ?? []).some(
      (event) =>
        event.event_type === "report_added" &&
        isValidEntityId(event.details.report_id),
    );
  }

  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const rawUrl =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const url = new URL(rawUrl, "http://localhost");
      const method = (init?.method ?? "GET").toUpperCase();
      const headers = new Headers(init?.headers);
      const request: SyntheticRequest = {
        method,
        path: url.pathname,
        search: url.search,
        url,
        headers,
        body: init?.body,
      };
      calls.push({
        ...request,
        pathWithSearch: `${url.pathname}${url.search}`,
      });

      const intercepted = await options.intercept?.(request);
      if (intercepted) {
        return intercepted;
      }

      if (method === "GET" && request.path === "/api/v1/moderators") {
        return jsonResponse(data.moderators);
      }

      if (method === "GET" && request.path === "/api/v1/reports") {
        const status = url.searchParams.get("status");
        if (status !== null) {
          return jsonResponse(
            data.reports.filter((report) => report.status === status),
          );
        }
        return jsonResponse(data.reports);
      }

      const notesMatch = /^\/api\/v1\/reports\/([1-9]\d*)\/notes$/.exec(
        request.path,
      );
      if (method === "GET" && notesMatch) {
        const reportId = Number(notesMatch[1]);
        if (!findById(data.reports, reportId)) {
          return jsonResponse({ detail: "Report not found." }, 404);
        }
        return jsonResponse(data.investigationNotes[reportId] ?? []);
      }
      if (method === "POST" && notesMatch) {
        const reportId = Number(notesMatch[1]);
        if (!findById(data.reports, reportId)) {
          return jsonResponse({ detail: "Report not found." }, 404);
        }
        const body = parseJsonObjectBody(request.body);
        const content = body?.content;
        if (typeof content !== "string" || content.trim() === "") {
          return jsonResponse(
            {
              detail: [
                { loc: ["body", "content"], msg: "Field should not be blank" },
              ],
            },
            422,
          );
        }
        const allNotes = Object.values(data.investigationNotes).flat();
        const created = makeInvestigationNote({
          id: nextId(allNotes),
          report_id: reportId,
          moderator_id: TEST_MODERATOR.id,
          content,
          created_at: "2026-08-18T12:00:00Z",
        });
        data.investigationNotes[reportId] = [
          ...(data.investigationNotes[reportId] ?? []),
          created,
        ];
        return jsonResponse(created);
      }

      const evidenceMatch = /^\/api\/v1\/reports\/([1-9]\d*)\/evidence$/.exec(
        request.path,
      );
      if (method === "GET" && evidenceMatch) {
        const reportId = Number(evidenceMatch[1]);
        if (!findById(data.reports, reportId)) {
          return jsonResponse({ detail: "Report not found." }, 404);
        }
        return jsonResponse(data.reportEvidence[reportId] ?? []);
      }
      if (method === "POST" && evidenceMatch) {
        const reportId = Number(evidenceMatch[1]);
        if (!findById(data.reports, reportId)) {
          return jsonResponse({ detail: "Report not found." }, 404);
        }
        const body = parseJsonObjectBody(request.body);
        const evidenceType = body?.evidence_type;
        const reference = body?.reference;
        const description = body?.description;
        if (
          typeof evidenceType !== "string" ||
          !SYNTHETIC_EVIDENCE_TYPES.has(evidenceType)
        ) {
          return jsonResponse(
            {
              detail: [
                {
                  loc: ["body", "evidence_type"],
                  msg: "Invalid evidence type",
                },
              ],
            },
            422,
          );
        }
        if (typeof reference !== "string" || reference.trim() === "") {
          return jsonResponse(
            {
              detail: [
                { loc: ["body", "reference"], msg: "Field should not be blank" },
              ],
            },
            422,
          );
        }
        if (typeof description !== "string" || description.trim() === "") {
          return jsonResponse(
            {
              detail: [
                {
                  loc: ["body", "description"],
                  msg: "Field should not be blank",
                },
              ],
            },
            422,
          );
        }
        const allEvidence = Object.values(data.reportEvidence).flat();
        const created = makeReportEvidence({
          id: nextId(allEvidence),
          report_id: reportId,
          submitted_by_moderator_id: TEST_MODERATOR.id,
          evidence_type:
            evidenceType as ReportEvidence["evidence_type"],
          reference,
          description,
          created_at: "2026-08-18T12:00:00Z",
        });
        data.reportEvidence[reportId] = [
          ...(data.reportEvidence[reportId] ?? []),
          created,
        ];
        return jsonResponse(created);
      }

      const reportModerationMatch =
        /^\/api\/v1\/reports\/([1-9]\d*)\/moderation$/.exec(request.path);
      if (method === "POST" && reportModerationMatch) {
        const reportId = Number(reportModerationMatch[1]);
        const actor = findById(data.moderators, TEST_MODERATOR.id);
        if (!actor || !actor.is_active) {
          return jsonResponse(
            {
              detail:
                "Synthetic moderation inactive moderator detail that must stay hidden.",
            },
            403,
          );
        }
        const report = findById(data.reports, reportId);
        if (!report) {
          return jsonResponse(
            {
              detail:
                "Synthetic moderation missing report detail that must stay hidden.",
            },
            404,
          );
        }
        const body = parseJsonObjectBody(request.body);
        const decision = body?.decision;
        const reason = body?.reason;
        if (!isModerationDecision(decision)) {
          return jsonResponse(
            {
              detail: [
                {
                  loc: ["body", "decision"],
                  msg: "Synthetic moderation invalid decision detail that must stay hidden.",
                },
              ],
            },
            422,
          );
        }
        if (typeof reason !== "string" || reason.trim() === "") {
          return jsonResponse(
            {
              detail: [
                {
                  loc: ["body", "reason"],
                  msg: "Synthetic moderation blank reason detail that must stay hidden.",
                },
              ],
            },
            422,
          );
        }
        if (report.status !== "pending" || report.assigned_moderator_id !== null) {
          return jsonResponse(
            {
              detail:
                "Synthetic moderation ineligible report detail that must stay hidden.",
            },
            409,
          );
        }

        const createdAction = makeModerationAction({
          id: nextId(Object.values(data.moderationActions).flat()),
          user_id: report.reported_user_id,
          moderator_id: actor.id,
          report_id: report.id,
          action: decision,
          reason,
          created_at: SYNTHETIC_WRITE_TIMESTAMP,
        });
        report.assigned_moderator_id = actor.id;
        report.status = decision === "dismissal" ? "dismissed" : "resolved";
        data.moderationActions[report.reported_user_id] = [
          ...(data.moderationActions[report.reported_user_id] ?? []),
          createdAction,
        ];
        return jsonResponse({ report, action: createdAction });
      }

      const reportMatch = /^\/api\/v1\/reports\/([1-9]\d*)$/.exec(request.path);
      if (method === "GET" && reportMatch) {
        const report = findById(data.reports, Number(reportMatch[1]));
        return report
          ? jsonResponse(report)
          : jsonResponse({ detail: "Report not found." }, 404);
      }

      if (method === "GET" && request.path === "/api/v1/cases") {
        return jsonResponse(data.cases);
      }

      if (method === "POST" && request.path === "/api/v1/cases") {
        const body = parseJsonObjectBody(request.body);
        const title = body?.title;
        if (typeof title !== "string" || title.trim() === "") {
          return jsonResponse(
            {
              detail: [
                { loc: ["body", "title"], msg: "Field should not be blank" },
              ],
            },
            422,
          );
        }
        const rawDescription = body?.description;
        if (
          rawDescription !== undefined &&
          rawDescription !== null &&
          (typeof rawDescription !== "string" ||
            rawDescription.trim() === "")
        ) {
          return jsonResponse(
            {
              detail: [
                {
                  loc: ["body", "description"],
                  msg: "Field should not be blank",
                },
              ],
            },
            422,
          );
        }
        const description =
          typeof rawDescription === "string" ? rawDescription : null;
        const rawPriority = body?.priority;
        if (rawPriority !== undefined && !isCasePriority(rawPriority)) {
          return jsonResponse(
            {
              detail: [
                { loc: ["body", "priority"], msg: "Invalid case priority" },
              ],
            },
            422,
          );
        }
        const priority = rawPriority ?? "normal";
        const created = makeCase({
          id: nextId(data.cases),
          title,
          description,
          status: "open",
          priority,
          assigned_moderator_id: null,
          created_by_moderator_id: TEST_MODERATOR.id,
          created_at: SYNTHETIC_WRITE_TIMESTAMP,
          updated_at: SYNTHETIC_WRITE_TIMESTAMP,
        });
        data.cases.push(created);
        const allEvents = Object.values(data.caseEvents).flat();
        data.caseEvents[created.id] = [
          makeCaseEvent({
            id: nextId(allEvents),
            case_id: created.id,
            moderator_id: TEST_MODERATOR.id,
            event_type: "case_created",
            details: {
              title: created.title,
              status: created.status,
              priority: created.priority,
            },
            created_at: SYNTHETIC_WRITE_TIMESTAMP,
          }),
        ];
        return jsonResponse(created);
      }

      const caseReportsMatch = /^\/api\/v1\/cases\/([1-9]\d*)\/reports$/.exec(
        request.path,
      );
      if (method === "POST" && caseReportsMatch) {
        const caseId = Number(caseReportsMatch[1]);
        if (!findById(data.cases, caseId)) {
          return jsonResponse({ detail: "Case not found." }, 404);
        }
        const body = parseJsonObjectBody(request.body);
        const reportId = body?.report_id;
        if (typeof reportId !== "number" || !isValidEntityId(reportId)) {
          return jsonResponse(
            {
              detail: [
                {
                  loc: ["body", "report_id"],
                  msg: "Report ID must be a positive integer",
                },
              ],
            },
            422,
          );
        }
        if (!findById(data.reports, reportId)) {
          return jsonResponse({ detail: "Report not found." }, 404);
        }
        const existingEvents = data.caseEvents[caseId] ?? [];
        const alreadyAssociated = existingEvents.some(
          (event) =>
            event.event_type === "report_added" &&
            event.details.report_id === reportId,
        );
        if (alreadyAssociated) {
          return jsonResponse(
            { detail: "Report is already associated with this case." },
            409,
          );
        }
        const created: CaseReport = makeCaseReport({
          id: nextCaseReportId++,
          case_id: caseId,
          report_id: reportId,
          added_by_moderator_id: TEST_MODERATOR.id,
          added_at: SYNTHETIC_WRITE_TIMESTAMP,
        });
        const allEvents = Object.values(data.caseEvents).flat();
        data.caseEvents[caseId] = [
          ...existingEvents,
          makeCaseEvent({
            id: nextId(allEvents),
            case_id: caseId,
            moderator_id: TEST_MODERATOR.id,
            event_type: "report_added",
            details: { report_id: reportId },
            created_at: SYNTHETIC_WRITE_TIMESTAMP,
          }),
        ];
        return jsonResponse(created);
      }

      const caseAssignmentMatch =
        /^\/api\/v1\/cases\/([1-9]\d*)\/assignment$/.exec(request.path);
      if (method === "PATCH" && caseAssignmentMatch) {
        const caseId = Number(caseAssignmentMatch[1]);
        const caseItem = findById(data.cases, caseId);
        if (!caseItem) {
          return jsonResponse({ detail: "Case not found." }, 404);
        }
        const body = parseJsonObjectBody(request.body);
        const targetModeratorId = body?.target_moderator_id;
        if (
          typeof targetModeratorId !== "number" ||
          !isValidEntityId(targetModeratorId)
        ) {
          return jsonResponse(
            {
              detail: [
                {
                  loc: ["body", "target_moderator_id"],
                  msg: "Moderator ID must be a positive integer",
                },
              ],
            },
            422,
          );
        }
        const targetModerator = findById(data.moderators, targetModeratorId);
        if (!targetModerator) {
          return jsonResponse(
            { detail: "Synthetic assignment missing moderator detail." },
            404,
          );
        }
        if (!targetModerator.is_active) {
          return jsonResponse(
            {
              detail:
                "Synthetic assignment inactive target detail that must stay hidden.",
            },
            409,
          );
        }
        const currentAssignedId = caseItem.assigned_moderator_id;
        if (!SYNTHETIC_ASSIGNMENT_OVERRIDE_ROLES.has(TEST_MODERATOR.role)) {
          if (currentAssignedId === null) {
            if (targetModerator.id !== TEST_MODERATOR.id) {
              return jsonResponse(
                {
                  detail:
                    "Synthetic assignment forbidden detail that must stay hidden.",
                },
                403,
              );
            }
          } else if (currentAssignedId === TEST_MODERATOR.id) {
            if (targetModerator.id !== TEST_MODERATOR.id) {
              return jsonResponse(
                {
                  detail:
                    "Synthetic reassignment forbidden detail that must stay hidden.",
                },
                403,
              );
            }
          } else {
            return jsonResponse(
              {
                detail:
                  "Synthetic takeover forbidden detail that must stay hidden.",
              },
              403,
            );
          }
        }
        if (targetModerator.id === currentAssignedId) {
          return jsonResponse(caseItem);
        }
        caseItem.assigned_moderator_id = targetModerator.id;
        caseItem.updated_at = SYNTHETIC_WRITE_TIMESTAMP;
        appendCaseEvent(caseId, "case_assigned", {
          previous_assigned_moderator_id: currentAssignedId,
          assigned_moderator_id: targetModerator.id,
        });
        return jsonResponse(caseItem);
      }

      if (method === "DELETE" && caseAssignmentMatch) {
        const caseId = Number(caseAssignmentMatch[1]);
        const caseItem = findById(data.cases, caseId);
        if (!caseItem) {
          return jsonResponse({ detail: "Case not found." }, 404);
        }
        const currentAssignedId = caseItem.assigned_moderator_id;
        if (currentAssignedId === null) {
          return jsonResponse(caseItem);
        }
        if (
          !SYNTHETIC_ASSIGNMENT_OVERRIDE_ROLES.has(TEST_MODERATOR.role) &&
          currentAssignedId !== TEST_MODERATOR.id
        ) {
          return jsonResponse(
            {
              detail:
                "Synthetic unassignment forbidden detail that must stay hidden.",
            },
            403,
          );
        }
        caseItem.assigned_moderator_id = null;
        caseItem.updated_at = SYNTHETIC_WRITE_TIMESTAMP;
        appendCaseEvent(caseId, "case_unassigned", {
          previous_assigned_moderator_id: currentAssignedId,
          assigned_moderator_id: null,
        });
        return jsonResponse(caseItem);
      }

      const caseStatusMatch = /^\/api\/v1\/cases\/([1-9]\d*)\/status$/.exec(
        request.path,
      );
      if (method === "PATCH" && caseStatusMatch) {
        const caseId = Number(caseStatusMatch[1]);
        const caseItem = findById(data.cases, caseId);
        if (!caseItem) {
          return jsonResponse({ detail: "Case not found." }, 404);
        }
        const body = parseJsonObjectBody(request.body);
        const status = body?.status;
        if (typeof status !== "string" || !isCaseStatus(status)) {
          return jsonResponse(
            {
              detail: [
                { loc: ["body", "status"], msg: "Invalid case status" },
              ],
            },
            422,
          );
        }
        if (status === caseItem.status) {
          return jsonResponse(caseItem);
        }
        const allowedTransitions =
          SYNTHETIC_STATUS_TRANSITIONS[caseItem.status];
        if (!allowedTransitions.includes(status)) {
          return jsonResponse(
            {
              detail:
                "Synthetic invalid status transition detail that must stay hidden.",
            },
            409,
          );
        }
        if (
          (status === "resolved" || status === "closed") &&
          !hasAssociatedReport(caseId)
        ) {
          return jsonResponse(
            {
              detail:
                "Synthetic missing associated report detail that must stay hidden.",
            },
            409,
          );
        }
        const previousStatus = caseItem.status;
        caseItem.status = status;
        caseItem.updated_at = SYNTHETIC_WRITE_TIMESTAMP;
        appendCaseEvent(caseId, "status_changed", {
          previous_status: previousStatus,
          new_status: status,
        });
        return jsonResponse(caseItem);
      }

      const casePriorityMatch = /^\/api\/v1\/cases\/([1-9]\d*)\/priority$/.exec(
        request.path,
      );
      if (method === "PATCH" && casePriorityMatch) {
        const caseId = Number(casePriorityMatch[1]);
        const caseItem = findById(data.cases, caseId);
        if (!caseItem) {
          return jsonResponse({ detail: "Case not found." }, 404);
        }
        const body = parseJsonObjectBody(request.body);
        const priority = body?.priority;
        if (typeof priority !== "string" || !isCasePriority(priority)) {
          return jsonResponse(
            {
              detail: [
                { loc: ["body", "priority"], msg: "Invalid case priority" },
              ],
            },
            422,
          );
        }
        if (priority === caseItem.priority) {
          return jsonResponse(caseItem);
        }
        const previousPriority = caseItem.priority;
        caseItem.priority = priority;
        caseItem.updated_at = SYNTHETIC_WRITE_TIMESTAMP;
        appendCaseEvent(caseId, "priority_changed", {
          previous_priority: previousPriority,
          new_priority: priority,
        });
        return jsonResponse(caseItem);
      }

      const caseEventsMatch = /^\/api\/v1\/cases\/([1-9]\d*)\/events$/.exec(
        request.path,
      );
      if (method === "GET" && caseEventsMatch) {
        const caseId = Number(caseEventsMatch[1]);
        if (!findById(data.cases, caseId)) {
          return jsonResponse({ detail: "Case not found." }, 404);
        }
        return jsonResponse(data.caseEvents[caseId] ?? []);
      }

      const caseMatch = /^\/api\/v1\/cases\/([1-9]\d*)$/.exec(request.path);
      if (method === "GET" && caseMatch) {
        const caseItem = findById(data.cases, Number(caseMatch[1]));
        return caseItem
          ? jsonResponse(caseItem)
          : jsonResponse({ detail: "Case not found." }, 404);
      }

      if (method === "GET" && request.path === "/api/v1/users") {
        return jsonResponse(data.users);
      }

      const moderationMatch =
        /^\/api\/v1\/users\/([1-9]\d*)\/moderation-actions$/.exec(
          request.path,
        );
      if (method === "GET" && moderationMatch) {
        const userId = Number(moderationMatch[1]);
        if (!findById(data.users, userId)) {
          return jsonResponse({ detail: "User not found." }, 404);
        }
        return jsonResponse(data.moderationActions[userId] ?? []);
      }

      const userMatch = /^\/api\/v1\/users\/([1-9]\d*)$/.exec(request.path);
      if (method === "GET" && userMatch) {
        const user = findById(data.users, Number(userMatch[1]));
        return user
          ? jsonResponse(user)
          : jsonResponse({ detail: "User not found." }, 404);
      }

      const requestLabel = `${method} ${request.path}${request.search}`;
      unexpectedRequests.push(requestLabel);
      return jsonResponse({ detail: "Unexpected request" }, 500);
    },
  );

  vi.stubGlobal("fetch", fetchMock);

  return {
    data,
    fetchMock,
    calls,
    unexpectedRequests,
    countCalls(
      method: string,
      path: string,
      search = "",
    ): number {
      return calls.filter(
        (call) =>
          call.method === method &&
          call.path === path &&
          call.search === search,
      ).length;
    },
    callsFor(path: string): SyntheticFetchCall[] {
      return calls.filter((call) => call.path === path);
    },
  };
}

export function renderApplication(initialEntries: string[] = ["/"]) {
  const router = createMemoryRouter(appRoutes, { initialEntries });
  const renderResult = render(<App router={router} />);
  return { router, ...renderResult };
}
