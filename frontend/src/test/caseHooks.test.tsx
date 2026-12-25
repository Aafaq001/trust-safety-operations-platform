import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { casesApi } from "../features/cases/api/casesApi";
import { useAddReportToCase } from "../features/cases/hooks/useAddReportToCase";
import { useAssignCase } from "../features/cases/hooks/useAssignCase";
import { useCase } from "../features/cases/hooks/useCase";
import { useCaseEvents } from "../features/cases/hooks/useCaseEvents";
import { useCases } from "../features/cases/hooks/useCases";
import { useCreateCase } from "../features/cases/hooks/useCreateCase";
import { useUnassignCase } from "../features/cases/hooks/useUnassignCase";
import { useUpdateCasePriority } from "../features/cases/hooks/useUpdateCasePriority";
import { useUpdateCaseStatus } from "../features/cases/hooks/useUpdateCaseStatus";
import type {
  CaseAssignmentUpdate,
  CaseEvent,
  CasePriorityUpdate,
  CaseReport,
  CaseReportCreate,
  CaseStatusUpdate,
  InvestigationCase,
  InvestigationCaseCreate,
} from "../features/cases/types/case";
import { ApiError, ApiNetworkError } from "../lib/api/apiError";
import { createQueryClient } from "../lib/query/queryClient";
import { queryKeys } from "../lib/query/queryKeys";
import { deferred } from "./testAuth";
import {
  makeCase,
  makeCaseEvent,
  makeCaseReport,
} from "./testFixtures";

vi.mock("../features/cases/api/casesApi", () => ({
  casesApi: {
    listCases: vi.fn(),
    getCase: vi.fn(),
    getCaseEvents: vi.fn(),
    createCase: vi.fn(),
    addReportToCase: vi.fn(),
    assignCase: vi.fn(),
    unassignCase: vi.fn(),
    updateCaseStatus: vi.fn(),
    updateCasePriority: vi.fn(),
  },
}));

const listCasesMock = vi.mocked(casesApi.listCases);
const getCaseMock = vi.mocked(casesApi.getCase);
const getCaseEventsMock = vi.mocked(casesApi.getCaseEvents);
const createCaseMock = vi.mocked(casesApi.createCase);
const addReportToCaseMock = vi.mocked(casesApi.addReportToCase);
const assignCaseMock = vi.mocked(casesApi.assignCase);
const unassignCaseMock = vi.mocked(casesApi.unassignCase);
const updateCaseStatusMock = vi.mocked(casesApi.updateCaseStatus);
const updateCasePriorityMock = vi.mocked(casesApi.updateCasePriority);

const CASE_CREATE_REQUEST: InvestigationCaseCreate = {
  title: "Synthetic case for mutation hook coverage",
  priority: "high",
  description: "Synthetic case description.",
};
const CASE_REPORT_CREATE_REQUEST: CaseReportCreate = { report_id: 101 };
const CASE_ASSIGNMENT_REQUEST: CaseAssignmentUpdate = {
  target_moderator_id: 2001,
};
const CASE_STATUS_REQUEST: CaseStatusUpdate = { status: "pending_review" };
const CASE_PRIORITY_REQUEST: CasePriorityUpdate = { priority: "critical" };

function seedCaseQueries(queryClient: ReturnType<typeof createQueryClient>) {
  queryClient.setQueryData(queryKeys.cases.list(), [makeCase({ id: 456 })]);
  queryClient.setQueryData(queryKeys.cases.detail(456), makeCase({ id: 456 }));
  queryClient.setQueryData(queryKeys.cases.detail(457), makeCase({ id: 457 }));
  queryClient.setQueryData(queryKeys.cases.events(456), [
    makeCaseEvent({ id: 1, case_id: 456 }),
  ]);
  queryClient.setQueryData(queryKeys.cases.events(457), [
    makeCaseEvent({ id: 2, case_id: 457 }),
  ]);
  queryClient.setQueryData(queryKeys.reports.list(), []);
}

function expectOnlyCaseKeysInvalidated(
  queryClient: ReturnType<typeof createQueryClient>,
  invalidatedKeys: ReadonlyArray<readonly unknown[]>,
) {
  const keys = [
    queryKeys.cases.list(),
    queryKeys.cases.detail(456),
    queryKeys.cases.detail(457),
    queryKeys.cases.events(456),
    queryKeys.cases.events(457),
    queryKeys.reports.list(),
  ];
  for (const key of keys) {
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(
      invalidatedKeys.some(
        (invalidatedKey) =>
          JSON.stringify(invalidatedKey) === JSON.stringify(key),
      ),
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
  listCasesMock.mockReset();
  getCaseMock.mockReset();
  getCaseEventsMock.mockReset();
  createCaseMock.mockReset();
  addReportToCaseMock.mockReset();
  assignCaseMock.mockReset();
  unassignCaseMock.mockReset();
  updateCaseStatusMock.mockReset();
  updateCasePriorityMock.mockReset();
});

describe("useCases", () => {
  it("shows loading and then returns cases", async () => {
    const pending = deferred<InvestigationCase[]>();
    listCasesMock.mockReturnValueOnce(pending.promise);

    const { result } = renderWithQueryClient(() => useCases());

    expect(result.current.isPending).toBe(true);
    expect(result.current.data).toBeUndefined();

    const cases = [makeCase()];
    await act(async () => {
      pending.resolve(cases);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual(cases);
    expect(listCasesMock).toHaveBeenCalledTimes(1);
  });

  it("exposes errors without retrying and refetches on demand", async () => {
    const apiError = new ApiError({
      status: 500,
      message: "The server encountered an error. Please try again later.",
      path: "/api/v1/cases",
    });
    const first = [makeCase({ id: 456 })];
    const second = [makeCase({ id: 457 })];
    listCasesMock
      .mockRejectedValueOnce(apiError)
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second);

    const { result, queryClient } = renderWithQueryClient(() => useCases());

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error).toBe(apiError);
    expect(listCasesMock).toHaveBeenCalledTimes(1);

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
    expect(listCasesMock).toHaveBeenCalledTimes(3);
    expect(queryClient.getQueryData(queryKeys.cases.list())).toEqual(second);
  });

  it("reuses the cached case list for repeated queries", async () => {
    const cases = [makeCase()];
    listCasesMock.mockResolvedValueOnce(cases);

    const { result } = renderWithQueryClient(() => ({
      first: useCases(),
      second: useCases(),
    }));

    await waitFor(() => {
      expect(result.current.first.data).toEqual(cases);
      expect(result.current.second.data).toEqual(cases);
    });
    expect(listCasesMock).toHaveBeenCalledTimes(1);
  });
});

describe("useCase", () => {
  it("loads a case by ID", async () => {
    const investigationCase = makeCase({ id: 42 });
    getCaseMock.mockResolvedValueOnce(investigationCase);

    const { result } = renderWithQueryClient(() => useCase(42));

    await waitFor(() => {
      expect(result.current.data).toEqual(investigationCase);
    });
    expect(getCaseMock).toHaveBeenCalledWith(42);
  });

  it("exposes case errors and supports refetch", async () => {
    const first = makeCase({ id: 42, title: "Recovered case" });
    getCaseMock
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce(first);

    const { result } = renderWithQueryClient(() => useCase(42));

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(getCaseMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.refetch();
    });
    await waitFor(() => {
      expect(result.current.data).toEqual(first);
    });
    expect(getCaseMock).toHaveBeenCalledTimes(2);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    "stays disabled for invalid case ID %s",
    async (invalidId) => {
      const { result } = renderWithQueryClient(() => useCase(invalidId));

      await act(async () => {
        await Promise.resolve();
      });

      expect(result.current.fetchStatus).toBe("idle");
      expect(result.current.isFetching).toBe(false);
      expect(getCaseMock).not.toHaveBeenCalled();
    },
  );

  it("uses separate cache entries for different case IDs and reuses repeated queries", async () => {
    const case456 = makeCase({ id: 456, title: "Case 456" });
    const case457 = makeCase({ id: 457, title: "Case 457" });
    getCaseMock.mockImplementation(async (caseId) =>
      caseId === 456 ? case456 : case457,
    );

    const { result, queryClient } = renderWithQueryClient(() => ({
      first: useCase(456),
      second: useCase(456),
    }));

    await waitFor(() => {
      expect(result.current.first.data).toEqual(case456);
      expect(result.current.second.data).toEqual(case456);
    });
    expect(getCaseMock).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(queryKeys.cases.detail(456))).toEqual(
      case456,
    );

    const other = renderWithQueryClient(() => useCase(457));
    await waitFor(() => {
      expect(other.result.current.data).toEqual(case457);
    });
    expect(getCaseMock).toHaveBeenCalledTimes(2);
    expect(queryClient.getQueryData(queryKeys.cases.detail(456))).toEqual(
      case456,
    );
    expect(other.queryClient.getQueryData(queryKeys.cases.detail(457))).toEqual(
      case457,
    );
  });
});

describe("useCaseEvents", () => {
  it("shows loading and then returns case events", async () => {
    const pending = deferred<CaseEvent[]>();
    getCaseEventsMock.mockReturnValueOnce(pending.promise);

    const { result } = renderWithQueryClient(() => useCaseEvents(456));

    expect(result.current.isPending).toBe(true);

    const events = [makeCaseEvent()];
    await act(async () => {
      pending.resolve(events);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual(events);
    expect(getCaseEventsMock).toHaveBeenCalledWith(456);
  });

  it("exposes event errors and refetches on demand", async () => {
    const first = [makeCaseEvent({ id: 1 })];
    const second = [makeCaseEvent({ id: 2 })];
    getCaseEventsMock
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second);

    const { result } = renderWithQueryClient(() => useCaseEvents(456));

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(getCaseEventsMock).toHaveBeenCalledTimes(1);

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
    expect(getCaseEventsMock).toHaveBeenCalledTimes(3);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.NEGATIVE_INFINITY, 2 ** 53])(
    "stays disabled for invalid case ID %s",
    async (invalidId) => {
      const { result } = renderWithQueryClient(() =>
        useCaseEvents(invalidId),
      );

      await act(async () => {
        await Promise.resolve();
      });

      expect(result.current.fetchStatus).toBe("idle");
      expect(result.current.isFetching).toBe(false);
      expect(getCaseEventsMock).not.toHaveBeenCalled();
    },
  );

  it("uses separate cache entries for different case IDs and reuses repeated queries", async () => {
    const events456 = [makeCaseEvent({ id: 1, case_id: 456 })];
    const events457 = [makeCaseEvent({ id: 2, case_id: 457 })];
    getCaseEventsMock.mockImplementation(async (caseId) =>
      caseId === 456 ? events456 : events457,
    );

    const { result, queryClient } = renderWithQueryClient(() => ({
      first: useCaseEvents(456),
      second: useCaseEvents(456),
    }));

    await waitFor(() => {
      expect(result.current.first.data).toEqual(events456);
      expect(result.current.second.data).toEqual(events456);
    });
    expect(getCaseEventsMock).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(queryKeys.cases.events(456))).toEqual(
      events456,
    );

    const other = renderWithQueryClient(() => useCaseEvents(457));
    await waitFor(() => {
      expect(other.result.current.data).toEqual(events457);
    });
    expect(getCaseEventsMock).toHaveBeenCalledTimes(2);
    expect(queryClient.getQueryData(queryKeys.cases.events(456))).toEqual(
      events456,
    );
    expect(other.queryClient.getQueryData(queryKeys.cases.events(457))).toEqual(
      events457,
    );
  });
});

describe("useCreateCase", () => {
  it("calls createCase with the exact request and exposes pending and success states", async () => {
    const pending = deferred<InvestigationCase>();
    createCaseMock.mockReturnValueOnce(pending.promise);
    const { result } = renderWithQueryClient(() => useCreateCase());

    act(() => {
      result.current.mutate(CASE_CREATE_REQUEST);
    });

    await waitFor(() => {
      expect(result.current.isPending).toBe(true);
    });
    expect(result.current.isSuccess).toBe(false);
    expect(result.current.data).toBeUndefined();
    expect(createCaseMock).toHaveBeenCalledTimes(1);
    expect(createCaseMock).toHaveBeenCalledWith(CASE_CREATE_REQUEST);

    const created = makeCase({
      id: 700,
      title: CASE_CREATE_REQUEST.title,
      priority: "high",
      description: CASE_CREATE_REQUEST.description ?? null,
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

  it("invalidates only the case list after successful creation without writing to the cache", async () => {
    const created = makeCase({ id: 700, title: CASE_CREATE_REQUEST.title });
    createCaseMock.mockResolvedValueOnce(created);
    const { result, queryClient } = renderWithQueryClient(() => useCreateCase());
    seedCaseQueries(queryClient);
    const originalList = queryClient.getQueryData(queryKeys.cases.list());
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate(CASE_CREATE_REQUEST);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(invalidateSpy).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.cases.list(),
      exact: true,
    });
    expectOnlyCaseKeysInvalidated(queryClient, [queryKeys.cases.list()]);
    expect(queryClient.getQueryData(queryKeys.cases.list())).toEqual(
      originalList,
    );
  });

  it("exposes error state and does not invalidate any query on failure", async () => {
    const failure = new ApiError({
      status: 409,
      message: "The case could not be created.",
      path: "/api/v1/cases",
    });
    createCaseMock.mockRejectedValueOnce(failure);
    const { result, queryClient } = renderWithQueryClient(() => useCreateCase());
    seedCaseQueries(queryClient);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate(CASE_CREATE_REQUEST);
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.isPending).toBe(false);
    expect(result.current.error).toBe(failure);
    expect(result.current.data).toBeUndefined();
    expect(invalidateSpy).not.toHaveBeenCalled();
    expectOnlyCaseKeysInvalidated(queryClient, []);
  });
});

describe("useAddReportToCase", () => {
  it("calls addReportToCase with the case ID and report request and exposes pending and success states", async () => {
    const pending = deferred<CaseReport>();
    addReportToCaseMock.mockReturnValueOnce(pending.promise);
    const { result } = renderWithQueryClient(() => useAddReportToCase());

    act(() => {
      result.current.mutate({
        caseId: 456,
        request: CASE_REPORT_CREATE_REQUEST,
      });
    });

    await waitFor(() => {
      expect(result.current.isPending).toBe(true);
    });
    expect(result.current.isSuccess).toBe(false);
    expect(result.current.data).toBeUndefined();
    expect(addReportToCaseMock).toHaveBeenCalledTimes(1);
    expect(addReportToCaseMock).toHaveBeenCalledWith(
      456,
      CASE_REPORT_CREATE_REQUEST,
    );

    const association = makeCaseReport({
      id: 951,
      case_id: 456,
      report_id: 101,
    });
    await act(async () => {
      pending.resolve(association);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.isPending).toBe(false);
    expect(result.current.data).toEqual(association);
  });

  it("invalidates case detail, case events, and the case list after success without fabricating events", async () => {
    const association = makeCaseReport({
      id: 952,
      case_id: 457,
      report_id: 101,
    });
    addReportToCaseMock.mockResolvedValueOnce(association);
    const { result, queryClient } = renderWithQueryClient(() =>
      useAddReportToCase(),
    );
    seedCaseQueries(queryClient);
    const originalEvents = queryClient.getQueryData(
      queryKeys.cases.events(457),
    );
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate({
        caseId: 457,
        request: CASE_REPORT_CREATE_REQUEST,
      });
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(invalidateSpy).toHaveBeenCalledTimes(3);
    expect(invalidateSpy).toHaveBeenNthCalledWith(1, {
      queryKey: queryKeys.cases.detail(457),
      exact: true,
    });
    expect(invalidateSpy).toHaveBeenNthCalledWith(2, {
      queryKey: queryKeys.cases.events(457),
      exact: true,
    });
    expect(invalidateSpy).toHaveBeenNthCalledWith(3, {
      queryKey: queryKeys.cases.list(),
      exact: true,
    });
    expectOnlyCaseKeysInvalidated(queryClient, [
      queryKeys.cases.detail(457),
      queryKeys.cases.events(457),
      queryKeys.cases.list(),
    ]);
    expect(queryClient.getQueryData(queryKeys.cases.events(457))).toEqual(
      originalEvents,
    );
  });

  it("exposes error state and does not invalidate any query on failure", async () => {
    const failure = new ApiNetworkError(
      "/api/v1/cases/456/reports",
      "Failed to fetch",
    );
    addReportToCaseMock.mockRejectedValueOnce(failure);
    const { result, queryClient } = renderWithQueryClient(() =>
      useAddReportToCase(),
    );
    seedCaseQueries(queryClient);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate({
        caseId: 456,
        request: CASE_REPORT_CREATE_REQUEST,
      });
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.isPending).toBe(false);
    expect(result.current.error).toBe(failure);
    expect(result.current.data).toBeUndefined();
    expect(invalidateSpy).not.toHaveBeenCalled();
    expectOnlyCaseKeysInvalidated(queryClient, []);
  });

  it("keeps in-flight mutations bound to their original case ID", async () => {
    const first = deferred<CaseReport>();
    const second = deferred<CaseReport>();
    addReportToCaseMock.mockImplementation((caseId) =>
      caseId === 456 ? first.promise : second.promise,
    );
    const { result, queryClient } = renderWithQueryClient(() =>
      useAddReportToCase(),
    );
    seedCaseQueries(queryClient);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate({ caseId: 456, request: { report_id: 101 } });
      result.current.mutate({ caseId: 457, request: { report_id: 102 } });
    });

    await waitFor(() => {
      expect(addReportToCaseMock).toHaveBeenCalledTimes(2);
    });
    expect(addReportToCaseMock).toHaveBeenNthCalledWith(1, 456, {
      report_id: 101,
    });
    expect(addReportToCaseMock).toHaveBeenNthCalledWith(2, 457, {
      report_id: 102,
    });

    await act(async () => {
      first.resolve(makeCaseReport({ case_id: 456, report_id: 101 }));
    });
    await waitFor(() => {
      expect(
        queryClient.getQueryState(queryKeys.cases.detail(456))?.isInvalidated,
      ).toBe(true);
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.cases.detail(456),
      exact: true,
    });
    expect(invalidateSpy).not.toHaveBeenCalledWith({
      queryKey: queryKeys.cases.detail(457),
      exact: true,
    });
    expect(
      queryClient.getQueryState(queryKeys.cases.detail(457))?.isInvalidated,
    ).toBe(false);
    expect(
      queryClient.getQueryState(queryKeys.cases.events(457))?.isInvalidated,
    ).toBe(false);

    await act(async () => {
      second.resolve(makeCaseReport({ case_id: 457, report_id: 102 }));
    });
    await waitFor(() => {
      expect(
        queryClient.getQueryState(queryKeys.cases.detail(457))?.isInvalidated,
      ).toBe(true);
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.cases.events(457),
      exact: true,
    });
  });
});

describe("useAssignCase", () => {
  it("calls assignCase with the exact case ID and request and exposes pending and success states", async () => {
    const pending = deferred<InvestigationCase>();
    assignCaseMock.mockReturnValueOnce(pending.promise);
    const { result } = renderWithQueryClient(() => useAssignCase());

    act(() => {
      result.current.mutate({
        caseId: 456,
        request: CASE_ASSIGNMENT_REQUEST,
      });
    });

    await waitFor(() => {
      expect(result.current.isPending).toBe(true);
    });
    expect(result.current.isSuccess).toBe(false);
    expect(result.current.data).toBeUndefined();
    expect(assignCaseMock).toHaveBeenCalledTimes(1);
    expect(assignCaseMock).toHaveBeenCalledWith(456, CASE_ASSIGNMENT_REQUEST);

    const updated = makeCase({ id: 456, assigned_moderator_id: 2001 });
    await act(async () => {
      pending.resolve(updated);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.isPending).toBe(false);
    expect(result.current.data).toEqual(updated);
  });

  it("invalidates only the mutated case detail, events, and list after success without writing to the cache", async () => {
    const updated = makeCase({
      id: 456,
      assigned_moderator_id: 2001,
      updated_at: "2026-08-18T12:00:00Z",
    });
    assignCaseMock.mockResolvedValueOnce(updated);
    const { result, queryClient } = renderWithQueryClient(() => useAssignCase());
    seedCaseQueries(queryClient);
    const originalList = queryClient.getQueryData(queryKeys.cases.list());
    const originalDetail = queryClient.getQueryData(
      queryKeys.cases.detail(456),
    );
    const originalEvents = queryClient.getQueryData(
      queryKeys.cases.events(456),
    );
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate({
        caseId: 456,
        request: CASE_ASSIGNMENT_REQUEST,
      });
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(invalidateSpy).toHaveBeenCalledTimes(3);
    expect(invalidateSpy).toHaveBeenNthCalledWith(1, {
      queryKey: queryKeys.cases.detail(456),
      exact: true,
    });
    expect(invalidateSpy).toHaveBeenNthCalledWith(2, {
      queryKey: queryKeys.cases.events(456),
      exact: true,
    });
    expect(invalidateSpy).toHaveBeenNthCalledWith(3, {
      queryKey: queryKeys.cases.list(),
      exact: true,
    });
    expectOnlyCaseKeysInvalidated(queryClient, [
      queryKeys.cases.detail(456),
      queryKeys.cases.events(456),
      queryKeys.cases.list(),
    ]);
    expect(queryClient.getQueryData(queryKeys.cases.list())).toEqual(
      originalList,
    );
    expect(queryClient.getQueryData(queryKeys.cases.detail(456))).toEqual(
      originalDetail,
    );
    expect(queryClient.getQueryData(queryKeys.cases.events(456))).toEqual(
      originalEvents,
    );
  });

  it("exposes error state and does not invalidate any query on failure", async () => {
    const failure = new ApiError({
      status: 403,
      message: "raw assignment failure",
      path: "/api/v1/cases/456/assignment",
    });
    assignCaseMock.mockRejectedValueOnce(failure);
    const { result, queryClient } = renderWithQueryClient(() => useAssignCase());
    seedCaseQueries(queryClient);
    const originalDetail = queryClient.getQueryData(
      queryKeys.cases.detail(456),
    );
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate({
        caseId: 456,
        request: CASE_ASSIGNMENT_REQUEST,
      });
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.isPending).toBe(false);
    expect(result.current.error).toBe(failure);
    expect(result.current.data).toBeUndefined();
    expect(invalidateSpy).not.toHaveBeenCalled();
    expectOnlyCaseKeysInvalidated(queryClient, []);
    expect(queryClient.getQueryData(queryKeys.cases.detail(456))).toEqual(
      originalDetail,
    );
  });

  it("keeps in-flight mutations bound to their original case ID", async () => {
    const first = deferred<InvestigationCase>();
    const second = deferred<InvestigationCase>();
    assignCaseMock.mockImplementation((caseId) =>
      caseId === 456 ? first.promise : second.promise,
    );
    const { result, queryClient } = renderWithQueryClient(() => useAssignCase());
    seedCaseQueries(queryClient);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate({
        caseId: 456,
        request: { target_moderator_id: 2001 },
      });
      result.current.mutate({
        caseId: 457,
        request: { target_moderator_id: 2001 },
      });
    });

    await waitFor(() => {
      expect(assignCaseMock).toHaveBeenCalledTimes(2);
    });
    expect(assignCaseMock).toHaveBeenNthCalledWith(1, 456, {
      target_moderator_id: 2001,
    });
    expect(assignCaseMock).toHaveBeenNthCalledWith(2, 457, {
      target_moderator_id: 2001,
    });

    await act(async () => {
      first.resolve(makeCase({ id: 456, assigned_moderator_id: 2001 }));
    });
    await waitFor(() => {
      expect(
        queryClient.getQueryState(queryKeys.cases.detail(456))?.isInvalidated,
      ).toBe(true);
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.cases.detail(456),
      exact: true,
    });
    expect(invalidateSpy).not.toHaveBeenCalledWith({
      queryKey: queryKeys.cases.detail(457),
      exact: true,
    });
    expect(
      queryClient.getQueryState(queryKeys.cases.detail(457))?.isInvalidated,
    ).toBe(false);
    expect(
      queryClient.getQueryState(queryKeys.cases.events(457))?.isInvalidated,
    ).toBe(false);

    await act(async () => {
      second.resolve(makeCase({ id: 457, assigned_moderator_id: 2001 }));
    });
    await waitFor(() => {
      expect(
        queryClient.getQueryState(queryKeys.cases.events(457))?.isInvalidated,
      ).toBe(true);
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.cases.detail(457),
      exact: true,
    });
  });
});

describe("useUnassignCase", () => {
  it("calls unassignCase with the exact case ID and exposes pending and success states", async () => {
    const pending = deferred<InvestigationCase>();
    unassignCaseMock.mockReturnValueOnce(pending.promise);
    const { result } = renderWithQueryClient(() => useUnassignCase());

    act(() => {
      result.current.mutate({ caseId: 456 });
    });

    await waitFor(() => {
      expect(result.current.isPending).toBe(true);
    });
    expect(result.current.isSuccess).toBe(false);
    expect(result.current.data).toBeUndefined();
    expect(unassignCaseMock).toHaveBeenCalledTimes(1);
    expect(unassignCaseMock).toHaveBeenCalledWith(456);

    const updated = makeCase({ id: 456, assigned_moderator_id: null });
    await act(async () => {
      pending.resolve(updated);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.isPending).toBe(false);
    expect(result.current.data).toEqual(updated);
  });

  it("invalidates only the mutated case detail, events, and list after success without writing to the cache", async () => {
    const updated = makeCase({
      id: 457,
      assigned_moderator_id: null,
      updated_at: "2026-08-18T12:00:00Z",
    });
    unassignCaseMock.mockResolvedValueOnce(updated);
    const { result, queryClient } = renderWithQueryClient(() =>
      useUnassignCase(),
    );
    seedCaseQueries(queryClient);
    const originalList = queryClient.getQueryData(queryKeys.cases.list());
    const originalDetail = queryClient.getQueryData(
      queryKeys.cases.detail(457),
    );
    const originalEvents = queryClient.getQueryData(
      queryKeys.cases.events(457),
    );
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate({ caseId: 457 });
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(invalidateSpy).toHaveBeenCalledTimes(3);
    expect(invalidateSpy).toHaveBeenNthCalledWith(1, {
      queryKey: queryKeys.cases.detail(457),
      exact: true,
    });
    expect(invalidateSpy).toHaveBeenNthCalledWith(2, {
      queryKey: queryKeys.cases.events(457),
      exact: true,
    });
    expect(invalidateSpy).toHaveBeenNthCalledWith(3, {
      queryKey: queryKeys.cases.list(),
      exact: true,
    });
    expectOnlyCaseKeysInvalidated(queryClient, [
      queryKeys.cases.detail(457),
      queryKeys.cases.events(457),
      queryKeys.cases.list(),
    ]);
    expect(queryClient.getQueryData(queryKeys.cases.list())).toEqual(
      originalList,
    );
    expect(queryClient.getQueryData(queryKeys.cases.detail(457))).toEqual(
      originalDetail,
    );
    expect(queryClient.getQueryData(queryKeys.cases.events(457))).toEqual(
      originalEvents,
    );
  });

  it("exposes error state and does not invalidate any query on failure", async () => {
    const failure = new ApiNetworkError(
      "/api/v1/cases/456/assignment",
      "Failed to fetch",
    );
    unassignCaseMock.mockRejectedValueOnce(failure);
    const { result, queryClient } = renderWithQueryClient(() =>
      useUnassignCase(),
    );
    seedCaseQueries(queryClient);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate({ caseId: 456 });
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.isPending).toBe(false);
    expect(result.current.error).toBe(failure);
    expect(result.current.data).toBeUndefined();
    expect(invalidateSpy).not.toHaveBeenCalled();
    expectOnlyCaseKeysInvalidated(queryClient, []);
  });

  it("keeps in-flight mutations bound to their original case ID", async () => {
    const first = deferred<InvestigationCase>();
    const second = deferred<InvestigationCase>();
    unassignCaseMock.mockImplementation((caseId) =>
      caseId === 456 ? first.promise : second.promise,
    );
    const { result, queryClient } = renderWithQueryClient(() =>
      useUnassignCase(),
    );
    seedCaseQueries(queryClient);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate({ caseId: 456 });
      result.current.mutate({ caseId: 457 });
    });

    await waitFor(() => {
      expect(unassignCaseMock).toHaveBeenCalledTimes(2);
    });
    expect(unassignCaseMock).toHaveBeenNthCalledWith(1, 456);
    expect(unassignCaseMock).toHaveBeenNthCalledWith(2, 457);

    await act(async () => {
      first.resolve(makeCase({ id: 456, assigned_moderator_id: null }));
    });
    await waitFor(() => {
      expect(
        queryClient.getQueryState(queryKeys.cases.detail(456))?.isInvalidated,
      ).toBe(true);
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.cases.events(456),
      exact: true,
    });
    expect(invalidateSpy).not.toHaveBeenCalledWith({
      queryKey: queryKeys.cases.events(457),
      exact: true,
    });
    expect(
      queryClient.getQueryState(queryKeys.cases.events(457))?.isInvalidated,
    ).toBe(false);

    await act(async () => {
      second.resolve(makeCase({ id: 457, assigned_moderator_id: null }));
    });
    await waitFor(() => {
      expect(
        queryClient.getQueryState(queryKeys.cases.detail(457))?.isInvalidated,
      ).toBe(true);
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.cases.list(),
      exact: true,
    });
  });
});

describe("useUpdateCaseStatus", () => {
  it("calls updateCaseStatus with the exact case ID and request and exposes pending and success states", async () => {
    const pending = deferred<InvestigationCase>();
    updateCaseStatusMock.mockReturnValueOnce(pending.promise);
    const { result } = renderWithQueryClient(() => useUpdateCaseStatus());

    act(() => {
      result.current.mutate({
        caseId: 456,
        request: CASE_STATUS_REQUEST,
      });
    });

    await waitFor(() => {
      expect(result.current.isPending).toBe(true);
    });
    expect(result.current.isSuccess).toBe(false);
    expect(result.current.data).toBeUndefined();
    expect(updateCaseStatusMock).toHaveBeenCalledTimes(1);
    expect(updateCaseStatusMock).toHaveBeenCalledWith(
      456,
      CASE_STATUS_REQUEST,
    );

    const updated = makeCase({ id: 456, status: "pending_review" });
    await act(async () => {
      pending.resolve(updated);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.isPending).toBe(false);
    expect(result.current.data).toEqual(updated);
  });

  it("invalidates only the mutated case detail, events, and list after success without writing to the cache", async () => {
    const updated = makeCase({
      id: 456,
      status: "pending_review",
      updated_at: "2026-08-18T12:00:00Z",
    });
    updateCaseStatusMock.mockResolvedValueOnce(updated);
    const { result, queryClient } = renderWithQueryClient(() =>
      useUpdateCaseStatus(),
    );
    seedCaseQueries(queryClient);
    const originalList = queryClient.getQueryData(queryKeys.cases.list());
    const originalDetail = queryClient.getQueryData(
      queryKeys.cases.detail(456),
    );
    const originalEvents = queryClient.getQueryData(
      queryKeys.cases.events(456),
    );
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate({
        caseId: 456,
        request: CASE_STATUS_REQUEST,
      });
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(invalidateSpy).toHaveBeenCalledTimes(3);
    expect(invalidateSpy).toHaveBeenNthCalledWith(1, {
      queryKey: queryKeys.cases.detail(456),
      exact: true,
    });
    expect(invalidateSpy).toHaveBeenNthCalledWith(2, {
      queryKey: queryKeys.cases.events(456),
      exact: true,
    });
    expect(invalidateSpy).toHaveBeenNthCalledWith(3, {
      queryKey: queryKeys.cases.list(),
      exact: true,
    });
    expectOnlyCaseKeysInvalidated(queryClient, [
      queryKeys.cases.detail(456),
      queryKeys.cases.events(456),
      queryKeys.cases.list(),
    ]);
    expect(queryClient.getQueryData(queryKeys.cases.list())).toEqual(
      originalList,
    );
    expect(queryClient.getQueryData(queryKeys.cases.detail(456))).toEqual(
      originalDetail,
    );
    expect(queryClient.getQueryData(queryKeys.cases.events(456))).toEqual(
      originalEvents,
    );
  });

  it("exposes error state and does not invalidate any query on failure", async () => {
    const failure = new ApiError({
      status: 409,
      message: "raw status transition failure",
      path: "/api/v1/cases/456/status",
    });
    updateCaseStatusMock.mockRejectedValueOnce(failure);
    const { result, queryClient } = renderWithQueryClient(() =>
      useUpdateCaseStatus(),
    );
    seedCaseQueries(queryClient);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate({
        caseId: 456,
        request: CASE_STATUS_REQUEST,
      });
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.isPending).toBe(false);
    expect(result.current.error).toBe(failure);
    expect(result.current.data).toBeUndefined();
    expect(invalidateSpy).not.toHaveBeenCalled();
    expectOnlyCaseKeysInvalidated(queryClient, []);
  });

  it("keeps in-flight mutations bound to their original case ID", async () => {
    const first = deferred<InvestigationCase>();
    const second = deferred<InvestigationCase>();
    updateCaseStatusMock.mockImplementation((caseId) =>
      caseId === 456 ? first.promise : second.promise,
    );
    const { result, queryClient } = renderWithQueryClient(() =>
      useUpdateCaseStatus(),
    );
    seedCaseQueries(queryClient);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate({
        caseId: 456,
        request: { status: "pending_review" },
      });
      result.current.mutate({
        caseId: 457,
        request: { status: "investigating" },
      });
    });

    await waitFor(() => {
      expect(updateCaseStatusMock).toHaveBeenCalledTimes(2);
    });
    expect(updateCaseStatusMock).toHaveBeenNthCalledWith(1, 456, {
      status: "pending_review",
    });
    expect(updateCaseStatusMock).toHaveBeenNthCalledWith(2, 457, {
      status: "investigating",
    });

    await act(async () => {
      first.resolve(makeCase({ id: 456, status: "pending_review" }));
    });
    await waitFor(() => {
      expect(
        queryClient.getQueryState(queryKeys.cases.detail(456))?.isInvalidated,
      ).toBe(true);
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.cases.detail(456),
      exact: true,
    });
    expect(invalidateSpy).not.toHaveBeenCalledWith({
      queryKey: queryKeys.cases.detail(457),
      exact: true,
    });
    expect(
      queryClient.getQueryState(queryKeys.cases.events(457))?.isInvalidated,
    ).toBe(false);

    await act(async () => {
      second.resolve(makeCase({ id: 457, status: "investigating" }));
    });
    await waitFor(() => {
      expect(
        queryClient.getQueryState(queryKeys.cases.events(457))?.isInvalidated,
      ).toBe(true);
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.cases.detail(457),
      exact: true,
    });
  });
});

describe("useUpdateCasePriority", () => {
  it("calls updateCasePriority with the exact case ID and request and exposes pending and success states", async () => {
    const pending = deferred<InvestigationCase>();
    updateCasePriorityMock.mockReturnValueOnce(pending.promise);
    const { result } = renderWithQueryClient(() => useUpdateCasePriority());

    act(() => {
      result.current.mutate({
        caseId: 456,
        request: CASE_PRIORITY_REQUEST,
      });
    });

    await waitFor(() => {
      expect(result.current.isPending).toBe(true);
    });
    expect(result.current.isSuccess).toBe(false);
    expect(result.current.data).toBeUndefined();
    expect(updateCasePriorityMock).toHaveBeenCalledTimes(1);
    expect(updateCasePriorityMock).toHaveBeenCalledWith(
      456,
      CASE_PRIORITY_REQUEST,
    );

    const updated = makeCase({ id: 456, priority: "critical" });
    await act(async () => {
      pending.resolve(updated);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.isPending).toBe(false);
    expect(result.current.data).toEqual(updated);
  });

  it("invalidates only the mutated case detail, events, and list after success without writing to the cache", async () => {
    const updated = makeCase({
      id: 456,
      priority: "critical",
      updated_at: "2026-08-18T12:00:00Z",
    });
    updateCasePriorityMock.mockResolvedValueOnce(updated);
    const { result, queryClient } = renderWithQueryClient(() =>
      useUpdateCasePriority(),
    );
    seedCaseQueries(queryClient);
    const originalList = queryClient.getQueryData(queryKeys.cases.list());
    const originalDetail = queryClient.getQueryData(
      queryKeys.cases.detail(456),
    );
    const originalEvents = queryClient.getQueryData(
      queryKeys.cases.events(456),
    );
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate({
        caseId: 456,
        request: CASE_PRIORITY_REQUEST,
      });
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(invalidateSpy).toHaveBeenCalledTimes(3);
    expect(invalidateSpy).toHaveBeenNthCalledWith(1, {
      queryKey: queryKeys.cases.detail(456),
      exact: true,
    });
    expect(invalidateSpy).toHaveBeenNthCalledWith(2, {
      queryKey: queryKeys.cases.events(456),
      exact: true,
    });
    expect(invalidateSpy).toHaveBeenNthCalledWith(3, {
      queryKey: queryKeys.cases.list(),
      exact: true,
    });
    expectOnlyCaseKeysInvalidated(queryClient, [
      queryKeys.cases.detail(456),
      queryKeys.cases.events(456),
      queryKeys.cases.list(),
    ]);
    expect(queryClient.getQueryData(queryKeys.cases.list())).toEqual(
      originalList,
    );
    expect(queryClient.getQueryData(queryKeys.cases.detail(456))).toEqual(
      originalDetail,
    );
    expect(queryClient.getQueryData(queryKeys.cases.events(456))).toEqual(
      originalEvents,
    );
  });

  it("exposes error state and does not invalidate any query on failure", async () => {
    const failure = new ApiError({
      status: 422,
      message: "raw priority validation failure",
      path: "/api/v1/cases/456/priority",
    });
    updateCasePriorityMock.mockRejectedValueOnce(failure);
    const { result, queryClient } = renderWithQueryClient(() =>
      useUpdateCasePriority(),
    );
    seedCaseQueries(queryClient);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate({
        caseId: 456,
        request: CASE_PRIORITY_REQUEST,
      });
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.isPending).toBe(false);
    expect(result.current.error).toBe(failure);
    expect(result.current.data).toBeUndefined();
    expect(invalidateSpy).not.toHaveBeenCalled();
    expectOnlyCaseKeysInvalidated(queryClient, []);
  });

  it("keeps in-flight mutations bound to their original case ID", async () => {
    const first = deferred<InvestigationCase>();
    const second = deferred<InvestigationCase>();
    updateCasePriorityMock.mockImplementation((caseId) =>
      caseId === 456 ? first.promise : second.promise,
    );
    const { result, queryClient } = renderWithQueryClient(() =>
      useUpdateCasePriority(),
    );
    seedCaseQueries(queryClient);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate({
        caseId: 456,
        request: { priority: "critical" },
      });
      result.current.mutate({
        caseId: 457,
        request: { priority: "low" },
      });
    });

    await waitFor(() => {
      expect(updateCasePriorityMock).toHaveBeenCalledTimes(2);
    });
    expect(updateCasePriorityMock).toHaveBeenNthCalledWith(1, 456, {
      priority: "critical",
    });
    expect(updateCasePriorityMock).toHaveBeenNthCalledWith(2, 457, {
      priority: "low",
    });

    await act(async () => {
      first.resolve(makeCase({ id: 456, priority: "critical" }));
    });
    await waitFor(() => {
      expect(
        queryClient.getQueryState(queryKeys.cases.detail(456))?.isInvalidated,
      ).toBe(true);
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.cases.detail(456),
      exact: true,
    });
    expect(invalidateSpy).not.toHaveBeenCalledWith({
      queryKey: queryKeys.cases.detail(457),
      exact: true,
    });
    expect(
      queryClient.getQueryState(queryKeys.cases.events(457))?.isInvalidated,
    ).toBe(false);

    await act(async () => {
      second.resolve(makeCase({ id: 457, priority: "low" }));
    });
    await waitFor(() => {
      expect(
        queryClient.getQueryState(queryKeys.cases.events(457))?.isInvalidated,
      ).toBe(true);
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.cases.detail(457),
      exact: true,
    });
  });
});
