import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { investigationApi } from "../features/investigation/api/investigationApi";
import { useInvestigationNotes } from "../features/investigation/hooks/useInvestigationNotes";
import { useReportEvidence } from "../features/investigation/hooks/useReportEvidence";
import type {
  InvestigationNote,
  ReportEvidence,
} from "../features/investigation/types/investigation";
import { ApiError } from "../lib/api/apiError";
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
  },
}));

const listNotesMock = vi.mocked(investigationApi.listInvestigationNotes);
const listEvidenceMock = vi.mocked(investigationApi.listReportEvidence);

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
