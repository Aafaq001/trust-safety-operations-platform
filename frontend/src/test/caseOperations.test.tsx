import { QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { casesApi } from "../features/cases/api/casesApi";
import { moderatorsApi } from "../features/moderators/api/moderatorsApi";
import { ApiError, ApiNetworkError } from "../lib/api/apiError";
import { createQueryClient } from "../lib/query/queryClient";
import { queryKeys } from "../lib/query/queryKeys";
import { CaseDetailsPage } from "../pages/CaseDetailsPage";
import { TEST_MODERATOR, deferred } from "./testAuth";
import { makeCase, makeCaseEvent, TEST_CASE_EVENT } from "./testFixtures";

vi.mock("../features/cases/api/casesApi", () => ({
  casesApi: {
    listCases: vi.fn(),
    getCase: vi.fn(),
    getCaseEvents: vi.fn(),
    createCase: vi.fn(),
    addReportToCase: vi.fn(),
    assignCase: vi.fn(),
    unassignCase: vi.fn(),
    updateCaseStatus: vi.fn(),
    updateCasePriority: vi.fn(),
  },
}));

vi.mock("../features/moderators/api/moderatorsApi", () => ({
  moderatorsApi: {
    listModerators: vi.fn(),
  },
}));

const getCaseMock = vi.mocked(casesApi.getCase);
const getCaseEventsMock = vi.mocked(casesApi.getCaseEvents);
const assignCaseMock = vi.mocked(casesApi.assignCase);
const unassignCaseMock = vi.mocked(casesApi.unassignCase);
const updateCaseStatusMock = vi.mocked(casesApi.updateCaseStatus);
const updateCasePriorityMock = vi.mocked(casesApi.updateCasePriority);
const listModeratorsMock = vi.mocked(moderatorsApi.listModerators);

const ACTIVE_MODERATOR = TEST_MODERATOR;
const SECOND_ACTIVE_MODERATOR = {
  ...TEST_MODERATOR,
  id: 2002,
  username: "mod_daniel",
  display_name: "Daniel Diaz",
  email: "daniel.diaz@example.com",
};
const INACTIVE_MODERATOR = {
  ...TEST_MODERATOR,
  id: 2003,
  username: "mod_inactive",
  display_name: "Inez Inactive",
  email: "inez.inactive@example.com",
  is_active: false,
};

const RAW_ERROR_DETAIL =
  "Synthetic raw server detail that must stay hidden from the interface.";
const SESSION_EXPIRED_MESSAGE =
  "Your session has expired. Please sign in again.";
const NETWORK_ERROR_MESSAGE =
  "Unable to reach the server. Check your connection and try again.";

function renderDetails(initialEntry = "/cases/456") {
  const router = createMemoryRouter(
    [
      { path: "/cases/:caseId", element: <CaseDetailsPage /> },
      { path: "/cases", element: <h1>Case management destination</h1> },
      { path: "/reports/:reportId", element: <h1>Report details destination</h1> },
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

async function openCaseForms() {
  const view = renderDetails();
  const assignForm = await screen.findByRole("form", {
    name: "Assign case 456",
  });
  const unassignForm = screen.getByRole("form", {
    name: "Unassign case 456",
  });
  const statusForm = screen.getByRole("form", {
    name: "Update status for case 456",
  });
  const priorityForm = screen.getByRole("form", {
    name: "Update priority for case 456",
  });
  return { ...view, assignForm, unassignForm, statusForm, priorityForm };
}

function getSummaryValue(label: string): string {
  const summary = screen.getByRole("region", { name: "Case information" });
  const term = within(summary).getByText(label);
  return term.nextElementSibling?.textContent?.trim() ?? "";
}

function expectNoAriaInvalidControls() {
  for (const combobox of screen.getAllByRole("combobox")) {
    expect(combobox).not.toHaveAttribute("aria-invalid");
    expect(combobox).not.toHaveAttribute("aria-describedby");
  }
}

interface ErrorScenario {
  name: string;
  createError: () => unknown;
  expectedMessage: string;
}

const ASSIGNMENT_ERROR_SCENARIOS: ErrorScenario[] = [
  {
    name: "session expiry",
    createError: () =>
      new ApiError({
        status: 401,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/assignment",
      }),
    expectedMessage: SESSION_EXPIRED_MESSAGE,
  },
  {
    name: "not found",
    createError: () =>
      new ApiError({
        status: 404,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/assignment",
      }),
    expectedMessage:
      "The case or selected moderator could not be found. Refresh and try again.",
  },
  {
    name: "conflict",
    createError: () =>
      new ApiError({
        status: 409,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/assignment",
      }),
    expectedMessage:
      "The requested assignment conflicts with the case's current state. Refresh the case and try again.",
  },
  {
    name: "validation",
    createError: () =>
      new ApiError({
        status: 422,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/assignment",
      }),
    expectedMessage:
      "The selected assignment target could not be validated. Choose a moderator and try again.",
  },
  {
    name: "network",
    createError: () =>
      new ApiNetworkError(
        "/api/v1/cases/456/assignment",
        RAW_ERROR_DETAIL,
      ),
    expectedMessage: NETWORK_ERROR_MESSAGE,
  },
  {
    name: "unexpected",
    createError: () => new Error(RAW_ERROR_DETAIL),
    expectedMessage: "The case could not be assigned. Please try again.",
  },
];

const UNASSIGNMENT_ERROR_SCENARIOS: ErrorScenario[] = [
  {
    name: "session expiry",
    createError: () =>
      new ApiError({
        status: 401,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/assignment",
      }),
    expectedMessage: SESSION_EXPIRED_MESSAGE,
  },
  {
    name: "forbidden",
    createError: () =>
      new ApiError({
        status: 403,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/assignment",
      }),
    expectedMessage: "You are not permitted to unassign this case.",
  },
  {
    name: "not found",
    createError: () =>
      new ApiError({
        status: 404,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/assignment",
      }),
    expectedMessage: "The case could not be found. Refresh and try again.",
  },
  {
    name: "conflict",
    createError: () =>
      new ApiError({
        status: 409,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/assignment",
      }),
    expectedMessage:
      "The case could not be unassigned because of a conflict. Refresh the case and try again.",
  },
  {
    name: "validation",
    createError: () =>
      new ApiError({
        status: 422,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/assignment",
      }),
    expectedMessage:
      "The unassignment request could not be validated. Refresh the case and try again.",
  },
  {
    name: "network",
    createError: () =>
      new ApiNetworkError(
        "/api/v1/cases/456/assignment",
        RAW_ERROR_DETAIL,
      ),
    expectedMessage: NETWORK_ERROR_MESSAGE,
  },
  {
    name: "unexpected",
    createError: () => new Error(RAW_ERROR_DETAIL),
    expectedMessage: "The case could not be unassigned. Please try again.",
  },
];

const STATUS_ERROR_SCENARIOS: ErrorScenario[] = [
  {
    name: "session expiry",
    createError: () =>
      new ApiError({
        status: 401,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/status",
      }),
    expectedMessage: SESSION_EXPIRED_MESSAGE,
  },
  {
    name: "forbidden",
    createError: () =>
      new ApiError({
        status: 403,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/status",
      }),
    expectedMessage: "You are not permitted to update this case's status.",
  },
  {
    name: "not found",
    createError: () =>
      new ApiError({
        status: 404,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/status",
      }),
    expectedMessage: "The case could not be found. Refresh and try again.",
  },
  {
    name: "conflict",
    createError: () =>
      new ApiError({
        status: 409,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/status",
      }),
    expectedMessage:
      "The requested status change conflicts with the case's current state. Refresh the case and try again.",
  },
  {
    name: "validation",
    createError: () =>
      new ApiError({
        status: 422,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/status",
      }),
    expectedMessage:
      "The selected status could not be validated. Choose a status and try again.",
  },
  {
    name: "network",
    createError: () =>
      new ApiNetworkError("/api/v1/cases/456/status", RAW_ERROR_DETAIL),
    expectedMessage: NETWORK_ERROR_MESSAGE,
  },
  {
    name: "unexpected",
    createError: () => new Error(RAW_ERROR_DETAIL),
    expectedMessage: "The case status could not be updated. Please try again.",
  },
];

const PRIORITY_ERROR_SCENARIOS: ErrorScenario[] = [
  {
    name: "session expiry",
    createError: () =>
      new ApiError({
        status: 401,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/priority",
      }),
    expectedMessage: SESSION_EXPIRED_MESSAGE,
  },
  {
    name: "forbidden",
    createError: () =>
      new ApiError({
        status: 403,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/priority",
      }),
    expectedMessage: "You are not permitted to update this case's priority.",
  },
  {
    name: "not found",
    createError: () =>
      new ApiError({
        status: 404,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/priority",
      }),
    expectedMessage: "The case could not be found. Refresh and try again.",
  },
  {
    name: "conflict",
    createError: () =>
      new ApiError({
        status: 409,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/priority",
      }),
    expectedMessage:
      "The requested priority change conflicts with the case's current state. Refresh the case and try again.",
  },
  {
    name: "validation",
    createError: () =>
      new ApiError({
        status: 422,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/priority",
      }),
    expectedMessage:
      "The selected priority could not be validated. Choose a priority and try again.",
  },
  {
    name: "network",
    createError: () =>
      new ApiNetworkError("/api/v1/cases/456/priority", RAW_ERROR_DETAIL),
    expectedMessage: NETWORK_ERROR_MESSAGE,
  },
  {
    name: "unexpected",
    createError: () => new Error(RAW_ERROR_DETAIL),
    expectedMessage: "The case priority could not be updated. Please try again.",
  },
];

beforeEach(() => {
  getCaseMock.mockReset();
  getCaseEventsMock.mockReset();
  assignCaseMock.mockReset();
  unassignCaseMock.mockReset();
  updateCaseStatusMock.mockReset();
  updateCasePriorityMock.mockReset();
  listModeratorsMock.mockReset();

  getCaseMock.mockResolvedValue(makeCase());
  getCaseEventsMock.mockResolvedValue([TEST_CASE_EVENT]);
  listModeratorsMock.mockResolvedValue([
    ACTIVE_MODERATOR,
    SECOND_ACTIVE_MODERATOR,
  ]);
});

describe("case assignment controls", () => {
  it("lists only active moderators with display name, username, and ID and marks the current assignee", async () => {
    getCaseMock.mockResolvedValue(makeCase({ assigned_moderator_id: 2001 }));
    listModeratorsMock.mockResolvedValue([
      ACTIVE_MODERATOR,
      INACTIVE_MODERATOR,
      SECOND_ACTIVE_MODERATOR,
    ]);
    const { assignForm } = await openCaseForms();

    const targetSelect = (await within(assignForm).findByLabelText(
      "Assignment target",
    )) as HTMLSelectElement;
    const options = within(targetSelect).getAllByRole("option");
    expect(options).toHaveLength(3);
    expect(options[0]).toHaveTextContent("Select an active moderator");
    expect(options[1].textContent).toContain(
      "Sarah Khan (mod_sarah) — ID 2001",
    );
    expect(options[1].textContent).toContain("(current)");
    expect(options[2].textContent).toContain(
      "Daniel Diaz (mod_daniel) — ID 2002",
    );
    expect(
      within(targetSelect).queryByRole("option", { name: /Inez Inactive/ }),
    ).toBeNull();
    expect(getSummaryValue("Assigned moderator ID")).toBe("2001");
  });

  it("distinguishes an inactive current assignee without hiding it or offering it as a target", async () => {
    getCaseMock.mockResolvedValue(makeCase({ assigned_moderator_id: 2003 }));
    listModeratorsMock.mockResolvedValue([
      ACTIVE_MODERATOR,
      INACTIVE_MODERATOR,
    ]);
    const { assignForm } = await openCaseForms();

    const targetSelect = (await within(assignForm).findByLabelText(
      "Assignment target",
    )) as HTMLSelectElement;
    expect(assignForm).toHaveTextContent(
      "Current assignee Inez Inactive (mod_inactive) — ID 2003 is inactive and is not available as a new assignment target.",
    );
    expect(getSummaryValue("Assigned moderator ID")).toBe("2003");
    expect(
      within(targetSelect).queryByRole("option", { name: /Inez Inactive/ }),
    ).toBeNull();
    expect(
      within(targetSelect).getByRole("option", {
        name: "Sarah Khan (mod_sarah) — ID 2001",
      }),
    ).toBeInTheDocument();
  });

  it("shows an empty active state when no moderators are active", async () => {
    getCaseMock.mockResolvedValue(makeCase({ assigned_moderator_id: 2003 }));
    listModeratorsMock.mockResolvedValue([INACTIVE_MODERATOR]);
    const { assignForm, unassignForm } = await openCaseForms();

    await waitFor(() => {
      expect(assignForm).toHaveTextContent(
        "No active moderators are available for assignment.",
      );
    });
    expect(assignForm).toHaveTextContent(
      "Current assignee Inez Inactive (mod_inactive) — ID 2003 is inactive and is not available as a new assignment target.",
    );
    expect(
      within(assignForm).queryByRole("combobox", {
        name: "Assignment target",
      }),
    ).toBeNull();
    expect(
      within(assignForm).queryByRole("button", { name: "Assign case" }),
    ).toBeNull();
    expect(
      within(unassignForm).getByRole("button", { name: "Unassign case" }),
    ).toBeEnabled();
  });

  it("shows loading moderators while keeping unassignment usable", async () => {
    const pendingModerators = deferred<typeof ACTIVE_MODERATOR[]>();
    listModeratorsMock.mockReturnValueOnce(pendingModerators.promise);
    const { assignForm, unassignForm } = await openCaseForms();

    expect(within(assignForm).getByRole("status")).toHaveTextContent(
      "Loading moderators...",
    );
    expect(
      within(assignForm).queryByRole("combobox", {
        name: "Assignment target",
      }),
    ).toBeNull();
    expect(
      within(assignForm).queryByRole("button", { name: "Assign case" }),
    ).toBeNull();
    expect(
      within(unassignForm).getByRole("button", { name: "Unassign case" }),
    ).toBeEnabled();

    await act(async () => {
      pendingModerators.resolve([ACTIVE_MODERATOR]);
    });
    expect(
      await within(assignForm).findByLabelText("Assignment target"),
    ).toBeInTheDocument();
    expect(
      within(assignForm).queryByText("Loading moderators..."),
    ).toBeNull();
  });

  it("shows a safe moderator loading error distinct from an empty list and retries", async () => {
    listModeratorsMock
      .mockRejectedValueOnce(
        new ApiNetworkError("/api/v1/moderators", RAW_ERROR_DETAIL),
      )
      .mockResolvedValueOnce([ACTIVE_MODERATOR, SECOND_ACTIVE_MODERATOR]);
    const { assignForm } = await openCaseForms();

    const alert = await within(assignForm).findByRole("alert");
    expect(alert).toHaveTextContent(
      "Unable to reach the server while loading moderators. Check your connection and try again.",
    );
    expect(document.body.textContent ?? "").not.toContain(RAW_ERROR_DETAIL);
    expect(assignForm).not.toHaveTextContent(
      "No active moderators are available for assignment.",
    );
    expect(
      within(assignForm).queryByRole("combobox", {
        name: "Assignment target",
      }),
    ).toBeNull();
    const retryButton = within(assignForm).getByRole("button", {
      name: "Retry moderators",
    });
    expect(retryButton).toBeEnabled();

    fireEvent.click(retryButton);
    expect(
      await within(assignForm).findByRole("option", {
        name: "Daniel Diaz (mod_daniel) — ID 2002",
      }),
    ).toBeInTheDocument();
    expect(listModeratorsMock).toHaveBeenCalledTimes(2);
    expect(within(assignForm).queryByRole("alert")).toBeNull();
    expect(
      within(assignForm).queryByRole("button", { name: "Retry moderators" }),
    ).toBeNull();
  });

  it("shows a safe generic moderator error for unexpected failures", async () => {
    listModeratorsMock.mockRejectedValueOnce(new Error(RAW_ERROR_DETAIL));
    const { assignForm } = await openCaseForms();

    const alert = await within(assignForm).findByRole("alert");
    expect(alert).toHaveTextContent(
      "Moderators could not be loaded. Please try again.",
    );
    expect(document.body.textContent ?? "").not.toContain(RAW_ERROR_DETAIL);
    expect(assignForm).not.toHaveTextContent(
      "No active moderators are available for assignment.",
    );
  });

  it("validates a blank assignment target locally without calling the API", async () => {
    const { assignForm, statusForm, priorityForm } = await openCaseForms();
    const targetSelect = (await within(assignForm).findByLabelText(
      "Assignment target",
    )) as HTMLSelectElement;

    fireEvent.click(
      within(assignForm).getByRole("button", { name: "Assign case" }),
    );
    expect(assignCaseMock).not.toHaveBeenCalled();
    const alert = within(assignForm).getByRole("alert");
    expect(alert).toHaveAttribute("id", "case-assignment-target-error");
    expect(alert).toHaveTextContent("Select a moderator to assign.");
    expect(targetSelect).toHaveAttribute("aria-invalid", "true");
    expect(targetSelect).toHaveAttribute(
      "aria-describedby",
      "case-assignment-target-error",
    );
    expect(
      within(statusForm).getByLabelText("New status"),
    ).not.toHaveAttribute("aria-invalid");
    expect(
      within(priorityForm).getByLabelText("New priority"),
    ).not.toHaveAttribute("aria-invalid");

    fireEvent.change(targetSelect, { target: { value: "2001" } });
    expect(within(assignForm).queryByRole("alert")).toBeNull();
    expect(targetSelect).not.toHaveAttribute("aria-invalid");
    expect(targetSelect).not.toHaveAttribute("aria-describedby");
  });

  it("prevents duplicate assignment submissions and refreshes the summary and activity after success", async () => {
    const initialCase = makeCase({
      assigned_moderator_id: null,
      updated_at: "2026-08-12T09:00:00Z",
    });
    const updatedCase = makeCase({
      assigned_moderator_id: 2002,
      updated_at: "2026-08-18T12:00:00Z",
    });
    const assignmentEvent = makeCaseEvent({
      id: 912,
      case_id: 456,
      event_type: "case_assigned",
      details: {
        previous_assigned_moderator_id: null,
        assigned_moderator_id: 2002,
      },
      created_at: "2026-08-18T12:00:00Z",
    });
    getCaseMock.mockReset();
    getCaseMock
      .mockResolvedValueOnce(initialCase)
      .mockResolvedValue(updatedCase);
    getCaseEventsMock.mockReset();
    getCaseEventsMock
      .mockResolvedValueOnce([TEST_CASE_EVENT])
      .mockResolvedValue([TEST_CASE_EVENT, assignmentEvent]);
    const pendingAssignment = deferred<typeof updatedCase>();
    assignCaseMock.mockReturnValueOnce(pendingAssignment.promise);
    const { assignForm } = await openCaseForms();

    const targetSelect = (await within(assignForm).findByLabelText(
      "Assignment target",
    )) as HTMLSelectElement;
    fireEvent.change(targetSelect, { target: { value: "2002" } });
    fireEvent.click(
      within(assignForm).getByRole("button", { name: "Assign case" }),
    );

    await waitFor(() => {
      expect(assignCaseMock).toHaveBeenCalledTimes(1);
    });
    expect(assignCaseMock).toHaveBeenCalledWith(456, {
      target_moderator_id: 2002,
    });
    await waitFor(() => {
      expect(
        within(assignForm).getByRole("button", { name: "Assigning case..." }),
      ).toBeDisabled();
    });
    expect(assignForm).toHaveAttribute("aria-busy", "true");
    expect(targetSelect).toBeDisabled();
    expect(within(assignForm).getByRole("status")).toHaveTextContent(
      "Assigning case...",
    );
    fireEvent.submit(assignForm);
    expect(assignCaseMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      pendingAssignment.resolve(updatedCase);
    });
    expect(await within(assignForm).findByRole("status")).toHaveTextContent(
      "Case 456 assigned to Daniel Diaz (mod_daniel, ID 2002).",
    );
    expect(assignForm).toHaveAttribute("aria-busy", "false");
    expect(targetSelect).toHaveValue("");
    expect(targetSelect).toBeEnabled();

    await waitFor(() => {
      expect(getCaseMock).toHaveBeenCalledTimes(2);
      expect(getCaseEventsMock).toHaveBeenCalledTimes(2);
    });
    expect(getSummaryValue("Assigned moderator ID")).toBe("2002");
    const activityRegion = screen.getByRole("region", {
      name: "Case activity",
    });
    const assignedEvent = await within(activityRegion).findByRole("article", {
      name: "Case event 912: Case assigned",
    });
    expect(within(assignedEvent).getByText("Previous assigned moderator ID"))
      .toBeInTheDocument();
    expect(within(assignedEvent).getByText("Assigned moderator ID"))
      .toBeInTheDocument();
    expect(within(assignedEvent).getByText("2002")).toBeInTheDocument();
  });

  it("submits any active target and surfaces a backend 403 safely without client-side role blocking", async () => {
    assignCaseMock.mockRejectedValueOnce(
      new ApiError({
        status: 403,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/assignment",
      }),
    );
    const { assignForm, queryClient } = await openCaseForms();
    const targetSelect = (await within(assignForm).findByLabelText(
      "Assignment target",
    )) as HTMLSelectElement;
    expect(
      within(targetSelect).getByRole("option", {
        name: "Daniel Diaz (mod_daniel) — ID 2002",
      }),
    ).toBeInTheDocument();

    fireEvent.change(targetSelect, { target: { value: "2002" } });
    fireEvent.click(
      within(assignForm).getByRole("button", { name: "Assign case" }),
    );

    const alert = await within(assignForm).findByRole("alert");
    expect(alert).toHaveAttribute("id", "case-assignment-error");
    expect(alert).toHaveTextContent(
      "You are not permitted to assign this case to the selected moderator.",
    );
    expect(assignCaseMock).toHaveBeenCalledWith(456, {
      target_moderator_id: 2002,
    });
    expect(document.body.textContent ?? "").not.toContain(RAW_ERROR_DETAIL);
    expect(targetSelect).toHaveValue("2002");
    expect(targetSelect).toBeEnabled();
    expect(assignForm).toHaveAttribute("aria-busy", "false");
    expect(
      within(assignForm).getByRole("button", { name: "Assign case" }),
    ).toBeEnabled();
    expect(within(assignForm).queryByRole("status")).toBeNull();
    expectNoAriaInvalidControls();
    expect(getCaseMock).toHaveBeenCalledTimes(1);
    expect(getCaseEventsMock).toHaveBeenCalledTimes(1);
    expect(
      queryClient.getQueryState(queryKeys.cases.detail(456))?.isInvalidated,
    ).toBe(false);
    expect(
      queryClient.getQueryState(queryKeys.cases.events(456))?.isInvalidated,
    ).toBe(false);
    expect(getSummaryValue("Assigned moderator ID")).toBe("Unassigned");
  });

  it.each(ASSIGNMENT_ERROR_SCENARIOS)(
    "maps $name assignment failures to safe messages without invalidating or marking controls invalid",
    async ({ createError, expectedMessage }) => {
      assignCaseMock.mockRejectedValueOnce(createError());
      const { assignForm, queryClient } = await openCaseForms();
      const targetSelect = (await within(assignForm).findByLabelText(
        "Assignment target",
      )) as HTMLSelectElement;

      fireEvent.change(targetSelect, { target: { value: "2002" } });
      fireEvent.click(
        within(assignForm).getByRole("button", { name: "Assign case" }),
      );

      const alert = await within(assignForm).findByRole("alert");
      expect(alert).toHaveTextContent(expectedMessage);
      expect(assignCaseMock).toHaveBeenCalledWith(456, {
        target_moderator_id: 2002,
      });
      expect(document.body.textContent ?? "").not.toContain(RAW_ERROR_DETAIL);
      expect(targetSelect).toHaveValue("2002");
      expect(targetSelect).toBeEnabled();
      expect(assignForm).toHaveAttribute("aria-busy", "false");
      expect(
        within(assignForm).getByRole("button", { name: "Assign case" }),
      ).toBeEnabled();
      expect(within(assignForm).queryByRole("status")).toBeNull();
      expectNoAriaInvalidControls();
      expect(getCaseMock).toHaveBeenCalledTimes(1);
      expect(getCaseEventsMock).toHaveBeenCalledTimes(1);
      expect(
        queryClient.getQueryState(queryKeys.cases.detail(456))?.isInvalidated,
      ).toBe(false);
      expect(
        queryClient.getQueryState(queryKeys.cases.events(456))?.isInvalidated,
      ).toBe(false);
    },
  );
});

describe("case unassignment controls", () => {
  it("prevents duplicate unassignment submissions independently of moderator loading and refreshes after success", async () => {
    const initialCase = makeCase({ assigned_moderator_id: 2001 });
    const updatedCase = makeCase({
      assigned_moderator_id: null,
      updated_at: "2026-08-18T12:00:00Z",
    });
    const unassignmentEvent = makeCaseEvent({
      id: 912,
      case_id: 456,
      event_type: "case_unassigned",
      details: {
        previous_assigned_moderator_id: 2001,
        assigned_moderator_id: null,
      },
      created_at: "2026-08-18T12:00:00Z",
    });
    getCaseMock.mockReset();
    getCaseMock
      .mockResolvedValueOnce(initialCase)
      .mockResolvedValue(updatedCase);
    getCaseEventsMock.mockReset();
    getCaseEventsMock
      .mockResolvedValueOnce([TEST_CASE_EVENT])
      .mockResolvedValue([TEST_CASE_EVENT, unassignmentEvent]);
    listModeratorsMock.mockRejectedValueOnce(
      new ApiNetworkError("/api/v1/moderators", RAW_ERROR_DETAIL),
    );
    const pendingUnassignment = deferred<typeof updatedCase>();
    unassignCaseMock.mockReturnValueOnce(pendingUnassignment.promise);
    const { assignForm, unassignForm } = await openCaseForms();

    expect(await within(assignForm).findByRole("alert")).toHaveTextContent(
      "Unable to reach the server while loading moderators. Check your connection and try again.",
    );
    fireEvent.click(
      within(unassignForm).getByRole("button", { name: "Unassign case" }),
    );

    await waitFor(() => {
      expect(unassignCaseMock).toHaveBeenCalledTimes(1);
    });
    expect(unassignCaseMock).toHaveBeenCalledWith(456);
    await waitFor(() => {
      expect(
        within(unassignForm).getByRole("button", {
          name: "Unassigning case...",
        }),
      ).toBeDisabled();
    });
    expect(unassignForm).toHaveAttribute("aria-busy", "true");
    expect(within(unassignForm).getByRole("status")).toHaveTextContent(
      "Unassigning case...",
    );
    fireEvent.submit(unassignForm);
    expect(unassignCaseMock).toHaveBeenCalledTimes(1);
    expect(assignCaseMock).not.toHaveBeenCalled();

    await act(async () => {
      pendingUnassignment.resolve(updatedCase);
    });
    expect(await within(unassignForm).findByRole("status")).toHaveTextContent(
      "Case 456 was unassigned.",
    );
    expect(unassignForm).toHaveAttribute("aria-busy", "false");
    expect(
      within(unassignForm).getByRole("button", { name: "Unassign case" }),
    ).toBeEnabled();

    await waitFor(() => {
      expect(getCaseMock).toHaveBeenCalledTimes(2);
      expect(getCaseEventsMock).toHaveBeenCalledTimes(2);
    });
    expect(getSummaryValue("Assigned moderator ID")).toBe("Unassigned");
    const activityRegion = screen.getByRole("region", {
      name: "Case activity",
    });
    const unassignedEvent = await within(activityRegion).findByRole("article", {
      name: "Case event 912: Case unassigned",
    });
    expect(within(unassignedEvent).getByText("Previous assigned moderator ID"))
      .toBeInTheDocument();
    expect(within(unassignedEvent).getByText("2001")).toBeInTheDocument();
  });

  it.each(UNASSIGNMENT_ERROR_SCENARIOS)(
    "maps $name unassignment failures to safe messages without invalidating",
    async ({ createError, expectedMessage }) => {
      getCaseMock.mockResolvedValue(
        makeCase({ assigned_moderator_id: 2001 }),
      );
      unassignCaseMock.mockRejectedValueOnce(createError());
      const { unassignForm, queryClient } = await openCaseForms();

      fireEvent.click(
        within(unassignForm).getByRole("button", { name: "Unassign case" }),
      );

      const alert = await within(unassignForm).findByRole("alert");
      expect(alert).toHaveAttribute("id", "case-unassignment-error");
      expect(alert).toHaveTextContent(expectedMessage);
      expect(unassignCaseMock).toHaveBeenCalledWith(456);
      expect(document.body.textContent ?? "").not.toContain(RAW_ERROR_DETAIL);
      expect(unassignForm).toHaveAttribute("aria-busy", "false");
      expect(
        within(unassignForm).getByRole("button", { name: "Unassign case" }),
      ).toBeEnabled();
      expect(within(unassignForm).queryByRole("status")).toBeNull();
      expectNoAriaInvalidControls();
      expect(getCaseMock).toHaveBeenCalledTimes(1);
      expect(getCaseEventsMock).toHaveBeenCalledTimes(1);
      expect(
        queryClient.getQueryState(queryKeys.cases.detail(456))?.isInvalidated,
      ).toBe(false);
      expect(
        queryClient.getQueryState(queryKeys.cases.events(456))?.isInvalidated,
      ).toBe(false);
      expect(getSummaryValue("Assigned moderator ID")).toBe("2001");
    },
  );
});

describe("case status controls", () => {
  it("offers all statuses, prevents duplicate submissions, and refreshes the summary and activity after success", async () => {
    const initialCase = makeCase({ status: "investigating" });
    const updatedCase = makeCase({
      status: "pending_review",
      updated_at: "2026-08-18T12:00:00Z",
    });
    const statusEvent = makeCaseEvent({
      id: 912,
      case_id: 456,
      event_type: "status_changed",
      details: {
        previous_status: "investigating",
        new_status: "pending_review",
      },
      created_at: "2026-08-18T12:00:00Z",
    });
    getCaseMock.mockReset();
    getCaseMock
      .mockResolvedValueOnce(initialCase)
      .mockResolvedValue(updatedCase);
    getCaseEventsMock.mockReset();
    getCaseEventsMock
      .mockResolvedValueOnce([TEST_CASE_EVENT])
      .mockResolvedValue([TEST_CASE_EVENT, statusEvent]);
    const pendingStatus = deferred<typeof updatedCase>();
    updateCaseStatusMock.mockReturnValueOnce(pendingStatus.promise);
    const { statusForm } = await openCaseForms();
    const statusSelect = within(statusForm).getByLabelText(
      "New status",
    ) as HTMLSelectElement;

    expect(
      Array.from(statusSelect.options).map((option) => [
        option.value,
        option.textContent,
      ]),
    ).toEqual([
      ["open", "Open"],
      ["investigating", "Investigating"],
      ["pending_review", "Pending review"],
      ["resolved", "Resolved"],
      ["closed", "Closed"],
    ]);
    expect(statusSelect).toHaveValue("investigating");
    expect(statusForm).toHaveTextContent("Current status: Investigating");

    fireEvent.change(statusSelect, { target: { value: "pending_review" } });
    fireEvent.click(
      within(statusForm).getByRole("button", { name: "Update status" }),
    );

    await waitFor(() => {
      expect(updateCaseStatusMock).toHaveBeenCalledTimes(1);
    });
    expect(updateCaseStatusMock).toHaveBeenCalledWith(456, {
      status: "pending_review",
    });
    await waitFor(() => {
      expect(
        within(statusForm).getByRole("button", {
          name: "Updating status...",
        }),
      ).toBeDisabled();
    });
    expect(statusForm).toHaveAttribute("aria-busy", "true");
    expect(statusSelect).toBeDisabled();
    expect(within(statusForm).getByRole("status")).toHaveTextContent(
      "Updating status...",
    );
    fireEvent.submit(statusForm);
    expect(updateCaseStatusMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      pendingStatus.resolve(updatedCase);
    });
    expect(await within(statusForm).findByRole("status")).toHaveTextContent(
      "Case 456 status updated to Pending review.",
    );
    expect(statusForm).toHaveAttribute("aria-busy", "false");
    expect(statusSelect).toHaveValue("pending_review");
    expect(statusSelect).toBeEnabled();

    await waitFor(() => {
      expect(getCaseMock).toHaveBeenCalledTimes(2);
      expect(getCaseEventsMock).toHaveBeenCalledTimes(2);
    });
    expect(getSummaryValue("Status")).toBe("Pending review");
    expect(statusForm).toHaveTextContent("Current status: Pending review");
    const activityRegion = screen.getByRole("region", {
      name: "Case activity",
    });
    const changedEvent = await within(activityRegion).findByRole("article", {
      name: "Case event 912: Status changed",
    });
    expect(within(changedEvent).getByText("Previous status"))
      .toBeInTheDocument();
    expect(within(changedEvent).getByText("Investigating"))
      .toBeInTheDocument();
    expect(within(changedEvent).getByText("New status"))
      .toBeInTheDocument();
    expect(within(changedEvent).getByText("Pending review"))
      .toBeInTheDocument();
  });

  it("submits an invalid transition and handles the backend 409 safely without client-side transition blocking", async () => {
    getCaseMock.mockResolvedValue(makeCase({ status: "open" }));
    updateCaseStatusMock.mockRejectedValueOnce(
      new ApiError({
        status: 409,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/status",
      }),
    );
    const { statusForm, queryClient } = await openCaseForms();
    const statusSelect = within(statusForm).getByLabelText(
      "New status",
    ) as HTMLSelectElement;

    fireEvent.change(statusSelect, { target: { value: "resolved" } });
    fireEvent.click(
      within(statusForm).getByRole("button", { name: "Update status" }),
    );

    const alert = await within(statusForm).findByRole("alert");
    expect(alert).toHaveAttribute("id", "case-status-error");
    expect(alert).toHaveTextContent(
      "The requested status change conflicts with the case's current state. Refresh the case and try again.",
    );
    expect(updateCaseStatusMock).toHaveBeenCalledWith(456, {
      status: "resolved",
    });
    expect(document.body.textContent ?? "").not.toContain(RAW_ERROR_DETAIL);
    expect(statusSelect).toHaveValue("resolved");
    expect(statusSelect).toBeEnabled();
    expect(statusForm).toHaveAttribute("aria-busy", "false");
    expect(
      within(statusForm).getByRole("button", { name: "Update status" }),
    ).toBeEnabled();
    expectNoAriaInvalidControls();
    expect(getCaseMock).toHaveBeenCalledTimes(1);
    expect(getCaseEventsMock).toHaveBeenCalledTimes(1);
    expect(
      queryClient.getQueryState(queryKeys.cases.detail(456))?.isInvalidated,
    ).toBe(false);
    expect(getSummaryValue("Status")).toBe("Open");
  });

  it("handles a server 409 for resolving without an associated report safely", async () => {
    getCaseMock.mockResolvedValue(makeCase({ status: "investigating" }));
    updateCaseStatusMock.mockRejectedValueOnce(
      new ApiError({
        status: 409,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/status",
      }),
    );
    const { statusForm } = await openCaseForms();
    const statusSelect = within(statusForm).getByLabelText(
      "New status",
    ) as HTMLSelectElement;

    fireEvent.change(statusSelect, { target: { value: "resolved" } });
    fireEvent.click(
      within(statusForm).getByRole("button", { name: "Update status" }),
    );

    expect(await within(statusForm).findByRole("alert")).toHaveTextContent(
      "The requested status change conflicts with the case's current state. Refresh the case and try again.",
    );
    expect(document.body.textContent ?? "").not.toContain(RAW_ERROR_DETAIL);
    expect(statusSelect).toHaveValue("resolved");
    expect(statusForm).toHaveAttribute("aria-busy", "false");
    expect(getSummaryValue("Status")).toBe("Investigating");
  });

  it.each(STATUS_ERROR_SCENARIOS)(
    "maps $name status failures to safe messages without invalidating",
    async ({ createError, expectedMessage }) => {
      getCaseMock.mockResolvedValue(makeCase({ status: "investigating" }));
      updateCaseStatusMock.mockRejectedValueOnce(createError());
      const { statusForm, queryClient } = await openCaseForms();
      const statusSelect = within(statusForm).getByLabelText(
        "New status",
      ) as HTMLSelectElement;

      fireEvent.change(statusSelect, { target: { value: "pending_review" } });
      fireEvent.click(
        within(statusForm).getByRole("button", { name: "Update status" }),
      );

      const alert = await within(statusForm).findByRole("alert");
      expect(alert).toHaveTextContent(expectedMessage);
      expect(updateCaseStatusMock).toHaveBeenCalledWith(456, {
        status: "pending_review",
      });
      expect(document.body.textContent ?? "").not.toContain(RAW_ERROR_DETAIL);
      expect(statusSelect).toHaveValue("pending_review");
      expect(statusSelect).toBeEnabled();
      expect(statusForm).toHaveAttribute("aria-busy", "false");
      expect(
        within(statusForm).getByRole("button", { name: "Update status" }),
      ).toBeEnabled();
      expect(within(statusForm).queryByRole("status")).toBeNull();
      expectNoAriaInvalidControls();
      expect(getCaseMock).toHaveBeenCalledTimes(1);
      expect(getCaseEventsMock).toHaveBeenCalledTimes(1);
      expect(
        queryClient.getQueryState(queryKeys.cases.detail(456))?.isInvalidated,
      ).toBe(false);
      expect(getSummaryValue("Status")).toBe("Investigating");
    },
  );

  it("shows an in-page close confirmation when closed is selected and cancels without an API call", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    getCaseMock.mockResolvedValue(makeCase({ status: "resolved" }));
    const { statusForm } = await openCaseForms();
    const statusSelect = within(statusForm).getByLabelText(
      "New status",
    ) as HTMLSelectElement;

    expect(
      screen.queryByRole("region", { name: "Confirm closing case 456" }),
    ).toBeNull();
    fireEvent.change(statusSelect, { target: { value: "closed" } });

    const confirmation = screen.getByRole("region", {
      name: "Confirm closing case 456",
    });
    expect(confirmation).toHaveTextContent(
      "You are about to close case 456. The status changes only after the server confirms the request.",
    );
    expect(
      within(confirmation).getByRole("button", { name: "Confirm close" }),
    ).toBeEnabled();
    expect(
      within(confirmation).getByRole("button", { name: "Cancel" }),
    ).toBeEnabled();
    expect(
      within(statusForm).queryByRole("button", { name: "Update status" }),
    ).toBeNull();
    expect(updateCaseStatusMock).not.toHaveBeenCalled();
    expect(confirmSpy).not.toHaveBeenCalled();

    fireEvent.click(
      within(confirmation).getByRole("button", { name: "Cancel" }),
    );
    expect(
      screen.queryByRole("region", { name: "Confirm closing case 456" }),
    ).toBeNull();
    expect(statusSelect).toHaveValue("resolved");
    expect(updateCaseStatusMock).not.toHaveBeenCalled();
    expect(getCaseMock).toHaveBeenCalledTimes(1);
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(
      within(statusForm).getByRole("button", { name: "Update status" }),
    ).toBeEnabled();
    confirmSpy.mockRestore();
  });

  it("confirms closing once, prevents duplicates, and refreshes the summary and activity after server confirmation", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const initialCase = makeCase({ status: "resolved" });
    const updatedCase = makeCase({
      status: "closed",
      updated_at: "2026-08-18T12:00:00Z",
    });
    const statusEvent = makeCaseEvent({
      id: 912,
      case_id: 456,
      event_type: "status_changed",
      details: { previous_status: "resolved", new_status: "closed" },
      created_at: "2026-08-18T12:00:00Z",
    });
    getCaseMock.mockReset();
    getCaseMock
      .mockResolvedValueOnce(initialCase)
      .mockResolvedValue(updatedCase);
    getCaseEventsMock.mockReset();
    getCaseEventsMock
      .mockResolvedValueOnce([TEST_CASE_EVENT])
      .mockResolvedValue([TEST_CASE_EVENT, statusEvent]);
    const pendingStatus = deferred<typeof updatedCase>();
    updateCaseStatusMock.mockReturnValueOnce(pendingStatus.promise);
    const { statusForm } = await openCaseForms();
    const statusSelect = within(statusForm).getByLabelText(
      "New status",
    ) as HTMLSelectElement;

    fireEvent.change(statusSelect, { target: { value: "closed" } });
    const confirmation = screen.getByRole("region", {
      name: "Confirm closing case 456",
    });
    fireEvent.click(
      within(confirmation).getByRole("button", { name: "Confirm close" }),
    );

    await waitFor(() => {
      expect(updateCaseStatusMock).toHaveBeenCalledTimes(1);
    });
    expect(updateCaseStatusMock).toHaveBeenCalledWith(456, {
      status: "closed",
    });
    await waitFor(() => {
      expect(
        within(statusForm).getByRole("button", { name: "Closing case..." }),
      ).toBeDisabled();
    });
    expect(statusForm).toHaveAttribute("aria-busy", "true");
    expect(statusSelect).toBeDisabled();
    expect(within(statusForm).getByRole("status")).toHaveTextContent(
      "Closing case...",
    );
    expect(
      within(confirmation).getByRole("button", { name: "Cancel" }),
    ).toBeDisabled();
    fireEvent.submit(statusForm);
    expect(updateCaseStatusMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      pendingStatus.resolve(updatedCase);
    });
    expect(await within(statusForm).findByRole("status")).toHaveTextContent(
      "Case 456 status updated to Closed.",
    );
    expect(
      screen.queryByRole("region", { name: "Confirm closing case 456" }),
    ).toBeNull();
    expect(statusForm).toHaveAttribute("aria-busy", "false");
    expect(statusSelect).toHaveValue("closed");
    expect(statusSelect).toBeEnabled();

    await waitFor(() => {
      expect(getCaseMock).toHaveBeenCalledTimes(2);
      expect(getCaseEventsMock).toHaveBeenCalledTimes(2);
    });
    expect(getSummaryValue("Status")).toBe("Closed");
    const activityRegion = screen.getByRole("region", {
      name: "Case activity",
    });
    const closedEvent = await within(activityRegion).findByRole("article", {
      name: "Case event 912: Status changed",
    });
    expect(within(closedEvent).getByText("Resolved")).toBeInTheDocument();
    expect(within(closedEvent).getByText("Closed")).toBeInTheDocument();
    expect(confirmSpy).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it("shows a safe error and keeps a usable form when closing is rejected by the server", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    getCaseMock.mockResolvedValue(makeCase({ status: "resolved" }));
    updateCaseStatusMock.mockRejectedValueOnce(
      new ApiError({
        status: 409,
        message: RAW_ERROR_DETAIL,
        path: "/api/v1/cases/456/status",
      }),
    );
    const { statusForm, queryClient } = await openCaseForms();
    const statusSelect = within(statusForm).getByLabelText(
      "New status",
    ) as HTMLSelectElement;

    fireEvent.change(statusSelect, { target: { value: "closed" } });
    const confirmation = screen.getByRole("region", {
      name: "Confirm closing case 456",
    });
    fireEvent.click(
      within(confirmation).getByRole("button", { name: "Confirm close" }),
    );

    const alert = await within(statusForm).findByRole("alert");
    expect(alert).toHaveTextContent(
      "The requested status change conflicts with the case's current state. Refresh the case and try again.",
    );
    expect(document.body.textContent ?? "").not.toContain(RAW_ERROR_DETAIL);
    expect(
      screen.getByRole("region", { name: "Confirm closing case 456" }),
    ).toBeInTheDocument();
    expect(statusSelect).toHaveValue("closed");
    expect(statusSelect).toBeEnabled();
    expect(statusForm).toHaveAttribute("aria-busy", "false");
    expect(within(statusForm).queryByRole("status")).toBeNull();
    expect(
      within(statusForm).getByRole("button", { name: "Confirm close" }),
    ).toBeEnabled();
    expect(
      within(statusForm).getByRole("button", { name: "Cancel" }),
    ).toBeEnabled();
    expect(getCaseMock).toHaveBeenCalledTimes(1);
    expect(getCaseEventsMock).toHaveBeenCalledTimes(1);
    expect(
      queryClient.getQueryState(queryKeys.cases.detail(456))?.isInvalidated,
    ).toBe(false);
    expect(getSummaryValue("Status")).toBe("Resolved");
    expect(confirmSpy).not.toHaveBeenCalled();

    fireEvent.click(
      within(statusForm).getByRole("button", { name: "Cancel" }),
    );
    expect(
      screen.queryByRole("region", { name: "Confirm closing case 456" }),
    ).toBeNull();
    expect(statusSelect).toHaveValue("resolved");
    expect(updateCaseStatusMock).toHaveBeenCalledTimes(1);
    confirmSpy.mockRestore();
  });

  it("updates an already closed case without showing the close confirmation", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    getCaseMock.mockResolvedValue(makeCase({ status: "closed" }));
    updateCaseStatusMock.mockResolvedValue(makeCase({ status: "closed" }));
    const { statusForm } = await openCaseForms();
    const statusSelect = within(statusForm).getByLabelText(
      "New status",
    ) as HTMLSelectElement;

    expect(statusSelect).toHaveValue("closed");
    expect(
      screen.queryByRole("region", { name: "Confirm closing case 456" }),
    ).toBeNull();

    fireEvent.click(
      within(statusForm).getByRole("button", { name: "Update status" }),
    );
    await waitFor(() => {
      expect(updateCaseStatusMock).toHaveBeenCalledWith(456, {
        status: "closed",
      });
    });
    expect(
      await within(statusForm).findByRole("status"),
    ).toHaveTextContent("Case 456 status updated to Closed.");
    expect(confirmSpy).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });
});

describe("case priority controls", () => {
  it("offers all priorities independent of closed status, prevents duplicates, and refreshes the summary and activity after success", async () => {
    const initialCase = makeCase({ status: "closed", priority: "normal" });
    const updatedCase = makeCase({
      status: "closed",
      priority: "critical",
      updated_at: "2026-08-18T12:00:00Z",
    });
    const priorityEvent = makeCaseEvent({
      id: 912,
      case_id: 456,
      event_type: "priority_changed",
      details: { previous_priority: "normal", new_priority: "critical" },
      created_at: "2026-08-18T12:00:00Z",
    });
    getCaseMock.mockReset();
    getCaseMock
      .mockResolvedValueOnce(initialCase)
      .mockResolvedValue(updatedCase);
    getCaseEventsMock.mockReset();
    getCaseEventsMock
      .mockResolvedValueOnce([TEST_CASE_EVENT])
      .mockResolvedValue([TEST_CASE_EVENT, priorityEvent]);
    const pendingPriority = deferred<typeof updatedCase>();
    updateCasePriorityMock.mockReturnValueOnce(pendingPriority.promise);
    const { statusForm, priorityForm } = await openCaseForms();
    const prioritySelect = within(priorityForm).getByLabelText(
      "New priority",
    ) as HTMLSelectElement;

    expect(
      Array.from(prioritySelect.options).map((option) => [
        option.value,
        option.textContent,
      ]),
    ).toEqual([
      ["low", "Low"],
      ["normal", "Normal"],
      ["high", "High"],
      ["critical", "Critical"],
    ]);
    expect(prioritySelect).toHaveValue("normal");
    expect(prioritySelect).toBeEnabled();
    expect(
      within(statusForm).getByLabelText("New status"),
    ).toBeEnabled();
    expect(priorityForm).toHaveTextContent("Current priority: Normal");

    fireEvent.change(prioritySelect, { target: { value: "critical" } });
    fireEvent.click(
      within(priorityForm).getByRole("button", { name: "Update priority" }),
    );

    await waitFor(() => {
      expect(updateCasePriorityMock).toHaveBeenCalledTimes(1);
    });
    expect(updateCasePriorityMock).toHaveBeenCalledWith(456, {
      priority: "critical",
    });
    await waitFor(() => {
      expect(
        within(priorityForm).getByRole("button", {
          name: "Updating priority...",
        }),
      ).toBeDisabled();
    });
    expect(priorityForm).toHaveAttribute("aria-busy", "true");
    expect(prioritySelect).toBeDisabled();
    expect(within(priorityForm).getByRole("status")).toHaveTextContent(
      "Updating priority...",
    );
    fireEvent.submit(priorityForm);
    expect(updateCasePriorityMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      pendingPriority.resolve(updatedCase);
    });
    expect(await within(priorityForm).findByRole("status")).toHaveTextContent(
      "Case 456 priority updated to Critical.",
    );
    expect(priorityForm).toHaveAttribute("aria-busy", "false");
    expect(prioritySelect).toHaveValue("critical");
    expect(prioritySelect).toBeEnabled();

    await waitFor(() => {
      expect(getCaseMock).toHaveBeenCalledTimes(2);
      expect(getCaseEventsMock).toHaveBeenCalledTimes(2);
    });
    expect(getSummaryValue("Status")).toBe("Closed");
    expect(getSummaryValue("Priority")).toBe("Critical");
    expect(priorityForm).toHaveTextContent("Current priority: Critical");
    const activityRegion = screen.getByRole("region", {
      name: "Case activity",
    });
    const changedEvent = await within(activityRegion).findByRole("article", {
      name: "Case event 912: Priority changed",
    });
    expect(within(changedEvent).getByText("Previous priority"))
      .toBeInTheDocument();
    expect(within(changedEvent).getByText("Normal")).toBeInTheDocument();
    expect(within(changedEvent).getByText("New priority"))
      .toBeInTheDocument();
    expect(within(changedEvent).getByText("Critical")).toBeInTheDocument();
  });

  it.each(PRIORITY_ERROR_SCENARIOS)(
    "maps $name priority failures to safe messages and preserves the selection without invalidating",
    async ({ createError, expectedMessage }) => {
      updateCasePriorityMock.mockRejectedValueOnce(createError());
      const { priorityForm, queryClient } = await openCaseForms();
      const prioritySelect = within(priorityForm).getByLabelText(
        "New priority",
      ) as HTMLSelectElement;

      fireEvent.change(prioritySelect, { target: { value: "high" } });
      fireEvent.click(
        within(priorityForm).getByRole("button", { name: "Update priority" }),
      );

      const alert = await within(priorityForm).findByRole("alert");
      expect(alert).toHaveAttribute("id", "case-priority-error");
      expect(alert).toHaveTextContent(expectedMessage);
      expect(updateCasePriorityMock).toHaveBeenCalledWith(456, {
        priority: "high",
      });
      expect(document.body.textContent ?? "").not.toContain(RAW_ERROR_DETAIL);
      expect(prioritySelect).toHaveValue("high");
      expect(prioritySelect).toBeEnabled();
      expect(priorityForm).toHaveAttribute("aria-busy", "false");
      expect(
        within(priorityForm).getByRole("button", { name: "Update priority" }),
      ).toBeEnabled();
      expect(within(priorityForm).queryByRole("status")).toBeNull();
      expectNoAriaInvalidControls();
      expect(getCaseMock).toHaveBeenCalledTimes(1);
      expect(getCaseEventsMock).toHaveBeenCalledTimes(1);
      expect(
        queryClient.getQueryState(queryKeys.cases.detail(456))?.isInvalidated,
      ).toBe(false);
      expect(getSummaryValue("Priority")).toBe("Normal");
    },
  );
});
