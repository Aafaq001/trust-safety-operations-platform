import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { queryClient } from "../lib/query/queryClient";
import {
  createSyntheticApi,
  renderApplication,
  type SyntheticRequest,
} from "./applicationHarness";
import {
  TEST_SESSION_TOKEN,
  establishAuthenticatedSession,
  jsonResponse,
} from "./testAuth";

const INTERNAL_DETAIL = "INTERNAL_SYNTHETIC_DETAIL_SHOULD_NOT_LEAK";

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

interface FailureEntry {
  remaining: number;
  respond: () => Response | Promise<Response>;
}

function createFailureInjector() {
  const failures = new Map<string, FailureEntry>();
  return {
    failOnce(
      method: string,
      path: string,
      respond: () => Response | Promise<Response>,
    ) {
      failures.set(`${method} ${path}`, { remaining: 1, respond });
    },
    intercept(request: SyntheticRequest) {
      const entry = failures.get(`${request.method} ${request.path}`);
      if (!entry || entry.remaining <= 0) {
        return undefined;
      }
      entry.remaining -= 1;
      return entry.respond();
    },
  };
}

function internalServerError() {
  return () => jsonResponse({ detail: INTERNAL_DETAIL }, 500);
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

function expectBreakdown(sectionName: string, label: string, value: string) {
  const section = getSection(sectionName);
  const badge = within(section).getByText(label);
  const term = badge.closest("dt");
  expect(term).not.toBeNull();
  expect(term?.nextElementSibling).toHaveTextContent(value);
}

function getTableRowIds(regionName: string): Array<string | null> {
  const region = screen.getByRole("region", { name: regionName });
  const rows = within(region).getAllByRole("row").slice(1);
  return rows.map((row) => within(row).getAllByRole("cell")[0].textContent);
}

function expectNoSensitiveErrorText() {
  const pageText = document.body.textContent ?? "";
  expect(pageText).not.toContain(TEST_SESSION_TOKEN);
  expect(pageText).not.toContain(INTERNAL_DETAIL);
}

describe("Application error recovery integration", () => {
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

  it("keeps independent dashboard sections visible when reports fail and only refetches reports on retry", async () => {
    const user = userEvent.setup();
    establishAuthenticatedSession();
    const injector = createFailureInjector();
    injector.failOnce("GET", "/api/v1/reports", internalServerError());
    const api = createSyntheticApi({ intercept: injector.intercept });
    renderApp("/");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Operations Dashboard",
      }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expectMetric("Report summary", "Total reports", "Unavailable");
    });
    expectMetric("Report summary", "Pending reports", "Unavailable");
    expectMetric("Report summary", "Under review reports", "Unavailable");
    expectMetric("Report summary", "Resolved reports", "Unavailable");
    expectMetric("Report summary", "Dismissed reports", "Unavailable");

    const reportSummary = getSection("Report summary");
    expect(within(reportSummary).getByRole("alert")).toHaveTextContent(
      "Report metrics are unavailable. Check your connection and try again.",
    );
    expect(
      within(reportSummary).getByRole("button", {
        name: "Retry report summary",
      }),
    ).toBeInTheDocument();
    expect(
      within(getSection("Report status breakdown")).getByRole("alert"),
    ).toHaveTextContent("Report status breakdown is unavailable right now.");
    expectBreakdown("Report status breakdown", "Pending", "Unavailable");
    expect(
      within(getSection("Recent reports")).getByRole("alert"),
    ).toHaveTextContent("Recent reports are unavailable right now.");
    expect(
      screen.queryByRole("region", { name: "Recent reports table" }),
    ).toBeNull();

    expectMetric("Case summary", "Open cases", "1");
    expectMetric("Case summary", "Active investigations", "1");
    expectMetric("Case summary", "Critical-priority cases", "1");
    expectMetric("User summary", "Total users", "5");
    expectMetric("Moderator summary", "Total moderators", "2");
    expect(getTableRowIds("Recent cases table")).toEqual(["457", "456"]);
    expect(api.countCalls("GET", "/api/v1/reports")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/moderators")).toBe(2);
    expectNoSensitiveErrorText();

    await user.click(
      within(reportSummary).getByRole("button", {
        name: "Retry report summary",
      }),
    );

    await waitFor(() => {
      expectMetric("Report summary", "Total reports", "4");
    });
    expectMetric("Report summary", "Pending reports", "2");
    expectBreakdown("Report status breakdown", "Pending", "2");
    expect(getTableRowIds("Recent reports table")).toEqual([
      "103",
      "104",
      "102",
      "101",
    ]);
    expect(api.countCalls("GET", "/api/v1/reports")).toBe(2);
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/moderators")).toBe(2);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("keeps report, user, and moderator dashboard sections visible when cases fail and only refetches cases on retry", async () => {
    const user = userEvent.setup();
    establishAuthenticatedSession();
    const injector = createFailureInjector();
    injector.failOnce("GET", "/api/v1/cases", internalServerError());
    const api = createSyntheticApi({ intercept: injector.intercept });
    renderApp("/");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Operations Dashboard",
      }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expectMetric("Case summary", "Open cases", "Unavailable");
    });
    expectMetric("Case summary", "Active investigations", "Unavailable");
    expectMetric("Case summary", "Critical-priority cases", "Unavailable");
    const caseSummary = getSection("Case summary");
    expect(within(caseSummary).getByRole("alert")).toHaveTextContent(
      "Case metrics are unavailable. Check your connection and try again.",
    );
    expect(
      within(getSection("Case status breakdown")).getByRole("alert"),
    ).toHaveTextContent("Case status breakdown is unavailable right now.");
    expect(
      within(getSection("Case priority breakdown")).getByRole("alert"),
    ).toHaveTextContent("Case priority breakdown is unavailable right now.");
    expect(
      within(getSection("Recent cases")).getByRole("alert"),
    ).toHaveTextContent("Recent cases are unavailable right now.");
    expect(
      screen.queryByRole("region", { name: "Recent cases table" }),
    ).toBeNull();

    expectMetric("Report summary", "Total reports", "4");
    expectMetric("Report summary", "Pending reports", "2");
    expectMetric("User summary", "Total users", "5");
    expectMetric("Moderator summary", "Total moderators", "2");
    expect(getTableRowIds("Recent reports table")).toEqual([
      "103",
      "104",
      "102",
      "101",
    ]);
    expect(api.countCalls("GET", "/api/v1/reports")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/moderators")).toBe(2);
    expectNoSensitiveErrorText();

    await user.click(
      within(caseSummary).getByRole("button", { name: "Retry case summary" }),
    );

    await waitFor(() => {
      expectMetric("Case summary", "Open cases", "1");
    });
    expectMetric("Case summary", "Active investigations", "1");
    expectMetric("Case summary", "Critical-priority cases", "1");
    expect(getTableRowIds("Recent cases table")).toEqual(["457", "456"]);
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(2);
    expect(api.countCalls("GET", "/api/v1/reports")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/moderators")).toBe(2);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("loads selected user moderation history even when the user list fails, then retries only the user list", async () => {
    const user = userEvent.setup();
    establishAuthenticatedSession();
    const injector = createFailureInjector();
    injector.failOnce("GET", "/api/v1/users", internalServerError());
    const api = createSyntheticApi({ intercept: injector.intercept });
    renderApp("/moderation?user_id=1001");

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Moderation history for user 1001",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Synthetic warning for user 1001."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Moderation history table" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        "Users could not be loaded for selection. Please try again.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("option", { name: "User 1001 (user list unavailable)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Retry user list" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("User")).toHaveValue("1001");
    expect(api.countCalls("GET", "/api/v1/users")).toBe(1);
    expect(
      api.countCalls("GET", "/api/v1/users/1001/moderation-actions"),
    ).toBe(1);
    expectNoSensitiveErrorText();

    await user.click(screen.getByRole("button", { name: "Retry user list" }));

    expect(
      await screen.findByRole("option", {
        name: "User 1001 — synthetic_kai (active)",
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("option", {
        name: "User 1001 (user list unavailable)",
      }),
    ).toBeNull();
    expect(screen.getByText("Synthetic warning for user 1001.")).toBeInTheDocument();
    expect(api.countCalls("GET", "/api/v1/users")).toBe(2);
    expect(
      api.countCalls("GET", "/api/v1/users/1001/moderation-actions"),
    ).toBe(1);
    expectNoSensitiveErrorText();
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("keeps the moderation user selector usable when history fails and retries only that history request", async () => {
    const user = userEvent.setup();
    establishAuthenticatedSession();
    const injector = createFailureInjector();
    injector.failOnce(
      "GET",
      "/api/v1/users/1001/moderation-actions",
      internalServerError(),
    );
    const api = createSyntheticApi({ intercept: injector.intercept });
    const { router } = renderApp("/moderation?user_id=1001");

    expect(
      await screen.findByRole("option", {
        name: "User 1001 — synthetic_kai (active)",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Moderation history for user 1001",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        "Moderation history is unavailable right now. Please try again.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Retry moderation history" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Moderation history table" }),
    ).toBeNull();
    const userSelect = screen.getByLabelText("User");
    expect(userSelect).toBeEnabled();
    expect(
      within(userSelect).getByRole("option", {
        name: "User 1002 — synthetic_mira (suspended)",
      }),
    ).toBeInTheDocument();
    expect(api.countCalls("GET", "/api/v1/users")).toBe(1);
    expect(
      api.countCalls("GET", "/api/v1/users/1001/moderation-actions"),
    ).toBe(1);
    expectNoSensitiveErrorText();

    await user.click(
      screen.getByRole("button", { name: "Retry moderation history" }),
    );

    expect(
      await screen.findByText("Synthetic warning for user 1001."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Moderation history table" }),
    ).toBeInTheDocument();
    expect(api.countCalls("GET", "/api/v1/users")).toBe(1);
    expect(
      api.countCalls("GET", "/api/v1/users/1001/moderation-actions"),
    ).toBe(2);

    await user.selectOptions(screen.getByLabelText("User"), "1002");

    await waitFor(() => {
      expect(router.state.location.search).toBe("?user_id=1002");
    });
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Moderation history for user 1002",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Synthetic ban for user 1002."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Synthetic warning for user 1001.")).toBeNull();
    expect(api.countCalls("GET", "/api/v1/users")).toBe(1);
    expect(
      api.countCalls("GET", "/api/v1/users/1002/moderation-actions"),
    ).toBe(1);
    expectNoSensitiveErrorText();
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("shows a safe report error without profile requests and loads profiles only after retry succeeds", async () => {
    const user = userEvent.setup();
    establishAuthenticatedSession();
    const injector = createFailureInjector();
    injector.failOnce("GET", "/api/v1/reports/101", internalServerError());
    const api = createSyntheticApi({ intercept: injector.intercept });
    renderApp("/reports/101");

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Unable to load report",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("The report could not be loaded. Please try again.")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Retry" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Reporter" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Reported user" })).toBeNull();
    expect(api.countCalls("GET", "/api/v1/reports/101")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users/11")).toBe(0);
    expect(api.countCalls("GET", "/api/v1/users/22")).toBe(0);
    expectNoSensitiveErrorText();

    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Report information",
      }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        within(getSection("Reporter")).getByText("reporter_eleven"),
      ).toBeInTheDocument();
      expect(
        within(getSection("Reported user")).getByText("reported_twenty_two"),
      ).toBeInTheDocument();
    });
    expect(api.countCalls("GET", "/api/v1/reports/101")).toBe(2);
    expect(api.countCalls("GET", "/api/v1/users/11")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users/22")).toBe(1);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("shows a safe case error without misleading activity and loads activity only after retry succeeds", async () => {
    const user = userEvent.setup();
    establishAuthenticatedSession();
    const injector = createFailureInjector();
    injector.failOnce("GET", "/api/v1/cases/456", internalServerError());
    const api = createSyntheticApi({ intercept: injector.intercept });
    renderApp("/cases/456");

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Unable to load case",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("The case could not be loaded. Please try again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Case activity" }),
    ).toBeNull();
    expect(
      screen.queryByRole("heading", { name: "Associated reports" }),
    ).toBeNull();
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(0);
    expectNoSensitiveErrorText();

    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Case information",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("article", {
        name: "Case event 905: Priority changed",
      }),
    ).toBeInTheDocument();
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(2);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("keeps report information and evidence usable when investigation notes fail and retries only notes", async () => {
    const user = userEvent.setup();
    establishAuthenticatedSession();
    const injector = createFailureInjector();
    injector.failOnce("GET", "/api/v1/reports/101/notes", internalServerError());
    const api = createSyntheticApi({ intercept: injector.intercept });
    renderApp("/investigations?report_id=101");

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Report information",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("https://example.com/evidence/1"),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        "Investigation notes could not be loaded. Please try again.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Retry notes" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Initial review confirms the reported thread."),
    ).toBeNull();
    expect(api.countCalls("GET", "/api/v1/reports/101")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/101/notes")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/101/evidence")).toBe(1);
    expectNoSensitiveErrorText();

    await user.click(screen.getByRole("button", { name: "Retry notes" }));

    expect(
      await screen.findByText("Initial review confirms the reported thread."),
    ).toBeInTheDocument();
    expect(screen.getByText("https://example.com/evidence/1")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Report information" }),
    ).toBeInTheDocument();
    expect(api.countCalls("GET", "/api/v1/reports/101")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/101/notes")).toBe(2);
    expect(api.countCalls("GET", "/api/v1/reports/101/evidence")).toBe(1);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("keeps report information and notes usable when investigation evidence fails and retries only evidence", async () => {
    const user = userEvent.setup();
    establishAuthenticatedSession();
    const injector = createFailureInjector();
    injector.failOnce(
      "GET",
      "/api/v1/reports/101/evidence",
      internalServerError(),
    );
    const api = createSyntheticApi({ intercept: injector.intercept });
    renderApp("/investigations?report_id=101");

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Report information",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Initial review confirms the reported thread."),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Evidence could not be loaded. Please try again."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Retry evidence" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("https://example.com/evidence/1"),
    ).toBeNull();
    expect(api.countCalls("GET", "/api/v1/reports/101")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/101/notes")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/101/evidence")).toBe(1);
    expectNoSensitiveErrorText();

    await user.click(screen.getByRole("button", { name: "Retry evidence" }));

    expect(
      await screen.findByText("https://example.com/evidence/1"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Initial review confirms the reported thread."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Report information" }),
    ).toBeInTheDocument();
    expect(api.countCalls("GET", "/api/v1/reports/101")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/101/notes")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/101/evidence")).toBe(2);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("shows a safe network error and retry without resetting successful investigation sections", async () => {
    const user = userEvent.setup();
    establishAuthenticatedSession();
    const injector = createFailureInjector();
    injector.failOnce("GET", "/api/v1/reports/101/notes", () => {
      throw new TypeError("Failed to fetch");
    });
    const api = createSyntheticApi({ intercept: injector.intercept });
    renderApp("/investigations?report_id=101");

    expect(
      await screen.findByText(
        "Unable to reach the server while loading investigation notes. Check your connection and try again.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Report information" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("https://example.com/evidence/1"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Retry notes" }),
    ).toBeInTheDocument();
    expect(api.countCalls("GET", "/api/v1/reports/101")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/101/notes")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/101/evidence")).toBe(1);
    expectNoSensitiveErrorText();

    await user.click(screen.getByRole("button", { name: "Retry notes" }));

    expect(
      await screen.findByText("Initial review confirms the reported thread."),
    ).toBeInTheDocument();
    expect(screen.getByText("https://example.com/evidence/1")).toBeInTheDocument();
    expect(api.countCalls("GET", "/api/v1/reports/101")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/101/notes")).toBe(2);
    expect(api.countCalls("GET", "/api/v1/reports/101/evidence")).toBe(1);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("routes a 401 response through session expiration instead of an ordinary query error", async () => {
    establishAuthenticatedSession();
    const injector = createFailureInjector();
    injector.failOnce("GET", "/api/v1/reports", () =>
      jsonResponse({ detail: "Synthetic token expired." }, 401),
    );
    const api = createSyntheticApi({ intercept: injector.intercept });
    const { router } = renderApp("/reports");

    expect(
      await screen.findByRole("heading", { level: 1, name: "Sign in" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Your session has expired. Sign in again.",
    );
    expect(router.state.location.pathname).toBe("/login");
    expect(router.state.location.state).toEqual({ from: "/reports" });
    expect(
      screen.queryByRole("heading", { name: "Unable to load reports" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    expect(
      screen.queryByRole("navigation", { name: "Primary navigation" }),
    ).toBeNull();
    const stored = window.sessionStorage.getItem("trust_safety_access_token");
    expect(stored).toBeNull();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(api.countCalls("GET", "/api/v1/moderators")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports")).toBe(1);
    expect(document.body.textContent ?? "").not.toContain("Synthetic token expired.");
    expectNoSensitiveErrorText();
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("preserves access-denied behavior when session verification returns 403", async () => {
    establishAuthenticatedSession();
    const injector = createFailureInjector();
    injector.failOnce("GET", "/api/v1/moderators", () =>
      jsonResponse({ detail: "Moderator account is inactive." }, 403),
    );
    const api = createSyntheticApi({ intercept: injector.intercept });
    const { router } = renderApp("/reports");

    await waitFor(() => {
      expect(
        screen.getAllByText(
          "Access denied. Your moderator account is inactive.",
        ).length,
      ).toBeGreaterThan(0);
    });
    expect(router.state.location.pathname).toBe("/login");
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    expect(
      screen.queryByRole("heading", { level: 1, name: "Report Queue" }),
    ).toBeNull();
    expect(
      window.sessionStorage.getItem("trust_safety_access_token"),
    ).toBeNull();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(api.countCalls("GET", "/api/v1/moderators")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports")).toBe(0);
    expectNoSensitiveErrorText();
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("shows correct not-found states for missing reports, cases, and moderation history users", async () => {
    const notFoundScenarios = [
      {
        path: "/reports/999",
        headingLevel: 2,
        headingName: "Report not found",
        bodyPattern: /No report exists with ID 999\./,
      },
      {
        path: "/cases/999",
        headingLevel: 2,
        headingName: "Case not found",
        bodyPattern: /No case exists with ID 999\./,
      },
      {
        path: "/moderation?user_id=9999",
        headingLevel: 3,
        headingName: "User not found",
        bodyPattern: /No user exists with ID 9999\./,
      },
    ] as const;

    for (const scenario of notFoundScenarios) {
      window.sessionStorage.clear();
      queryClient.clear();
      establishAuthenticatedSession();
      const api = createSyntheticApi();
      const application = renderApp(scenario.path);

      expect(
        await screen.findByRole("heading", {
          level: scenario.headingLevel,
          name: scenario.headingName,
        }),
      ).toBeInTheDocument();
      expect(screen.getByText(scenario.bodyPattern)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();

      if (scenario.path === "/reports/999") {
        expect(screen.queryByRole("region", { name: "Reporter" })).toBeNull();
        expect(screen.queryByRole("region", { name: "Reported user" })).toBeNull();
        expect(api.countCalls("GET", "/api/v1/users/11")).toBe(0);
        expect(api.countCalls("GET", "/api/v1/users/22")).toBe(0);
      }
      if (scenario.path === "/cases/999") {
        expect(
          screen.queryByRole("heading", { name: "Case activity" }),
        ).toBeNull();
        expect(api.countCalls("GET", "/api/v1/cases/999/events")).toBe(0);
      }
      if (scenario.path === "/moderation?user_id=9999") {
        expect(
          await screen.findByRole("option", {
            name: "User 9999 (not found in user list)",
          }),
        ).toBeInTheDocument();
        expect(
          screen.queryByRole("region", { name: "Moderation history table" }),
        ).toBeNull();
        expect(api.countCalls("GET", "/api/v1/users")).toBe(1);
        expect(
          api.countCalls("GET", "/api/v1/users/9999/moderation-actions"),
        ).toBe(1);
      }
      expect(api.unexpectedRequests).toEqual([]);
      unmountApplication(application);
    }
  });

  it("turns malformed API responses into safe contract errors without crashing the application", async () => {
    establishAuthenticatedSession();
    const api = createSyntheticApi({
      intercept: (request) => {
        if (
          request.method === "GET" &&
          request.path === "/api/v1/reports/101"
        ) {
          return jsonResponse({
            id: "not-a-number",
            status: "unexpected-status",
          });
        }
        return undefined;
      },
    });
    const reportApplication = renderApp("/reports/101");

    expect(
      await screen.findByRole("heading", { level: 1, name: "Report Details" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Unable to load report",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("The report could not be loaded. Please try again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(screen.queryByText("not-a-number")).toBeNull();
    expect(screen.queryByRole("region", { name: "Reporter" })).toBeNull();
    expect(api.countCalls("GET", "/api/v1/users/11")).toBe(0);
    expect(api.countCalls("GET", "/api/v1/users/22")).toBe(0);
    expectNoSensitiveErrorText();
    expect(api.unexpectedRequests).toEqual([]);
    unmountApplication(reportApplication);

    window.sessionStorage.clear();
    queryClient.clear();
    establishAuthenticatedSession();
    const malformedApi = createSyntheticApi({
      intercept: (request) => {
        if (
          request.method === "GET" &&
          request.path === "/api/v1/users/1001/moderation-actions"
        ) {
          return new Response("not-json", {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return undefined;
      },
    });
    renderApp("/moderation?user_id=1001");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Moderation History",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Moderation history for user 1001",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        "Moderation history is unavailable right now. Please try again.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Retry moderation history" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("option", {
        name: "User 1001 — synthetic_kai (active)",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText("not-json")).toBeNull();
    expect(
      screen.queryByRole("region", { name: "Moderation history table" }),
    ).toBeNull();
    expectNoSensitiveErrorText();
    expect(malformedApi.unexpectedRequests).toEqual([]);
  });
});
