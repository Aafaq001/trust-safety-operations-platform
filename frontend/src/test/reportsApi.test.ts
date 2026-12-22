import { describe, expect, it, vi } from "vitest";
import { reportsApi } from "../features/reports/api/reportsApi";
import { REPORT_STATUSES } from "../features/reports/types/report";
import type { ReportStatus } from "../features/reports/types/report";
import { ApiContractError, ApiError, ApiNetworkError } from "../lib/api/apiError";
import { establishAuthenticatedSession, jsonResponse } from "./testAuth";
import { makeReport } from "./testFixtures";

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
