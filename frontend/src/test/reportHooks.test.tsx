import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reportsApi } from "../features/reports/api/reportsApi";
import { useReport } from "../features/reports/hooks/useReport";
import { useReports } from "../features/reports/hooks/useReports";
import type { ReportStatus } from "../features/reports/types/report";
import { usersApi } from "../features/users/api/usersApi";
import { useUser } from "../features/users/hooks/useUser";
import { ApiError } from "../lib/api/apiError";
import { createQueryClient } from "../lib/query/queryClient";
import { queryKeys } from "../lib/query/queryKeys";
import { deferred } from "./testAuth";
import { makeReport, makeUser } from "./testFixtures";

vi.mock("../features/reports/api/reportsApi", () => ({
  reportsApi: {
    listReports: vi.fn(),
    getReport: vi.fn(),
  },
}));

vi.mock("../features/users/api/usersApi", () => ({
  usersApi: {
    getUser: vi.fn(),
  },
}));

const listReportsMock = vi.mocked(reportsApi.listReports);
const getReportMock = vi.mocked(reportsApi.getReport);
const getUserMock = vi.mocked(usersApi.getUser);

function renderWithQueryClient<T>(callback: () => T) {
  const queryClient = createQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, ...renderHook(callback, { wrapper }) };
}

beforeEach(() => {
  listReportsMock.mockReset();
  getReportMock.mockReset();
  getUserMock.mockReset();
});

describe("useReports", () => {
  it("shows an initial loading state and then returns reports", async () => {
    const pending = deferred<ReturnType<typeof makeReport>[]>();
    listReportsMock.mockReturnValueOnce(pending.promise);

    const { result } = renderWithQueryClient(() => useReports());

    expect(result.current.isPending).toBe(true);
    expect(result.current.isLoading).toBe(true);
    expect(result.current.data).toBeUndefined();

    const reports = [makeReport()];
    await act(async () => {
      pending.resolve(reports);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual(reports);
    expect(listReportsMock).toHaveBeenCalledWith(undefined);
    expect(listReportsMock).toHaveBeenCalledTimes(1);
  });

  it("represents an empty report list as a successful empty result", async () => {
    listReportsMock.mockResolvedValueOnce([]);

    const { result } = renderWithQueryClient(() => useReports());

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual([]);
  });

  it("exposes errors without retrying the request", async () => {
    const apiError = new ApiError({
      status: 500,
      message: "The server encountered an error. Please try again later.",
      path: "/api/v1/reports",
    });
    listReportsMock.mockRejectedValueOnce(apiError);

    const { result } = renderWithQueryClient(() => useReports());

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error).toBe(apiError);
    expect(listReportsMock).toHaveBeenCalledTimes(1);
  });

  it("refetches reports on demand", async () => {
    const first = [makeReport({ id: 101 })];
    const second = [makeReport({ id: 102, status: "resolved" })];
    listReportsMock
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second);

    const { result } = renderWithQueryClient(() => useReports());

    await waitFor(() => {
      expect(result.current.data).toEqual(first);
    });

    await act(async () => {
      await result.current.refetch();
    });

    await waitFor(() => {
      expect(result.current.data).toEqual(second);
    });
    expect(listReportsMock).toHaveBeenCalledTimes(2);
  });

  it("uses separate query caches and requests for each status", async () => {
    const pendingReport = makeReport({ id: 101, status: "pending" });
    const resolvedReport = makeReport({ id: 102, status: "resolved" });
    listReportsMock.mockImplementation(async (status?: ReportStatus) =>
      status === "pending" ? [pendingReport] : [resolvedReport],
    );

    const queryClient = createQueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result, rerender } = renderHook(
      ({ status }: { status?: ReportStatus }) => useReports(status),
      { initialProps: { status: "pending" as ReportStatus | undefined }, wrapper },
    );

    await waitFor(() => {
      expect(result.current.data).toEqual([pendingReport]);
    });

    rerender({ status: "resolved" });

    await waitFor(() => {
      expect(result.current.data).toEqual([resolvedReport]);
    });

    expect(listReportsMock).toHaveBeenNthCalledWith(1, "pending");
    expect(listReportsMock).toHaveBeenNthCalledWith(2, "resolved");
    expect(queryClient.getQueryData(queryKeys.reports.list("pending"))).toEqual([
      pendingReport,
    ]);
    expect(queryClient.getQueryData(queryKeys.reports.list("resolved"))).toEqual([
      resolvedReport,
    ]);
  });
});

describe("useReport", () => {
  it("loads a report by ID", async () => {
    const report = makeReport({ id: 42 });
    getReportMock.mockResolvedValueOnce(report);

    const { result } = renderWithQueryClient(() => useReport(42));

    await waitFor(() => {
      expect(result.current.data).toEqual(report);
    });
    expect(getReportMock).toHaveBeenCalledWith(42);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    "stays disabled for invalid report ID %s",
    async (invalidId) => {
      const { result } = renderWithQueryClient(() => useReport(invalidId));

      await act(async () => {
        await Promise.resolve();
      });

      expect(result.current.fetchStatus).toBe("idle");
      expect(result.current.isFetching).toBe(false);
      expect(getReportMock).not.toHaveBeenCalled();
    },
  );
});

describe("useUser", () => {
  it("loads a user by ID", async () => {
    const user = makeUser({ id: 11 });
    getUserMock.mockResolvedValueOnce(user);

    const { result } = renderWithQueryClient(() => useUser(11));

    await waitFor(() => {
      expect(result.current.data).toEqual(user);
    });
    expect(getUserMock).toHaveBeenCalledWith(11);
  });

  it("reuses one request and cached profile for duplicate user IDs", async () => {
    const user = makeUser({ id: 11 });
    getUserMock.mockResolvedValueOnce(user);

    const { result } = renderWithQueryClient(() => ({
      reporter: useUser(11),
      reported: useUser(11),
    }));

    await waitFor(() => {
      expect(result.current.reporter.data).toEqual(user);
      expect(result.current.reported.data).toEqual(user);
    });

    expect(getUserMock).toHaveBeenCalledTimes(1);
    expect(getUserMock).toHaveBeenCalledWith(11);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    "stays disabled for invalid user ID %s",
    async (invalidId) => {
      const { result } = renderWithQueryClient(() => useUser(invalidId));

      await act(async () => {
        await Promise.resolve();
      });

      expect(result.current.fetchStatus).toBe("idle");
      expect(result.current.isFetching).toBe(false);
      expect(getUserMock).not.toHaveBeenCalled();
    },
  );
});
