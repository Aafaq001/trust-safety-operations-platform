import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { queryClient } from "../lib/query/queryClient";
import { queryKeys } from "../lib/query/queryKeys";
import {
  createSyntheticApi,
  renderApplication,
} from "./applicationHarness";
import { TEST_SESSION_TOKEN, establishAuthenticatedSession } from "./testAuth";

const mountedApplications: Array<{ unmount: () => void }> = [];

function renderApp(initialEntry: string) {
  const application = renderApplication([initialEntry]);
  mountedApplications.push(application);
  return application;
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

function expectDetailIn(
  container: HTMLElement,
  label: string,
  value: string,
) {
  const term = within(container).getByText(label);
  expect(term.tagName).toBe("DT");
  expect(term.nextElementSibling).toHaveTextContent(value);
}

function getTableRowIds(regionName: string): Array<string | null> {
  const region = screen.getByRole("region", { name: regionName });
  const rows = within(region).getAllByRole("row").slice(1);
  return rows.map((row) => within(row).getAllByRole("cell")[0].textContent);
}

async function waitForDashboardReady() {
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

describe("Application integration", () => {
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

  it("loads the dashboard from shared query keys and completes the report queue-to-details workflow", async () => {
    const user = userEvent.setup();
    const api = createSyntheticApi();
    const { router } = renderApp("/");

    await waitForDashboardReady();

    expectMetric("Report summary", "Total reports", "4");
    expectMetric("Report summary", "Pending reports", "2");
    expectMetric("Report summary", "Under review reports", "1");
    expectMetric("Report summary", "Resolved reports", "1");
    expectMetric("Report summary", "Dismissed reports", "0");
    expectMetric("Case summary", "Open cases", "1");
    expectMetric("Case summary", "Active investigations", "1");
    expectMetric("Case summary", "Critical-priority cases", "1");
    expectMetric("User summary", "Total users", "5");
    expectMetric("Moderator summary", "Total moderators", "2");

    expect(getTableRowIds("Recent reports table")).toEqual([
      "103",
      "104",
      "102",
      "101",
    ]);
    expect(getTableRowIds("Recent cases table")).toEqual(["457", "456"]);
    expect(
      screen.getByRole("link", { name: "View report 103" }),
    ).toHaveAttribute("href", "/reports/103");
    expect(
      screen.getByRole("link", { name: "View case 456" }),
    ).toHaveAttribute("href", "/cases/456");

    const shortcuts = screen.getByRole("navigation", {
      name: "Operations shortcuts",
    });
    expect(
      within(shortcuts).getByRole("link", { name: "View pending reports" }),
    ).toHaveAttribute("href", "/reports?status=pending");
    expect(
      within(shortcuts).getByRole("link", { name: "Open Case Management" }),
    ).toHaveAttribute("href", "/cases");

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
    expect(api.countCalls("GET", "/api/v1/reports")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/moderators")).toBe(2);
    expect(
      api.calls.every(
        (call) =>
          call.headers.get("Authorization") ===
          `Bearer ${TEST_SESSION_TOKEN}`,
      ),
    ).toBe(true);

    await user.click(
      within(shortcuts).getByRole("link", { name: "View pending reports" }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/reports");
      expect(router.state.location.search).toBe("?status=pending");
    });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Report Queue",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("region", { name: "Reports table" }),
    ).toBeInTheDocument();
    expect(getTableRowIds("Reports table")).toEqual(["101", "102"]);
    expect(screen.queryByRole("link", { name: "View report 103" })).toBeNull();
    const filterNav = screen.getByRole("navigation", {
      name: "Filter reports by status",
    });
    expect(
      within(filterNav).getByRole("link", { name: "Pending" }),
    ).toHaveAttribute("aria-current", "true");
    expect(api.countCalls("GET", "/api/v1/reports", "?status=pending")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports")).toBe(1);
    expect(queryClient.getQueryData(queryKeys.reports.list("pending"))).toEqual(
      api.data.reports.filter((report) => report.status === "pending"),
    );

    await user.click(screen.getByRole("link", { name: "View report 101" }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/reports/101");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Report Details" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Report information",
      }),
    ).toBeInTheDocument();

    const reportSummary = getSection("Report information");
    expectDetailIn(reportSummary, "Report ID", "101");
    expectDetailIn(reportSummary, "Category", "harassment");
    expectDetailIn(reportSummary, "Severity", "High");
    expectDetailIn(reportSummary, "Status", "Pending");
    expect(
      within(reportSummary).getByText(
        "Synthetic report 101: repeated abusive messages.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Synthetic report 102: repeated promotional posts."),
    ).toBeNull();

    await waitFor(() => {
      expect(
        within(getSection("Reporter")).getByText("reporter_eleven"),
      ).toBeInTheDocument();
      expect(
        within(getSection("Reported user")).getByText("reported_twenty_two"),
      ).toBeInTheDocument();
    });
    const reporter = getSection("Reporter");
    expectDetailIn(reporter, "User ID", "11");
    expectDetailIn(reporter, "Country", "United Kingdom");
    expectDetailIn(reporter, "Account status", "active");
    expectDetailIn(reporter, "Warning count", "1");
    expectDetailIn(reporter, "Ban count", "0");
    expectDetailIn(reporter, "Banned status", "Not banned");

    const reported = getSection("Reported user");
    expectDetailIn(reported, "User ID", "22");
    expectDetailIn(reported, "Country", "Canada");
    expectDetailIn(reported, "Account status", "restricted");
    expectDetailIn(reported, "Warning count", "2");
    expectDetailIn(reported, "Ban count", "1");
    expectDetailIn(reported, "Banned status", "Banned");

    expect(api.countCalls("GET", "/api/v1/reports/101")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/102")).toBe(0);
    expect(api.countCalls("GET", "/api/v1/users/11")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users/22")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/101/notes")).toBe(0);
    expect(api.countCalls("GET", "/api/v1/reports/101/evidence")).toBe(0);
    expect(
      queryClient.getQueryData(queryKeys.reports.detail(101)),
    ).toEqual(api.data.reports[0]);
    expect(queryClient.getQueryData(queryKeys.users.detail(11))).toEqual(
      api.data.users[0],
    );
    expect(queryClient.getQueryData(queryKeys.users.detail(22))).toEqual(
      api.data.users[1],
    );

    await user.click(
      screen.getByRole("link", { name: "Back to Report Queue" }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/reports");
      expect(router.state.location.search).toBe("");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Report Queue" }),
    ).toBeInTheDocument();
    expect(getTableRowIds("Reports table")).toEqual([
      "101",
      "102",
      "103",
      "104",
    ]);
    expect(
      within(
        screen.getByRole("navigation", { name: "Filter reports by status" }),
      ).getByRole("link", { name: "All" }),
    ).toHaveAttribute("aria-current", "true");
    expect(api.countCalls("GET", "/api/v1/reports")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/101")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users/11")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users/22")).toBe(1);
    expect(
      screen.queryByText("Synthetic report 101: repeated abusive messages."),
    ).toBeNull();
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("navigates from the dashboard through report details into investigation notes and evidence for the selected report", async () => {
    const user = userEvent.setup();
    const api = createSyntheticApi();
    const { router } = renderApp("/");

    await waitForDashboardReady();

    await user.click(
      within(
        screen.getByRole("navigation", { name: "Primary navigation" }),
      ).getByRole("link", { name: "Report Queue" }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/reports");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Report Queue" }),
    ).toBeInTheDocument();
    expect(getTableRowIds("Reports table")).toEqual([
      "101",
      "102",
      "103",
      "104",
    ]);
    expect(api.countCalls("GET", "/api/v1/reports")).toBe(1);

    await user.click(screen.getByRole("link", { name: "View report 102" }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/reports/102");
    });
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Report information",
      }),
    ).toBeInTheDocument();
    expectDetailIn(getSection("Report information"), "Report ID", "102");
    expect(
      within(getSection("Report information")).getByText(
        "Synthetic report 102: repeated promotional posts.",
      ),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        within(getSection("Reporter")).getByText("reporter_eleven"),
      ).toBeInTheDocument();
      expect(
        within(getSection("Reported user")).getByText("reported_twenty_two"),
      ).toBeInTheDocument();
    });
    expect(api.countCalls("GET", "/api/v1/reports/102")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users/11")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users/22")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/102/notes")).toBe(0);
    expect(api.countCalls("GET", "/api/v1/reports/102/evidence")).toBe(0);

    await user.click(
      within(
        screen.getByRole("navigation", { name: "Primary navigation" }),
      ).getByRole("link", { name: "Investigation Workspace" }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/investigations");
      expect(router.state.location.search).toBe("");
    });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Investigation Workspace",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "No report selected",
      }),
    ).toBeInTheDocument();
    expect(api.countCalls("GET", "/api/v1/reports")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/102/notes")).toBe(0);
    expect(api.countCalls("GET", "/api/v1/reports/102/evidence")).toBe(0);

    const reportSelect = screen.getByLabelText("Report");
    expect(
      within(reportSelect).getByRole("option", {
        name: "Report 102 — spam (Pending)",
      }),
    ).toBeInTheDocument();

    await user.selectOptions(reportSelect, "102");

    await waitFor(() => {
      expect(router.state.location.search).toBe("?report_id=102");
    });
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Report information",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Synthetic note for report 102 only."),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("https://example.com/evidence/2"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Synthetic evidence for report 102 only."),
    ).toBeInTheDocument();
    expectDetailIn(getSection("Report information"), "Report ID", "102");
    expect(
      screen.queryByText("Initial review confirms the reported thread."),
    ).toBeNull();
    expect(
      screen.queryByText("https://example.com/evidence/1"),
    ).toBeNull();
    expect(
      screen.getByRole("link", { name: "View report 102 details" }),
    ).toHaveAttribute("href", "/reports/102");

    expect(api.countCalls("GET", "/api/v1/reports")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/102")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/102/notes")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/102/evidence")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/101/notes")).toBe(0);
    expect(api.countCalls("GET", "/api/v1/reports/101/evidence")).toBe(0);
    expect(api.countCalls("GET", "/api/v1/users/11")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users/22")).toBe(1);
    expect(
      queryClient.getQueryData(queryKeys.investigation.notes(102)),
    ).toEqual(api.data.investigationNotes[102]);
    expect(
      queryClient.getQueryData(queryKeys.investigation.evidence(102)),
    ).toEqual(api.data.reportEvidence[102]);

    await user.click(
      screen.getByRole("link", { name: "View report 102 details" }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/reports/102");
      expect(router.state.location.search).toBe("");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Report Details" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Report information",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Synthetic report 102: repeated promotional posts."),
    ).toBeInTheDocument();
    expect(
      within(getSection("Reporter")).getByText("reporter_eleven"),
    ).toBeInTheDocument();
    expect(api.countCalls("GET", "/api/v1/reports/102")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users/11")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users/22")).toBe(1);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("navigates from the dashboard through case details and associated reports without cross-case leakage", async () => {
    const user = userEvent.setup();
    const api = createSyntheticApi();
    const { router } = renderApp("/");

    await waitForDashboardReady();
    expect(
      screen.getByRole("link", { name: "View case 457" }),
    ).toHaveAttribute("href", "/cases/457");
    expect(
      screen.getByRole("link", { name: "View case 456" }),
    ).toHaveAttribute("href", "/cases/456");

    await user.click(
      within(
        screen.getByRole("navigation", { name: "Operations shortcuts" }),
      ).getByRole("link", { name: "Open Case Management" }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/cases");
    });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Case Management",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("region", { name: "Cases table" }),
    ).toBeInTheDocument();
    expect(getTableRowIds("Cases table")).toEqual(["456", "457"]);
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(1);

    await user.click(screen.getByRole("link", { name: "View case 456" }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/cases/456");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Case Details" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Case information",
      }),
    ).toBeInTheDocument();

    const caseSummary = getSection("Case information");
    expectDetailIn(caseSummary, "Case ID", "456");
    expectDetailIn(caseSummary, "Title", "Coordinated harassment review");
    expectDetailIn(caseSummary, "Status", "Investigating");
    expectDetailIn(caseSummary, "Priority", "High");
    expectDetailIn(caseSummary, "Assigned moderator ID", "Unassigned");
    expectDetailIn(caseSummary, "Created by moderator ID", "2001");
    expect(
      within(caseSummary).getByText("Synthetic case 456 description."),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Synthetic case 457 description."),
    ).toBeNull();

    expect(
      await screen.findByRole("article", {
        name: "Case event 905: Priority changed",
      }),
    ).toBeInTheDocument();
    const activity = getSection("Case activity");
    expect(
      within(activity)
        .getAllByRole("article")
        .map((article) => article.getAttribute("aria-label")),
    ).toEqual([
      "Case event 901: Case created",
      "Case event 902: Report added",
      "Case event 903: Status changed",
      "Case event 904: Report added",
      "Case event 905: Priority changed",
    ]);
    const statusChange = within(activity).getByRole("article", {
      name: "Case event 903: Status changed",
    });
    expectDetailIn(statusChange, "Previous status", "Open");
    expectDetailIn(statusChange, "New status", "Investigating");
    const priorityChange = within(activity).getByRole("article", {
      name: "Case event 905: Priority changed",
    });
    expectDetailIn(priorityChange, "Previous priority", "Normal");
    expectDetailIn(priorityChange, "New priority", "High");

    const associatedReports = getSection("Associated reports");
    expect(
      within(associatedReports).getByRole("link", { name: "View report 101" }),
    ).toHaveAttribute("href", "/reports/101");
    expect(
      within(associatedReports).getByRole("link", { name: "View report 102" }),
    ).toHaveAttribute("href", "/reports/102");
    expect(within(associatedReports).getAllByRole("link")).toHaveLength(2);

    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/457")).toBe(0);
    expect(api.countCalls("GET", "/api/v1/cases/457/events")).toBe(0);
    expect(api.countCalls("GET", "/api/v1/reports/101")).toBe(0);
    expect(api.countCalls("GET", "/api/v1/reports/102")).toBe(0);
    expect(queryClient.getQueryData(queryKeys.cases.detail(456))).toEqual(
      api.data.cases[0],
    );
    expect(queryClient.getQueryData(queryKeys.cases.events(456))).toEqual(
      api.data.caseEvents[456],
    );

    await user.click(
      within(associatedReports).getByRole("link", { name: "View report 101" }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/reports/101");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Report Details" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Report information",
      }),
    ).toBeInTheDocument();
    expectDetailIn(getSection("Report information"), "Report ID", "101");
    expect(
      within(getSection("Report information")).getByText(
        "Synthetic report 101: repeated abusive messages.",
      ),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        within(getSection("Reporter")).getByText("reporter_eleven"),
      ).toBeInTheDocument();
      expect(
        within(getSection("Reported user")).getByText("reported_twenty_two"),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByText("Synthetic report 102: repeated promotional posts."),
    ).toBeNull();
    expect(api.countCalls("GET", "/api/v1/reports/101")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/102")).toBe(0);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users/11")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users/22")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/101/notes")).toBe(0);
    expect(api.countCalls("GET", "/api/v1/reports/101/evidence")).toBe(0);

    await user.click(
      within(
        screen.getByRole("navigation", { name: "Primary navigation" }),
      ).getByRole("link", { name: "Case Management" }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/cases");
    });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Case Management",
      }),
    ).toBeInTheDocument();
    expect(getTableRowIds("Cases table")).toEqual(["456", "457"]);
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("loads direct moderation history, switches users without leakage, opens a linked report, and returns to the dashboard", async () => {
    const user = userEvent.setup();
    const api = createSyntheticApi();
    const { router } = renderApp("/moderation?user_id=1001");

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
      await screen.findByRole("region", { name: "Moderation history table" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("option", {
        name: "User 1001 — synthetic_kai (active)",
      }),
    ).toBeInTheDocument();

    const historyTable = screen.getByRole("region", {
      name: "Moderation history table",
    });
    const firstUserRows = within(historyTable).getAllByRole("row").slice(1);
    expect(
      firstUserRows.map(
        (row) => within(row).getAllByRole("cell")[0].textContent,
      ),
    ).toEqual(["302", "301"]);
    expect(within(firstUserRows[0]).getByText("Content removed")).toBeInTheDocument();
    expect(within(firstUserRows[0]).getByText("Not linked")).toBeInTheDocument();
    expect(
      within(firstUserRows[0]).getByText(
        "Synthetic content removal for user 1001.",
      ),
    ).toBeInTheDocument();
    expect(within(firstUserRows[1]).getByText("Warning")).toBeInTheDocument();
    expect(
      within(firstUserRows[1]).getByText("Synthetic warning for user 1001."),
    ).toBeInTheDocument();
    expect(
      within(firstUserRows[1]).getByRole("link", { name: "View report 101" }),
    ).toHaveAttribute("href", "/reports/101");
    expect(
      screen.queryByText("Synthetic ban for user 1002."),
    ).toBeNull();
    expect(screen.getByLabelText("User")).toHaveValue("1001");
    expect(api.countCalls("GET", "/api/v1/users")).toBe(1);
    expect(
      api.countCalls("GET", "/api/v1/users/1001/moderation-actions"),
    ).toBe(1);
    expect(
      api.countCalls("GET", "/api/v1/users/1002/moderation-actions"),
    ).toBe(0);
    expect(queryClient.getQueryData(queryKeys.users.list())).toEqual(
      api.data.users,
    );
    expect(
      queryClient.getQueryData(queryKeys.moderationHistory.user(1001)),
    ).toEqual(api.data.moderationActions[1001]);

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
      await screen.findByRole("link", { name: "View report 104" }),
    ).toBeInTheDocument();

    const secondUserTable = screen.getByRole("region", {
      name: "Moderation history table",
    });
    const secondUserRows = within(secondUserTable)
      .getAllByRole("row")
      .slice(1);
    expect(
      secondUserRows.map(
        (row) => within(row).getAllByRole("cell")[0].textContent,
      ),
    ).toEqual(["303"]);
    expect(within(secondUserRows[0]).getByText("Ban")).toBeInTheDocument();
    expect(
      within(secondUserRows[0]).getByText("Synthetic ban for user 1002."),
    ).toBeInTheDocument();
    expect(
      within(secondUserRows[0]).getByRole("link", { name: "View report 104" }),
    ).toHaveAttribute("href", "/reports/104");
    expect(screen.queryByText("Synthetic warning for user 1001.")).toBeNull();
    expect(
      screen.queryByText("Synthetic content removal for user 1001."),
    ).toBeNull();
    expect(screen.queryByText("Content removed")).toBeNull();
    expect(screen.getByLabelText("User")).toHaveValue("1002");
    expect(api.countCalls("GET", "/api/v1/users")).toBe(1);
    expect(
      api.countCalls("GET", "/api/v1/users/1001/moderation-actions"),
    ).toBe(1);
    expect(
      api.countCalls("GET", "/api/v1/users/1002/moderation-actions"),
    ).toBe(1);
    expect(
      queryClient.getQueryData(queryKeys.moderationHistory.user(1002)),
    ).toEqual(api.data.moderationActions[1002]);

    await user.click(screen.getByRole("link", { name: "View report 104" }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/reports/104");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Report Details" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Report information",
      }),
    ).toBeInTheDocument();
    expectDetailIn(getSection("Report information"), "Report ID", "104");
    expect(
      within(getSection("Report information")).getByText(
        "Synthetic report 104: fraudulent account activity.",
      ),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        within(getSection("Reporter")).getByText("synthetic_kai"),
      ).toBeInTheDocument();
      expect(
        within(getSection("Reported user")).getByText("synthetic_mira"),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByText("Synthetic ban for user 1002."),
    ).toBeNull();
    expect(api.countCalls("GET", "/api/v1/reports/104")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users/1001")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users/1002")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users")).toBe(1);

    await user.click(
      within(
        screen.getByRole("navigation", { name: "Primary navigation" }),
      ).getByRole("link", { name: "Dashboard" }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/");
    });
    await waitForDashboardReady();
    expectMetric("Report summary", "Total reports", "4");
    expectMetric("Case summary", "Open cases", "1");
    expectMetric("User summary", "Total users", "5");
    expect(api.countCalls("GET", "/api/v1/reports")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users")).toBe(1);
    expect(
      api.countCalls("GET", "/api/v1/users/1002/moderation-actions"),
    ).toBe(1);
    expect(api.unexpectedRequests).toEqual([]);
  });
});
