import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { casesApi } from "../features/cases/api/casesApi";
import { useCase } from "../features/cases/hooks/useCase";
import { useCaseEvents } from "../features/cases/hooks/useCaseEvents";
import { useCases } from "../features/cases/hooks/useCases";
import type {
  CaseEvent,
  InvestigationCase,
} from "../features/cases/types/case";
import { ApiError } from "../lib/api/apiError";
import { createQueryClient } from "../lib/query/queryClient";
import { queryKeys } from "../lib/query/queryKeys";
import { deferred } from "./testAuth";
import { makeCase, makeCaseEvent } from "./testFixtures";

vi.mock("../features/cases/api/casesApi", () => ({
  casesApi: {
    listCases: vi.fn(),
    getCase: vi.fn(),
    getCaseEvents: vi.fn(),
  },
}));

const listCasesMock = vi.mocked(casesApi.listCases);
const getCaseMock = vi.mocked(casesApi.getCase);
const getCaseEventsMock = vi.mocked(casesApi.getCaseEvents);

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
