import { QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { casesApi } from "../features/cases/api/casesApi";
import type { InvestigationCase } from "../features/cases/types/case";
import { ApiError, ApiNetworkError } from "../lib/api/apiError";
import { createQueryClient } from "../lib/query/queryClient";
import { CaseManagementPage } from "../pages/CaseManagementPage";
import { deferred } from "./testAuth";
import { makeCase } from "./testFixtures";

const globalCss = readFileSync(
  resolve(process.cwd(), "src/styles/global.css"),
  "utf8",
);

vi.mock("../features/cases/api/casesApi", () => ({
  casesApi: {
    listCases: vi.fn(),
    getCase: vi.fn(),
    getCaseEvents: vi.fn(),
    createCase: vi.fn(),
    addReportToCase: vi.fn(),
  },
}));

const listCasesMock = vi.mocked(casesApi.listCases);
const createCaseMock = vi.mocked(casesApi.createCase);

function renderCases(initialEntry = "/cases") {
  const router = createMemoryRouter(
    [
      { path: "/cases", element: <CaseManagementPage /> },
      { path: "/cases/:caseId", element: <h1>Case details destination</h1> },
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
  listCasesMock.mockReset();
  listCasesMock.mockResolvedValue([]);
  createCaseMock.mockReset();
});

const CREATE_CASE_ERROR_CASES: Array<[string, unknown, string]> = [
  [
    "forbidden",
    new ApiError({
      status: 403,
      message: "raw forbidden creation detail",
      path: "/api/v1/cases",
    }),
    "You are not permitted to create investigation cases.",
  ],
  [
    "session expired",
    new ApiError({
      status: 401,
      message: "raw expired creation detail",
      path: "/api/v1/cases",
    }),
    "Your session has expired. Please sign in again.",
  ],
  [
    "not found",
    new ApiError({
      status: 404,
      message: "raw missing creation detail",
      path: "/api/v1/cases",
    }),
    "The case or report could not be found. Refresh and try again.",
  ],
  [
    "conflict",
    new ApiError({
      status: 409,
      message: "raw conflict creation detail",
      path: "/api/v1/cases",
    }),
    "The case could not be created because of a conflict. Refresh the case list and try again.",
  ],
  [
    "validation",
    new ApiError({
      status: 422,
      message: "raw validation creation detail",
      path: "/api/v1/cases",
    }),
    "The case details could not be validated. Check the entered information and try again.",
  ],
  [
    "network",
    new ApiNetworkError("/api/v1/cases", "Failed to fetch creation secret"),
    "Unable to reach the server. Check your connection and try again.",
  ],
  [
    "unexpected",
    new Error("unexpected creation secret"),
    "The case could not be created. Please try again.",
  ],
];

describe("CaseManagementPage", () => {
  it("shows a loading state while cases are pending", () => {
    const pendingCases = deferred<InvestigationCase[]>();
    listCasesMock.mockReturnValueOnce(pendingCases.promise);
    renderCases();

    expect(
      screen.getByRole("heading", { level: 1, name: "Case Management" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Loading cases" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Fetching cases from the server..."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refreshing cases..." })).toBeDisabled();
    expect(
      screen.queryByRole("table", { name: "Investigation cases" }),
    ).not.toBeInTheDocument();
  });

  it("renders an accessible case table with every required field and link", async () => {
    listCasesMock.mockResolvedValueOnce([
      makeCase({
        id: 456,
        title: "Coordinated harassment review",
        description: "Investigate linked reports involving the same accounts.",
        status: "investigating",
        priority: "high",
        assigned_moderator_id: 2002,
        created_by_moderator_id: 2001,
        created_at: "2026-08-12T09:00:00Z",
        updated_at: "2026-08-13T14:15:00Z",
      }),
    ]);
    renderCases();

    const region = await screen.findByRole("region", { name: "Cases table" });
    expect(region).toHaveAttribute("tabindex", "0");
    const table = within(region).getByRole("table", {
      name: "Investigation cases",
    });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual([
      "Case ID",
      "Title",
      "Description",
      "Status",
      "Priority",
      "Assigned moderator ID",
      "Created by moderator ID",
      "Created",
      "Updated",
    ]);

    const link = within(table).getByRole("link", { name: "View case 456" });
    expect(link).toHaveAttribute("href", "/cases/456");
    expect(link).toHaveTextContent("456");

    const row = link.closest("tr");
    expect(row).not.toBeNull();
    const cells = within(row as HTMLTableRowElement).getAllByRole("cell");
    expect(cells).toHaveLength(9);
    expect(cells[1]).toHaveTextContent("Coordinated harassment review");
    expect(cells[2]).toHaveTextContent(
      "Investigate linked reports involving the same accounts.",
    );
    expect(within(cells[3]).getByText("Investigating")).toHaveClass("badge--info");
    expect(within(cells[4]).getByText("High")).toHaveClass("badge--warning");
    expect(cells[5]).toHaveTextContent("2002");
    expect(cells[6]).toHaveTextContent("2001");
    const times = (row as HTMLTableRowElement).querySelectorAll("time");
    expect(times).toHaveLength(2);
    expect(times[0]).toHaveAttribute("datetime", "2026-08-12T09:00:00Z");
    expect(times[0]?.textContent).not.toBe("2026-08-12T09:00:00Z");
    expect(times[1]).toHaveAttribute("datetime", "2026-08-13T14:15:00Z");
  });

  it("renders unassigned moderators and a safe fallback for missing descriptions", async () => {
    listCasesMock.mockResolvedValueOnce([
      makeCase({
        id: 457,
        description: null,
        assigned_moderator_id: null,
      }),
    ]);
    renderCases();

    const table = await screen.findByRole("table", {
      name: "Investigation cases",
    });
    const row = within(table)
      .getByRole("link", { name: "View case 457" })
      .closest("tr") as HTMLTableRowElement;
    const cells = within(row).getAllByRole("cell");
    expect(cells[2]).toHaveTextContent("No description");
    expect(cells[5]).toHaveTextContent("Unassigned");
  });

  it.each([
    ["open", "Open", "badge--info", "normal", "Normal", "badge--info"],
    ["investigating", "Investigating", "badge--info", "high", "High", "badge--warning"],
    ["pending_review", "Pending review", "badge--warning", "critical", "Critical", "badge--danger"],
    ["resolved", "Resolved", "badge--success", "low", "Low", "badge--neutral"],
    ["closed", "Closed", "badge--neutral", "normal", "Normal", "badge--info"],
  ] as const)(
    "renders status %s and priority %s as labeled badges",
    async (status, statusLabel, statusTone, priority, priorityLabel, priorityTone) => {
      listCasesMock.mockResolvedValueOnce([
        makeCase({ id: 500, status, priority }),
      ]);
      renderCases();

      const table = await screen.findByRole("table", {
        name: "Investigation cases",
      });
      const row = within(table)
        .getByRole("link", { name: "View case 500" })
        .closest("tr") as HTMLTableRowElement;
      const statusBadge = within(row).getByText(statusLabel);
      const priorityBadge = within(row).getByText(priorityLabel);
      expect(statusBadge).toHaveClass(statusTone);
      expect(statusBadge).toHaveAttribute("data-status", status);
      expect(priorityBadge).toHaveClass(priorityTone);
      expect(priorityBadge).toHaveAttribute("data-priority", priority);
    },
  );

  it("preserves the newest-first order returned by the cases endpoint", async () => {
    listCasesMock.mockResolvedValueOnce([
      makeCase({ id: 30, created_at: "2026-08-14T12:00:00Z" }),
      makeCase({ id: 20, created_at: "2026-08-13T12:00:00Z" }),
      makeCase({ id: 10, created_at: "2026-08-12T12:00:00Z" }),
    ]);
    renderCases();

    const table = await screen.findByRole("table", {
      name: "Investigation cases",
    });
    expect(
      within(table)
        .getAllByRole("link")
        .map((link) => link.getAttribute("aria-label")),
    ).toEqual(["View case 30", "View case 20", "View case 10"]);
    expect(
      within(table)
        .getAllByRole("row")
        .slice(1)
        .map((row) => within(row).getAllByRole("cell")[0].textContent),
    ).toEqual(["30", "20", "10"]);
  });

  it("shows an empty state when there are no cases", async () => {
    renderCases();

    expect(
      await screen.findByRole("heading", { level: 2, name: "No cases yet" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("There are no investigation cases right now."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("table", { name: "Investigation cases" }),
    ).not.toBeInTheDocument();
  });

  it("shows a safe error state and retries loading cases", async () => {
    const user = userEvent.setup();
    const retryCases = deferred<InvestigationCase[]>();
    listCasesMock
      .mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "database traceback details",
          path: "/api/v1/cases",
        }),
      )
      .mockReturnValueOnce(retryCases.promise);
    renderCases();

    expect(
      await screen.findByRole("heading", { level: 2, name: "Unable to load cases" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Cases are unavailable right now. Check your connection and try again.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/database traceback/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect(
      screen.getByRole("heading", { level: 2, name: "Loading cases" }),
    ).toBeInTheDocument();
    expect(listCasesMock).toHaveBeenCalledTimes(2);

    await act(async () => {
      retryCases.resolve([makeCase({ id: 456 })]);
    });

    expect(
      await screen.findByRole("table", { name: "Investigation cases" }),
    ).toBeInTheDocument();
  });

  it("shows a network-specific error message when cases cannot be reached", async () => {
    listCasesMock.mockRejectedValueOnce(
      new ApiNetworkError("/api/v1/cases"),
    );
    renderCases();

    expect(
      await screen.findByText(
        "Unable to reach the server. Check your connection and try again.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/TypeError/)).not.toBeInTheDocument();
  });

  it("refreshes cases manually and updates the table", async () => {
    const user = userEvent.setup();
    const refreshedCases = deferred<InvestigationCase[]>();
    listCasesMock
      .mockResolvedValueOnce([
        makeCase({ id: 456, title: "Initial case title" }),
      ])
      .mockReturnValueOnce(refreshedCases.promise);
    renderCases();

    await screen.findByText("Initial case title");
    const refreshButton = screen.getByRole("button", { name: "Refresh cases" });
    expect(refreshButton).toBeEnabled();

    await user.click(refreshButton);

    await waitFor(() => {
      expect(listCasesMock).toHaveBeenCalledTimes(2);
    });
    expect(
      screen.getByRole("button", { name: "Refreshing cases..." }),
    ).toBeDisabled();
    expect(screen.getByText("Initial case title")).toBeInTheDocument();

    await act(async () => {
      refreshedCases.resolve([
        makeCase({ id: 457, title: "Refreshed case title" }),
      ]);
    });

    expect(await screen.findByText("Refreshed case title")).toBeInTheDocument();
    expect(screen.queryByText("Initial case title")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh cases" })).toBeEnabled();
  });

  it("navigates to a case details route through its table link", async () => {
    const user = userEvent.setup();
    listCasesMock.mockResolvedValueOnce([makeCase({ id: 456 })]);
    const { router } = renderCases();

    const link = await screen.findByRole("link", { name: "View case 456" });
    expect(link).toHaveAttribute("href", "/cases/456");

    await user.click(link);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/cases/456");
    });
    expect(
      screen.getByRole("heading", { name: "Case details destination" }),
    ).toBeInTheDocument();
  });

  it("exposes only create-case and refresh controls without assignment or status mutations", async () => {
    listCasesMock.mockResolvedValueOnce([makeCase({ id: 456 })]);
    renderCases();

    await screen.findByRole("table", { name: "Investigation cases" });
    const form = screen.getByRole("form", {
      name: "Create investigation case",
    });
    expect(
      within(form).getByRole("button", { name: "Create case" }),
    ).toBeEnabled();
    expect(screen.getByRole("button", { name: "Refresh cases" })).toBeEnabled();
    expect(
      screen.queryByRole("button", {
        name: /assign|unassign|update|delete|remove|status/i,
      }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole("form")).toHaveLength(1);
    expect(screen.getAllByRole("combobox")).toHaveLength(1);
    expect(screen.getAllByRole("textbox")).toHaveLength(2);
  });

  it("shows safe timestamp fallbacks for malformed case timestamps", async () => {
    listCasesMock.mockResolvedValueOnce([
      makeCase({
        id: 456,
        created_at: "not-a-timestamp",
        updated_at: "",
      }),
    ]);
    renderCases();

    const table = await screen.findByRole("table", {
      name: "Investigation cases",
    });
    const row = within(table)
      .getByRole("link", { name: "View case 456" })
      .closest("tr") as HTMLTableRowElement;
    expect(within(row).getAllByText("Timestamp unavailable")).toHaveLength(2);
  });

  it("wraps long unbroken case titles and descriptions inside their cells", () => {
    const declarationsFor = (selector: string) => {
      const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const match = globalCss.match(
        new RegExp(`${escapedSelector}\\s*\\{([^}]*)\\}`),
      );
      return match?.[1] ?? "";
    };

    expect(declarationsFor(".case-table__title")).toMatch(
      /overflow-wrap:\s*anywhere/,
    );
    expect(declarationsFor(".case-table__title")).toMatch(
      /min-width:\s*180px/,
    );
    expect(declarationsFor(".case-table__description")).toMatch(
      /overflow-wrap:\s*anywhere/,
    );
  });

  it("renders an accessible create-case form with labeled fields and supported priorities", async () => {
    renderCases();

    expect(
      await screen.findByRole("heading", { level: 2, name: "Create case" }),
    ).toBeInTheDocument();
    const form = screen.getByRole("form", {
      name: "Create investigation case",
    });
    const title = within(form).getByLabelText("Title");
    const priority = within(form).getByLabelText("Priority");
    const description = within(form).getByLabelText("Description (optional)");

    expect(title).toBeRequired();
    expect(title).toHaveValue("");
    expect(priority).toBeRequired();
    expect(priority).toHaveValue("normal");
    expect(
      within(priority)
        .getAllByRole("option")
        .map((option) => [
          (option as HTMLOptionElement).value,
          option.textContent,
        ]),
    ).toEqual([
      ["low", "Low"],
      ["normal", "Normal"],
      ["high", "High"],
      ["critical", "Critical"],
    ]);
    expect(description).not.toBeRequired();
    expect(description).toHaveValue("");
    expect(
      within(form).getByRole("button", { name: "Create case" }),
    ).toBeEnabled();
  });

  it.each(["", "   ", "\n\t"])(
    "rejects blank case title %j before mutation and marks only the title invalid",
    async (titleValue) => {
      const user = userEvent.setup();
      renderCases();

      const form = await screen.findByRole("form", {
        name: "Create investigation case",
      });
      const title = within(form).getByLabelText("Title");
      const priority = within(form).getByLabelText("Priority");
      const description = within(form).getByLabelText("Description (optional)");

      fireEvent.change(title, { target: { value: titleValue } });
      await user.click(
        within(form).getByRole("button", { name: "Create case" }),
      );

      expect(createCaseMock).not.toHaveBeenCalled();
      expect(title).toHaveAttribute("aria-invalid", "true");
      expect(title).toHaveAttribute(
        "aria-describedby",
        "case-create-title-error",
      );
      const titleError = within(form).getByText("Enter a case title.");
      expect(titleError).toHaveAttribute("id", "case-create-title-error");
      expect(titleError).toHaveAttribute("role", "alert");
      expect(within(form).getAllByRole("alert")).toEqual([titleError]);
      expect(priority).not.toHaveAttribute("aria-invalid");
      expect(priority).not.toHaveAttribute("aria-describedby");
      expect(description).not.toHaveAttribute("aria-invalid");
      expect(description).not.toHaveAttribute("aria-describedby");

      fireEvent.change(title, { target: { value: "Recovered title" } });
      expect(title).not.toHaveAttribute("aria-invalid");
      expect(title).not.toHaveAttribute("aria-describedby");
      expect(within(form).queryByText("Enter a case title.")).toBeNull();
    },
  );

  it("prevents duplicate creation while pending and navigates only after success", async () => {
    const user = userEvent.setup();
    const pendingCreation = deferred<InvestigationCase>();
    createCaseMock.mockReturnValueOnce(pendingCreation.promise);
    const { router } = renderCases();

    const form = await screen.findByRole("form", {
      name: "Create investigation case",
    });
    const title = within(form).getByLabelText("Title");
    const priority = within(form).getByLabelText("Priority");
    const description = within(form).getByLabelText("Description (optional)");

    fireEvent.change(title, {
      target: { value: "Coordinated synthetic case" },
    });
    fireEvent.change(priority, { target: { value: "high" } });
    fireEvent.change(description, { target: { value: "   " } });
    await user.click(
      within(form).getByRole("button", { name: "Create case" }),
    );

    await waitFor(() => {
      expect(createCaseMock).toHaveBeenCalledTimes(1);
    });
    expect(createCaseMock).toHaveBeenCalledWith({
      title: "Coordinated synthetic case",
      priority: "high",
    });
    expect(createCaseMock.mock.calls[0][0]).not.toHaveProperty("description");
    expect(form).toHaveAttribute("aria-busy", "true");
    expect(
      within(form).getByRole("button", { name: "Creating case..." }),
    ).toBeDisabled();
    expect(within(form).getByRole("status")).toHaveTextContent(
      "Creating case...",
    );
    expect(router.state.location.pathname).toBe("/cases");

    fireEvent.submit(form);
    fireEvent.click(
      within(form).getByRole("button", { name: "Creating case..." }),
    );
    expect(createCaseMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      pendingCreation.resolve(
        makeCase({
          id: 780,
          title: "Coordinated synthetic case",
          priority: "high",
          description: null,
        }),
      );
    });

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/cases/780");
    });
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Case details destination",
      }),
    ).toBeInTheDocument();
    expect(createCaseMock).toHaveBeenCalledTimes(1);
  });

  it("preserves a nonblank optional description in the create request", async () => {
    const user = userEvent.setup();
    const descriptionValue = "  Preserve surrounding description spaces  ";
    createCaseMock.mockResolvedValueOnce(
      makeCase({ id: 781, description: descriptionValue }),
    );
    const { router } = renderCases();

    const form = await screen.findByRole("form", {
      name: "Create investigation case",
    });
    fireEvent.change(within(form).getByLabelText("Title"), {
      target: { value: "  Case title with surrounding spaces  " },
    });
    fireEvent.change(within(form).getByLabelText("Priority"), {
      target: { value: "critical" },
    });
    fireEvent.change(within(form).getByLabelText("Description (optional)"), {
      target: { value: descriptionValue },
    });
    await user.click(
      within(form).getByRole("button", { name: "Create case" }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/cases/781");
    });
    expect(createCaseMock).toHaveBeenCalledWith({
      title: "  Case title with surrounding spaces  ",
      priority: "critical",
      description: descriptionValue,
    });
  });

  it.each(CREATE_CASE_ERROR_CASES)(
    "preserves inputs and shows a safe error for a %s creation failure",
    async (_label, failure, expectedMessage) => {
      const user = userEvent.setup();
      createCaseMock.mockRejectedValueOnce(failure);
      const { router } = renderCases();

      const form = await screen.findByRole("form", {
        name: "Create investigation case",
      });
      const title = within(form).getByLabelText("Title");
      const priority = within(form).getByLabelText("Priority");
      const description = within(form).getByLabelText(
        "Description (optional)",
      );

      fireEvent.change(title, { target: { value: "Failed case title" } });
      fireEvent.change(priority, { target: { value: "critical" } });
      fireEvent.change(description, {
        target: { value: "Draft description to preserve" },
      });
      await user.click(
        within(form).getByRole("button", { name: "Create case" }),
      );

      const alert = await within(form).findByRole("alert");
      expect(alert).toHaveAttribute("id", "case-create-error");
      expect(alert).toHaveTextContent(expectedMessage);
      expect(title).toHaveValue("Failed case title");
      expect(priority).toHaveValue("critical");
      expect(description).toHaveValue("Draft description to preserve");
      for (const control of [title, priority, description]) {
        expect(control).not.toHaveAttribute("aria-invalid");
        expect(control).not.toHaveAttribute("aria-describedby");
      }
      expect(within(form).queryByText("Enter a case title.")).toBeNull();
      expect(router.state.location.pathname).toBe("/cases");
      expect(createCaseMock).toHaveBeenCalledTimes(1);
      const rawDetail = failure instanceof Error ? failure.message : "";
      if (rawDetail) {
        expect(document.body.textContent ?? "").not.toContain(rawDetail);
      }
    },
  );
});
