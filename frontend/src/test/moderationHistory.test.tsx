import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { moderationHistoryApi } from "../features/moderation-history/api/moderationHistoryApi";
import type { ModerationAction } from "../features/moderation-history/types/moderationAction";
import { usersApi } from "../features/users/api/usersApi";
import type { User } from "../features/users/types/user";
import { ApiError } from "../lib/api/apiError";
import { createQueryClient } from "../lib/query/queryClient";
import { queryKeys } from "../lib/query/queryKeys";
import { ModerationHistoryPage } from "../pages/ModerationHistoryPage";
import { deferred } from "./testAuth";
import { makeModerationAction, makeUser } from "./testFixtures";

vi.mock("../features/users/api/usersApi", () => ({
  usersApi: {
    listUsers: vi.fn(),
    getUser: vi.fn(),
  },
}));

vi.mock("../features/moderation-history/api/moderationHistoryApi", () => ({
  moderationHistoryApi: {
    listUserModerationActions: vi.fn(),
  },
}));

const listUsersMock = vi.mocked(usersApi.listUsers);
const listHistoryMock = vi.mocked(
  moderationHistoryApi.listUserModerationActions,
);

function renderModeration(initialEntry = "/moderation") {
  const router = createMemoryRouter(
    [
      { path: "/moderation", element: <ModerationHistoryPage /> },
      {
        path: "/reports/:reportId",
        element: <h1>Report detail destination</h1>,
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

const sampleUsers = [
  makeUser({
    id: 1001,
    username: "alice",
    account_status: "active",
  }),
  makeUser({
    id: 1002,
    username: "bob",
    account_status: "suspended",
  }),
];

const orderedActions: ModerationAction[] = [
  makeModerationAction({
    id: 301,
    user_id: 1001,
    moderator_id: 2001,
    report_id: 101,
    action: "warning",
    reason: "Confirmed policy violation after review.",
    created_at: "2026-08-14T12:00:00Z",
  }),
  makeModerationAction({
    id: 302,
    user_id: 1001,
    moderator_id: 2001,
    report_id: null,
    action: "reinstatement",
    reason: "Appeal accepted.",
    created_at: "2026-08-15T12:00:00Z",
  }),
  makeModerationAction({
    id: 303,
    user_id: 1001,
    moderator_id: 2002,
    report_id: 105,
    action: "custom_historical_action",
    reason: "Legacy decision.",
    created_at: "2026-08-16T12:00:00Z",
  }),
  makeModerationAction({
    id: 304,
    user_id: 1001,
    moderator_id: 2002,
    report_id: 102,
    action: "ban",
    reason: "Repeated violations.",
    created_at: "2026-08-16T12:00:00Z",
  }),
  makeModerationAction({
    id: 305,
    user_id: 1001,
    moderator_id: 2003,
    report_id: 103,
    action: "suspension",
    reason: "Temporary suspension.",
    created_at: "not-a-timestamp",
  }),
];

function getTableRowById(table: HTMLElement, id: number): HTMLElement {
  const row = within(table)
    .getAllByRole("row")
    .slice(1)
    .find(
      (candidate) =>
        within(candidate).getAllByRole("cell")[0].textContent === String(id),
    );
  if (!row) {
    throw new Error(`Unable to find moderation action row ${id}.`);
  }
  return row;
}

beforeEach(() => {
  listUsersMock.mockReset();
  listHistoryMock.mockReset();
  listUsersMock.mockResolvedValue(sampleUsers);
  listHistoryMock.mockResolvedValue([makeModerationAction({ user_id: 1001 })]);
});

describe("ModerationHistoryPage", () => {
  it("shows instructional no-selection state with populated selector and no history request", async () => {
    renderModeration();

    expect(
      screen.getByRole("heading", { level: 2, name: "No user selected" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Select a user above to review their recorded moderation actions.",
      ),
    ).toBeInTheDocument();

    const select = await screen.findByLabelText("User");
    expect(select).toHaveValue("");
    expect(
      within(select).getByRole("option", { name: "Select a user" }),
    ).toBeInTheDocument();
    expect(
      within(select).getByRole("option", {
        name: "User 1001 — alice (active)",
      }),
    ).toBeInTheDocument();
    expect(
      within(select).getByRole("option", {
        name: "User 1002 — bob (suspended)",
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Invalid user ID" }),
    ).not.toBeInTheDocument();
    expect(listHistoryMock).not.toHaveBeenCalled();
  });

  it("shows a user-list loading state and then renders options", async () => {
    const pendingUsers = deferred<User[]>();
    listUsersMock.mockReturnValueOnce(pendingUsers.promise);
    renderModeration();

    const selector = screen.getByRole("region", { name: "User selection" });
    expect(
      within(selector).getByText("Loading users for selection..."),
    ).toBeInTheDocument();
    expect(listHistoryMock).not.toHaveBeenCalled();

    await act(async () => {
      pendingUsers.resolve(sampleUsers);
    });

    const select = await screen.findByLabelText("User");
    expect(
      within(select).getByRole("option", {
        name: "User 1001 — alice (active)",
      }),
    ).toBeInTheDocument();
    expect(listHistoryMock).not.toHaveBeenCalled();
  });

  it("shows an empty user-list state when no users are available", async () => {
    listUsersMock.mockResolvedValueOnce([]);
    renderModeration();

    const selector = screen.getByRole("region", { name: "User selection" });
    expect(
      await within(selector).findByText(
        "No users are available to select.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("User")).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "No user selected" }),
    ).toBeInTheDocument();
    expect(listHistoryMock).not.toHaveBeenCalled();
  });

  it("updates the URL when selecting users, preserves unrelated parameters, and clears selection", async () => {
    const user = userEvent.setup();
    const { router } = renderModeration("/moderation?view=summary");
    const select = await screen.findByLabelText("User");

    await user.selectOptions(select, "1001");

    await waitFor(() => {
      expect(router.state.location.search).toBe(
        "?view=summary&user_id=1001",
      );
    });
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Moderation history for user 1001",
      }),
    ).toBeInTheDocument();
    expect(listHistoryMock).toHaveBeenCalledWith(1001);
    expect(listHistoryMock).toHaveBeenCalledTimes(1);

    await user.selectOptions(screen.getByLabelText("User"), "");

    await waitFor(() => {
      expect(router.state.location.search).toBe("?view=summary");
    });
    expect(
      screen.getByRole("heading", { level: 2, name: "No user selected" }),
    ).toBeInTheDocument();
    expect(listHistoryMock).toHaveBeenCalledTimes(1);

    await user.selectOptions(screen.getByLabelText("User"), "1002");

    await waitFor(() => {
      expect(router.state.location.search).toBe(
        "?view=summary&user_id=1002",
      );
    });
    await waitFor(() => {
      expect(listHistoryMock).toHaveBeenLastCalledWith(1002);
    });
    expect(listHistoryMock).toHaveBeenCalledTimes(2);
  });

  it("restores a valid direct URL selection and requests that user's history", async () => {
    renderModeration("/moderation?user_id=1001");

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Moderation history for user 1001",
      }),
    ).toBeInTheDocument();
    const select = await screen.findByLabelText("User");
    expect(select).toHaveValue("1001");
    expect(
      within(select).getByRole("option", {
        name: "User 1001 — alice (active)",
      }),
    ).toBeInTheDocument();
    expect(listUsersMock).toHaveBeenCalledTimes(1);
    expect(listHistoryMock).toHaveBeenCalledWith(1001);
    expect(listHistoryMock).toHaveBeenCalledTimes(1);
  });

  it.each(["abc", "0", "-1", "01", "1.5", "1001abc", ""])(
    "normalizes invalid user_id parameter %s without requesting history",
    async (rawId) => {
      const { router } = renderModeration(`/moderation?user_id=${rawId}`);

      await screen.findByLabelText("User");
      await waitFor(() => {
        expect(router.state.location.search).toBe("");
      });
      expect(
        await screen.findByRole("heading", {
          level: 2,
          name: "Invalid user ID",
        }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          "The user ID in the address is not valid. Select a user to view moderation history.",
        ),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("heading", { name: "No user selected" }),
      ).not.toBeInTheDocument();
      expect(listUsersMock).toHaveBeenCalledTimes(1);
      expect(listHistoryMock).not.toHaveBeenCalled();
    },
  );

  it("removes only an invalid user_id parameter while preserving unrelated parameters", async () => {
    const { router } = renderModeration(
      "/moderation?view=summary&user_id=bad&sort=recent",
    );

    await screen.findByLabelText("User");
    await waitFor(() => {
      expect(router.state.location.search).toBe("?view=summary&sort=recent");
    });
    expect(
      screen.getByRole("heading", { level: 2, name: "Invalid user ID" }),
    ).toBeInTheDocument();
    expect(listHistoryMock).not.toHaveBeenCalled();
  });

  it("treats repeated user_id parameters as invalid, removes every occurrence, preserves unrelated parameters, and skips history", async () => {
    const { router } = renderModeration(
      "/moderation?view=summary&user_id=1001&user_id=1002&sort=recent",
    );

    await screen.findByLabelText("User");
    await waitFor(() => {
      expect(router.state.location.search).toBe("?view=summary&sort=recent");
    });
    expect(
      screen.getByRole("heading", { level: 2, name: "Invalid user ID" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("User")).toHaveValue("");
    expect(listUsersMock).toHaveBeenCalledTimes(1);
    expect(listHistoryMock).not.toHaveBeenCalled();
  });

  it("renders required table fields, action presentation, newest-first ordering, and report navigation", async () => {
    const user = userEvent.setup();
    const history = [...orderedActions];
    listHistoryMock.mockResolvedValueOnce(history);
    const { router, queryClient } = renderModeration("/moderation?user_id=1001");

    const table = await screen.findByRole("table", {
      name: "Moderation actions",
    });

    for (const column of [
      "Action ID",
      "Action",
      "Affected user",
      "Moderator",
      "Report",
      "Reason",
      "Created",
    ]) {
      expect(
        within(table).getByRole("columnheader", { name: column }),
      ).toBeInTheDocument();
    }

    const rows = within(table).getAllByRole("row").slice(1);
    expect(
      rows.map(
        (row) => within(row).getAllByRole("cell")[0].textContent,
      ),
    ).toEqual(["304", "303", "302", "301", "305"]);

    const warningRow = getTableRowById(table, 301);
    expect(within(warningRow).getByText("Warning")).toHaveClass(
      "badge--warning",
    );
    const warningCells = within(warningRow).getAllByRole("cell");
    expect(warningCells[2]).toHaveTextContent("1001");
    expect(warningCells[3]).toHaveTextContent("2001");
    expect(
      within(warningRow).getByRole("link", { name: "View report 101" }),
    ).toHaveAttribute("href", "/reports/101");
    expect(
      within(warningRow).getByText(
        "Confirmed policy violation after review.",
      ),
    ).toBeInTheDocument();
    const warningTime = warningRow.querySelector("time");
    expect(warningTime).toHaveAttribute(
      "datetime",
      "2026-08-14T12:00:00Z",
    );
    expect(warningTime?.textContent).not.toBe("2026-08-14T12:00:00Z");

    const reinstatementRow = getTableRowById(table, 302);
    expect(within(reinstatementRow).getByText("Reinstatement")).toHaveClass(
      "badge--success",
    );
    expect(
      within(reinstatementRow).getAllByRole("cell")[4],
    ).toHaveTextContent("Not linked");
    expect(
      within(reinstatementRow).queryByRole("link"),
    ).not.toBeInTheDocument();

    const unknownRow = getTableRowById(table, 303);
    expect(
      within(unknownRow).getByText("Custom historical action"),
    ).toHaveClass("badge--neutral");
    expect(
      within(unknownRow).queryByText("custom_historical_action"),
    ).not.toBeInTheDocument();

    expect(
      within(getTableRowById(table, 304)).getByText("Ban"),
    ).toHaveClass("badge--danger");

    const suspensionRow = getTableRowById(table, 305);
    expect(within(suspensionRow).getByText("Suspension")).toHaveClass(
      "badge--danger",
    );
    expect(
      within(suspensionRow).getByText("Timestamp unavailable"),
    ).toBeInTheDocument();

    expect(queryClient.getQueryData(queryKeys.moderationHistory.user(1001))).toEqual(
      orderedActions,
    );
    expect(history.map((action) => action.id)).toEqual([
      301, 302, 303, 304, 305,
    ]);

    await user.click(
      within(warningRow).getByRole("link", { name: "View report 101" }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/reports/101");
    });
    expect(
      screen.getByRole("heading", { name: "Report detail destination" }),
    ).toBeInTheDocument();
  });

  it("shows a distinct empty state when the selected user has no moderation actions", async () => {
    listHistoryMock.mockResolvedValueOnce([]);
    renderModeration("/moderation?user_id=1001");

    expect(
      await screen.findByText(
        "No moderation actions have been recorded for user 1001.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "No user selected" }),
    ).not.toBeInTheDocument();
  });

  it("loads history from a valid URL while the user list is pending and preserves the selected ID visibly", async () => {
    const pendingUsers = deferred<User[]>();
    listUsersMock.mockReturnValueOnce(pendingUsers.promise);
    listHistoryMock.mockResolvedValueOnce([makeModerationAction({ user_id: 1001 })]);
    renderModeration("/moderation?user_id=1001");

    const selector = screen.getByRole("region", { name: "User selection" });
    expect(
      await within(selector).findByText("Loading users for selection..."),
    ).toBeInTheDocument();
    const select = screen.getByLabelText("User");
    expect(select).toHaveValue("1001");
    expect(
      within(select).getByRole("option", {
        name: "User 1001 (loading user details...)",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("table", { name: "Moderation actions" }),
    ).toBeInTheDocument();
    expect(listHistoryMock).toHaveBeenCalledWith(1001);

    await act(async () => {
      pendingUsers.resolve(sampleUsers);
    });

    expect(
      await screen.findByRole("option", {
        name: "User 1001 — alice (active)",
      }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("User")).toHaveValue("1001");
    expect(listHistoryMock).toHaveBeenCalledTimes(1);
  });

  it("loads history from a valid URL when the user list fails and retries only the user list", async () => {
    const user = userEvent.setup();
    listUsersMock
      .mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "secret user list traceback",
          path: "/api/v1/users",
        }),
      )
      .mockResolvedValueOnce(sampleUsers);
    listHistoryMock.mockResolvedValueOnce([makeModerationAction({ user_id: 1001 })]);
    renderModeration("/moderation?user_id=1001");

    const selector = screen.getByRole("region", { name: "User selection" });
    expect(
      await within(selector).findByText(
        "Users could not be loaded for selection. Please try again.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/secret user list traceback/)).not.toBeInTheDocument();
    const select = screen.getByLabelText("User");
    expect(select).toHaveValue("1001");
    expect(
      within(select).getByRole("option", {
        name: "User 1001 (user list unavailable)",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("table", { name: "Moderation actions" }),
    ).toBeInTheDocument();
    expect(listHistoryMock).toHaveBeenCalledTimes(1);

    await user.click(
      within(selector).getByRole("button", { name: "Retry user list" }),
    );

    expect(
      await screen.findByRole("option", {
        name: "User 1001 — alice (active)",
      }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("User")).toHaveValue("1001");
    expect(listUsersMock).toHaveBeenCalledTimes(2);
    expect(listHistoryMock).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("table", { name: "Moderation actions" }),
    ).toBeInTheDocument();
  });

  it("preserves a selected ID visibly when loaded user options do not contain it", async () => {
    listUsersMock.mockResolvedValueOnce([
      sampleUsers[1],
    ]);
    renderModeration("/moderation?user_id=1001");

    const selector = screen.getByRole("region", { name: "User selection" });
    expect(
      await within(selector).findByText(
        "User ID 1001 was not found in the loaded user list. Moderation history is still loaded for that ID.",
      ),
    ).toBeInTheDocument();
    const select = screen.getByLabelText("User");
    expect(select).toHaveValue("1001");
    expect(
      within(select).getByRole("option", {
        name: "User 1001 (not found in user list)",
      }),
    ).toBeInTheDocument();
    expect(listHistoryMock).toHaveBeenCalledWith(1001);
  });

  it("shows a user-not-found state for history 404 while keeping the user list available", async () => {
    listHistoryMock.mockRejectedValueOnce(
      new ApiError({
        status: 404,
        message: "User not found",
        path: "/api/v1/users/999/moderation-actions",
      }),
    );
    renderModeration("/moderation?user_id=999");

    const historyPanel = await screen.findByRole("region", {
      name: "Moderation history for user 999",
    });
    expect(
      await within(historyPanel).findByRole("heading", {
        level: 3,
        name: "User not found",
      }),
    ).toBeInTheDocument();
    expect(within(historyPanel).getByRole("alert")).toHaveTextContent(
      "No user exists with ID 999.",
    );
    expect(
      within(historyPanel).queryByRole("button", {
        name: "Retry moderation history",
      }),
    ).not.toBeInTheDocument();

    const selector = screen.getByRole("region", { name: "User selection" });
    expect(within(selector).queryByRole("alert")).not.toBeInTheDocument();
    const select = await within(selector).findByLabelText("User");
    expect(select).toHaveValue("999");
    expect(
      within(select).getByRole("option", {
        name: "User 999 (not found in user list)",
      }),
    ).toBeInTheDocument();
    expect(listHistoryMock).toHaveBeenCalledWith(999);
  });

  it("keeps user-list failure distinguishable from a history 404 for a valid URL", async () => {
    listUsersMock.mockRejectedValueOnce(
      new ApiError({
        status: 500,
        message: "Users unavailable",
        path: "/api/v1/users",
      }),
    );
    listHistoryMock.mockRejectedValueOnce(
      new ApiError({
        status: 404,
        message: "User not found",
        path: "/api/v1/users/999/moderation-actions",
      }),
    );
    renderModeration("/moderation?user_id=999");

    const selector = screen.getByRole("region", { name: "User selection" });
    expect(
      await within(selector).findByText(
        "Users could not be loaded for selection. Please try again.",
      ),
    ).toBeInTheDocument();
    expect(within(selector).getByRole("alert")).toHaveTextContent(
      "Users could not be loaded for selection.",
    );
    const select = await within(selector).findByLabelText("User");
    expect(select).toHaveValue("999");
    expect(
      within(select).getByRole("option", {
        name: "User 999 (user list unavailable)",
      }),
    ).toBeInTheDocument();

    const historyPanel = await screen.findByRole("region", {
      name: "Moderation history for user 999",
    });
    expect(
      await within(historyPanel).findByRole("heading", {
        level: 3,
        name: "User not found",
      }),
    ).toBeInTheDocument();
    expect(within(historyPanel).getByRole("alert")).toHaveTextContent(
      "No user exists with ID 999.",
    );
    expect(
      screen.queryByRole("heading", { name: "No user selected" }),
    ).not.toBeInTheDocument();
    expect(listUsersMock).toHaveBeenCalledTimes(1);
    expect(listHistoryMock).toHaveBeenCalledWith(999);
    expect(listHistoryMock).toHaveBeenCalledTimes(1);
  });

  it("shows a safe history error and retries only moderation history", async () => {
    const user = userEvent.setup();
    const retryResult = deferred<ModerationAction[]>();
    listHistoryMock
      .mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "secret history traceback",
          path: "/api/v1/users/1001/moderation-actions",
        }),
      )
      .mockReturnValueOnce(retryResult.promise);
    renderModeration("/moderation?user_id=1001");

    const historyPanel = await screen.findByRole("region", {
      name: "Moderation history for user 1001",
    });
    expect(
      await within(historyPanel).findByText(
        "Moderation history is unavailable right now. Please try again.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/secret history traceback/),
    ).not.toBeInTheDocument();
    expect(
      await screen.findByRole("option", {
        name: "User 1001 — alice (active)",
      }),
    ).toBeInTheDocument();

    await user.click(
      within(historyPanel).getByRole("button", {
        name: "Retry moderation history",
      }),
    );

    expect(
      within(historyPanel).getByText("Loading moderation history..."),
    ).toBeInTheDocument();
    expect(listHistoryMock).toHaveBeenCalledTimes(2);

    await act(async () => {
      retryResult.resolve([makeModerationAction({ user_id: 1001 })]);
    });

    expect(
      await screen.findByRole("table", { name: "Moderation actions" }),
    ).toBeInTheDocument();
    expect(listUsersMock).toHaveBeenCalledTimes(1);
    expect(listHistoryMock).toHaveBeenCalledTimes(2);
  });
});
