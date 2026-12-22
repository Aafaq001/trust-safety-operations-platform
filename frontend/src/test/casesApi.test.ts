import { describe, expect, it, vi } from "vitest";
import { casesApi } from "../features/cases/api/casesApi";
import { CASE_STATUSES } from "../features/cases/types/case";
import type { CasePriority } from "../features/cases/types/case";
import { ApiContractError, ApiError, ApiNetworkError } from "../lib/api/apiError";
import { establishAuthenticatedSession, jsonResponse } from "./testAuth";
import { makeCase, makeCaseEvent } from "./testFixtures";

function installFetchMock() {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function calledRequest(fetchMock: ReturnType<typeof installFetchMock>) {
  const [input, init] = fetchMock.mock.calls[0];
  return {
    url: new URL(String(input)),
    init: init ?? {},
    headers: new Headers(init?.headers),
  };
}

describe("casesApi", () => {
  it("lists cases in server order with bearer authentication", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const cases = [
      makeCase({ id: 2, title: "Newest case" }),
      makeCase({ id: 1, title: "Older case" }),
    ];
    fetchMock.mockResolvedValueOnce(jsonResponse(cases));

    await expect(casesApi.listCases()).resolves.toEqual(cases);

    const { url, init, headers } = calledRequest(fetchMock);
    expect(url.toString()).toBe("http://127.0.0.1:8000/api/v1/cases");
    expect(init.method).toBe("GET");
    expect(headers.get("Authorization")).toBe("Bearer test-session-token");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("gets a case by ID including nullable fields", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const investigationCase = makeCase({
      id: 42,
      description: null,
      assigned_moderator_id: null,
    });
    fetchMock.mockResolvedValueOnce(jsonResponse(investigationCase));

    await expect(casesApi.getCase(42)).resolves.toEqual(investigationCase);

    const { url, init, headers } = calledRequest(fetchMock);
    expect(url.toString()).toBe("http://127.0.0.1:8000/api/v1/cases/42");
    expect(init.method).toBe("GET");
    expect(headers.get("Authorization")).toBe("Bearer test-session-token");
  });

  it("gets case events in server order with details objects", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const events = [
      makeCaseEvent({ id: 1 }),
      makeCaseEvent({
        id: 2,
        event_type: "report_added",
        details: { report_id: 5001 },
      }),
    ];
    fetchMock.mockResolvedValueOnce(jsonResponse(events));

    await expect(casesApi.getCaseEvents(456)).resolves.toEqual(events);

    const { url, init, headers } = calledRequest(fetchMock);
    expect(url.toString()).toBe(
      "http://127.0.0.1:8000/api/v1/cases/456/events",
    );
    expect(init.method).toBe("GET");
    expect(headers.get("Authorization")).toBe("Bearer test-session-token");
  });

  it("returns successful empty case and event arrays", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse([]));

    await expect(casesApi.listCases()).resolves.toEqual([]);
    await expect(casesApi.getCaseEvents(456)).resolves.toEqual([]);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    "rejects invalid case ID %s before requesting case details or events",
    async (invalidId) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const caseError = await casesApi
        .getCase(invalidId)
        .catch((caught) => caught);
      const eventError = await casesApi
        .getCaseEvents(invalidId)
        .catch((caught) => caught);

      expect(caseError).toBeInstanceOf(ApiError);
      expect(caseError).toMatchObject({
        status: 0,
        message: "Case ID must be a positive integer.",
        path: "/api/v1/cases",
      });
      expect(eventError).toBeInstanceOf(ApiError);
      expect(eventError).toMatchObject({
        status: 0,
        message: "Case ID must be a positive integer.",
        path: "/api/v1/cases",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("rejects malformed case list and detail responses", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const validCase = makeCase();
    const malformedCases = [
      { cases: [] },
      [null],
      [{ ...validCase, id: 0 }],
      [{ ...validCase, title: 12 }],
      [{ ...validCase, description: 42 }],
      [{ ...validCase, status: "unknown" }],
      [{ ...validCase, priority: "urgent" }],
      [{ ...validCase, assigned_moderator_id: 0 }],
      [{ ...validCase, created_by_moderator_id: -1 }],
      [{ ...validCase, created_at: "" }],
      [{ ...validCase, updated_at: "   " }],
    ];

    for (const response of malformedCases) {
      fetchMock.mockResolvedValueOnce(jsonResponse(response));
      await expect(casesApi.listCases()).rejects.toBeInstanceOf(
        ApiContractError,
      );
    }

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ ...validCase, status: "closedish" }),
    );
    await expect(casesApi.getCase(456)).rejects.toBeInstanceOf(
      ApiContractError,
    );
  });

  it("accepts all documented case statuses", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const cases = CASE_STATUSES.map((status, index) =>
      makeCase({ id: index + 1, status }),
    );
    fetchMock.mockResolvedValueOnce(jsonResponse(cases));

    await expect(casesApi.listCases()).resolves.toEqual(cases);
  });

  it("accepts all documented case priorities", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const priorities: CasePriority[] = ["low", "normal", "high", "critical"];
    const cases = priorities.map((priority, index) =>
      makeCase({ id: index + 1, priority }),
    );
    fetchMock.mockResolvedValueOnce(jsonResponse(cases));

    await expect(casesApi.listCases()).resolves.toEqual(cases);
  });

  it("rejects malformed case event responses including invalid details", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const validEvent = makeCaseEvent();
    const malformedEvents = [
      { events: [] },
      [null],
      [{ ...validEvent, id: 0 }],
      [{ ...validEvent, case_id: "456" }],
      [{ ...validEvent, moderator_id: 0 }],
      [{ ...validEvent, event_type: "" }],
      [{ ...validEvent, event_type: "   " }],
      [{ ...validEvent, details: null }],
      [{ ...validEvent, details: [] }],
      [{ ...validEvent, details: "not-an-object" }],
      [{ ...validEvent, created_at: "" }],
    ];

    for (const response of malformedEvents) {
      fetchMock.mockResolvedValueOnce(jsonResponse(response));
      await expect(casesApi.getCaseEvents(456)).rejects.toBeInstanceOf(
        ApiContractError,
      );
    }
  });

  it("propagates typed HTTP errors from the API client", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Case not found" }, 404),
    );

    const error = await casesApi.getCase(999).catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 404,
      message: "Case not found",
      detail: "Case not found",
      path: "/api/v1/cases/999",
    });
  });

  it("hides raw server errors for 500 responses", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "database traceback details" }, 500),
    );

    const error = await casesApi.listCases().catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 500,
      message: "The server encountered an error. Please try again later.",
      path: "/api/v1/cases",
    });
    expect((error as ApiError).message).not.toContain("database");
  });

  it("propagates network errors from the API client", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await expect(casesApi.getCaseEvents(456)).rejects.toBeInstanceOf(
      ApiNetworkError,
    );
  });
});
