import { QueryClientProvider } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { useAuth } from "../features/auth/hooks/useAuth";
import type { AuthStatus } from "../features/auth/types/auth";
import { ApiError } from "../lib/api/apiError";
import { getAuthGeneration, notifyUnauthorized } from "../lib/api/authEvents";
import { createQueryClient } from "../lib/query/queryClient";
import { queryKeys } from "../lib/query/queryKeys";
import { AuthProvider } from "../services/auth/AuthProvider";
import { getToken, setToken } from "../services/auth/authStorage";
import {
  TEST_MODERATOR,
  deferred,
  jsonResponse,
} from "./testAuth";
import {
  makeCase,
  makeCaseEvent,
  makeInvestigationNote,
  makeModerationAction,
  makeReport,
  makeReportEvidence,
  makeUser,
} from "./testFixtures";

function renderAuth(queryClient: QueryClient = createQueryClient()) {
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <AuthProvider>{children}</AuthProvider>
      </QueryClientProvider>
    );
  }
  const rendered = renderHook(() => useAuth(), { wrapper: Wrapper });
  return { ...rendered, queryClient };
}

function installFetchMock() {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function waitForStatus(
  result: { current: ReturnType<typeof useAuth> },
  status: AuthStatus,
) {
  await waitFor(() => {
    expect(result.current.status).toBe(status);
  });
}

async function captureError(action: () => Promise<void>): Promise<unknown> {
  let error: unknown;
  await act(async () => {
    try {
      await action();
    } catch (caught) {
      error = caught;
    }
  });
  return error;
}

function seedCache(queryClient: QueryClient) {
  queryClient.setQueryData(queryKeys.reports.list(), [makeReport()]);
  queryClient.setQueryData(queryKeys.reports.detail(101), makeReport());
  queryClient.setQueryData(queryKeys.users.list(), [makeUser()]);
  queryClient.setQueryData(queryKeys.users.detail(11), makeUser());
  queryClient.setQueryData(queryKeys.moderators.list(), [TEST_MODERATOR]);
  queryClient.setQueryData(queryKeys.moderationHistory.user(11), [
    makeModerationAction(),
  ]);
  queryClient.setQueryData(queryKeys.investigation.notes(101), [
    makeInvestigationNote(),
  ]);
  queryClient.setQueryData(queryKeys.investigation.evidence(101), [
    makeReportEvidence(),
  ]);
  queryClient.setQueryData(queryKeys.cases.list(), [makeCase()]);
  queryClient.setQueryData(queryKeys.cases.detail(456), makeCase());
  queryClient.setQueryData(queryKeys.cases.events(456), [makeCaseEvent()]);
}

function expectCacheSeeded(queryClient: QueryClient) {
  expect(queryClient.getQueryData(queryKeys.reports.list())).toEqual([
    makeReport(),
  ]);
  expect(queryClient.getQueryData(queryKeys.reports.detail(101))).toEqual(
    makeReport(),
  );
  expect(queryClient.getQueryData(queryKeys.users.list())).toEqual([
    makeUser(),
  ]);
  expect(queryClient.getQueryData(queryKeys.users.detail(11))).toEqual(
    makeUser(),
  );
  expect(queryClient.getQueryData(queryKeys.moderators.list())).toEqual([
    TEST_MODERATOR,
  ]);
  expect(
    queryClient.getQueryData(queryKeys.moderationHistory.user(11)),
  ).toEqual([makeModerationAction()]);
  expect(queryClient.getQueryData(queryKeys.investigation.notes(101))).toEqual([
    makeInvestigationNote(),
  ]);
  expect(queryClient.getQueryData(queryKeys.investigation.evidence(101))).toEqual(
    [makeReportEvidence()],
  );
  expect(queryClient.getQueryData(queryKeys.cases.list())).toEqual([makeCase()]);
  expect(queryClient.getQueryData(queryKeys.cases.detail(456))).toEqual(
    makeCase(),
  );
  expect(queryClient.getQueryData(queryKeys.cases.events(456))).toEqual([
    makeCaseEvent(),
  ]);
}

function expectCacheCleared(queryClient: QueryClient) {
  expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  expect(queryClient.getQueryData(queryKeys.reports.list())).toBeUndefined();
  expect(queryClient.getQueryData(queryKeys.reports.detail(101))).toBeUndefined();
  expect(queryClient.getQueryData(queryKeys.users.list())).toBeUndefined();
  expect(queryClient.getQueryData(queryKeys.users.detail(11))).toBeUndefined();
  expect(queryClient.getQueryData(queryKeys.moderators.list())).toBeUndefined();
  expect(
    queryClient.getQueryData(queryKeys.moderationHistory.user(11)),
  ).toBeUndefined();
  expect(
    queryClient.getQueryData(queryKeys.investigation.notes(101)),
  ).toBeUndefined();
  expect(
    queryClient.getQueryData(queryKeys.investigation.evidence(101)),
  ).toBeUndefined();
  expect(queryClient.getQueryData(queryKeys.cases.list())).toBeUndefined();
  expect(queryClient.getQueryData(queryKeys.cases.detail(456))).toBeUndefined();
  expect(queryClient.getQueryData(queryKeys.cases.events(456))).toBeUndefined();
}

describe("AuthProvider cache isolation", () => {
  it("clears cached server data on logout", async () => {
    setToken("stored-session-token");
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse([TEST_MODERATOR]));
    const queryClient = createQueryClient();
    const clearSpy = vi.spyOn(queryClient, "clear");
    const { result } = renderAuth(queryClient);
    await waitForStatus(result, "authenticated");

    seedCache(queryClient);
    expectCacheSeeded(queryClient);
    expect(clearSpy).not.toHaveBeenCalled();

    act(() => {
      result.current.logout();
    });

    expect(clearSpy).toHaveBeenCalledTimes(1);
    expectCacheCleared(queryClient);
    expect(getToken()).toBeNull();
    expect(result.current.status).toBe("unauthenticated");
  });

  it("clears cached server data when a current unauthorized event expires the session", async () => {
    setToken("stored-session-token");
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse([TEST_MODERATOR]));
    const queryClient = createQueryClient();
    const { result } = renderAuth(queryClient);
    await waitForStatus(result, "authenticated");

    seedCache(queryClient);
    const clearSpy = vi.spyOn(queryClient, "clear");

    act(() => {
      notifyUnauthorized(getAuthGeneration());
    });

    await waitForStatus(result, "unauthenticated");
    expect(result.current.notice).toBe("session_expired");
    expect(clearSpy).toHaveBeenCalledTimes(1);
    expectCacheCleared(queryClient);
    expect(getToken()).toBeNull();
  });

  it("ignores a stale unauthorized event without clearing newer cached data", async () => {
    const staleGeneration = getAuthGeneration();
    const fetchMock = installFetchMock();
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: "new-session-token",
          token_type: "bearer",
        }),
      )
      .mockResolvedValueOnce(jsonResponse([TEST_MODERATOR]));
    const { result, queryClient } = renderAuth();
    await waitForStatus(result, "unauthenticated");

    await act(async () => {
      await result.current.login("mod_sarah", "correct password");
    });
    expect(result.current.status).toBe("authenticated");

    seedCache(queryClient);
    const newerCase = makeCase({ id: 505 });
    const newerCaseEvents = [
      makeCaseEvent({ id: 950, case_id: 505, event_type: "case_created" }),
    ];
    queryClient.setQueryData(queryKeys.cases.detail(505), newerCase);
    queryClient.setQueryData(queryKeys.cases.events(505), newerCaseEvents);
    const clearSpy = vi.spyOn(queryClient, "clear");

    act(() => {
      notifyUnauthorized(staleGeneration);
    });

    expect(clearSpy).not.toHaveBeenCalled();
    expectCacheSeeded(queryClient);
    expect(queryClient.getQueryData(queryKeys.cases.detail(505))).toEqual(
      newerCase,
    );
    expect(queryClient.getQueryData(queryKeys.cases.events(505))).toEqual(
      newerCaseEvents,
    );
    expect(result.current.status).toBe("authenticated");
    expect(getToken()).toBe("new-session-token");
  });

  it("clears cached server data when stored-session verification returns 401", async () => {
    setToken("expired-session-token");
    const fetchMock = installFetchMock();
    const verification = deferred<Response>();
    fetchMock.mockReturnValueOnce(verification.promise);
    const { result, queryClient } = renderAuth();
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    seedCache(queryClient);
    const clearSpy = vi.spyOn(queryClient, "clear");

    await act(async () => {
      verification.resolve(
        jsonResponse({ detail: "Invalid or expired access token." }, 401),
      );
    });

    await waitForStatus(result, "unauthenticated");
    expect(result.current.notice).toBe("session_expired");
    expect(clearSpy).toHaveBeenCalled();
    expectCacheCleared(queryClient);
    expect(getToken()).toBeNull();
  });

  it("clears cached server data when stored-session verification returns 403", async () => {
    setToken("inactive-session-token");
    const fetchMock = installFetchMock();
    const verification = deferred<Response>();
    fetchMock.mockReturnValueOnce(verification.promise);
    const { result, queryClient } = renderAuth();
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    seedCache(queryClient);
    const clearSpy = vi.spyOn(queryClient, "clear");

    await act(async () => {
      verification.resolve(
        jsonResponse({ detail: "Moderator account is inactive." }, 403),
      );
    });

    await waitForStatus(result, "access_denied");
    expect(result.current.notice).toBeNull();
    expect(clearSpy).toHaveBeenCalled();
    expectCacheCleared(queryClient);
    expect(getToken()).toBeNull();
  });

  it("clears cached server data when post-login verification returns 401", async () => {
    const fetchMock = installFetchMock();
    const verification = deferred<Response>();
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: "unverified-token",
          token_type: "bearer",
        }),
      )
      .mockReturnValueOnce(verification.promise);
    const { result, queryClient } = renderAuth();
    await waitForStatus(result, "unauthenticated");

    let loginPromise: Promise<void> = Promise.resolve();
    act(() => {
      loginPromise = result.current.login("mod_sarah", "correct password");
    });
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    expect(getToken()).toBe("unverified-token");

    seedCache(queryClient);
    const clearSpy = vi.spyOn(queryClient, "clear");
    let caught: unknown;

    await act(async () => {
      verification.resolve(
        jsonResponse({ detail: "Invalid or expired access token." }, 401),
      );
      try {
        await loginPromise;
      } catch (error) {
        caught = error;
      }
    });

    expect(caught).toBeInstanceOf(ApiError);
    expect((caught as ApiError).status).toBe(401);
    expect(clearSpy).toHaveBeenCalled();
    expectCacheCleared(queryClient);
    expect(getToken()).toBeNull();
    expect(result.current.status).toBe("unauthenticated");
  });

  it("clears cached server data when post-login verification returns 403", async () => {
    const fetchMock = installFetchMock();
    const verification = deferred<Response>();
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: "inactive-token",
          token_type: "bearer",
        }),
      )
      .mockReturnValueOnce(verification.promise);
    const { result, queryClient } = renderAuth();
    await waitForStatus(result, "unauthenticated");

    let loginPromise: Promise<void> = Promise.resolve();
    act(() => {
      loginPromise = result.current.login("mod_omar", "correct password");
    });
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    expect(getToken()).toBe("inactive-token");

    seedCache(queryClient);
    const clearSpy = vi.spyOn(queryClient, "clear");
    let caught: unknown;

    await act(async () => {
      verification.resolve(
        jsonResponse({ detail: "Moderator account is inactive." }, 403),
      );
      try {
        await loginPromise;
      } catch (error) {
        caught = error;
      }
    });

    expect(caught).toBeInstanceOf(ApiError);
    expect((caught as ApiError).status).toBe(403);
    expect(clearSpy).toHaveBeenCalled();
    expectCacheCleared(queryClient);
    expect(getToken()).toBeNull();
    expect(result.current.status).toBe("access_denied");
  });

  it("clears old cached data as soon as a new login attempt begins", async () => {
    const fetchMock = installFetchMock();
    const loginResponse = deferred<Response>();
    fetchMock
      .mockReturnValueOnce(loginResponse.promise)
      .mockResolvedValueOnce(jsonResponse([TEST_MODERATOR]));
    const { result, queryClient } = renderAuth();
    await waitForStatus(result, "unauthenticated");

    seedCache(queryClient);
    expectCacheSeeded(queryClient);
    const clearSpy = vi.spyOn(queryClient, "clear");

    let loginPromise: Promise<void> = Promise.resolve();
    act(() => {
      loginPromise = result.current.login("mod_sarah", "correct password");
    });
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    expect(clearSpy).toHaveBeenCalledTimes(1);
    expectCacheCleared(queryClient);
    expect(result.current.status).toBe("unauthenticated");

    await act(async () => {
      loginResponse.resolve(
        jsonResponse({
          access_token: "new-session-token",
          token_type: "bearer",
        }),
      );
      await loginPromise;
    });

    expect(result.current.status).toBe("authenticated");
    expect(getToken()).toBe("new-session-token");
    const freshReport = makeReport({ id: 777 });
    queryClient.setQueryData(queryKeys.reports.detail(777), freshReport);
    expect(queryClient.getQueryData(queryKeys.reports.detail(777))).toEqual(
      freshReport,
    );
  });

  it("does not clear cached data when login validation fails", async () => {
    const fetchMock = installFetchMock();
    const { result, queryClient } = renderAuth();
    await waitForStatus(result, "unauthenticated");

    seedCache(queryClient);
    const clearSpy = vi.spyOn(queryClient, "clear");

    const error = await captureError(() =>
      result.current.login("   ", "password"),
    );

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(400);
    expect(clearSpy).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(queryKeys.reports.list())).toBeDefined();
  });

  it("preserves newer cached data when a stale login verification fails", async () => {
    const fetchMock = installFetchMock();
    const olderVerification = deferred<Response>();
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: "older-verification-token",
          token_type: "bearer",
        }),
      )
      .mockReturnValueOnce(olderVerification.promise)
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: "newer-session-token",
          token_type: "bearer",
        }),
      )
      .mockResolvedValueOnce(jsonResponse([TEST_MODERATOR]));
    const { result, queryClient } = renderAuth();
    await waitForStatus(result, "unauthenticated");

    let olderLogin: Promise<void> = Promise.resolve();
    act(() => {
      olderLogin = result.current.login("mod_sarah", "older password");
    });
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    expect(getToken()).toBe("older-verification-token");

    await act(async () => {
      await result.current.login("mod_sarah", "newer password");
    });
    expect(result.current.status).toBe("authenticated");
    expect(getToken()).toBe("newer-session-token");

    const newerReport = makeReport({ id: 909 });
    const newerCase = makeCase({ id: 909 });
    const newerNotes = [
      makeInvestigationNote({ id: 771, report_id: 909 }),
    ];
    const newerEvidence = [
      makeReportEvidence({ id: 871, report_id: 909 }),
    ];
    const newerEvents = [
      makeCaseEvent({ id: 971, case_id: 909, event_type: "report_added" }),
    ];
    queryClient.setQueryData(queryKeys.reports.detail(909), newerReport);
    queryClient.setQueryData(queryKeys.cases.detail(909), newerCase);
    queryClient.setQueryData(queryKeys.investigation.notes(909), newerNotes);
    queryClient.setQueryData(queryKeys.investigation.evidence(909), newerEvidence);
    queryClient.setQueryData(queryKeys.cases.events(909), newerEvents);
    const clearSpy = vi.spyOn(queryClient, "clear");

    await act(async () => {
      olderVerification.resolve(
        jsonResponse({ detail: "Invalid or expired access token." }, 401),
      );
      await olderLogin;
    });

    expect(clearSpy).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(queryKeys.reports.detail(909))).toEqual(
      newerReport,
    );
    expect(queryClient.getQueryData(queryKeys.cases.detail(909))).toEqual(
      newerCase,
    );
    expect(queryClient.getQueryData(queryKeys.investigation.notes(909))).toEqual(
      newerNotes,
    );
    expect(
      queryClient.getQueryData(queryKeys.investigation.evidence(909)),
    ).toEqual(newerEvidence);
    expect(queryClient.getQueryData(queryKeys.cases.events(909))).toEqual(
      newerEvents,
    );
    expect(getToken()).toBe("newer-session-token");
    expect(result.current.status).toBe("authenticated");
    expect(result.current.notice).toBeNull();
  });

  it("preserves newer cached data when a stale login resolves after a newer login", async () => {
    const fetchMock = installFetchMock();
    const olderLoginResponse = deferred<Response>();
    fetchMock
      .mockReturnValueOnce(olderLoginResponse.promise)
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: "newer-session-token",
          token_type: "bearer",
        }),
      )
      .mockResolvedValueOnce(jsonResponse([TEST_MODERATOR]));
    const { result, queryClient } = renderAuth();
    await waitForStatus(result, "unauthenticated");

    let olderLogin: Promise<void> = Promise.resolve();
    act(() => {
      olderLogin = result.current.login("mod_sarah", "older password");
    });
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      await result.current.login("mod_sarah", "newer password");
    });
    expect(result.current.status).toBe("authenticated");
    expect(getToken()).toBe("newer-session-token");

    const newerReport = makeReport({ id: 910 });
    const newerCase = makeCase({ id: 910 });
    const newerEvents = [
      makeCaseEvent({ id: 972, case_id: 910, event_type: "case_created" }),
    ];
    const newerNotes = [
      makeInvestigationNote({ id: 772, report_id: 910 }),
    ];
    queryClient.setQueryData(queryKeys.reports.detail(910), newerReport);
    queryClient.setQueryData(queryKeys.cases.list(), [newerCase]);
    queryClient.setQueryData(queryKeys.cases.events(910), newerEvents);
    queryClient.setQueryData(queryKeys.investigation.notes(910), newerNotes);
    const clearSpy = vi.spyOn(queryClient, "clear");

    await act(async () => {
      olderLoginResponse.resolve(
        jsonResponse({
          access_token: "older-session-token",
          token_type: "bearer",
        }),
      );
      await olderLogin;
    });

    expect(clearSpy).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(queryKeys.reports.detail(910))).toEqual(
      newerReport,
    );
    expect(queryClient.getQueryData(queryKeys.cases.list())).toEqual([
      newerCase,
    ]);
    expect(queryClient.getQueryData(queryKeys.cases.events(910))).toEqual(
      newerEvents,
    );
    expect(queryClient.getQueryData(queryKeys.investigation.notes(910))).toEqual(
      newerNotes,
    );
    expect(getToken()).toBe("newer-session-token");
    expect(result.current.status).toBe("authenticated");
  });
});
