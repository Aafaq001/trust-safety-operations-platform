import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { moderationHistoryApi } from "../features/moderation-history/api/moderationHistoryApi";
import { useModerationHistory } from "../features/moderation-history/hooks/useModerationHistory";
import { moderatorsApi } from "../features/moderators/api/moderatorsApi";
import { useModerators } from "../features/moderators/hooks/useModerators";
import { usersApi } from "../features/users/api/usersApi";
import { useUsers } from "../features/users/hooks/useUsers";
import { ApiError } from "../lib/api/apiError";
import { createQueryClient } from "../lib/query/queryClient";
import { queryKeys } from "../lib/query/queryKeys";
import {
  TEST_MODERATOR,
  deferred,
} from "./testAuth";
import {
  makeModerationAction,
  makeUser,
} from "./testFixtures";

vi.mock("../features/users/api/usersApi", () => ({
  usersApi: {
    listUsers: vi.fn(),
  },
}));

vi.mock("../features/moderators/api/moderatorsApi", () => ({
  moderatorsApi: {
    listModerators: vi.fn(),
  },
}));

vi.mock("../features/moderation-history/api/moderationHistoryApi", () => ({
  moderationHistoryApi: {
    listUserModerationActions: vi.fn(),
  },
}));

const listUsersMock = vi.mocked(usersApi.listUsers);
const listModeratorsMock = vi.mocked(moderatorsApi.listModerators);
const listHistoryMock = vi.mocked(
  moderationHistoryApi.listUserModerationActions,
);

function renderWithQueryClient<T>(callback: () => T) {
  const queryClient = createQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, ...renderHook(callback, { wrapper }) };
}

beforeEach(() => {
  listUsersMock.mockReset();
  listModeratorsMock.mockReset();
  listHistoryMock.mockReset();
});

describe("useUsers", () => {
  it("loads users under the shared users list query key", async () => {
    const pending = deferred<ReturnType<typeof makeUser>[]>();
    listUsersMock.mockReturnValueOnce(pending.promise);

    const { result, queryClient } = renderWithQueryClient(() => useUsers());

    expect(result.current.isPending).toBe(true);
    const users = [makeUser()];
    await act(async () => {
      pending.resolve(users);
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual(users);
    expect(queryClient.getQueryData(queryKeys.users.list())).toEqual(users);
    expect(listUsersMock).toHaveBeenCalledTimes(1);
  });

  it("shares one cached user list request between consumers", async () => {
    const users = [makeUser({ id: 11 })];
    listUsersMock.mockResolvedValueOnce(users);

    const { result } = renderWithQueryClient(() => ({
      dashboard: useUsers(),
      selector: useUsers(),
    }));

    await waitFor(() => {
      expect(result.current.dashboard.data).toEqual(users);
      expect(result.current.selector.data).toEqual(users);
    });
    expect(listUsersMock).toHaveBeenCalledTimes(1);
  });

  it("exposes errors and refetches on demand", async () => {
    const apiError = new ApiError({
      status: 500,
      message: "Unable to load users.",
      path: "/api/v1/users",
    });
    listUsersMock
      .mockRejectedValueOnce(apiError)
      .mockResolvedValueOnce([makeUser()]);

    const { result } = renderWithQueryClient(() => useUsers());

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error).toBe(apiError);
    expect(listUsersMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.refetch();
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual([makeUser()]);
    expect(listUsersMock).toHaveBeenCalledTimes(2);
  });
});

describe("useModerators", () => {
  it("loads moderators under the shared moderators list query key", async () => {
    const moderators = [TEST_MODERATOR];
    listModeratorsMock.mockResolvedValueOnce(moderators);

    const { result, queryClient } = renderWithQueryClient(() =>
      useModerators(),
    );

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual(moderators);
    expect(queryClient.getQueryData(queryKeys.moderators.list())).toEqual(
      moderators,
    );
  });

  it("shares one cached moderator request between consumers", async () => {
    const moderators = [TEST_MODERATOR];
    listModeratorsMock.mockResolvedValueOnce(moderators);

    const { result } = renderWithQueryClient(() => ({
      dashboard: useModerators(),
      other: useModerators(),
    }));

    await waitFor(() => {
      expect(result.current.dashboard.data).toEqual(moderators);
      expect(result.current.other.data).toEqual(moderators);
    });
    expect(listModeratorsMock).toHaveBeenCalledTimes(1);
  });

  it("exposes errors and refetches on demand", async () => {
    const apiError = new ApiError({
      status: 500,
      message: "Unable to load moderators.",
      path: "/api/v1/moderators",
    });
    listModeratorsMock
      .mockRejectedValueOnce(apiError)
      .mockResolvedValueOnce([TEST_MODERATOR]);

    const { result } = renderWithQueryClient(() => useModerators());

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error).toBe(apiError);

    await act(async () => {
      await result.current.refetch();
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual([TEST_MODERATOR]);
  });
});

describe("useModerationHistory", () => {
  it("loads a user's moderation history under a per-user query key", async () => {
    const actions = [makeModerationAction({ user_id: 11 })];
    listHistoryMock.mockResolvedValueOnce(actions);

    const { result, queryClient } = renderWithQueryClient(() =>
      useModerationHistory(11),
    );

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual(actions);
    expect(queryClient.getQueryData(queryKeys.moderationHistory.user(11))).toEqual(
      actions,
    );
    expect(listHistoryMock).toHaveBeenCalledWith(11);
  });

  it("keeps per-user histories separate and reuses duplicate user requests", async () => {
    const firstUserActions = [makeModerationAction({ id: 301, user_id: 11 })];
    const secondUserActions = [makeModerationAction({ id: 302, user_id: 22 })];
    listHistoryMock.mockImplementation(async (userId: number) =>
      userId === 11 ? firstUserActions : secondUserActions,
    );

    const queryClient = createQueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result, rerender } = renderHook(
      ({ userId }: { userId: number }) => ({
        primary: useModerationHistory(userId),
        duplicate: useModerationHistory(userId),
      }),
      { initialProps: { userId: 11 }, wrapper },
    );

    await waitFor(() => {
      expect(result.current.primary.data).toEqual(firstUserActions);
      expect(result.current.duplicate.data).toEqual(firstUserActions);
    });
    expect(listHistoryMock).toHaveBeenCalledTimes(1);

    rerender({ userId: 22 });

    await waitFor(() => {
      expect(result.current.primary.data).toEqual(secondUserActions);
    });
    expect(listHistoryMock).toHaveBeenLastCalledWith(22);
    expect(queryClient.getQueryData(queryKeys.moderationHistory.user(11))).toEqual(
      firstUserActions,
    );
    expect(queryClient.getQueryData(queryKeys.moderationHistory.user(22))).toEqual(
      secondUserActions,
    );
  });

  it("exposes errors and refetches on demand", async () => {
    const apiError = new ApiError({
      status: 404,
      message: "User not found",
      path: "/api/v1/users/11/moderation-actions",
    });
    const actions = [makeModerationAction()];
    listHistoryMock
      .mockRejectedValueOnce(apiError)
      .mockResolvedValueOnce(actions);

    const { result } = renderWithQueryClient(() => useModerationHistory(11));

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error).toBe(apiError);
    expect(listHistoryMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.refetch();
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toEqual(actions);
    expect(listHistoryMock).toHaveBeenCalledTimes(2);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    "stays disabled for invalid user ID %s",
    async (invalidId) => {
      const { result } = renderWithQueryClient(() =>
        useModerationHistory(invalidId),
      );

      await act(async () => {
        await Promise.resolve();
      });

      expect(result.current.fetchStatus).toBe("idle");
      expect(result.current.isFetching).toBe(false);
      expect(listHistoryMock).not.toHaveBeenCalled();
    },
  );
});
