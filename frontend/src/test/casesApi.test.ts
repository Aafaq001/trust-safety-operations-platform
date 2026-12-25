import { describe, expect, it, vi } from "vitest";
import { casesApi } from "../features/cases/api/casesApi";
import {
  CASE_PRIORITIES,
  CASE_STATUSES,
} from "../features/cases/types/case";
import type {
  CasePriority,
  CasePriorityUpdate,
  CaseReportCreate,
  CaseStatusUpdate,
  InvestigationCaseCreate,
} from "../features/cases/types/case";
import { ApiContractError, ApiError, ApiNetworkError } from "../lib/api/apiError";
import {
  getAuthGeneration,
  subscribeToUnauthorized,
} from "../lib/api/authEvents";
import { establishAuthenticatedSession, jsonResponse } from "./testAuth";
import {
  makeCase,
  makeCaseEvent,
  makeCaseReport,
} from "./testFixtures";

const CASE_ID = 456;
const REPORT_ID = 101;
const TARGET_MODERATOR_ID = 2002;
const CASE_TITLE = "Coordinated harassment review";
const CASE_DESCRIPTION = "Investigate linked reports involving the same accounts.";

const CREATE_CASE_REQUEST: InvestigationCaseCreate = {
  title: CASE_TITLE,
  description: CASE_DESCRIPTION,
  priority: "high",
};
const CASE_REPORT_REQUEST: CaseReportCreate = { report_id: REPORT_ID };

const writeOperations = [
  {
    name: "createCase",
    path: "/api/v1/cases",
    run: () => casesApi.createCase(CREATE_CASE_REQUEST),
  },
  {
    name: "addReportToCase",
    path: "/api/v1/cases/456/reports",
    run: () => casesApi.addReportToCase(CASE_ID, CASE_REPORT_REQUEST),
  },
  {
    name: "assignCase",
    path: "/api/v1/cases/456/assignment",
    run: () =>
      casesApi.assignCase(CASE_ID, {
        target_moderator_id: TARGET_MODERATOR_ID,
      }),
  },
  {
    name: "unassignCase",
    path: "/api/v1/cases/456/assignment",
    run: () => casesApi.unassignCase(CASE_ID),
  },
  {
    name: "updateCaseStatus",
    path: "/api/v1/cases/456/status",
    run: () => casesApi.updateCaseStatus(CASE_ID, { status: "investigating" }),
  },
  {
    name: "updateCasePriority",
    path: "/api/v1/cases/456/priority",
    run: () => casesApi.updateCasePriority(CASE_ID, { priority: "high" }),
  },
];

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

describe("casesApi.createCase", () => {
  it("creates a case with the exact body and bearer authentication", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const created = makeCase({
      id: 777,
      title: CASE_TITLE,
      description: CASE_DESCRIPTION,
      priority: "high",
    });
    fetchMock.mockResolvedValueOnce(jsonResponse(created));
    const requestWithActorFields = {
      ...CREATE_CASE_REQUEST,
      created_by_moderator_id: 9999,
      assigned_moderator_id: TARGET_MODERATOR_ID,
    } as InvestigationCaseCreate;

    await expect(
      casesApi.createCase(requestWithActorFields),
    ).resolves.toEqual(created);

    const { url, init, headers } = calledRequest(fetchMock);
    expect(url.toString()).toBe("http://127.0.0.1:8000/api/v1/cases");
    expect(init.method).toBe("POST");
    expect(headers.get("Authorization")).toBe("Bearer test-session-token");
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual({
      title: CASE_TITLE,
      description: CASE_DESCRIPTION,
      priority: "high",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("omits an unspecified description and priority", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const created = makeCase({ id: 777, title: CASE_TITLE, description: null });
    fetchMock.mockResolvedValueOnce(jsonResponse(created));

    await expect(
      casesApi.createCase({ title: CASE_TITLE }),
    ).resolves.toEqual(created);

    expect(JSON.parse(String(calledRequest(fetchMock).init.body))).toEqual({
      title: CASE_TITLE,
    });
  });

  it.each(["", "   ", "\t\n"])(
    "rejects blank case description %j before making a request",
    async (description) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await casesApi
        .createCase({ title: CASE_TITLE, description })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message: "Case description must be null or contain non-whitespace text.",
        path: "/api/v1/cases",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("accepts a null description", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const created = makeCase({ id: 777, title: CASE_TITLE, description: null });
    fetchMock.mockResolvedValueOnce(jsonResponse(created));

    await expect(
      casesApi.createCase({ title: CASE_TITLE, description: null }),
    ).resolves.toEqual(created);

    expect(JSON.parse(String(calledRequest(fetchMock).init.body))).toEqual({
      title: CASE_TITLE,
      description: null,
    });
  });

  it.each(["", "   ", "\n\t", null, 42])(
    "rejects blank case title %s before making a request",
    async (title) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await casesApi
        .createCase({ title: title as never })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message: "Case title must contain non-whitespace text.",
        path: "/api/v1/cases",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("rejects a non-string, non-null description before making a request", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();

    const error = await casesApi
      .createCase({ title: CASE_TITLE, description: 42 as never })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 0,
      message: "Case description must be null or contain non-whitespace text.",
      path: "/api/v1/cases",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["urgent", "", null, 42])(
    "rejects invalid case priority %s before making a request",
    async (priority) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await casesApi
        .createCase({
          title: CASE_TITLE,
          priority: priority as never,
        })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message: "Case priority is invalid.",
        path: "/api/v1/cases",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["null", null],
    ["object without case fields", { case: makeCase() }],
    ["invalid case ID", makeCase({ id: 0 })],
    ["unknown status", makeCase({ status: "archived" as never })],
    ["unknown priority", makeCase({ priority: "urgent" as never })],
    ["blank created timestamp", makeCase({ created_at: " " })],
    ["blank updated timestamp", makeCase({ updated_at: " " })],
  ])("rejects malformed create-case response: %s", async (_label, body) => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse(body));

    const error = await casesApi
      .createCase(CREATE_CASE_REQUEST)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiContractError);
    expect(error).toMatchObject({
      message: "The server returned an invalid case response.",
      path: "/api/v1/cases",
    });
  });
});

describe("casesApi.addReportToCase", () => {
  it("associates a report with the exact body and bearer authentication", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const created = makeCaseReport({
      case_id: CASE_ID,
      report_id: REPORT_ID,
    });
    fetchMock.mockResolvedValueOnce(jsonResponse(created));
    const requestWithActorFields = {
      ...CASE_REPORT_REQUEST,
      added_by_moderator_id: 9999,
      moderator_id: 9999,
    } as CaseReportCreate;

    await expect(
      casesApi.addReportToCase(CASE_ID, requestWithActorFields),
    ).resolves.toEqual(created);

    const { url, init, headers } = calledRequest(fetchMock);
    expect(url.toString()).toBe(
      "http://127.0.0.1:8000/api/v1/cases/456/reports",
    );
    expect(init.method).toBe("POST");
    expect(headers.get("Authorization")).toBe("Bearer test-session-token");
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual({
      report_id: REPORT_ID,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    "rejects invalid case ID %s before making a request",
    async (invalidId) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await casesApi
        .addReportToCase(invalidId, CASE_REPORT_REQUEST)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message: "Case ID must be a positive integer.",
        path: "/api/v1/cases",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([0, -1, 1.5, Number.NaN, null, "101"])(
    "rejects invalid report ID %s before making a request",
    async (invalidId) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await casesApi
        .addReportToCase(CASE_ID, { report_id: invalidId as never })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message: "Report ID must be a positive integer.",
        path: "/api/v1/cases",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["null response", null],
    ["object without association fields", { report_id: REPORT_ID }],
    ["invalid association ID", makeCaseReport({ id: 0 })],
    ["invalid case ID", makeCaseReport({ case_id: 0 })],
    ["invalid report ID", makeCaseReport({ report_id: 0 })],
    [
      "invalid moderator ID",
      makeCaseReport({ added_by_moderator_id: -1 }),
    ],
    ["blank added timestamp", makeCaseReport({ added_at: " " })],
    [
      "mismatched case ID",
      makeCaseReport({ case_id: CASE_ID + 1, report_id: REPORT_ID }),
    ],
    [
      "mismatched report ID",
      makeCaseReport({ case_id: CASE_ID, report_id: REPORT_ID + 1 }),
    ],
  ])("rejects malformed association response: %s", async (_label, body) => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse(body));

    const error = await casesApi
      .addReportToCase(CASE_ID, CASE_REPORT_REQUEST)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiContractError);
    expect(error).toMatchObject({
      message: "The server returned an invalid case report response.",
      path: "/api/v1/cases/456/reports",
    });
  });
});

describe("casesApi.assignCase", () => {
  it("assigns a case with the exact body and bearer authentication", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const updated = makeCase({
      id: CASE_ID,
      assigned_moderator_id: TARGET_MODERATOR_ID,
    });
    fetchMock.mockResolvedValueOnce(jsonResponse(updated));
    const requestWithActorFields = {
      target_moderator_id: TARGET_MODERATOR_ID,
      moderator_id: 9999,
      role: "senior_moderator",
    } as { target_moderator_id: number };

    await expect(
      casesApi.assignCase(CASE_ID, requestWithActorFields),
    ).resolves.toEqual(updated);

    const { url, init, headers } = calledRequest(fetchMock);
    expect(url.toString()).toBe(
      "http://127.0.0.1:8000/api/v1/cases/456/assignment",
    );
    expect(init.method).toBe("PATCH");
    expect(headers.get("Authorization")).toBe("Bearer test-session-token");
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual({
      target_moderator_id: TARGET_MODERATOR_ID,
    });
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    "rejects invalid case ID %s before making a request",
    async (invalidId) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await casesApi
        .assignCase(invalidId, { target_moderator_id: TARGET_MODERATOR_ID })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message: "Case ID must be a positive integer.",
        path: "/api/v1/cases",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([0, -1, 1.5, Number.NaN, null, "2002"])(
    "rejects invalid target moderator ID %s before making a request",
    async (invalidId) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await casesApi
        .assignCase(CASE_ID, { target_moderator_id: invalidId as never })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message: "Moderator ID must be a positive integer.",
        path: "/api/v1/cases",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["null response", null],
    ["malformed case", makeCase({ status: "unknown" as never })],
    ["mismatched case ID", makeCase({ id: CASE_ID + 1 })],
  ])("rejects malformed assignment response: %s", async (_label, body) => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse(body));

    const error = await casesApi
      .assignCase(CASE_ID, { target_moderator_id: TARGET_MODERATOR_ID })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiContractError);
    expect(error).toMatchObject({
      message: "The server returned an invalid case response.",
      path: "/api/v1/cases/456/assignment",
    });
  });
});

describe("casesApi.unassignCase", () => {
  it("unassigns a case with DELETE, no body, and bearer authentication", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const updated = makeCase({
      id: CASE_ID,
      assigned_moderator_id: null,
    });
    fetchMock.mockResolvedValueOnce(jsonResponse(updated));

    await expect(casesApi.unassignCase(CASE_ID)).resolves.toEqual(updated);

    const { url, init, headers } = calledRequest(fetchMock);
    expect(url.toString()).toBe(
      "http://127.0.0.1:8000/api/v1/cases/456/assignment",
    );
    expect(init.method).toBe("DELETE");
    expect(init.body).toBeUndefined();
    expect(headers.get("Content-Type")).toBeNull();
    expect(headers.get("Authorization")).toBe("Bearer test-session-token");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    "rejects invalid case ID %s before making a request",
    async (invalidId) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await casesApi
        .unassignCase(invalidId)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message: "Case ID must be a positive integer.",
        path: "/api/v1/cases",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["null response", null],
    ["malformed case", makeCase({ updated_at: " " })],
    ["mismatched case ID", makeCase({ id: CASE_ID + 1 })],
  ])("rejects malformed unassignment response: %s", async (_label, body) => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse(body));

    const error = await casesApi
      .unassignCase(CASE_ID)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiContractError);
    expect(error).toMatchObject({
      message: "The server returned an invalid case response.",
      path: "/api/v1/cases/456/assignment",
    });
  });
});

describe("casesApi.updateCaseStatus", () => {
  it.each(CASE_STATUSES)(
    "updates status to %s with the exact body and bearer authentication",
    async (status) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();
      const updated = makeCase({ id: CASE_ID, status });
      fetchMock.mockResolvedValueOnce(jsonResponse(updated));
      const requestWithActorFields = {
        status,
        moderator_id: 9999,
      } as CaseStatusUpdate;

      await expect(
        casesApi.updateCaseStatus(CASE_ID, requestWithActorFields),
      ).resolves.toEqual(updated);

      const { url, init, headers } = calledRequest(fetchMock);
      expect(url.toString()).toBe(
        "http://127.0.0.1:8000/api/v1/cases/456/status",
      );
      expect(init.method).toBe("PATCH");
      expect(headers.get("Authorization")).toBe("Bearer test-session-token");
      expect(headers.get("Content-Type")).toBe("application/json");
      expect(JSON.parse(String(init.body))).toEqual({ status });
    },
  );

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    "rejects invalid case ID %s before making a request",
    async (invalidId) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await casesApi
        .updateCaseStatus(invalidId, { status: "investigating" })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message: "Case ID must be a positive integer.",
        path: "/api/v1/cases",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each(["archived", "", null, 42])(
    "rejects invalid case status %s before making a request",
    async (status) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await casesApi
        .updateCaseStatus(CASE_ID, { status: status as never })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message: "Case status is invalid.",
        path: "/api/v1/cases",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["null response", null],
    ["malformed case", makeCase({ priority: "urgent" as never })],
    ["mismatched case ID", makeCase({ id: CASE_ID + 1 })],
  ])("rejects malformed status response: %s", async (_label, body) => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse(body));

    const error = await casesApi
      .updateCaseStatus(CASE_ID, { status: "investigating" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiContractError);
    expect(error).toMatchObject({
      message: "The server returned an invalid case response.",
      path: "/api/v1/cases/456/status",
    });
  });
});

describe("casesApi.updateCasePriority", () => {
  it.each(CASE_PRIORITIES)(
    "updates priority to %s with the exact body and bearer authentication",
    async (priority) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();
      const updated = makeCase({ id: CASE_ID, priority });
      fetchMock.mockResolvedValueOnce(jsonResponse(updated));
      const requestWithActorFields = {
        priority,
        moderator_id: 9999,
      } as CasePriorityUpdate;

      await expect(
        casesApi.updateCasePriority(CASE_ID, requestWithActorFields),
      ).resolves.toEqual(updated);

      const { url, init, headers } = calledRequest(fetchMock);
      expect(url.toString()).toBe(
        "http://127.0.0.1:8000/api/v1/cases/456/priority",
      );
      expect(init.method).toBe("PATCH");
      expect(headers.get("Authorization")).toBe("Bearer test-session-token");
      expect(headers.get("Content-Type")).toBe("application/json");
      expect(JSON.parse(String(init.body))).toEqual({ priority });
    },
  );

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    "rejects invalid case ID %s before making a request",
    async (invalidId) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await casesApi
        .updateCasePriority(invalidId, { priority: "high" })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message: "Case ID must be a positive integer.",
        path: "/api/v1/cases",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each(["urgent", "", null, 42])(
    "rejects invalid case priority %s before making a request",
    async (priority) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await casesApi
        .updateCasePriority(CASE_ID, { priority: priority as never })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message: "Case priority is invalid.",
        path: "/api/v1/cases",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["null response", null],
    ["malformed case", makeCase({ status: "archived" as never })],
    ["mismatched case ID", makeCase({ id: CASE_ID + 1 })],
  ])("rejects malformed priority response: %s", async (_label, body) => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse(body));

    const error = await casesApi
      .updateCasePriority(CASE_ID, { priority: "high" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiContractError);
    expect(error).toMatchObject({
      message: "The server returned an invalid case response.",
      path: "/api/v1/cases/456/priority",
    });
  });
});

describe("casesApi write operation shared error behavior", () => {
  it.each(writeOperations)(
    "$name propagates 403, 404, 409, and safe 422 errors",
    async ({ run, path }) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();
      const errorCases = [
        {
          status: 403,
          body: { detail: "Moderator is not permitted to perform this action." },
          message: "Moderator is not permitted to perform this action.",
          detail: "Moderator is not permitted to perform this action.",
        },
        {
          status: 404,
          body: { detail: "Case or moderator not found." },
          message: "Case or moderator not found.",
          detail: "Case or moderator not found.",
        },
        {
          status: 409,
          body: { detail: "The case state conflicts with this action." },
          message: "The case state conflicts with this action.",
          detail: "The case state conflicts with this action.",
        },
        {
          status: 422,
          body: {
            detail: [
              { loc: ["body", "status"], msg: "Input should be a valid status" },
            ],
          },
          message: "The request could not be processed.",
          detail: undefined,
        },
      ];

      for (const errorCase of errorCases) {
        fetchMock.mockResolvedValueOnce(
          jsonResponse(errorCase.body, errorCase.status),
        );
        const error = await run().catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(ApiError);
        expect(error).toMatchObject({
          status: errorCase.status,
          message: errorCase.message,
          detail: errorCase.detail,
          path,
        });
        expect(String(error)).not.toContain("loc");
      }
      expect(fetchMock).toHaveBeenCalledTimes(errorCases.length);
    },
  );

  it.each(writeOperations)(
    "$name notifies unauthorized listeners on 401 responses",
    async ({ run, path }) => {
      establishAuthenticatedSession();
      const generation = getAuthGeneration();
      const listener = vi.fn();
      const unsubscribe = subscribeToUnauthorized(listener);
      const fetchMock = installFetchMock();
      fetchMock.mockResolvedValueOnce(
        jsonResponse({ detail: "Invalid or expired access token." }, 401),
      );

      try {
        await expect(run()).rejects.toMatchObject({
          name: "ApiError",
          status: 401,
          path,
        });
        expect(listener).toHaveBeenCalledWith(generation);
      } finally {
        unsubscribe();
      }
    },
  );

  it.each(writeOperations)("$name propagates network errors", async ({ run }) => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await expect(run()).rejects.toBeInstanceOf(ApiNetworkError);
  });
});
