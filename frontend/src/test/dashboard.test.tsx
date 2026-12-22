import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { casesApi } from "../features/cases/api/casesApi";
import { moderatorsApi } from "../features/moderators/api/moderatorsApi";
import { reportsApi } from "../features/reports/api/reportsApi";
import { usersApi } from "../features/users/api/usersApi";
import { ApiError } from "../lib/api/apiError";
import { createQueryClient } from "../lib/query/queryClient";
import { queryKeys } from "../lib/query/queryKeys";
import { DashboardPage } from "../pages/DashboardPage";
import { TEST_MODERATOR, deferred } from "./testAuth";
import { makeCase, makeReport, makeUser } from "./testFixtures";

vi.mock("../features/reports/api/reportsApi", () => ({
  reportsApi: {
    listReports: vi.fn(),
  },
}));

vi.mock("../features/cases/api/casesApi", () => ({
  casesApi: {
    listCases: vi.fn(),
  },
}));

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

const listReportsMock = vi.mocked(reportsApi.listReports);
const listCasesMock = vi.mocked(casesApi.listCases);
const listUsersMock = vi.mocked(usersApi.listUsers);
const listModeratorsMock = vi.mocked(moderatorsApi.listModerators);

function renderDashboard() {
  const queryClient = createQueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return queryClient;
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

function getTableRowIds(regionName: string): string[] {
  const region = screen.getByRole("region", { name: regionName });
  const rows = within(region).getAllByRole("row").slice(1);
  return rows.map((row) => within(row).getAllByRole("cell")[0].textContent);
}

const sampleReports = [
  makeReport({
    id: 101,
    category: "harassment",
    status: "pending",
    created_at: "2026-08-10T09:30:00Z",
  }),
  makeReport({
    id: 102,
    category: "spam",
    status: "pending",
    created_at: "2026-08-12T09:00:00Z",
  }),
  makeReport({
    id: 103,
    category: "abuse",
    status: "under_review",
    created_at: "2026-08-12T09:00:00Z",
  }),
  makeReport({
    id: 104,
    category: "fraud",
    status: "resolved",
    created_at: "2026-08-14T09:00:00Z",
  }),
  makeReport({
    id: 105,
    category: "other",
    status: "dismissed",
    created_at: "not-a-timestamp",
  }),
];

const sampleCases = [
  makeCase({
    id: 201,
    title: "Open high case",
    status: "open",
    priority: "high",
    created_at: "2026-08-11T09:00:00Z",
  }),
  makeCase({
    id: 202,
    title: "Active critical case",
    status: "investigating",
    priority: "critical",
    created_at: "2026-08-12T09:00:00Z",
  }),
  makeCase({
    id: 203,
    title: "Pending review case",
    status: "pending_review",
    priority: "normal",
    created_at: "bad-timestamp",
  }),
  makeCase({
    id: 204,
    title: "Resolved low case",
    status: "resolved",
    priority: "low",
    created_at: "2026-08-14T09:00:00Z",
  }),
  makeCase({
    id: 205,
    title: "Closed critical case",
    status: "closed",
    priority: "critical",
    created_at: "2026-08-12T09:00:00Z",
  }),
];

const sampleUsers = [makeUser({ id: 11 }), makeUser({ id: 22 })];

const sampleModerators = [
  TEST_MODERATOR,
  {
    ...TEST_MODERATOR,
    id: 2002,
    username: "mod_omar",
    email: "omar@example.com",
  },
];

function mockAllDashboardSources(options: {
  reports?: typeof sampleReports;
  cases?: typeof sampleCases;
}) {
  listReportsMock.mockResolvedValueOnce(options.reports ?? sampleReports);
  listCasesMock.mockResolvedValueOnce(options.cases ?? sampleCases);
  listUsersMock.mockResolvedValueOnce(sampleUsers);
  listModeratorsMock.mockResolvedValueOnce(sampleModerators);
}

beforeEach(() => {
  listReportsMock.mockReset();
  listCasesMock.mockReset();
  listUsersMock.mockReset();
  listModeratorsMock.mockReset();
});

describe("DashboardPage", () => {
  it("shows independent loading states without false zero counts", async () => {
    listReportsMock.mockReturnValueOnce(
      deferred<ReturnType<typeof makeReport>[]>().promise,
    );
    listCasesMock.mockReturnValueOnce(
      deferred<ReturnType<typeof makeCase>[]>().promise,
    );
    listUsersMock.mockReturnValueOnce(
      deferred<ReturnType<typeof makeUser>[]>().promise,
    );
    listModeratorsMock.mockReturnValueOnce(deferred<typeof sampleModerators>().promise);

    renderDashboard();

    expectMetric("Report summary", "Total reports", "Loading...");
    expectMetric("Report summary", "Pending reports", "Loading...");
    expectMetric("Case summary", "Open cases", "Loading...");
    expectMetric("User summary", "Total users", "Loading...");
    expectMetric("Moderator summary", "Total moderators", "Loading...");
    expectBreakdown("Report status breakdown", "Pending", "Loading...");
    expectBreakdown("Case status breakdown", "Open", "Loading...");
    expectBreakdown("Case priority breakdown", "Critical", "Loading...");

    expect(
      within(getSection("Recent reports")).getByRole("status"),
    ).toHaveTextContent("Loading recent reports...");
    expect(
      within(getSection("Recent cases")).getByRole("status"),
    ).toHaveTextContent("Loading recent cases...");
    expect(
      screen.queryByRole("region", { name: "Recent reports table" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Recent cases table" }),
    ).not.toBeInTheDocument();
  });

  it("renders summary metrics, breakdowns, recent ordering, links, and safe timestamps", async () => {
    mockAllDashboardSources({});
    const queryClient = renderDashboard();

    await screen.findByText("104", { selector: "a" });

    expectMetric("Report summary", "Total reports", "5");
    expectMetric("Report summary", "Pending reports", "2");
    expectMetric("Report summary", "Under review reports", "1");
    expectMetric("Report summary", "Resolved reports", "1");
    expectMetric("Report summary", "Dismissed reports", "1");

    expectMetric("Case summary", "Open cases", "1");
    expectMetric("Case summary", "Active investigations", "1");
    expectMetric("Case summary", "Critical-priority cases", "2");

    expectMetric("User summary", "Total users", "2");
    expectMetric("Moderator summary", "Total moderators", "2");

    expectBreakdown("Report status breakdown", "Pending", "2");
    expectBreakdown("Report status breakdown", "Under review", "1");
    expectBreakdown("Report status breakdown", "Resolved", "1");
    expectBreakdown("Report status breakdown", "Dismissed", "1");

    expectBreakdown("Case status breakdown", "Open", "1");
    expectBreakdown("Case status breakdown", "Investigating", "1");
    expectBreakdown("Case status breakdown", "Pending review", "1");
    expectBreakdown("Case status breakdown", "Resolved", "1");
    expectBreakdown("Case status breakdown", "Closed", "1");

    expectBreakdown("Case priority breakdown", "Low", "1");
    expectBreakdown("Case priority breakdown", "Normal", "1");
    expectBreakdown("Case priority breakdown", "High", "1");
    expectBreakdown("Case priority breakdown", "Critical", "2");

    expect(getTableRowIds("Recent reports table")).toEqual([
      "104",
      "103",
      "102",
      "101",
      "105",
    ]);
    expect(getTableRowIds("Recent cases table")).toEqual([
      "204",
      "205",
      "202",
      "201",
      "203",
    ]);

    const recentReportsRegion = getSection("Recent reports table");
    const reportRows = within(recentReportsRegion)
      .getAllByRole("row")
      .slice(1);
    expect(
      within(reportRows[reportRows.length - 1]).getByText(
        "Timestamp unavailable",
      ),
    ).toBeInTheDocument();
    expect(
      within(reportRows[0]).getByRole("link", { name: "View report 104" }),
    ).toHaveAttribute("href", "/reports/104");

    const recentCasesRegion = getSection("Recent cases table");
    const caseRows = within(recentCasesRegion)
      .getAllByRole("row")
      .slice(1);
    expect(
      within(caseRows[caseRows.length - 1]).getByText(
        "Timestamp unavailable",
      ),
    ).toBeInTheDocument();
    expect(
      within(caseRows[0]).getByRole("link", { name: "View case 204" }),
    ).toHaveAttribute("href", "/cases/204");

    const shortcuts = screen.getByRole("navigation", {
      name: "Operations shortcuts",
    });
    expect(within(shortcuts).getAllByRole("link")).toHaveLength(4);
    expect(
      within(shortcuts).getByRole("link", { name: "View pending reports" }),
    ).toHaveAttribute("href", "/reports?status=pending");
    expect(
      within(shortcuts).getByRole("link", {
        name: "View under-review reports",
      }),
    ).toHaveAttribute("href", "/reports?status=under_review");
    expect(
      within(shortcuts).getByRole("link", { name: "Open Case Management" }),
    ).toHaveAttribute("href", "/cases");
    expect(
      within(shortcuts).getByRole("link", {
        name: "Open Investigation Workspace",
      }),
    ).toHaveAttribute("href", "/investigations");

    const cachedReports = queryClient.getQueryData<typeof sampleReports>(
      queryKeys.reports.list(),
    );
    const cachedCases = queryClient.getQueryData<typeof sampleCases>(
      queryKeys.cases.list(),
    );
    expect(cachedReports).toBe(sampleReports);
    expect(cachedCases).toBe(sampleCases);
    expect(cachedReports?.map((report) => report.id)).toEqual([
      101, 102, 103, 104, 105,
    ]);
    expect(cachedCases?.map((caseItem) => caseItem.id)).toEqual([
      201, 202, 203, 204, 205,
    ]);
    expect(sampleReports.map((report) => report.id)).toEqual([
      101, 102, 103, 104, 105,
    ]);
    expect(sampleCases.map((caseItem) => caseItem.id)).toEqual([
      201, 202, 203, 204, 205,
    ]);
  });

  it("keeps other sources visible when reports fail, shows Unavailable instead of zeros, and recovers on retry", async () => {
    const user = userEvent.setup();
    const reportError = new ApiError({
      status: 500,
      message: "Reports failed.",
      path: "/api/v1/reports",
    });
    listReportsMock
      .mockRejectedValueOnce(reportError)
      .mockResolvedValueOnce(sampleReports);
    listCasesMock.mockResolvedValueOnce(sampleCases);
    listUsersMock.mockResolvedValueOnce(sampleUsers);
    listModeratorsMock.mockResolvedValueOnce(sampleModerators);

    renderDashboard();

    await screen.findByRole("region", { name: "Recent cases table" });

    expectMetric("Report summary", "Total reports", "Unavailable");
    expectMetric("Report summary", "Pending reports", "Unavailable");
    expectMetric("Report summary", "Under review reports", "Unavailable");
    expectMetric("Report summary", "Resolved reports", "Unavailable");
    expectMetric("Report summary", "Dismissed reports", "Unavailable");

    const reportSummary = getSection("Report summary");
    expect(within(reportSummary).getByRole("alert")).toHaveTextContent(
      "Report metrics are unavailable.",
    );
    expect(
      within(reportSummary).getByRole("button", {
        name: "Retry report summary",
      }),
    ).toBeInTheDocument();

    expectBreakdown("Report status breakdown", "Pending", "Unavailable");
    expectBreakdown("Report status breakdown", "Under review", "Unavailable");
    expectBreakdown("Report status breakdown", "Resolved", "Unavailable");
    expectBreakdown("Report status breakdown", "Dismissed", "Unavailable");
    expect(
      within(getSection("Report status breakdown")).getByRole("button", {
        name: "Retry report status breakdown",
      }),
    ).toBeInTheDocument();

    expect(
      within(getSection("Recent reports")).getByRole("alert"),
    ).toHaveTextContent("Recent reports are unavailable right now.");
    expect(
      within(getSection("Recent reports")).getByRole("button", {
        name: "Retry recent reports",
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Recent reports table" }),
    ).not.toBeInTheDocument();

    expectMetric("Case summary", "Open cases", "1");
    expectMetric("Case summary", "Active investigations", "1");
    expectMetric("Case summary", "Critical-priority cases", "2");
    expectMetric("User summary", "Total users", "2");
    expectMetric("Moderator summary", "Total moderators", "2");
    expect(getTableRowIds("Recent cases table")).toEqual([
      "204",
      "205",
      "202",
      "201",
      "203",
    ]);

    expect(listReportsMock).toHaveBeenCalledTimes(1);
    await user.click(
      within(reportSummary).getByRole("button", {
        name: "Retry report summary",
      }),
    );

    await waitFor(() => {
      expectMetric("Report summary", "Total reports", "5");
    });
    expectMetric("Report summary", "Pending reports", "2");
    expectBreakdown("Report status breakdown", "Pending", "2");
    expect(getTableRowIds("Recent reports table")).toEqual([
      "104",
      "103",
      "102",
      "101",
      "105",
    ]);
    expect(listReportsMock).toHaveBeenCalledTimes(2);
    expect(listCasesMock).toHaveBeenCalledTimes(1);
    expect(listUsersMock).toHaveBeenCalledTimes(1);
    expect(listModeratorsMock).toHaveBeenCalledTimes(1);
  });

  it("keeps report data when cases fail and recovers on retry", async () => {
    const user = userEvent.setup();
    const caseError = new ApiError({
      status: 500,
      message: "Cases failed.",
      path: "/api/v1/cases",
    });
    listReportsMock.mockResolvedValueOnce(sampleReports);
    listCasesMock
      .mockRejectedValueOnce(caseError)
      .mockResolvedValueOnce(sampleCases);
    listUsersMock.mockResolvedValueOnce(sampleUsers);
    listModeratorsMock.mockResolvedValueOnce(sampleModerators);

    renderDashboard();

    await screen.findByText("104", { selector: "a" });

    expectMetric("Case summary", "Open cases", "Unavailable");
    expectMetric("Case summary", "Active investigations", "Unavailable");
    expectMetric("Case summary", "Critical-priority cases", "Unavailable");
    expect(
      within(getSection("Case summary")).getByRole("button", {
        name: "Retry case summary",
      }),
    ).toBeInTheDocument();

    expectBreakdown("Case status breakdown", "Open", "Unavailable");
    expectBreakdown("Case status breakdown", "Investigating", "Unavailable");
    expectBreakdown("Case priority breakdown", "Critical", "Unavailable");
    expect(
      within(getSection("Recent cases")).getByRole("alert"),
    ).toHaveTextContent("Recent cases are unavailable right now.");
    expect(
      screen.queryByRole("region", { name: "Recent cases table" }),
    ).not.toBeInTheDocument();

    expectMetric("Report summary", "Total reports", "5");
    expectMetric("User summary", "Total users", "2");
    expectMetric("Moderator summary", "Total moderators", "2");
    expect(getTableRowIds("Recent reports table")).toEqual([
      "104",
      "103",
      "102",
      "101",
      "105",
    ]);

    await user.click(
      within(getSection("Recent cases")).getByRole("button", {
        name: "Retry recent cases",
      }),
    );

    await waitFor(() => {
      expectMetric("Case summary", "Open cases", "1");
    });
    expect(getTableRowIds("Recent cases table")).toEqual([
      "204",
      "205",
      "202",
      "201",
      "203",
    ]);
    expect(listCasesMock).toHaveBeenCalledTimes(2);
    expect(listReportsMock).toHaveBeenCalledTimes(1);
  });

  it("shows Unavailable for failed user and moderator summaries while preserving report and case results", async () => {
    const userError = new ApiError({
      status: 500,
      message: "Users failed.",
      path: "/api/v1/users",
    });
    const moderatorError = new ApiError({
      status: 500,
      message: "Moderators failed.",
      path: "/api/v1/moderators",
    });
    listReportsMock.mockResolvedValueOnce(sampleReports);
    listCasesMock.mockResolvedValueOnce(sampleCases);
    listUsersMock.mockRejectedValueOnce(userError);
    listModeratorsMock.mockRejectedValueOnce(moderatorError);

    renderDashboard();

    await screen.findByText("104", { selector: "a" });

    await waitFor(() => {
      expectMetric("User summary", "Total users", "Unavailable");
    });
    expectMetric("Moderator summary", "Total moderators", "Unavailable");
    expect(
      within(getSection("User summary")).getByRole("alert"),
    ).toHaveTextContent("User metrics are unavailable.");
    expect(
      within(getSection("Moderator summary")).getByRole("alert"),
    ).toHaveTextContent("Moderator metrics are unavailable.");
    expect(
      within(getSection("User summary")).getByRole("button", {
        name: "Retry user summary",
      }),
    ).toBeInTheDocument();
    expect(
      within(getSection("Moderator summary")).getByRole("button", {
        name: "Retry moderator summary",
      }),
    ).toBeInTheDocument();

    expectMetric("Report summary", "Total reports", "5");
    expectMetric("Case summary", "Open cases", "1");
    expect(getTableRowIds("Recent reports table")).toEqual([
      "104",
      "103",
      "102",
      "101",
      "105",
    ]);
    expect(getTableRowIds("Recent cases table")).toEqual([
      "204",
      "205",
      "202",
      "201",
      "203",
    ]);
  });
});
