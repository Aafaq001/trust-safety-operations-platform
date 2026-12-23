import { describe, expect, it, vi } from "vitest";
import { reportsApi } from "../features/reports/api/reportsApi";
import { MODERATION_DECISIONS } from "../features/reports/types/moderation";
import type {
  ModerationDecision,
  ModerationRequest,
  ModerationWorkflowResponse,
} from "../features/reports/types/moderation";
import { REPORT_STATUSES } from "../features/reports/types/report";
import type { ReportStatus } from "../features/reports/types/report";
import { ApiContractError, ApiError, ApiNetworkError } from "../lib/api/apiError";
import {
  getAuthGeneration,
  subscribeToUnauthorized,
} from "../lib/api/authEvents";
import { establishAuthenticatedSession, jsonResponse } from "./testAuth";
import { makeModerationAction, makeReport } from "./testFixtures";

const MODERATION_REASON = "Confirmed policy violation after review.";

function makeModerationWorkflowResponse(
  reportId: number,
  decision: ModerationDecision = "warning",
): ModerationWorkflowResponse {
  const reportStatus =
    decision === "dismissal" ? "dismissed" : "resolved";
  return {
    report: makeReport({
      id: reportId,
      status: reportStatus,
      assigned_moderator_id: 2001,
    }),
    action: makeModerationAction({
      user_id: 22,
      report_id: reportId,
      action: decision,
      reason: MODERATION_REASON,
    }),
  };
}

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

describe("reportsApi", () => {
  it("lists reports without a status query when no filter is selected", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const reports = [makeReport()];
    fetchMock.mockResolvedValueOnce(jsonResponse(reports));

    await expect(reportsApi.listReports()).resolves.toEqual(reports);

    const { url, init, headers } = calledRequest(fetchMock);
    expect(url.toString()).toBe("http://127.0.0.1:8000/api/v1/reports");
    expect(url.searchParams.has("status")).toBe(false);
    expect(init.method).toBe("GET");
    expect(headers.get("Authorization")).toBe("Bearer test-session-token");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each(REPORT_STATUSES)(
    "encodes the %s status filter as a query parameter",
    async (status) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();
      fetchMock.mockResolvedValueOnce(jsonResponse([]));

      await expect(reportsApi.listReports(status)).resolves.toEqual([]);

      const { url } = calledRequest(fetchMock);
      expect(url.pathname).toBe("/api/v1/reports");
      expect(url.search).toBe(`?status=${status}`);
      expect(url.searchParams.get("status")).toBe(status);
    },
  );

  it("gets a report by ID", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const report = makeReport({ id: 42 });
    fetchMock.mockResolvedValueOnce(jsonResponse(report));

    await expect(reportsApi.getReport(42)).resolves.toEqual(report);

    const { url, init, headers } = calledRequest(fetchMock);
    expect(url.toString()).toBe("http://127.0.0.1:8000/api/v1/reports/42");
    expect(init.method).toBe("GET");
    expect(headers.get("Authorization")).toBe("Bearer test-session-token");
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    "rejects invalid report ID %s before making a request",
    async (invalidId) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await reportsApi.getReport(invalidId).catch((caught) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message: "Report ID must be a positive integer.",
        path: "/api/v1/reports",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("rejects an unsupported runtime status before making a request", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();

    const error = await reportsApi
      .listReports("closed" as ReportStatus)
      .catch((caught) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 0,
      message: "Report status filter is invalid.",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("propagates typed HTTP errors from the API client", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Report not found" }, 404),
    );

    const error = await reportsApi.getReport(999).catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 404,
      message: "Report not found",
      detail: "Report not found",
      path: "/api/v1/reports/999",
    });
  });

  it("hides raw server errors for 500 responses", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "database traceback details" }, 500),
    );

    const error = await reportsApi.listReports().catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 500,
      message: "The server encountered an error. Please try again later.",
      path: "/api/v1/reports",
    });
    expect((error as ApiError).message).not.toContain("database");
  });

  it("propagates network errors from the API client", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await expect(reportsApi.listReports()).rejects.toBeInstanceOf(
      ApiNetworkError,
    );
  });

  it("rejects malformed list and detail responses as contract errors", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse({ not: "a list" }));
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ ...makeReport(), status: "unknown" }),
    );

    await expect(reportsApi.listReports()).rejects.toBeInstanceOf(
      ApiContractError,
    );
    await expect(reportsApi.getReport(101)).rejects.toBeInstanceOf(
      ApiContractError,
    );
  });
});

describe("reportsApi.moderateReport", () => {
  const validRequest: ModerationRequest = {
    decision: "warning",
    reason: MODERATION_REASON,
  };
  const validWorkflowResponse = makeModerationWorkflowResponse(101);
  const malformedModerationResponses: Array<[string, unknown]> = [
    ["non-object response", null],
    ["empty response", {}],
    ["missing action", { report: validWorkflowResponse.report }],
    ["missing report", { action: validWorkflowResponse.action }],
    [
      "malformed report",
      {
        ...validWorkflowResponse,
        report: { ...validWorkflowResponse.report, status: "unknown" },
      },
    ],
    [
      "mismatched report ID",
      {
        ...validWorkflowResponse,
        report: makeReport({ id: 102 }),
      },
    ],
    [
      "invalid action ID",
      {
        ...validWorkflowResponse,
        action: makeModerationAction({ ...validWorkflowResponse.action, id: 0 }),
      },
    ],
    [
      "invalid action user ID",
      {
        ...validWorkflowResponse,
        action: makeModerationAction({
          ...validWorkflowResponse.action,
          user_id: 0,
        }),
      },
    ],
    [
      "invalid action moderator ID",
      {
        ...validWorkflowResponse,
        action: makeModerationAction({
          ...validWorkflowResponse.action,
          moderator_id: -1,
        }),
      },
    ],
    [
      "invalid action report ID",
      {
        ...validWorkflowResponse,
        action: makeModerationAction({
          ...validWorkflowResponse.action,
          report_id: 0,
        }),
      },
    ],
    [
      "string action report ID",
      {
        ...validWorkflowResponse,
        action: makeModerationAction({
          ...validWorkflowResponse.action,
          report_id: "101" as never,
        }),
      },
    ],
    [
      "blank action",
      {
        ...validWorkflowResponse,
        action: makeModerationAction({
          ...validWorkflowResponse.action,
          action: "   ",
        }),
      },
    ],
    [
      "blank action reason",
      {
        ...validWorkflowResponse,
        action: makeModerationAction({
          ...validWorkflowResponse.action,
          reason: "   ",
        }),
      },
    ],
    [
      "blank action timestamp",
      {
        ...validWorkflowResponse,
        action: makeModerationAction({
          ...validWorkflowResponse.action,
          created_at: " ",
        }),
      },
    ],
    [
      "invalid action timestamp",
      {
        ...validWorkflowResponse,
        action: makeModerationAction({
          ...validWorkflowResponse.action,
          created_at: "not-a-timestamp",
        }),
      },
    ],
    [
      "mismatched action report ID",
      {
        ...validWorkflowResponse,
        action: makeModerationAction({
          ...validWorkflowResponse.action,
          report_id: 102,
        }),
      },
    ],
  ];

  it("posts a moderation decision with the exact body and bearer authentication", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const response = makeModerationWorkflowResponse(101);
    fetchMock.mockResolvedValueOnce(jsonResponse(response));
    const requestWithActorFields = {
      ...validRequest,
      moderator_id: 9999,
      user_id: 22,
      action: "warning",
    } as ModerationRequest;

    await expect(
      reportsApi.moderateReport(101, requestWithActorFields),
    ).resolves.toEqual(response);

    const { url, init, headers } = calledRequest(fetchMock);
    expect(url.toString()).toBe(
      "http://127.0.0.1:8000/api/v1/reports/101/moderation",
    );
    expect(init.method).toBe("POST");
    expect(headers.get("Authorization")).toBe("Bearer test-session-token");
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual({
      decision: "warning",
      reason: MODERATION_REASON,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each(MODERATION_DECISIONS)(
    "accepts the %s moderation decision",
    async (decision) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();
      const response = makeModerationWorkflowResponse(101, decision);
      fetchMock.mockResolvedValueOnce(jsonResponse(response));

      await expect(
        reportsApi.moderateReport(101, {
          decision,
          reason: MODERATION_REASON,
        }),
      ).resolves.toEqual(response);

      expect(JSON.parse(String(calledRequest(fetchMock).init.body))).toEqual({
        decision,
        reason: MODERATION_REASON,
      });
    },
  );

  it("accepts a nullable action report ID in the workflow response", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const response = makeModerationWorkflowResponse(101);
    response.action = makeModerationAction({ report_id: null });
    fetchMock.mockResolvedValueOnce(jsonResponse(response));

    await expect(
      reportsApi.moderateReport(101, validRequest),
    ).resolves.toEqual(response);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    "rejects invalid report ID %s before making a request",
    async (invalidId) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await reportsApi
        .moderateReport(invalidId, validRequest)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message: "Report ID must be a positive integer.",
        path: "/api/v1/reports",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each(["reinstatement", "delete", "", "warning ", null, 42])(
    "rejects unsupported moderation decision %s before making a request",
    async (decision) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await reportsApi
        .moderateReport(101, {
          decision: decision as never,
          reason: MODERATION_REASON,
        })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message: "Moderation decision is not supported.",
        path: "/api/v1/reports",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each(["", "   ", "\n\t", null, 42])(
    "rejects blank moderation reason %s before making a request",
    async (reason) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await reportsApi
        .moderateReport(101, {
          decision: "warning",
          reason: reason as never,
        })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message: "Moderation reason must contain non-whitespace text.",
        path: "/api/v1/reports",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each(malformedModerationResponses)(
    "rejects malformed moderation response: %s",
    async (_label, body) => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse(body));

    const error = await reportsApi
      .moderateReport(101, validRequest)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiContractError);
    expect(error).toMatchObject({
      message: "The server returned an invalid moderation workflow response.",
      path: "/api/v1/reports/101/moderation",
    });
  });

  it("propagates 403, 404, 409, and safe 422 errors", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const errorCases = [
      {
        status: 403,
        body: { detail: "Moderator is not permitted to decide this report." },
        message: "Moderator is not permitted to decide this report.",
        detail: "Moderator is not permitted to decide this report.",
      },
      {
        status: 404,
        body: { detail: "Report not found." },
        message: "Report not found.",
        detail: "Report not found.",
      },
      {
        status: 409,
        body: { detail: "Report is already assigned." },
        message: "Report is already assigned.",
        detail: "Report is already assigned.",
      },
      {
        status: 422,
        body: {
          detail: [{ loc: ["body", "reason"], msg: "String should not be blank" }],
        },
        message: "The request could not be processed.",
        detail: undefined,
      },
    ];

    for (const errorCase of errorCases) {
      fetchMock.mockResolvedValueOnce(
        jsonResponse(errorCase.body, errorCase.status),
      );
      const error = await reportsApi
        .moderateReport(101, validRequest)
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: errorCase.status,
        message: errorCase.message,
        detail: errorCase.detail,
        path: "/api/v1/reports/101/moderation",
      });
      expect(String(error)).not.toContain("loc");
    }
    expect(fetchMock).toHaveBeenCalledTimes(errorCases.length);
  });

  it("notifies unauthorized listeners on 401 responses", async () => {
    establishAuthenticatedSession();
    const generation = getAuthGeneration();
    const listener = vi.fn();
    const unsubscribe = subscribeToUnauthorized(listener);
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Invalid or expired access token." }, 401),
    );

    try {
      await expect(
        reportsApi.moderateReport(101, validRequest),
      ).rejects.toMatchObject({
        name: "ApiError",
        status: 401,
        path: "/api/v1/reports/101/moderation",
      });
      expect(listener).toHaveBeenCalledWith(generation);
    } finally {
      unsubscribe();
    }
  });

  it("propagates network errors", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await expect(
      reportsApi.moderateReport(101, validRequest),
    ).rejects.toBeInstanceOf(ApiNetworkError);
  });
});
