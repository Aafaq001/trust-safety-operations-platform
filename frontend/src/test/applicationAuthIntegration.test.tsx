import { act, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppProviders } from "../app/providers";
import { useAuth } from "../features/auth/hooks/useAuth";
import { getAuthGeneration, notifyUnauthorized } from "../lib/api/authEvents";
import { queryClient } from "../lib/query/queryClient";
import { queryKeys } from "../lib/query/queryKeys";
import { getToken } from "../services/auth/authStorage";
import {
  createSyntheticApi,
  renderApplication,
} from "./applicationHarness";
import {
  TEST_SESSION_TOKEN,
  deferred,
  establishAuthenticatedSession,
  jsonResponse,
} from "./testAuth";

const mountedApplications: Array<{ unmount: () => void }> = [];

function trackApplication<T extends { unmount: () => void }>(
  application: T,
) {
  mountedApplications.push(application);
  return application;
}

function unmountApplication(application: { unmount: () => void }) {
  const index = mountedApplications.indexOf(application);
  if (index >= 0) {
    mountedApplications.splice(index, 1);
  }
  application.unmount();
  queryClient.clear();
}

function renderApp(initialEntry: string) {
  return trackApplication(renderApplication([initialEntry]));
}

function createLoginApi(options: {
  loginToken?: string;
  loginStatus?: number;
  verifyModerators?: () => Response | Promise<Response> | undefined;
} = {}) {
  const loginToken = options.loginToken ?? "synthetic-login-token";
  return createSyntheticApi({
    intercept: (request) => {
      if (request.method === "POST" && request.path === "/api/v1/auth/token") {
        if (options.loginStatus && options.loginStatus !== 200) {
          return jsonResponse({ detail: "Invalid credentials." }, options.loginStatus);
        }
        return jsonResponse({
          access_token: loginToken,
          token_type: "bearer",
        });
      }
      if (
        request.method === "GET" &&
        request.path === "/api/v1/moderators" &&
        options.verifyModerators
      ) {
        return options.verifyModerators();
      }
      return undefined;
    },
  });
}

function getStoredSessionValues(): Array<string> {
  const values: Array<string> = [];
  for (let index = 0; index < window.sessionStorage.length; index += 1) {
    const key = window.sessionStorage.key(index);
    if (key !== null) {
      const value = window.sessionStorage.getItem(key);
      if (value !== null) {
        values.push(value);
      }
    }
  }
  return values;
}

function getSection(name: string): HTMLElement {
  return screen.getByRole("region", { name });
}

function expectMetric(sectionName: string, label: string, value: string) {
  const section = getSection(sectionName);
  const term = within(section).getByText(label);
  expect(term.tagName).toBe("DT");
  expect(term.nextElementSibling).toHaveTextContent(value);
}

async function waitForDashboard() {
  expect(
    await screen.findByRole("heading", {
      level: 1,
      name: "Operations Dashboard",
    }),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole("link", { name: "View report 103" }),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole("link", { name: "View case 457" }),
  ).toBeInTheDocument();
  await waitFor(() => {
    expectMetric("User summary", "Total users", "5");
    expectMetric("Moderator summary", "Total moderators", "2");
  });
}

async function signInWithForm(
  user: ReturnType<typeof userEvent.setup>,
  username: string,
  password: string,
) {
  await user.type(await screen.findByLabelText("Username"), username);
  await user.type(screen.getByLabelText("Password"), password);
  await user.click(screen.getByRole("button", { name: "Sign in" }));
}

const PROTECTED_ROUTES = [
  "/",
  "/reports",
  "/reports/101",
  "/investigations",
  "/cases",
  "/cases/456",
  "/moderation?user_id=1001",
] as const;

describe("Application authentication integration", () => {
  beforeEach(() => {
    queryClient.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    for (const application of mountedApplications.splice(0)) {
      application.unmount();
    }
    queryClient.clear();
    window.sessionStorage.clear();
  });

  it("redirects every protected direct route to login with the requested destination preserved", async () => {
    for (const path of PROTECTED_ROUTES) {
      const api = createSyntheticApi();
      const application = renderApp(path);

      expect(
        await screen.findByRole("heading", { level: 1, name: "Sign in" }),
      ).toBeInTheDocument();
      expect(application.router.state.location.pathname).toBe("/login");
      expect(application.router.state.location.state).toEqual({ from: path });
      expect(
        screen.queryByRole("navigation", { name: "Primary navigation" }),
      ).toBeNull();
      expect(
        screen.queryByRole("heading", { level: 1, name: "Operations Dashboard" }),
      ).toBeNull();
      expect(api.calls).toEqual([]);
      expect(api.unexpectedRequests).toEqual([]);

      unmountApplication(application);
    }
  });

  it("restores the originally requested destination after a successful login", async () => {
    const user = userEvent.setup();
    const api = createLoginApi({ loginToken: "synthetic-login-token" });
    const { router } = renderApp("/reports?status=pending#top");

    expect(
      await screen.findByRole("heading", { level: 1, name: "Sign in" }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
    expect(router.state.location.state).toEqual({
      from: "/reports?status=pending#top",
    });
    expect(api.calls).toEqual([]);

    await signInWithForm(user, "mod_sarah", "synthetic password");

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/reports");
      expect(router.state.location.search).toBe("?status=pending");
      expect(router.state.location.hash).toBe("#top");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Report Queue" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("region", { name: "Reports table" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "View report 103" })).toBeNull();
    expect(
      screen.getByRole("link", { name: "View report 101" }),
    ).toBeInTheDocument();
    expect(getToken()).toBe("synthetic-login-token");
    expect(getStoredSessionValues()).toEqual(["synthetic-login-token"]);
    expect(getStoredSessionValues().join(" ")).not.toContain("synthetic password");
    expect(api.countCalls("POST", "/api/v1/auth/token")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/moderators")).toBe(1);
    expect(
      api.countCalls("GET", "/api/v1/reports", "?status=pending"),
    ).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports")).toBe(0);
    const loginCall = api.calls[0];
    expect(loginCall.headers.get("Authorization")).toBeNull();
    expect(JSON.parse(String(loginCall.body))).toEqual({
      username: "mod_sarah",
      password: "synthetic password",
    });
    expect(api.calls[1].headers.get("Authorization")).toBe(
      "Bearer synthetic-login-token",
    );
    expect(api.calls[2].headers.get("Authorization")).toBe(
      "Bearer synthetic-login-token",
    );
    expect(queryClient.getQueryData(queryKeys.reports.list("pending"))).toEqual(
      api.data.reports.filter((report) => report.status === "pending"),
    );
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("clears query cache and returns to the unauthenticated state on logout", async () => {
    const user = userEvent.setup();
    establishAuthenticatedSession();
    const api = createSyntheticApi();
    const { router } = renderApp("/");

    await waitForDashboard();
    expect(queryClient.getQueryData(queryKeys.reports.list())).toEqual(
      api.data.reports,
    );
    expect(queryClient.getQueryData(queryKeys.cases.list())).toEqual(
      api.data.cases,
    );
    expect(queryClient.getQueryData(queryKeys.users.list())).toEqual(
      api.data.users,
    );
    expect(queryClient.getQueryData(queryKeys.moderators.list())).toEqual(
      api.data.moderators,
    );
    const callsBeforeLogout = api.calls.length;

    await user.click(screen.getByRole("button", { name: "Sign out" }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/login");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Sign in" }),
    ).toBeInTheDocument();
    expect(getToken()).toBeNull();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(queryClient.getQueryData(queryKeys.reports.list())).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.cases.list())).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.users.list())).toBeUndefined();
    expect(
      queryClient.getQueryData(queryKeys.moderators.list()),
    ).toBeUndefined();
    expect(
      screen.queryByRole("navigation", { name: "Primary navigation" }),
    ).toBeNull();
    expect(
      screen.queryByRole("heading", { level: 1, name: "Operations Dashboard" }),
    ).toBeNull();
    expect(api.calls).toHaveLength(callsBeforeLogout);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("clears the session and cached server data when a current request receives 401", async () => {
    const user = userEvent.setup();
    establishAuthenticatedSession();
    let rejectCases = false;
    const api = createSyntheticApi({
      intercept: (request) => {
        if (
          rejectCases &&
          request.method === "GET" &&
          request.path === "/api/v1/cases"
        ) {
          return jsonResponse({ detail: "Synthetic expired token." }, 401);
        }
        return undefined;
      },
    });
    const { router } = renderApp("/");

    await waitForDashboard();
    await user.click(
      within(
        screen.getByRole("navigation", { name: "Primary navigation" }),
      ).getByRole("link", { name: "Case Management" }),
    );
    expect(
      await screen.findByRole("region", { name: "Cases table" }),
    ).toBeInTheDocument();
    expect(queryClient.getQueryData(queryKeys.reports.list())).toEqual(
      api.data.reports,
    );
    expect(queryClient.getQueryData(queryKeys.cases.list())).toEqual(
      api.data.cases,
    );

    rejectCases = true;
    await user.click(screen.getByRole("button", { name: "Refresh cases" }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/login");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Sign in" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Your session has expired. Sign in again.",
    );
    expect(router.state.location.state).toEqual({ from: "/cases" });
    expect(getToken()).toBeNull();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(queryClient.getQueryData(queryKeys.reports.list())).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.cases.list())).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.users.list())).toBeUndefined();
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(2);
    expect(
      screen.queryByRole("navigation", { name: "Primary navigation" }),
    ).toBeNull();
    expect(screen.queryByRole("region", { name: "Cases table" })).toBeNull();
    expect(screen.queryByText("Synthetic expired token.")).toBeNull();
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("shows the access-denied state when an inactive moderator fails session verification", async () => {
    const user = userEvent.setup();
    const api = createLoginApi({
      loginToken: "inactive-moderator-token",
      verifyModerators: () =>
        jsonResponse({ detail: "Moderator account is inactive." }, 403),
    });
    const { router } = renderApp("/login");

    await signInWithForm(user, "mod_inactive", "synthetic password");

    await waitFor(() => {
      expect(
        screen.getAllByText(
          "Access denied. Your moderator account is inactive.",
        ).length,
      ).toBeGreaterThan(0);
    });
    expect(router.state.location.pathname).toBe("/login");
    expect(getToken()).toBeNull();
    expect(window.sessionStorage.length).toBe(0);
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(api.countCalls("POST", "/api/v1/auth/token")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/moderators")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports")).toBe(0);
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(0);
    expect(
      screen.queryByRole("navigation", { name: "Primary navigation" }),
    ).toBeNull();
    expect(
      screen.queryByRole("heading", { level: 1, name: "Operations Dashboard" }),
    ).toBeNull();
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("ignores a stale unauthorized event after a newer session is authenticated", async () => {
    const user = userEvent.setup();
    const staleGeneration = getAuthGeneration();
    const api = createLoginApi({ loginToken: "newer-session-token" });
    const { router } = renderApp("/login");

    await signInWithForm(user, "mod_sarah", "synthetic password");

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/");
    });
    await waitForDashboard();
    expect(getToken()).toBe("newer-session-token");
    expect(getAuthGeneration()).not.toBe(staleGeneration);
    expect(queryClient.getQueryData(queryKeys.reports.list())).toEqual(
      api.data.reports,
    );
    const callsBeforeStaleEvent = api.calls.length;

    await act(async () => {
      notifyUnauthorized(staleGeneration);
      await Promise.resolve();
    });

    expect(router.state.location.pathname).toBe("/");
    expect(
      screen.getByRole("heading", { level: 1, name: "Operations Dashboard" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Sign in" })).toBeNull();
    expect(getToken()).toBe("newer-session-token");
    expect(queryClient.getQueryData(queryKeys.reports.list())).toEqual(
      api.data.reports,
    );
    expect(api.calls).toHaveLength(callsBeforeStaleEvent);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("prevents a pending stale login response from overwriting a newer authenticated session", async () => {
    const olderLoginResponse = deferred<Response>();
    let loginAttempt = 0;
    const api = createSyntheticApi({
      intercept: (request) => {
        if (
          request.method === "POST" &&
          request.path === "/api/v1/auth/token"
        ) {
          loginAttempt += 1;
          if (loginAttempt === 1) {
            return olderLoginResponse.promise;
          }
          return jsonResponse({
            access_token: "newer-session-token",
            token_type: "bearer",
          });
        }
        return undefined;
      },
    });
    const { result } = trackApplication(
      renderHook(() => useAuth(), { wrapper: AppProviders }),
    );

    await waitFor(() => {
      expect(result.current.status).toBe("unauthenticated");
    });

    let olderLoginPromise: Promise<void> = Promise.resolve();
    act(() => {
      olderLoginPromise = result.current.login(
        "mod_sarah",
        "older synthetic password",
      );
    });
    await waitFor(() => {
      expect(api.countCalls("POST", "/api/v1/auth/token")).toBe(1);
    });

    await act(async () => {
      await result.current.login("mod_sarah", "newer synthetic password");
    });
    expect(result.current.status).toBe("authenticated");
    expect(getToken()).toBe("newer-session-token");
    expect(api.countCalls("GET", "/api/v1/moderators")).toBe(1);

    act(() => {
      queryClient.setQueryData(queryKeys.reports.list(), api.data.reports);
    });
    expect(queryClient.getQueryData(queryKeys.reports.list())).toEqual(
      api.data.reports,
    );

    await act(async () => {
      olderLoginResponse.resolve(
        jsonResponse({
          access_token: "stale-login-token",
          token_type: "bearer",
        }),
      );
      await olderLoginPromise;
    });

    expect(result.current.status).toBe("authenticated");
    expect(getToken()).toBe("newer-session-token");
    expect(queryClient.getQueryData(queryKeys.reports.list())).toEqual(
      api.data.reports,
    );
    expect(api.countCalls("POST", "/api/v1/auth/token")).toBe(2);
    expect(api.countCalls("GET", "/api/v1/moderators")).toBe(1);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("keeps protected content hidden when session verification fails and unlocks it only after retry succeeds", async () => {
    const user = userEvent.setup();
    establishAuthenticatedSession();
    const verificationResponse = deferred<Response>();
    let moderatorRequests = 0;
    const api = createSyntheticApi({
      intercept: (request) => {
        if (
          request.method === "GET" &&
          request.path === "/api/v1/moderators"
        ) {
          moderatorRequests += 1;
          if (moderatorRequests === 1) {
            return verificationResponse.promise;
          }
        }
        return undefined;
      },
    });
    const { router } = renderApp("/reports?status=pending");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Checking your session",
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 1, name: "Report Queue" }),
    ).toBeNull();
    expect(screen.queryByRole("region", { name: "Reports table" })).toBeNull();
    expect(api.calls).toHaveLength(1);
    expect(api.calls[0].path).toBe("/api/v1/moderators");
    expect(api.countCalls("GET", "/api/v1/reports", "?status=pending")).toBe(0);
    expect(getToken()).toBe(TEST_SESSION_TOKEN);

    await act(async () => {
      verificationResponse.resolve(
        jsonResponse({ detail: "Temporary verification failure." }, 500),
      );
      await Promise.resolve();
    });

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Unable to verify your session",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Your session has not been cleared\./)).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 1, name: "Report Queue" }),
    ).toBeNull();
    expect(screen.queryByRole("region", { name: "Reports table" })).toBeNull();
    expect(
      screen.queryByRole("navigation", { name: "Primary navigation" }),
    ).toBeNull();
    expect(router.state.location.pathname).toBe("/reports");
    expect(router.state.location.search).toBe("?status=pending");
    expect(getToken()).toBe(TEST_SESSION_TOKEN);
    expect(api.countCalls("GET", "/api/v1/reports", "?status=pending")).toBe(0);

    await user.click(
      screen.getByRole("button", { name: "Retry verification" }),
    );

    expect(
      await screen.findByRole("heading", { level: 1, name: "Report Queue" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("region", { name: "Reports table" }),
    ).toBeInTheDocument();
    expect(api.countCalls("GET", "/api/v1/moderators")).toBe(2);
    expect(
      api.countCalls("GET", "/api/v1/reports", "?status=pending"),
    ).toBe(1);
    expect(router.state.location.pathname).toBe("/reports");
    expect(router.state.location.search).toBe("?status=pending");
    expect(getToken()).toBe(TEST_SESSION_TOKEN);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("clears dashboard, moderation history, report, case, and investigation cache data on logout", async () => {
    const user = userEvent.setup();
    establishAuthenticatedSession();
    const api = createSyntheticApi();
    const { router } = renderApp("/");

    await waitForDashboard();
    await user.click(screen.getByRole("link", { name: "View report 101" }));

    expect(
      await screen.findByRole("heading", { level: 2, name: "Report information" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        within(getSection("Reporter")).getByText("reporter_eleven"),
      ).toBeInTheDocument();
      expect(
        within(getSection("Reported user")).getByText("reported_twenty_two"),
      ).toBeInTheDocument();
    });

    await user.click(
      within(
        screen.getByRole("navigation", { name: "Primary navigation" }),
      ).getByRole("link", { name: "Investigation Workspace" }),
    );
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Investigation Workspace",
      }),
    ).toBeInTheDocument();
    await user.selectOptions(await screen.findByLabelText("Report"), "101");
    expect(
      await screen.findByText("Initial review confirms the reported thread."),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("https://example.com/evidence/1"),
    ).toBeInTheDocument();

    await user.click(
      within(
        screen.getByRole("navigation", { name: "Primary navigation" }),
      ).getByRole("link", { name: "Case Management" }),
    );
    expect(
      await screen.findByRole("heading", { level: 1, name: "Case Management" }),
    ).toBeInTheDocument();
    await user.click(await screen.findByRole("link", { name: "View case 456" }));
    expect(
      await screen.findByRole("heading", { level: 2, name: "Case information" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("article", {
        name: "Case event 905: Priority changed",
      }),
    ).toBeInTheDocument();

    await user.click(
      within(
        screen.getByRole("navigation", { name: "Primary navigation" }),
      ).getByRole("link", { name: "Moderation History" }),
    );
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Moderation History",
      }),
    ).toBeInTheDocument();
    await user.selectOptions(await screen.findByLabelText("User"), "1001");
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Moderation history for user 1001",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Synthetic warning for user 1001."),
    ).toBeInTheDocument();

    expect(router.state.location.search).toBe("?user_id=1001");
    expect(queryClient.getQueryData(queryKeys.reports.list())).toEqual(
      api.data.reports,
    );
    expect(queryClient.getQueryData(queryKeys.reports.detail(101))).toEqual(
      api.data.reports[0],
    );
    expect(
      queryClient.getQueryData(queryKeys.investigation.notes(101)),
    ).toEqual(api.data.investigationNotes[101]);
    expect(
      queryClient.getQueryData(queryKeys.investigation.evidence(101)),
    ).toEqual(api.data.reportEvidence[101]);
    expect(queryClient.getQueryData(queryKeys.cases.list())).toEqual(
      api.data.cases,
    );
    expect(queryClient.getQueryData(queryKeys.cases.detail(456))).toEqual(
      api.data.cases[0],
    );
    expect(queryClient.getQueryData(queryKeys.cases.events(456))).toEqual(
      api.data.caseEvents[456],
    );
    expect(queryClient.getQueryData(queryKeys.users.list())).toEqual(
      api.data.users,
    );
    expect(queryClient.getQueryData(queryKeys.users.detail(11))).toEqual(
      api.data.users[0],
    );
    expect(queryClient.getQueryData(queryKeys.users.detail(22))).toEqual(
      api.data.users[1],
    );
    expect(queryClient.getQueryData(queryKeys.moderators.list())).toEqual(
      api.data.moderators,
    );
    expect(
      queryClient.getQueryData(queryKeys.moderationHistory.user(1001)),
    ).toEqual(api.data.moderationActions[1001]);
    expect(queryClient.getQueryCache().getAll().length).toBeGreaterThanOrEqual(
      12,
    );

    const callsBeforeLogout = api.calls.length;
    await user.click(screen.getByRole("button", { name: "Sign out" }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/login");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Sign in" }),
    ).toBeInTheDocument();
    expect(getToken()).toBeNull();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(queryClient.getQueryData(queryKeys.reports.list())).toBeUndefined();
    expect(
      queryClient.getQueryData(queryKeys.reports.detail(101)),
    ).toBeUndefined();
    expect(
      queryClient.getQueryData(queryKeys.investigation.notes(101)),
    ).toBeUndefined();
    expect(
      queryClient.getQueryData(queryKeys.investigation.evidence(101)),
    ).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.cases.list())).toBeUndefined();
    expect(
      queryClient.getQueryData(queryKeys.cases.detail(456)),
    ).toBeUndefined();
    expect(
      queryClient.getQueryData(queryKeys.cases.events(456)),
    ).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.users.list())).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.users.detail(11))).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.users.detail(22))).toBeUndefined();
    expect(
      queryClient.getQueryData(queryKeys.moderators.list()),
    ).toBeUndefined();
    expect(
      queryClient.getQueryData(queryKeys.moderationHistory.user(1001)),
    ).toBeUndefined();
    expect(api.calls).toHaveLength(callsBeforeLogout);
    expect(api.unexpectedRequests).toEqual([]);
  });
});
