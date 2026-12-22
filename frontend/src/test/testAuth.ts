import { vi } from "vitest";
import { setToken } from "../services/auth/authStorage";
import { makeReport, makeUser } from "./testFixtures";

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
