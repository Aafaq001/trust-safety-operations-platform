import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reportsApi } from "../features/reports/api/reportsApi";
import type { Report, ReportStatus } from "../features/reports/types/report";
import { ApiError } from "../lib/api/apiError";
import { createQueryClient } from "../lib/query/queryClient";
import { ReportQueuePage } from "../pages/ReportQueuePage";
import { deferred } from "./testAuth";
import { makeReport } from "./testFixtures";

vi.mock("../features/reports/api/reportsApi", () => ({
  reportsApi: {
    listReports: vi.fn(),
    getReport: vi.fn(),
  },
}));

const listReportsMock = vi.mocked(reportsApi.listReports);

function renderQueue(initialEntry = "/reports") {
  const router = createMemoryRouter(
    [
      { path: "/reports", element: <ReportQueuePage /> },
      {
        path: "/reports/:reportId",
        element: <h1>Report detail route</h1>,
      },
    ],
    { initialEntries: [initialEntry] },
  );
  const queryClient = createQueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

beforeEach(() => {
  listReportsMock.mockReset();
});

describe("ReportQueuePage", () => {
  it("shows loading and then renders all required report fields with a detail link", async () => {
    const pending = deferred<Report[]>();
    listReportsMock.mockReturnValueOnce(pending.promise);
    renderQueue();

    expect(
      screen.getByRole("heading", { level: 2, name: "Loading reports" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refreshing..." })).toBeDisabled();

    const report = makeReport({
      id: 101,
      reporter_id: 11,
      reported_user_id: 22,
      category: "harassment",
      severity: "high",
      status: "pending",
      assigned_moderator_id: 2001,
      created_at: "2026-08-10T09:30:00Z",
    });

    await act(async () => {
      pending.resolve([report]);
    });

    const table = await screen.findByRole("table", { name: "Reports" });
    const link = within(table).getByRole("link", { name: "View report 101" });
    expect(link).toHaveAttribute("href", "/reports/101");
    const rowElement = link.closest("tr") as HTMLTableRowElement;
    const row = within(rowElement);
    expect(row.getByText("harassment")).toBeInTheDocument();
    expect(row.getByText("High")).toBeInTheDocument();
    expect(row.getByText("Pending")).toBeInTheDocument();
    expect(row.getByText("11")).toBeInTheDocument();
    expect(row.getByText("22")).toBeInTheDocument();
    expect(row.getByText("2001")).toBeInTheDocument();
    const time = rowElement.querySelector("time");
    expect(time).toHaveAttribute("datetime", "2026-08-10T09:30:00Z");
    expect(time?.textContent).not.toBe("2026-08-10T09:30:00Z");
    expect(row.queryByText("Unassigned")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled();
  });

  it("shows Unassigned when no moderator is assigned", async () => {
    listReportsMock.mockResolvedValueOnce([
      makeReport({ assigned_moderator_id: null }),
    ]);
    renderQueue();

    expect(await screen.findByText("Unassigned")).toBeInTheDocument();
  });

  it("renders readable status and severity labels for every value", async () => {
    listReportsMock.mockResolvedValueOnce([
      makeReport({ id: 1, status: "pending", severity: "low" }),
      makeReport({ id: 2, status: "under_review", severity: "medium" }),
      makeReport({ id: 3, status: "resolved", severity: "high" }),
      makeReport({ id: 4, status: "dismissed", severity: "critical" }),
    ]);
    renderQueue();

    const table = await screen.findByRole("table", { name: "Reports" });
    for (const label of [
      "Pending",
      "Under review",
      "Resolved",
      "Dismissed",
      "Low",
      "Medium",
      "High",
      "Critical",
    ]) {
      expect(within(table).getByText(label)).toBeInTheDocument();
    }
  });

  it("updates the URL and requests each backend status filter, then removes it for All", async () => {
    const user = userEvent.setup();
    listReportsMock.mockImplementation(async (status?: ReportStatus) => [
      makeReport({
        id: status ? 200 : 100,
        category: status ? `category-${status}` : "category-all",
        status: status ?? "pending",
      }),
    ]);
    const { router } = renderQueue();

    expect(await screen.findByText("category-all")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "All" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(listReportsMock).toHaveBeenLastCalledWith(undefined);

    const filters: Array<[string, ReportStatus]> = [
      ["Pending", "pending"],
      ["Under review", "under_review"],
      ["Resolved", "resolved"],
      ["Dismissed", "dismissed"],
    ];

    for (const [label, status] of filters) {
      await user.click(screen.getByRole("link", { name: label }));
      await waitFor(() => {
        expect(router.state.location.search).toBe(`?status=${status}`);
      });
      expect(
        await screen.findByText(`category-${status}`),
      ).toBeInTheDocument();
      expect(listReportsMock).toHaveBeenLastCalledWith(status);
      expect(screen.getByRole("link", { name: label })).toHaveAttribute(
        "aria-current",
        "true",
      );
    }

    await user.click(screen.getByRole("link", { name: "All" }));
    await waitFor(() => {
      expect(router.state.location.search).toBe("");
    });
    expect(await screen.findByText("category-all")).toBeInTheDocument();
    expect(listReportsMock).toHaveBeenCalledTimes(5);
  });

  it("requests all reports when selecting All from a filtered URL", async () => {
    const user = userEvent.setup();
    listReportsMock.mockImplementation(async (status?: ReportStatus) => [
      makeReport({
        id: status ? 200 : 100,
        category: status ? `category-${status}` : "category-all",
        status: status ?? "pending",
      }),
    ]);
    const { router } = renderQueue("/reports?status=pending");

    expect(await screen.findByText("category-pending")).toBeInTheDocument();
    expect(listReportsMock).toHaveBeenLastCalledWith("pending");

    await user.click(screen.getByRole("link", { name: "All" }));

    await waitFor(() => {
      expect(router.state.location.search).toBe("");
    });
    expect(await screen.findByText("category-all")).toBeInTheDocument();
    expect(listReportsMock).toHaveBeenLastCalledWith(undefined);
    expect(listReportsMock).toHaveBeenCalledTimes(2);
  });

  it("shows a distinct empty state when no reports exist", async () => {
    listReportsMock.mockResolvedValueOnce([]);
    renderQueue();

    expect(
      await screen.findByRole("heading", { level: 2, name: "No reports yet" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(
      screen.queryByText("No reports match this status"),
    ).not.toBeInTheDocument();
  });

  it("shows a distinct empty state when a status filter matches nothing", async () => {
    listReportsMock.mockResolvedValueOnce([]);
    renderQueue("/reports?status=pending");

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "No reports match this status",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/"Pending"/)).toBeInTheDocument();
    expect(listReportsMock).toHaveBeenCalledWith("pending");
    expect(screen.getByRole("link", { name: "Pending" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  it("normalizes an unknown status parameter back to All", async () => {
    listReportsMock.mockResolvedValueOnce([]);
    const { router } = renderQueue("/reports?status=closed");

    await waitFor(() => {
      expect(router.state.location.search).toBe("");
    });
    expect(listReportsMock).toHaveBeenCalledWith(undefined);
    expect(screen.getByRole("link", { name: "All" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(
      await screen.findByRole("heading", { level: 2, name: "No reports yet" }),
    ).toBeInTheDocument();
  });

  it("shows a safe error state and retries the request", async () => {
    const user = userEvent.setup();
    const retryResult = deferred<Report[]>();
    listReportsMock
      .mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "database traceback details",
          path: "/api/v1/reports",
        }),
      )
      .mockReturnValueOnce(retryResult.promise);
    renderQueue();

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Unable to load reports",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Reports are unavailable right now/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/database traceback/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect(
      screen.getByRole("heading", { level: 2, name: "Loading reports" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refreshing..." })).toBeDisabled();

    await act(async () => {
      retryResult.resolve([makeReport({ id: 303 })]);
    });

    expect(
      await screen.findByRole("link", { name: "View report 303" }),
    ).toBeInTheDocument();
    expect(listReportsMock).toHaveBeenCalledTimes(2);
  });

  it("refreshes data and disables the refresh control while fetching", async () => {
    const user = userEvent.setup();
    const refreshed = deferred<Report[]>();
    listReportsMock
      .mockResolvedValueOnce([makeReport({ id: 101 })])
      .mockReturnValueOnce(refreshed.promise);
    renderQueue();

    expect(
      await screen.findByRole("link", { name: "View report 101" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Refresh" }));

    const refreshing = screen.getByRole("button", { name: "Refreshing..." });
    expect(refreshing).toBeDisabled();
    expect(screen.getByRole("link", { name: "View report 101" })).toBeInTheDocument();

    await act(async () => {
      refreshed.resolve([makeReport({ id: 202, status: "resolved" })]);
    });

    expect(
      await screen.findByRole("link", { name: "View report 202" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled();
    expect(listReportsMock).toHaveBeenCalledTimes(2);
  });

  it("navigates to report details through the report link", async () => {
    const user = userEvent.setup();
    listReportsMock.mockResolvedValueOnce([makeReport({ id: 101 })]);
    const { router } = renderQueue();

    await user.click(
      await screen.findByRole("link", { name: "View report 101" }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/reports/101");
    });
    expect(
      screen.getByRole("heading", { level: 1, name: "Report detail route" }),
    ).toBeInTheDocument();
  });

  it("supports keyboard focus and activation for filters and refresh", async () => {
    const user = userEvent.setup();
    listReportsMock.mockImplementation(async (status?: ReportStatus) => [
      makeReport({
        id: status ? 202 : 101,
        category: status ? "filtered-category" : "all-category",
        status: status ?? "pending",
      }),
    ]);
    const { router } = renderQueue();

    await screen.findByText("all-category");

    await user.tab();
    expect(screen.getByRole("link", { name: "All" })).toHaveFocus();

    screen.getByRole("link", { name: "Pending" }).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => {
      expect(router.state.location.search).toBe("?status=pending");
    });
    expect(await screen.findByText("filtered-category")).toBeInTheDocument();

    screen.getByRole("button", { name: "Refresh" }).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => {
      expect(listReportsMock).toHaveBeenCalledTimes(3);
    });
  });
});
