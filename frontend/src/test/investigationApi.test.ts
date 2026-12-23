import { describe, expect, it, vi } from "vitest";
import { investigationApi } from "../features/investigation/api/investigationApi";
import { EVIDENCE_TYPES } from "../features/investigation/types/investigation";
import type {
  InvestigationNoteCreate,
  ReportEvidenceCreate,
} from "../features/investigation/types/investigation";
import { ApiContractError, ApiError, ApiNetworkError } from "../lib/api/apiError";
import {
  getAuthGeneration,
  subscribeToUnauthorized,
} from "../lib/api/authEvents";
import { establishAuthenticatedSession, jsonResponse } from "./testAuth";
import {
  makeInvestigationNote,
  makeReportEvidence,
} from "./testFixtures";

const NOTE_CONTENT = "Cross-checked the reported thread and linked posts.";
const NOTE_REQUEST: InvestigationNoteCreate = { content: NOTE_CONTENT };
const EVIDENCE_REQUEST: ReportEvidenceCreate = {
  evidence_type: "url",
  reference: "https://example.com/evidence/1",
  description: "Public post containing the reported message.",
};

const writeOperations = [
  {
    name: "createInvestigationNote",
    path: "/api/v1/reports/101/notes",
    run: () => investigationApi.createInvestigationNote(101, NOTE_REQUEST),
  },
  {
    name: "createReportEvidence",
    path: "/api/v1/reports/101/evidence",
    run: () => investigationApi.createReportEvidence(101, EVIDENCE_REQUEST),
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

describe("investigationApi write operations", () => {
  it("posts an investigation note with the exact body and bearer authentication", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const created = makeInvestigationNote({
      report_id: 101,
      content: NOTE_CONTENT,
    });
    fetchMock.mockResolvedValueOnce(jsonResponse(created));
    const requestWithActorFields = {
      ...NOTE_REQUEST,
      moderator_id: 9999,
      report_id: 101,
    } as InvestigationNoteCreate;

    await expect(
      investigationApi.createInvestigationNote(101, requestWithActorFields),
    ).resolves.toEqual(created);

    const { url, init, headers } = calledRequest(fetchMock);
    expect(url.toString()).toBe(
      "http://127.0.0.1:8000/api/v1/reports/101/notes",
    );
    expect(init.method).toBe("POST");
    expect(headers.get("Authorization")).toBe("Bearer test-session-token");
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual({
      content: NOTE_CONTENT,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each(EVIDENCE_TYPES)(
    "posts %s evidence with the exact body and bearer authentication",
    async (evidenceType) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();
      const created = makeReportEvidence({
        report_id: 101,
        evidence_type: evidenceType,
        reference: EVIDENCE_REQUEST.reference,
        description: EVIDENCE_REQUEST.description,
      });
      fetchMock.mockResolvedValueOnce(jsonResponse(created));
      const requestWithActorFields = {
        ...EVIDENCE_REQUEST,
        evidence_type: evidenceType,
        submitted_by_moderator_id: 9999,
        moderator_id: 9999,
      } as ReportEvidenceCreate;

      await expect(
        investigationApi.createReportEvidence(101, requestWithActorFields),
      ).resolves.toEqual(created);

      const { url, init, headers } = calledRequest(fetchMock);
      expect(url.toString()).toBe(
        "http://127.0.0.1:8000/api/v1/reports/101/evidence",
      );
      expect(init.method).toBe("POST");
      expect(headers.get("Authorization")).toBe("Bearer test-session-token");
      expect(headers.get("Content-Type")).toBe("application/json");
      expect(JSON.parse(String(init.body))).toEqual({
        evidence_type: evidenceType,
        reference: EVIDENCE_REQUEST.reference,
        description: EVIDENCE_REQUEST.description,
      });
    },
  );

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    "rejects invalid report ID %s before creating notes or evidence",
    async (invalidId) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const noteError = await investigationApi
        .createInvestigationNote(invalidId, NOTE_REQUEST)
        .catch((caught: unknown) => caught);
      const evidenceError = await investigationApi
        .createReportEvidence(invalidId, EVIDENCE_REQUEST)
        .catch((caught: unknown) => caught);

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

  it.each(["", "   ", "\n\t", null, 42])(
    "rejects blank note content %s before making a request",
    async (content) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await investigationApi
        .createInvestigationNote(101, { content: content as never })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message:
          "Investigation note content must contain non-whitespace text.",
        path: "/api/v1/reports",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each(["image", "document", "", null, 42])(
    "rejects unknown evidence type %s before making a request",
    async (evidenceType) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await investigationApi
        .createReportEvidence(101, {
          ...EVIDENCE_REQUEST,
          evidence_type: evidenceType as never,
        })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message: "Evidence type is invalid.",
        path: "/api/v1/reports",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each(["", "   ", null, 42])(
    "rejects blank evidence reference %s before making a request",
    async (reference) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await investigationApi
        .createReportEvidence(101, {
          ...EVIDENCE_REQUEST,
          reference: reference as never,
        })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message: "Evidence reference must contain non-whitespace text.",
        path: "/api/v1/reports",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each(["", "   ", null, 42])(
    "rejects blank evidence description %s before making a request",
    async (description) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await investigationApi
        .createReportEvidence(101, {
          ...EVIDENCE_REQUEST,
          description: description as never,
        })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message: "Evidence description must contain non-whitespace text.",
        path: "/api/v1/reports",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["null", null],
    ["array", []],
    ["mismatched report ID", makeInvestigationNote({ report_id: 102 })],
    ["invalid note ID", makeInvestigationNote({ id: 0 })],
    ["invalid report ID", makeInvestigationNote({ report_id: -1 })],
    ["invalid moderator ID", makeInvestigationNote({ moderator_id: 0 })],
    ["non-string content", makeInvestigationNote({ content: 42 as never })],
    ["blank timestamp", makeInvestigationNote({ created_at: " " })],
  ])("rejects malformed note response: %s", async (_label, body) => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse(body));

    const error = await investigationApi
      .createInvestigationNote(101, NOTE_REQUEST)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiContractError);
    expect(error).toMatchObject({
      message: "The server returned an invalid investigation note response.",
      path: "/api/v1/reports/101/notes",
    });
  });

  it.each([
    ["null", null],
    ["array", []],
    ["mismatched report ID", makeReportEvidence({ report_id: 102 })],
    ["invalid evidence ID", makeReportEvidence({ id: 0 })],
    ["invalid report ID", makeReportEvidence({ report_id: 0 })],
    [
      "invalid moderator ID",
      makeReportEvidence({ submitted_by_moderator_id: -5 }),
    ],
    [
      "unknown evidence type",
      makeReportEvidence({ evidence_type: "unknown" as never }),
    ],
    ["non-string reference", makeReportEvidence({ reference: null as never })],
    ["non-string description", makeReportEvidence({ description: 12 as never })],
    ["blank timestamp", makeReportEvidence({ created_at: "" })],
  ])("rejects malformed evidence response: %s", async (_label, body) => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse(body));

    const error = await investigationApi
      .createReportEvidence(101, EVIDENCE_REQUEST)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiContractError);
    expect(error).toMatchObject({
      message: "The server returned an invalid evidence response.",
      path: "/api/v1/reports/101/evidence",
    });
  });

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
          body: { detail: "Report not found." },
          message: "Report not found.",
          detail: "Report not found.",
        },
        {
          status: 409,
          body: { detail: "The report state conflicts with this action." },
          message: "The report state conflicts with this action.",
          detail: "The report state conflicts with this action.",
        },
        {
          status: 422,
          body: {
            detail: [
              { loc: ["body", "content"], msg: "Field should not be blank" },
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
