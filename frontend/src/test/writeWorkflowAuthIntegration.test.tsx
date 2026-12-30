import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { queryClient } from "../lib/query/queryClient";
import { queryKeys } from "../lib/query/queryKeys";
import { getToken } from "../services/auth/authStorage";
import {
  createSyntheticApi,
  renderApplication,
  type SyntheticFetchCall,
} from "./applicationHarness";
import {
  TEST_SESSION_TOKEN,
  deferred,
  establishAuthenticatedSession,
  jsonResponse,
} from "./testAuth";

const mountedApplications: Array<{ unmount: () => void }> = [];

function renderApp(initialEntry: string) {
  const application = renderApplication([initialEntry]);
  mountedApplications.push(application);
  return application;
}

function findCall(
  calls: SyntheticFetchCall[],
  method: string,
  path: string,
): SyntheticFetchCall | undefined {
  return calls.find(
    (call) => call.method === method && call.path === path,
  );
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

describe("Integrated write authentication and cache isolation", () => {
  beforeEach(() => {
    queryClient.clear();
    window.sessionStorage.clear();
    establishAuthenticatedSession();
  });

  afterEach(() => {
    for (const application of mountedApplications.splice(0)) {
      application.unmount();
    }
    queryClient.clear();
    window.sessionStorage.clear();
  });

  it("sends the bearer token on integrated writes and clears the session safely when association receives 401", async () => {
    const rawDetail =
      "Synthetic expired association token detail that must stay hidden.";
    const api = createSyntheticApi({
      intercept: (request) => {
        if (
          request.method === "POST" &&
          request.path === "/api/v1/cases/458/reports"
        ) {
          return jsonResponse({ detail: rawDetail }, 401);
        }
        return undefined;
      },
    });
    const { router } = renderApp("/cases");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Case Management",
      }),
    ).toBeInTheDocument();
    const createForm = await screen.findByRole("form", {
      name: "Create investigation case",
    });
    const title = "Synthetic case before session expiry";
    fireEvent.change(within(createForm).getByLabelText("Title"), {
      target: { value: title },
    });
    fireEvent.change(
      within(createForm).getByLabelText("Description (optional)"),
      { target: { value: "Case created before a write expires the session." } },
    );
    fireEvent.click(
      within(createForm).getByRole("button", { name: "Create case" }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/cases/458");
    });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Case Details",
      }),
    ).toBeInTheDocument();
    expect(getToken()).toBe(TEST_SESSION_TOKEN);
    const createCall = findCall(api.calls, "POST", "/api/v1/cases");
    expect(createCall).toBeDefined();
    expect(createCall?.headers.get("Authorization")).toBe(
      `Bearer ${TEST_SESSION_TOKEN}`,
    );
    expect(JSON.parse(String(createCall?.body))).toMatchObject({ title });
    expect(queryClient.getQueryData(queryKeys.cases.detail(458))).toEqual(
      api.data.cases.find((caseItem) => caseItem.id === 458),
    );

    const associationForm = await screen.findByRole("form", {
      name: "Associate report with case 458",
    });
    await screen.findByRole("article", {
      name: "Case event 912: Case created",
    });
    const originalReport101 = structuredClone(
      api.data.reports.find((report) => report.id === 101),
    );
    const originalCase458Events = structuredClone(api.data.caseEvents[458]);

    fireEvent.change(within(associationForm).getByLabelText("Report ID"), {
      target: { value: "101" },
    });
    fireEvent.click(
      within(associationForm).getByRole("button", {
        name: "Associate report",
      }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/login");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Sign in" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Your session has expired. Sign in again.",
    );
    expect(router.state.location.state).toEqual({ from: "/cases/458" });
    expect(getToken()).toBeNull();
    expect(window.sessionStorage.length).toBe(0);
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(queryClient.getQueryData(queryKeys.cases.detail(458))).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.cases.list())).toBeUndefined();
    expect(
      screen.queryByRole("heading", { level: 1, name: "Case Details" }),
    ).toBeNull();
    expect(
      screen.queryByRole("form", { name: "Associate report with case 458" }),
    ).toBeNull();
    expect(document.body.textContent ?? "").not.toContain(
      "Report 101 associated with case 458.",
    );
    expect(document.body.textContent ?? "").not.toContain(rawDetail);
    expect(api.countCalls("POST", "/api/v1/cases/458/reports")).toBe(1);
    const associationCall = findCall(
      api.calls,
      "POST",
      "/api/v1/cases/458/reports",
    );
    expect(associationCall).toBeDefined();
    expect(associationCall?.headers.get("Authorization")).toBe(
      `Bearer ${TEST_SESSION_TOKEN}`,
    );
    expect(JSON.parse(String(associationCall?.body))).toEqual({
      report_id: 101,
    });
    expect(api.data.cases.find((caseItem) => caseItem.id === 458)).toBeDefined();
    expect(api.data.caseEvents[458]).toEqual(originalCase458Events);
    expect(api.data.caseEvents[458]).toHaveLength(1);
    expect(api.data.reports.find((report) => report.id === 101)).toEqual(
      originalReport101,
    );
    expect(
      api.calls.every(
        (call) =>
          call.headers.get("Authorization") ===
          `Bearer ${TEST_SESSION_TOKEN}`,
      ),
    ).toBe(true);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("ignores a late 401 from a stale in-flight write after signing back into a newer session", async () => {
    const rawDetail =
      "Synthetic stale moderation token detail that must stay hidden.";
    const staleWriteResponse = deferred<Response>();
    const newerToken = "newer-session-token";
    const api = createSyntheticApi({
      intercept: (request) => {
        if (
          request.method === "POST" &&
          request.path === "/api/v1/auth/token"
        ) {
          return jsonResponse({
            access_token: newerToken,
            token_type: "bearer",
          });
        }
        if (
          request.method === "POST" &&
          request.path === "/api/v1/reports/101/moderation"
        ) {
          return staleWriteResponse.promise;
        }
        return undefined;
      },
    });
    const { router } = renderApp("/reports/101");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Report Details",
      }),
    ).toBeInTheDocument();
    const moderationForm = await screen.findByRole("form", {
      name: "Record moderation decision for report 101",
    });
    await waitFor(() => {
      expect(api.countCalls("GET", "/api/v1/users/22")).toBe(1);
      expect(api.countCalls("GET", "/api/v1/users/11")).toBe(1);
    });
    const originalReports = structuredClone(api.data.reports);
    const originalActions = structuredClone(api.data.moderationActions);

    const reason =
      "Synthetic moderation write left in flight while the session changes.";
    fireEvent.change(within(moderationForm).getByLabelText("Decision"), {
      target: { value: "warning" },
    });
    fireEvent.change(within(moderationForm).getByLabelText("Reason"), {
      target: { value: reason },
    });
    fireEvent.click(
      within(moderationForm).getByRole("button", {
        name: "Review moderation decision",
      }),
    );
    const confirmation = within(moderationForm).getByRole("region", {
      name: "Confirm moderation decision for report 101",
    });
    fireEvent.click(
      within(confirmation).getByRole("button", { name: "Confirm decision" }),
    );
    await waitFor(() => {
      expect(
        api.countCalls("POST", "/api/v1/reports/101/moderation"),
      ).toBe(1);
    });
    expect(
      await within(confirmation).findByText("Recording decision..."),
    ).toBeInTheDocument();
    const staleWriteCall = findCall(
      api.calls,
      "POST",
      "/api/v1/reports/101/moderation",
    );
    expect(staleWriteCall?.headers.get("Authorization")).toBe(
      `Bearer ${TEST_SESSION_TOKEN}`,
    );

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/login");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Sign in" }),
    ).toBeInTheDocument();
    expect(router.state.location.state).toEqual({ from: "/reports/101" });
    expect(getToken()).toBeNull();

    fireEvent.change(screen.getByLabelText("Username"), {
      target: { value: "mod_sarah" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "synthetic newer password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/reports/101");
    });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Report Details",
      }),
    ).toBeInTheDocument();
    const refreshedModerationForm = await screen.findByRole("form", {
      name: "Record moderation decision for report 101",
    });
    await waitFor(() => {
      expect(getToken()).toBe(newerToken);
      expect(queryClient.getQueryData(queryKeys.reports.detail(101))).toEqual(
        originalReports.find((report) => report.id === 101),
      );
      expect(queryClient.getQueryData(queryKeys.users.detail(22))).toBeDefined();
    });
    expect(getStoredSessionValues()).toEqual([newerToken]);
    const loginCall = findCall(api.calls, "POST", "/api/v1/auth/token");
    expect(loginCall).toBeDefined();
    expect(loginCall?.headers.get("Authorization")).toBeNull();
    const loginCallIndex = api.calls.findIndex(
      (call) =>
        call.method === "POST" && call.path === "/api/v1/auth/token",
    );
    const callsAfterLogin = api.calls.slice(loginCallIndex + 1);
    expect(callsAfterLogin.length).toBeGreaterThan(0);
    expect(
      callsAfterLogin.every(
        (call) => call.headers.get("Authorization") === `Bearer ${newerToken}`,
      ),
    ).toBe(true);
    const cachedReport = queryClient.getQueryData(
      queryKeys.reports.detail(101),
    );
    const cachedUser = queryClient.getQueryData(queryKeys.users.detail(22));
    const cachedQueryCount = queryClient.getQueryCache().getAll().length;
    expect(cachedQueryCount).toBeGreaterThan(0);

    await act(async () => {
      staleWriteResponse.resolve(jsonResponse({ detail: rawDetail }, 401));
      await staleWriteResponse.promise;
      await new Promise((resolve) => setTimeout(resolve, 0));
      await Promise.resolve();
    });

    expect(router.state.location.pathname).toBe("/reports/101");
    expect(
      screen.getByRole("heading", { level: 1, name: "Report Details" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Sign in" })).toBeNull();
    expect(
      screen.queryByText("Your session has expired. Sign in again."),
    ).toBeNull();
    expect(getToken()).toBe(newerToken);
    expect(getStoredSessionValues()).toEqual([newerToken]);
    expect(queryClient.getQueryCache().getAll()).toHaveLength(cachedQueryCount);
    expect(queryClient.getQueryData(queryKeys.reports.detail(101))).toEqual(
      cachedReport,
    );
    expect(queryClient.getQueryData(queryKeys.users.detail(22))).toEqual(
      cachedUser,
    );
    expect(
      queryClient.getQueryState(queryKeys.reports.detail(101))?.isInvalidated,
    ).toBe(false);
    expect(
      within(refreshedModerationForm).queryByRole("alert"),
    ).toBeNull();
    expect(
      within(refreshedModerationForm).queryByRole("status"),
    ).toBeNull();
    expect(
      within(refreshedModerationForm).getByLabelText("Decision"),
    ).toHaveValue("");
    expect(
      within(refreshedModerationForm).getByLabelText("Reason"),
    ).toHaveValue("");
    expect(
      within(refreshedModerationForm).getByLabelText("Decision"),
    ).toBeEnabled();
    expect(
      within(refreshedModerationForm).getByLabelText("Reason"),
    ).toBeEnabled();
    expect(document.body.textContent ?? "").not.toContain(rawDetail);
    expect(document.body.textContent ?? "").not.toContain(
      "Moderation decision recorded:",
    );
    expect(api.countCalls("POST", "/api/v1/reports/101/moderation")).toBe(1);
    expect(api.data.reports).toEqual(originalReports);
    expect(api.data.moderationActions).toEqual(originalActions);
    expect(api.unexpectedRequests).toEqual([]);
  });
});
