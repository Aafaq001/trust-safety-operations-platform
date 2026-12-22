import { describe, expect, it, vi } from "vitest";
import { investigationApi } from "../features/investigation/api/investigationApi";
import { ApiContractError, ApiError, ApiNetworkError } from "../lib/api/apiError";
import { establishAuthenticatedSession, jsonResponse } from "./testAuth";
import {
  makeInvestigationNote,
  makeReportEvidence,
} from "./testFixtures";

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

describe("investigationApi", () => {
  it("lists investigation notes for a report with bearer authentication", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const notes = [makeInvestigationNote()];
    fetchMock.mockResolvedValueOnce(jsonResponse(notes));

    await expect(investigationApi.listInvestigationNotes(101)).resolves.toEqual(
      notes,
    );

    const { url, init, headers } = calledRequest(fetchMock);
    expect(url.toString()).toBe(
      "http://127.0.0.1:8000/api/v1/reports/101/notes",
    );
    expect(init.method).toBe("GET");
    expect(headers.get("Authorization")).toBe("Bearer test-session-token");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("lists evidence for a report with bearer authentication", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const evidence = [makeReportEvidence()];
    fetchMock.mockResolvedValueOnce(jsonResponse(evidence));

    await expect(investigationApi.listReportEvidence(101)).resolves.toEqual(
      evidence,
    );

    const { url, init, headers } = calledRequest(fetchMock);
    expect(url.toString()).toBe(
      "http://127.0.0.1:8000/api/v1/reports/101/evidence",
    );
    expect(init.method).toBe("GET");
    expect(headers.get("Authorization")).toBe("Bearer test-session-token");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns successful empty note and evidence arrays", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse([]));

    await expect(investigationApi.listInvestigationNotes(101)).resolves.toEqual(
      [],
    );
    await expect(investigationApi.listReportEvidence(101)).resolves.toEqual([]);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    "rejects invalid report ID %s before requesting notes or evidence",
    async (invalidId) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const noteError = await investigationApi
        .listInvestigationNotes(invalidId)
        .catch((caught) => caught);
      const evidenceError = await investigationApi
        .listReportEvidence(invalidId)
        .catch((caught) => caught);

      expect(noteError).toBeInstanceOf(ApiError);
      expect(noteError).toMatchObject({
        status: 0,
        message: "Report ID must be a positive integer.",
        path: "/api/v1/reports",
      });
      expect(evidenceError).toBeInstanceOf(ApiError);
      expect(evidenceError).toMatchObject({
        status: 0,
        message: "Report ID must be a positive integer.",
        path: "/api/v1/reports",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("rejects malformed note list responses as contract errors", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const validNote = makeInvestigationNote();
    const malformedResponses = [
      { notes: [] },
      [null],
      [{ ...validNote, id: 0 }],
      [{ ...validNote, report_id: "101" }],
      [{ ...validNote, moderator_id: -1 }],
      [{ ...validNote, content: 42 }],
      [{ ...validNote, created_at: "" }],
      [{ ...validNote, created_at: "   " }],
    ];

    for (const response of malformedResponses) {
      fetchMock.mockResolvedValueOnce(jsonResponse(response));
      await expect(
        investigationApi.listInvestigationNotes(101),
      ).rejects.toBeInstanceOf(ApiContractError);
    }
  });

  it("rejects malformed evidence responses including unknown evidence types", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const validEvidence = makeReportEvidence();
    const malformedResponses = [
      { evidence: [] },
      [null],
      [{ ...validEvidence, id: 0 }],
      [{ ...validEvidence, report_id: 0 }],
      [{ ...validEvidence, submitted_by_moderator_id: -5 }],
      [{ ...validEvidence, evidence_type: "unknown" }],
      [{ ...validEvidence, reference: null }],
      [{ ...validEvidence, description: 12 }],
      [{ ...validEvidence, created_at: "" }],
    ];

    for (const response of malformedResponses) {
      fetchMock.mockResolvedValueOnce(jsonResponse(response));
      await expect(
        investigationApi.listReportEvidence(101),
      ).rejects.toBeInstanceOf(ApiContractError);
    }
  });

  it("accepts every documented evidence type", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const evidence = [
      makeReportEvidence({ id: 1, evidence_type: "url" }),
      makeReportEvidence({ id: 2, evidence_type: "text_reference" }),
      makeReportEvidence({ id: 3, evidence_type: "external_reference" }),
    ];
    fetchMock.mockResolvedValueOnce(jsonResponse(evidence));

    await expect(investigationApi.listReportEvidence(101)).resolves.toEqual(
      evidence,
    );
  });

  it("propagates typed HTTP errors from the API client", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Report not found" }, 404),
    );

    const error = await investigationApi
      .listInvestigationNotes(999)
      .catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 404,
      message: "Report not found",
      detail: "Report not found",
      path: "/api/v1/reports/999/notes",
    });
  });

  it("hides raw server errors for 500 responses", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "database traceback details" }, 500),
    );

    const error = await investigationApi
      .listReportEvidence(101)
      .catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 500,
      message: "The server encountered an error. Please try again later.",
      path: "/api/v1/reports/101/evidence",
    });
    expect((error as ApiError).message).not.toContain("database");
  });

  it("propagates network errors from the API client", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await expect(
      investigationApi.listInvestigationNotes(101),
    ).rejects.toBeInstanceOf(ApiNetworkError);
  });
});
