import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { investigationApi } from "../features/investigation/api/investigationApi";
import { useCreateInvestigationNote } from "../features/investigation/hooks/useCreateInvestigationNote";
import { useCreateReportEvidence } from "../features/investigation/hooks/useCreateReportEvidence";
import { useInvestigationNotes } from "../features/investigation/hooks/useInvestigationNotes";
import { useReportEvidence } from "../features/investigation/hooks/useReportEvidence";
import type {
  InvestigationNote,
  InvestigationNoteCreate,
  ReportEvidence,
  ReportEvidenceCreate,
} from "../features/investigation/types/investigation";
import { ApiError, ApiNetworkError } from "../lib/api/apiError";
import { createQueryClient } from "../lib/query/queryClient";
import { queryKeys } from "../lib/query/queryKeys";
import { deferred } from "./testAuth";
import {
  makeInvestigationNote,
  makeReportEvidence,
} from "./testFixtures";

vi.mock("../features/investigation/api/investigationApi", () => ({
  investigationApi: {
    listInvestigationNotes: vi.fn(),
    listReportEvidence: vi.fn(),
    createInvestigationNote: vi.fn(),
    createReportEvidence: vi.fn(),
  },
}));

const listNotesMock = vi.mocked(investigationApi.listInvestigationNotes);
const listEvidenceMock = vi.mocked(investigationApi.listReportEvidence);
const createNoteMock = vi.mocked(investigationApi.createInvestigationNote);
const createEvidenceMock = vi.mocked(investigationApi.createReportEvidence);

const NOTE_REQUEST: InvestigationNoteCreate = {
  content: "Cross-checked the reported thread and linked posts.",
};
const EVIDENCE_REQUEST: ReportEvidenceCreate = {
  evidence_type: "url",
  reference: "https://example.com/evidence/1",
  description: "Public post containing the reported message.",
};

function seedRelatedQueries(queryClient: ReturnType<typeof createQueryClient>) {
  queryClient.setQueryData(queryKeys.investigation.notes(101), []);
  queryClient.setQueryData(queryKeys.investigation.notes(102), []);
  queryClient.setQueryData(queryKeys.investigation.evidence(101), []);
  queryClient.setQueryData(queryKeys.investigation.evidence(102), []);
  queryClient.setQueryData(queryKeys.reports.list(), []);
}

function expectOnlyInvalidated(
  queryClient: ReturnType<typeof createQueryClient>,
  invalidatedKey: readonly unknown[],
) {
  const keys = [
    queryKeys.investigation.notes(101),
    queryKeys.investigation.notes(102),
    queryKeys.investigation.evidence(101),
    queryKeys.investigation.evidence(102),
    queryKeys.reports.list(),
  ];
  for (const key of keys) {
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(
      JSON.stringify(key) === JSON.stringify(invalidatedKey),
    );
  }
}

function renderWithQueryClient<T>(callback: () => T) {
  const queryClient = createQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, ...renderHook(callback, { wrapper }) };
}

beforeEach(() => {
  listNotesMock.mockReset();
  listEvidenceMock.mockReset();
  createNoteMock.mockReset();
  createEvidenceMock.mockReset();
});

describe("useInvestigationNotes", () => {
  it("shows loading and then returns investigation notes", async () => {
    const pending = deferred<InvestigationNote[]>();
    listNotesMock.mockReturnValueOnce(pending.promise);

    const { result } = renderWithQueryClient(() =>
      useInvestigationNotes(101),
    );

    expect(result.current.isPending).toBe(true);
    expect(result.current.data).toBeUndefined();

    const notes = [makeInvestigationNote()];
    await act(async () => {
      pending.resolve(notes);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual(notes);
    expect(listNotesMock).toHaveBeenCalledWith(101);
    expect(listNotesMock).toHaveBeenCalledTimes(1);
  });

  it("exposes note errors without retrying and refetches on demand", async () => {
    const apiError = new ApiError({
      status: 500,
      message: "The server encountered an error. Please try again later.",
      path: "/api/v1/reports/101/notes",
    });
    const first = [makeInvestigationNote({ id: 701 })];
    const second = [makeInvestigationNote({ id: 702, content: "Updated" })];
    listNotesMock
      .mockRejectedValueOnce(apiError)
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second);

    const { result } = renderWithQueryClient(() =>
      useInvestigationNotes(101),
    );

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error).toBe(apiError);
    expect(listNotesMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.refetch();
    });
    await waitFor(() => {
      expect(result.current.data).toEqual(first);
    });

    await act(async () => {
      await result.current.refetch();
    });
    await waitFor(() => {
      expect(result.current.data).toEqual(second);
    });
    expect(listNotesMock).toHaveBeenCalledTimes(3);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    "stays disabled for invalid report ID %s",
    async (invalidId) => {
      const { result } = renderWithQueryClient(() =>
        useInvestigationNotes(invalidId),
      );

      await act(async () => {
        await Promise.resolve();
      });

      expect(result.current.fetchStatus).toBe("idle");
      expect(result.current.isFetching).toBe(false);
      expect(listNotesMock).not.toHaveBeenCalled();
    },
  );

  it("reuses cached notes for repeated queries of the same report", async () => {
    const notes = [makeInvestigationNote()];
    listNotesMock.mockResolvedValueOnce(notes);

    const { result } = renderWithQueryClient(() => ({
      first: useInvestigationNotes(101),
      second: useInvestigationNotes(101),
    }));

    await waitFor(() => {
      expect(result.current.first.data).toEqual(notes);
      expect(result.current.second.data).toEqual(notes);
    });
    expect(listNotesMock).toHaveBeenCalledTimes(1);
    expect(listNotesMock).toHaveBeenCalledWith(101);
  });

  it("uses separate cache entries for different report IDs", async () => {
    const notes101 = [makeInvestigationNote({ id: 701, report_id: 101 })];
    const notes102 = [makeInvestigationNote({ id: 702, report_id: 102 })];
    listNotesMock.mockImplementation(async (reportId) =>
      reportId === 101 ? notes101 : notes102,
    );

    const queryClient = createQueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result, rerender } = renderHook(
      ({ reportId }: { reportId: number }) =>
        useInvestigationNotes(reportId),
      { initialProps: { reportId: 101 }, wrapper },
    );

    await waitFor(() => {
      expect(result.current.data).toEqual(notes101);
    });

    rerender({ reportId: 102 });

    await waitFor(() => {
      expect(result.current.data).toEqual(notes102);
    });
    expect(listNotesMock).toHaveBeenNthCalledWith(1, 101);
    expect(listNotesMock).toHaveBeenNthCalledWith(2, 102);
    expect(
      queryClient.getQueryData(queryKeys.investigation.notes(101)),
    ).toEqual(notes101);
    expect(
      queryClient.getQueryData(queryKeys.investigation.notes(102)),
    ).toEqual(notes102);
  });
});

describe("useReportEvidence", () => {
  it("shows loading and then returns evidence", async () => {
    const pending = deferred<ReportEvidence[]>();
    listEvidenceMock.mockReturnValueOnce(pending.promise);

    const { result } = renderWithQueryClient(() => useReportEvidence(101));

    expect(result.current.isPending).toBe(true);

    const evidence = [makeReportEvidence()];
    await act(async () => {
      pending.resolve(evidence);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual(evidence);
    expect(listEvidenceMock).toHaveBeenCalledWith(101);
  });

  it("exposes evidence errors and refetches independently", async () => {
    const first = [makeReportEvidence({ id: 801 })];
    const second = [makeReportEvidence({ id: 802 })];
    listEvidenceMock
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second);

    const { result } = renderWithQueryClient(() => useReportEvidence(101));

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(listEvidenceMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.refetch();
    });
    await waitFor(() => {
      expect(result.current.data).toEqual(first);
    });

    await act(async () => {
      await result.current.refetch();
    });
    await waitFor(() => {
      expect(result.current.data).toEqual(second);
    });
  });

  it.each([0, -1, 1.5, Number.NaN, Number.NEGATIVE_INFINITY, 2 ** 53])(
    "stays disabled for invalid report ID %s",
    async (invalidId) => {
      const { result } = renderWithQueryClient(() =>
        useReportEvidence(invalidId),
      );

      await act(async () => {
        await Promise.resolve();
      });

      expect(result.current.fetchStatus).toBe("idle");
      expect(result.current.isFetching).toBe(false);
      expect(listEvidenceMock).not.toHaveBeenCalled();
    },
  );

  it("reuses cached evidence and separates report IDs", async () => {
    const evidence101 = [makeReportEvidence({ id: 801, report_id: 101 })];
    const evidence102 = [makeReportEvidence({ id: 802, report_id: 102 })];
    listEvidenceMock.mockImplementation(async (reportId) =>
      reportId === 101 ? evidence101 : evidence102,
    );

    const { result, queryClient } = renderWithQueryClient(() => ({
      first: useReportEvidence(101),
      second: useReportEvidence(101),
    }));

    await waitFor(() => {
      expect(result.current.first.data).toEqual(evidence101);
      expect(result.current.second.data).toEqual(evidence101);
    });
    expect(listEvidenceMock).toHaveBeenCalledTimes(1);
    expect(
      queryClient.getQueryData(queryKeys.investigation.evidence(101)),
    ).toEqual(evidence101);

    const other = renderWithQueryClient(() => useReportEvidence(102));
    await waitFor(() => {
      expect(other.result.current.data).toEqual(evidence102);
    });
    expect(listEvidenceMock).toHaveBeenNthCalledWith(2, 102);
  });

  it("uses keys independent from notes and keeps note errors isolated from evidence", async () => {
    const notesError = new ApiError({
      status: 500,
      message: "The notes endpoint failed.",
      path: "/api/v1/reports/101/notes",
    });
    const evidence = [makeReportEvidence()];
    listNotesMock.mockRejectedValueOnce(notesError);
    listEvidenceMock.mockResolvedValueOnce(evidence);

    const { result, queryClient } = renderWithQueryClient(() => ({
      notes: useInvestigationNotes(101),
      evidence: useReportEvidence(101),
    }));

    await waitFor(() => {
      expect(result.current.notes.isError).toBe(true);
      expect(result.current.evidence.isSuccess).toBe(true);
    });
    expect(result.current.evidence.data).toEqual(evidence);
    expect(
      queryClient.getQueryData(queryKeys.investigation.notes(101)),
    ).toBeUndefined();
    expect(
      queryClient.getQueryData(queryKeys.investigation.evidence(101)),
    ).toEqual(evidence);
    expect(queryKeys.investigation.notes(101)).not.toEqual(
      queryKeys.investigation.evidence(101),
    );
  });
});

describe("useCreateInvestigationNote", () => {
  it("calls createInvestigationNote with the report ID and content and exposes pending and success states", async () => {
    const pending = deferred<InvestigationNote>();
    createNoteMock.mockReturnValueOnce(pending.promise);
    const { result } = renderWithQueryClient(() =>
      useCreateInvestigationNote(),
    );

    act(() => {
      result.current.mutate({ reportId: 101, request: NOTE_REQUEST });
    });

    await waitFor(() => {
      expect(result.current.isPending).toBe(true);
    });
    expect(result.current.isSuccess).toBe(false);
    expect(result.current.data).toBeUndefined();
    expect(createNoteMock).toHaveBeenCalledTimes(1);
    expect(createNoteMock).toHaveBeenCalledWith(101, NOTE_REQUEST);

    const created = makeInvestigationNote({
      id: 703,
      report_id: 101,
      content: NOTE_REQUEST.content,
    });
    await act(async () => {
      pending.resolve(created);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.isPending).toBe(false);
    expect(result.current.data).toEqual(created);
  });

  it("invalidates only the notes query for the submitted report after success", async () => {
    const created = makeInvestigationNote({
      id: 703,
      report_id: 102,
      content: NOTE_REQUEST.content,
    });
    createNoteMock.mockResolvedValueOnce(created);
    const { result, queryClient } = renderWithQueryClient(() =>
      useCreateInvestigationNote(),
    );
    seedRelatedQueries(queryClient);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate({ reportId: 102, request: NOTE_REQUEST });
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(invalidateSpy).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.investigation.notes(102),
      exact: true,
    });
    expectOnlyInvalidated(queryClient, queryKeys.investigation.notes(102));
  });

  it("exposes error state and does not invalidate any query on failure", async () => {
    const failure = new ApiError({
      status: 409,
      message: "The report state conflicts with this action.",
      path: "/api/v1/reports/101/notes",
    });
    createNoteMock.mockRejectedValueOnce(failure);
    const { result, queryClient } = renderWithQueryClient(() =>
      useCreateInvestigationNote(),
    );
    seedRelatedQueries(queryClient);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate({ reportId: 101, request: NOTE_REQUEST });
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.isPending).toBe(false);
    expect(result.current.error).toBe(failure);
    expect(result.current.data).toBeUndefined();
    expect(invalidateSpy).not.toHaveBeenCalled();
    for (const key of [
      queryKeys.investigation.notes(101),
      queryKeys.investigation.notes(102),
      queryKeys.investigation.evidence(101),
      queryKeys.investigation.evidence(102),
      queryKeys.reports.list(),
    ]) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
    }
  });
});

describe("useCreateReportEvidence", () => {
  it("calls createReportEvidence with all three request fields and exposes pending and success states", async () => {
    const pending = deferred<ReportEvidence>();
    createEvidenceMock.mockReturnValueOnce(pending.promise);
    const { result } = renderWithQueryClient(() => useCreateReportEvidence());

    act(() => {
      result.current.mutate({ reportId: 101, request: EVIDENCE_REQUEST });
    });

    await waitFor(() => {
      expect(result.current.isPending).toBe(true);
    });
    expect(result.current.isSuccess).toBe(false);
    expect(createEvidenceMock).toHaveBeenCalledTimes(1);
    expect(createEvidenceMock).toHaveBeenCalledWith(101, EVIDENCE_REQUEST);

    const created = makeReportEvidence({
      id: 803,
      report_id: 101,
      evidence_type: EVIDENCE_REQUEST.evidence_type,
      reference: EVIDENCE_REQUEST.reference,
      description: EVIDENCE_REQUEST.description,
    });
    await act(async () => {
      pending.resolve(created);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.isPending).toBe(false);
    expect(result.current.data).toEqual(created);
  });

  it("invalidates only the evidence query for the submitted report after success", async () => {
    const created = makeReportEvidence({
      id: 803,
      report_id: 101,
      evidence_type: EVIDENCE_REQUEST.evidence_type,
      reference: EVIDENCE_REQUEST.reference,
      description: EVIDENCE_REQUEST.description,
    });
    createEvidenceMock.mockResolvedValueOnce(created);
    const { result, queryClient } = renderWithQueryClient(() =>
      useCreateReportEvidence(),
    );
    seedRelatedQueries(queryClient);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate({ reportId: 101, request: EVIDENCE_REQUEST });
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(invalidateSpy).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.investigation.evidence(101),
      exact: true,
    });
    expectOnlyInvalidated(queryClient, queryKeys.investigation.evidence(101));
  });

  it("exposes network error state and does not invalidate any query on failure", async () => {
    const failure = new ApiNetworkError(
      "/api/v1/reports/101/evidence",
      "Failed to fetch",
    );
    createEvidenceMock.mockRejectedValueOnce(failure);
    const { result, queryClient } = renderWithQueryClient(() =>
      useCreateReportEvidence(),
    );
    seedRelatedQueries(queryClient);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate({ reportId: 101, request: EVIDENCE_REQUEST });
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.isPending).toBe(false);
    expect(result.current.error).toBe(failure);
    expect(result.current.data).toBeUndefined();
    expect(invalidateSpy).not.toHaveBeenCalled();
    for (const key of [
      queryKeys.investigation.notes(101),
      queryKeys.investigation.notes(102),
      queryKeys.investigation.evidence(101),
      queryKeys.investigation.evidence(102),
      queryKeys.reports.list(),
    ]) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
    }
  });
});
