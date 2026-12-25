import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reportsApi } from "../features/reports/api/reportsApi";
import { useModerateReport } from "../features/reports/hooks/useModerateReport";
import type {
  ModerationRequest,
  ModerationWorkflowResponse,
} from "../features/reports/types/moderation";
import type { ReportStatus } from "../features/reports/types/report";
import { ApiError } from "../lib/api/apiError";
import { createQueryClient } from "../lib/query/queryClient";
import { queryKeys } from "../lib/query/queryKeys";
import { deferred } from "./testAuth";
import {
  makeModerationAction,
  makeReport,
  makeUser,
} from "./testFixtures";

vi.mock("../features/reports/api/reportsApi", () => ({
  reportsApi: {
    listReports: vi.fn(),
    getReport: vi.fn(),
    moderateReport: vi.fn(),
  },
}));

const moderateReportMock = vi.mocked(reportsApi.moderateReport);

const WARNING_REQUEST: ModerationRequest = {
  decision: "warning",
  reason: "Confirmed policy violation after review.",
};

function makeResponse({
  reportId = 101,
  reportedUserId = 22,
  decision = "warning",
  status = "resolved",
  actionId = 304,
}: {
  reportId?: number;
  reportedUserId?: number;
  decision?: ModerationRequest["decision"];
  status?: ReportStatus;
  actionId?: number;
} = {}): ModerationWorkflowResponse {
  return {
    report: makeReport({
      id: reportId,
      reported_user_id: reportedUserId,
      status,
      assigned_moderator_id: 2001,
    }),
    action: makeModerationAction({
      id: actionId,
      user_id: reportedUserId,
      moderator_id: 2001,
      report_id: reportId,
      action: decision,
      reason: "Confirmed policy violation after review.",
    }),
  };
}

function seedModerationQueries(
  queryClient: ReturnType<typeof createQueryClient>,
) {
  queryClient.setQueryData(queryKeys.reports.list(), [
    makeReport({ id: 101 }),
  ]);
  for (const status of [
    "pending",
    "under_review",
    "resolved",
    "dismissed",
  ] as const) {
    queryClient.setQueryData(queryKeys.reports.list(status), [
      makeReport({ id: 101, status }),
    ]);
  }
  queryClient.setQueryData(queryKeys.reports.detail(101), makeReport({ id: 101 }));
  queryClient.setQueryData(
    queryKeys.reports.detail(102),
    makeReport({ id: 102, reported_user_id: 11 }),
  );
  queryClient.setQueryData(queryKeys.moderationHistory.user(22), []);
  queryClient.setQueryData(queryKeys.moderationHistory.user(11), [
    makeModerationAction({ id: 1, user_id: 11 }),
  ]);
  queryClient.setQueryData(queryKeys.moderationHistory.user(1002), [
    makeModerationAction({ id: 2, user_id: 1002 }),
  ]);
  queryClient.setQueryData(
    queryKeys.users.detail(22),
    makeUser({ id: 22 }),
  );
}

function renderWithQueryClient<T>(callback: () => T) {
  const queryClient = createQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, ...renderHook(callback, { wrapper }) };
}

beforeEach(() => {
  moderateReportMock.mockReset();
});

describe("useModerateReport", () => {
  it("calls moderateReport with the exact report ID and request and exposes pending and success states", async () => {
    const pending = deferred<ModerationWorkflowResponse>();
    moderateReportMock.mockReturnValueOnce(pending.promise);
    const { result } = renderWithQueryClient(() => useModerateReport());

    act(() => {
      result.current.mutate({
        reportId: 101,
        request: WARNING_REQUEST,
      });
    });

    await waitFor(() => {
      expect(result.current.isPending).toBe(true);
    });
    expect(result.current.isSuccess).toBe(false);
    expect(result.current.data).toBeUndefined();
    expect(moderateReportMock).toHaveBeenCalledTimes(1);
    expect(moderateReportMock).toHaveBeenCalledWith(101, WARNING_REQUEST);

    const response = makeResponse();
    await act(async () => {
      pending.resolve(response);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.isPending).toBe(false);
    expect(result.current.data).toEqual(response);
  });

  it("invalidates all report queries and only the returned reported user's moderation history after success without writing to caches", async () => {
    const response = makeResponse();
    moderateReportMock.mockResolvedValueOnce(response);
    const { result, queryClient } = renderWithQueryClient(() =>
      useModerateReport(),
    );
    seedModerationQueries(queryClient);
    const originalDetail = queryClient.getQueryData(
      queryKeys.reports.detail(101),
    );
    const originalPendingList = queryClient.getQueryData(
      queryKeys.reports.list("pending"),
    );
    const originalHistory22 = queryClient.getQueryData(
      queryKeys.moderationHistory.user(22),
    );
    const originalUser22 = queryClient.getQueryData(
      queryKeys.users.detail(22),
    );
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const setQueryDataSpy = vi.spyOn(queryClient, "setQueryData");

    act(() => {
      result.current.mutate({
        reportId: 101,
        request: WARNING_REQUEST,
      });
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(invalidateSpy).toHaveBeenCalledTimes(2);
    expect(invalidateSpy).toHaveBeenNthCalledWith(1, {
      queryKey: queryKeys.reports.all,
    });
    expect(invalidateSpy).toHaveBeenNthCalledWith(2, {
      queryKey: queryKeys.moderationHistory.user(22),
      exact: true,
    });
    expect(setQueryDataSpy).not.toHaveBeenCalled();

    const reportKeys = [
      queryKeys.reports.list(),
      queryKeys.reports.list("pending"),
      queryKeys.reports.list("under_review"),
      queryKeys.reports.list("resolved"),
      queryKeys.reports.list("dismissed"),
      queryKeys.reports.detail(101),
      queryKeys.reports.detail(102),
    ];
    for (const key of reportKeys) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    }
    expect(
      queryClient.getQueryState(queryKeys.moderationHistory.user(22))
        ?.isInvalidated,
    ).toBe(true);
    expect(
      queryClient.getQueryState(queryKeys.moderationHistory.user(11))
        ?.isInvalidated,
    ).toBe(false);
    expect(
      queryClient.getQueryState(queryKeys.moderationHistory.user(1002))
        ?.isInvalidated,
    ).toBe(false);
    expect(
      queryClient.getQueryState(queryKeys.users.detail(22))?.isInvalidated,
    ).toBe(false);

    expect(queryClient.getQueryData(queryKeys.reports.detail(101))).toEqual(
      originalDetail,
    );
    expect(
      queryClient.getQueryData(queryKeys.reports.list("pending")),
    ).toEqual(originalPendingList);
    expect(
      queryClient.getQueryData(queryKeys.moderationHistory.user(22)),
    ).toEqual(originalHistory22);
    expect(queryClient.getQueryData(queryKeys.users.detail(22))).toEqual(
      originalUser22,
    );
  });

  it("exposes error state and does not invalidate any query on failure", async () => {
    const failure = new ApiError({
      status: 409,
      message: "raw moderation conflict failure",
      path: "/api/v1/reports/101/moderation",
    });
    moderateReportMock.mockRejectedValueOnce(failure);
    const { result, queryClient } = renderWithQueryClient(() =>
      useModerateReport(),
    );
    seedModerationQueries(queryClient);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate({
        reportId: 101,
        request: WARNING_REQUEST,
      });
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.isPending).toBe(false);
    expect(result.current.error).toBe(failure);
    expect(result.current.data).toBeUndefined();
    expect(invalidateSpy).not.toHaveBeenCalled();
    expect(
      queryClient.getQueryState(queryKeys.reports.detail(101))?.isInvalidated,
    ).toBe(false);
    expect(
      queryClient.getQueryState(queryKeys.moderationHistory.user(22))
        ?.isInvalidated,
    ).toBe(false);
  });

  it("keeps in-flight mutations bound to their original report IDs and invalidates each returned user's history", async () => {
    const first = deferred<ModerationWorkflowResponse>();
    const second = deferred<ModerationWorkflowResponse>();
    moderateReportMock.mockImplementation((reportId) =>
      reportId === 101 ? first.promise : second.promise,
    );
    const { result, queryClient } = renderWithQueryClient(() =>
      useModerateReport(),
    );
    seedModerationQueries(queryClient);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    act(() => {
      result.current.mutate({
        reportId: 101,
        request: WARNING_REQUEST,
      });
      result.current.mutate({
        reportId: 102,
        request: {
          decision: "ban",
          reason: "Repeated severe violation after escalation.",
        },
      });
    });

    await waitFor(() => {
      expect(moderateReportMock).toHaveBeenCalledTimes(2);
    });
    expect(moderateReportMock).toHaveBeenNthCalledWith(1, 101, {
      decision: "warning",
      reason: "Confirmed policy violation after review.",
    });
    expect(moderateReportMock).toHaveBeenNthCalledWith(2, 102, {
      decision: "ban",
      reason: "Repeated severe violation after escalation.",
    });

    await act(async () => {
      first.resolve(makeResponse());
    });
    await waitFor(() => {
      expect(
        queryClient.getQueryState(queryKeys.moderationHistory.user(22))
          ?.isInvalidated,
      ).toBe(true);
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.moderationHistory.user(22),
      exact: true,
    });
    expect(invalidateSpy).not.toHaveBeenCalledWith({
      queryKey: queryKeys.moderationHistory.user(11),
      exact: true,
    });
    expect(
      queryClient.getQueryState(queryKeys.moderationHistory.user(11))
        ?.isInvalidated,
    ).toBe(false);

    await act(async () => {
      second.resolve(
        makeResponse({
          reportId: 102,
          reportedUserId: 11,
          decision: "ban",
          actionId: 305,
        }),
      );
    });
    await waitFor(() => {
      expect(
        queryClient.getQueryState(queryKeys.moderationHistory.user(11))
          ?.isInvalidated,
      ).toBe(true);
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.moderationHistory.user(11),
      exact: true,
    });
  });
});
