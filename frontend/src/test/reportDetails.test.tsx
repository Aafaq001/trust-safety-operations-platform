import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reportsApi } from "../features/reports/api/reportsApi";
import { usersApi } from "../features/users/api/usersApi";
import type { User } from "../features/users/types/user";
import { ApiError } from "../lib/api/apiError";
import { createQueryClient } from "../lib/query/queryClient";
import { ReportDetailsPage } from "../pages/ReportDetailsPage";
import { deferred, TEST_MODERATOR } from "./testAuth";
import { makeReport, makeUser, TEST_USER } from "./testFixtures";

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

const getReportMock = vi.mocked(reportsApi.getReport);
const getUserMock = vi.mocked(usersApi.getUser);

function renderDetails(initialEntry = "/reports/101") {
  const router = createMemoryRouter(
    [
      { path: "/reports/:reportId", element: <ReportDetailsPage /> },
      { path: "/reports", element: <h1>Report queue destination</h1> },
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
  getReportMock.mockReset();
  getUserMock.mockReset();
});

describe("ReportDetailsPage", () => {
  it("shows report loading before requesting reporter and reported-user profiles", async () => {
    const pendingReport = deferred<ReturnType<typeof makeReport>>();
    getReportMock.mockReturnValueOnce(pendingReport.promise);
    getUserMock.mockImplementation(async (userId) =>
      makeUser({ id: userId, username: `user_${userId}` }),
    );
    renderDetails();

    expect(
      screen.getByRole("heading", { level: 1, name: "Report Details" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Loading report" }),
    ).toBeInTheDocument();
    expect(getUserMock).not.toHaveBeenCalled();

    await act(async () => {
      pendingReport.resolve(makeReport({ id: 101 }));
    });

    const summary = await screen.findByRole("region", {
      name: "Report information",
    });
    expect(within(summary).getByText("Unassigned")).toBeInTheDocument();
    await waitFor(() => {
      expect(getUserMock).toHaveBeenCalledTimes(2);
    });
  });

  it("renders the full report information", async () => {
    const report = makeReport({
      id: 101,
      category: "fraud",
      description: "First line of the report.\nSecond line with more detail.",
      severity: "critical",
      status: "under_review",
      assigned_moderator_id: TEST_MODERATOR.id,
      created_at: "2026-08-10T09:30:00Z",
    });
    getReportMock.mockResolvedValueOnce(report);
    getUserMock.mockImplementation(async (userId) =>
      makeUser({ id: userId, username: `user_${userId}` }),
    );
    renderDetails();

    const summary = await screen.findByRole("region", {
      name: "Report information",
    });
    expect(within(summary).getByText("Report ID")).toBeInTheDocument();
    expect(within(summary).getByText("101")).toBeInTheDocument();
    expect(within(summary).getByText("fraud")).toBeInTheDocument();
    expect(
      within(summary).getByText(
        /First line of the report\.\s+Second line with more detail\./,
      ),
    ).toBeInTheDocument();
    expect(within(summary).getByText("Critical")).toBeInTheDocument();
    expect(within(summary).getByText("Under review")).toBeInTheDocument();
    expect(within(summary).getByText("2001")).toBeInTheDocument();
    expect(within(summary).queryByText("Unassigned")).not.toBeInTheDocument();
    const time = summary.querySelector("time");
    expect(time).toHaveAttribute("datetime", "2026-08-10T09:30:00Z");
    expect(time?.textContent).not.toBe("2026-08-10T09:30:00Z");
  });

  it("renders reporter and reported-user profiles with the correct user IDs", async () => {
    getReportMock.mockResolvedValueOnce(
      makeReport({ id: 101, reporter_id: 11, reported_user_id: 22 }),
    );
    const reportedUser = makeUser({
      id: 22,
      username: "reported_twenty_two",
      country: "Canada",
      account_status: "suspended",
      warnings_count: 4,
      bans_count: 2,
      is_banned: true,
    });
    getUserMock.mockImplementation(async (userId) =>
      userId === 11 ? TEST_USER : reportedUser,
    );
    renderDetails();

    const reporter = await screen.findByRole("region", { name: "Reporter" });
    const reported = screen.getByRole("region", { name: "Reported user" });

    expect(
      within(reporter).getByText("The person who submitted this report."),
    ).toBeInTheDocument();
    expect(
      await within(reporter).findByText("reporter_eleven"),
    ).toBeInTheDocument();
    expect(within(reporter).getByText("User ID").nextElementSibling).toHaveTextContent(
      "11",
    );
    expect(within(reporter).getByText("United Kingdom")).toBeInTheDocument();
    expect(within(reporter).getByText("active")).toBeInTheDocument();
    expect(
      within(reporter).getByText("Warning count").nextElementSibling,
    ).toHaveTextContent("1");
    expect(
      within(reporter).getByText("Ban count").nextElementSibling,
    ).toHaveTextContent("0");
    expect(within(reporter).getByText("Not banned")).toBeInTheDocument();

    expect(
      within(reported).getByText("The account named in this report."),
    ).toBeInTheDocument();
    expect(
      await within(reported).findByText("reported_twenty_two"),
    ).toBeInTheDocument();
    expect(
      within(reported).getByText("User ID").nextElementSibling,
    ).toHaveTextContent("22");
    expect(within(reported).getByText("Canada")).toBeInTheDocument();
    expect(within(reported).getByText("suspended")).toBeInTheDocument();
    expect(
      within(reported).getByText("Warning count").nextElementSibling,
    ).toHaveTextContent("4");
    expect(
      within(reported).getByText("Ban count").nextElementSibling,
    ).toHaveTextContent("2");
    expect(within(reported).getByText("Banned")).toBeInTheDocument();

    expect(getUserMock).toHaveBeenCalledWith(11);
    expect(getUserMock).toHaveBeenCalledWith(22);
    expect(getUserMock).toHaveBeenCalledTimes(2);
  });

  it("shows independent loading states for the two profiles", async () => {
    const reporterProfile = deferred<User>();
    const reportedProfile = deferred<User>();
    getReportMock.mockResolvedValueOnce(makeReport());
    getUserMock.mockImplementation((userId) =>
      userId === 11 ? reporterProfile.promise : reportedProfile.promise,
    );
    renderDetails();

    const reporter = await screen.findByRole("region", { name: "Reporter" });
    const reported = screen.getByRole("region", { name: "Reported user" });
    expect(within(reporter).getByText("Loading reporter profile...")).toBeInTheDocument();
    expect(
      within(reported).getByText("Loading reported user profile..."),
    ).toBeInTheDocument();

    await act(async () => {
      reporterProfile.resolve(TEST_USER);
    });

    expect(
      await within(reporter).findByText("reporter_eleven"),
    ).toBeInTheDocument();
    expect(
      within(reported).getByText("Loading reported user profile..."),
    ).toBeInTheDocument();

    await act(async () => {
      reportedProfile.resolve(
        makeUser({ id: 22, username: "reported_twenty_two" }),
      );
    });

    expect(
      await within(reported).findByText("reported_twenty_two"),
    ).toBeInTheDocument();
  });

  it("shows a not-found state for a missing report without loading profiles", async () => {
    getReportMock.mockRejectedValueOnce(
      new ApiError({
        status: 404,
        message: "Report not found",
        path: "/api/v1/reports/999",
      }),
    );
    renderDetails("/reports/999");

    expect(
      await screen.findByRole("heading", { level: 2, name: "Report not found" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/No report exists with ID 999/)).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Report information" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Reporter" })).not.toBeInTheDocument();
    expect(getUserMock).not.toHaveBeenCalled();
    expect(
      screen.getByRole("link", { name: "Back to Report Queue" }),
    ).toHaveAttribute("href", "/reports");
  });

  it("shows a safe report error and retries loading the report", async () => {
    const user = userEvent.setup();
    const retryReport = deferred<ReturnType<typeof makeReport>>();
    getReportMock
      .mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "database traceback details",
          path: "/api/v1/reports/101",
        }),
      )
      .mockReturnValueOnce(retryReport.promise);
    getUserMock.mockImplementation(async (userId) =>
      makeUser({ id: userId, username: `user_${userId}` }),
    );
    renderDetails();

    expect(
      await screen.findByRole("heading", { level: 2, name: "Unable to load report" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/The report could not be loaded/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/database traceback/)).not.toBeInTheDocument();
    expect(getUserMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect(
      screen.getByRole("heading", { level: 2, name: "Loading report" }),
    ).toBeInTheDocument();

    await act(async () => {
      retryReport.resolve(makeReport({ id: 101 }));
    });

    expect(
      await screen.findByRole("region", { name: "Report information" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(getUserMock).toHaveBeenCalledTimes(2);
    });
    expect(getReportMock).toHaveBeenCalledTimes(2);
  });

  it("isolates a reporter load failure from the reported-user profile", async () => {
    getReportMock.mockResolvedValueOnce(
      makeReport({ reporter_id: 11, reported_user_id: 22 }),
    );
    getUserMock.mockImplementation(async (userId) => {
      if (userId === 11) {
        throw new ApiError({
          status: 500,
          message: "reporter secret traceback details",
          path: "/api/v1/users/11",
        });
      }
      return makeUser({ id: 22, username: "reported_twenty_two" });
    });
    renderDetails();

    const reporter = await screen.findByRole("region", { name: "Reporter" });
    const reported = screen.getByRole("region", { name: "Reported user" });

    expect(
      await within(reporter).findByText(
        "The reporter profile could not be loaded. Please try again.",
      ),
    ).toBeInTheDocument();
    expect(within(reporter).getByRole("alert")).toBeInTheDocument();
    expect(within(reporter).getByRole("button", { name: "Retry profile" })).toBeEnabled();
    expect(
      screen.queryByText(/reporter secret traceback/),
    ).not.toBeInTheDocument();

    expect(
      await within(reported).findByText("reported_twenty_two"),
    ).toBeInTheDocument();
    expect(
      within(reported).queryByRole("button", { name: "Retry profile" }),
    ).not.toBeInTheDocument();
  });

  it("isolates a reported-user load failure from the reporter profile", async () => {
    getReportMock.mockResolvedValueOnce(
      makeReport({ reporter_id: 11, reported_user_id: 22 }),
    );
    getUserMock.mockImplementation(async (userId) => {
      if (userId === 22) {
        throw new ApiError({
          status: 404,
          message: "User not found",
          path: "/api/v1/users/22",
        });
      }
      return TEST_USER;
    });
    renderDetails();

    const reporter = await screen.findByRole("region", { name: "Reporter" });
    const reported = screen.getByRole("region", { name: "Reported user" });

    expect(
      await within(reported).findByText(
        "The reported user profile was not found.",
      ),
    ).toBeInTheDocument();
    expect(
      await within(reporter).findByText("reporter_eleven"),
    ).toBeInTheDocument();
    expect(
      within(reporter).queryByRole("button", { name: "Retry profile" }),
    ).not.toBeInTheDocument();
  });

  it("retries only the failed profile and keeps the other profile intact", async () => {
    const user = userEvent.setup();
    const retryReporter = deferred<User>();
    getUserMock.mockImplementation((userId) => {
      if (userId === 11) {
        if (getUserMock.mock.calls.filter(([id]) => id === 11).length === 1) {
          return Promise.reject(
            new ApiError({
              status: 500,
              message: "temporary failure",
              path: "/api/v1/users/11",
            }),
          );
        }
        return retryReporter.promise;
      }
      return Promise.resolve(
        makeUser({ id: 22, username: "reported_twenty_two" }),
      );
    });
    getReportMock.mockResolvedValueOnce(
      makeReport({ reporter_id: 11, reported_user_id: 22 }),
    );
    renderDetails();

    const reporter = await screen.findByRole("region", { name: "Reporter" });
    const reported = screen.getByRole("region", { name: "Reported user" });
    await within(reported).findByText("reported_twenty_two");

    const retryButton = await within(reporter).findByRole("button", {
      name: "Retry profile",
    });
    await user.click(retryButton);

    await waitFor(() => {
      expect(getUserMock).toHaveBeenCalledTimes(3);
    });
    expect(
      within(reporter).getByText("Loading reporter profile..."),
    ).toBeInTheDocument();

    await act(async () => {
      retryReporter.resolve(TEST_USER);
    });

    expect(
      await within(reporter).findByText("reporter_eleven"),
    ).toBeInTheDocument();
    expect(within(reported).getByText("reported_twenty_two")).toBeInTheDocument();
    expect(getUserMock).toHaveBeenCalledWith(11);
    expect(getUserMock).toHaveBeenCalledWith(22);
  });

  it.each(["abc", "0", "-1", "01", "1.5", "101abc"])(
    "shows an invalid report ID state for %s without requesting data",
    (rawId) => {
      renderDetails(`/reports/${rawId}`);

      expect(
        screen.getByRole("heading", { level: 2, name: "Invalid report ID" }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          "The report address must contain a positive whole-number report ID.",
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "Back to Report Queue" }),
      ).toHaveAttribute("href", "/reports");
      expect(getReportMock).not.toHaveBeenCalled();
      expect(getUserMock).not.toHaveBeenCalled();
    },
  );

  it("navigates back to the report queue", async () => {
    const user = userEvent.setup();
    getReportMock.mockResolvedValueOnce(makeReport({ id: 101 }));
    getUserMock.mockImplementation(async (userId) =>
      makeUser({ id: userId, username: `user_${userId}` }),
    );
    const { router } = renderDetails("/reports/101");

    await screen.findByRole("region", { name: "Report information" });
    await user.click(
      screen.getByRole("link", { name: "Back to Report Queue" }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/reports");
    });
    expect(
      screen.getByRole("heading", { level: 1, name: "Report queue destination" }),
    ).toBeInTheDocument();
  });
});
