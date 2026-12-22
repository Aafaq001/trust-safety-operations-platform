import { vi } from "vitest";
import { setToken } from "../services/auth/authStorage";
import {
  makeCase,
  makeCaseEvent,
  makeInvestigationNote,
  makeModerationAction,
  makeReport,
  makeReportEvidence,
  makeUser,
} from "./testFixtures";

export const TEST_SESSION_TOKEN = "test-session-token";
export const TEST_MODERATOR = {
  id: 2001,
  username: "mod_sarah",
  display_name: "Sarah Khan",
  email: "sarah.khan@example.com",
  role: "moderator",
  is_active: true,
  created_at: "2026-08-01T09:00:00Z",
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

export function establishAuthenticatedSession() {
  if (!setToken(TEST_SESSION_TOKEN)) {
    throw new Error("Unable to seed the test session token.");
  }
}

export function mockAuthenticatedFetch() {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const parsedUrl = new URL(url, "http://localhost");

    if (parsedUrl.pathname === "/api/v1/moderators") {
      return new Response(JSON.stringify([TEST_MODERATOR]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (parsedUrl.pathname === "/api/v1/reports") {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    const reportNotesMatch = /^\/api\/v1\/reports\/([1-9]\d*)\/notes$/.exec(
      parsedUrl.pathname,
    );
    if (reportNotesMatch) {
      const reportId = Number(reportNotesMatch[1]);
      return jsonResponse([
        makeInvestigationNote({ report_id: reportId }),
      ]);
    }

    const reportEvidenceMatch =
      /^\/api\/v1\/reports\/([1-9]\d*)\/evidence$/.exec(parsedUrl.pathname);
    if (reportEvidenceMatch) {
      const reportId = Number(reportEvidenceMatch[1]);
      return jsonResponse([
        makeReportEvidence({ report_id: reportId }),
      ]);
    }

    const reportMatch = /^\/api\/v1\/reports\/([1-9]\d*)$/.exec(
      parsedUrl.pathname,
    );
    if (reportMatch) {
      const reportId = Number(reportMatch[1]);
      return new Response(JSON.stringify(makeReport({ id: reportId })), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (parsedUrl.pathname === "/api/v1/cases") {
      return jsonResponse([makeCase()]);
    }

    const caseEventsMatch = /^\/api\/v1\/cases\/([1-9]\d*)\/events$/.exec(
      parsedUrl.pathname,
    );
    if (caseEventsMatch) {
      const caseId = Number(caseEventsMatch[1]);
      return jsonResponse([
        makeCaseEvent({ case_id: caseId }),
        makeCaseEvent({
          id: 902,
          case_id: caseId,
          event_type: "report_added",
          details: { report_id: 101 },
          created_at: "2026-08-12T09:05:00Z",
        }),
      ]);
    }

    const caseMatch = /^\/api\/v1\/cases\/([1-9]\d*)$/.exec(parsedUrl.pathname);
    if (caseMatch) {
      const caseId = Number(caseMatch[1]);
      return jsonResponse(makeCase({ id: caseId }));
    }

    const userModerationHistoryMatch =
      /^\/api\/v1\/users\/([1-9]\d*)\/moderation-actions$/.exec(
        parsedUrl.pathname,
      );
    if (userModerationHistoryMatch) {
      const userId = Number(userModerationHistoryMatch[1]);
      return jsonResponse([makeModerationAction({ user_id: userId })]);
    }

    if (parsedUrl.pathname === "/api/v1/users") {
      return jsonResponse([makeUser()]);
    }

    const userMatch = /^\/api\/v1\/users\/([1-9]\d*)$/.exec(parsedUrl.pathname);
    if (userMatch) {
      const userId = Number(userMatch[1]);
      return new Response(
        JSON.stringify(makeUser({ id: userId, username: `user_${userId}` })),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    return new Response(JSON.stringify({ detail: "Unexpected request" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
