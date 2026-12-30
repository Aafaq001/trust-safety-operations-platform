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
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { casesApi } from "../features/cases/api/casesApi";
import { moderatorsApi } from "../features/moderators/api/moderatorsApi";
import type {
  CaseEvent,
  CaseReport,
  InvestigationCase,
} from "../features/cases/types/case";
import { ApiError, ApiNetworkError } from "../lib/api/apiError";
import { createQueryClient } from "../lib/query/queryClient";
import { CaseDetailsPage } from "../pages/CaseDetailsPage";
import { TEST_MODERATOR, deferred } from "./testAuth";
import {
  makeCase,
  makeCaseEvent,
  makeCaseReport,
  TEST_CASE_EVENT,
} from "./testFixtures";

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
const addReportToCaseMock = vi.mocked(casesApi.addReportToCase);
const listModeratorsMock = vi.mocked(moderatorsApi.listModerators);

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

beforeEach(() => {
  getCaseMock.mockReset();
  getCaseEventsMock.mockReset();
  addReportToCaseMock.mockReset();
  listModeratorsMock.mockReset();
  getCaseMock.mockResolvedValue(makeCase());
  getCaseEventsMock.mockResolvedValue([TEST_CASE_EVENT]);
  listModeratorsMock.mockResolvedValue([TEST_MODERATOR]);
});

const REPORT_ASSOCIATION_ERROR_CASES: Array<[string, unknown, string]> = [
  [
    "forbidden",
    new ApiError({
      status: 403,
      message: "raw forbidden association detail",
      path: "/api/v1/cases/456/reports",
    }),
    "You are not permitted to associate reports with this case.",
  ],
  [
    "session expired",
    new ApiError({
      status: 401,
      message: "raw expired association detail",
      path: "/api/v1/cases/456/reports",
    }),
    "Your session has expired. Please sign in again.",
  ],
  [
    "not found",
    new ApiError({
      status: 404,
      message: "raw missing association detail",
      path: "/api/v1/cases/456/reports",
    }),
    "The case or report could not be found. Refresh and try again.",
  ],
  [
    "conflict",
    new ApiError({
      status: 409,
      message: "raw conflict association detail",
      path: "/api/v1/cases/456/reports",
    }),
    "This report is already associated with the case or conflicts with its current state. Refresh the activity and try again.",
  ],
  [
    "validation",
    new ApiError({
      status: 422,
      message: "raw validation association detail",
      path: "/api/v1/cases/456/reports",
    }),
    "The report association could not be validated. Check the entered report ID and try again.",
  ],
  [
    "network",
    new ApiNetworkError(
      "/api/v1/cases/456/reports",
      "Failed to fetch association secret",
    ),
    "Unable to reach the server. Check your connection and try again.",
  ],
  [
    "unexpected",
    new Error("unexpected association secret"),
    "The report could not be associated with this case. Please try again.",
  ],
];

describe("CaseDetailsPage", () => {
  it("shows case loading before requesting case events", async () => {
    const pendingCase = deferred<InvestigationCase>();
    const pendingEvents = deferred<CaseEvent[]>();
    getCaseMock.mockReturnValueOnce(pendingCase.promise);
    getCaseEventsMock.mockReturnValueOnce(pendingEvents.promise);
    renderDetails();

    expect(
      screen.getByRole("heading", { level: 1, name: "Case Details" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Loading case" }),
    ).toBeInTheDocument();
    expect(getCaseMock).toHaveBeenCalledWith(456);
    expect(getCaseEventsMock).not.toHaveBeenCalled();

    await act(async () => {
      pendingCase.resolve(makeCase({ id: 456 }));
    });

    const summary = await screen.findByRole("region", {
      name: "Case information",
    });
    expect(
      within(summary).getByText("Coordinated harassment review"),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(getCaseEventsMock).toHaveBeenCalledWith(456);
    });
    const activity = screen.getByRole("region", { name: "Case activity" });
    expect(
      within(activity).getByText("Loading case activity..."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Associated reports" }),
    ).not.toBeInTheDocument();

    await act(async () => {
      pendingEvents.resolve([TEST_CASE_EVENT]);
    });

    expect(
      await within(activity).findByRole("article", {
        name: "Case event 901: Case created",
      }),
    ).toBeInTheDocument();
  });

  it("renders the full case summary with all fields", async () => {
    getCaseMock.mockResolvedValueOnce(
      makeCase({
        id: 456,
        title: "Coordinated harassment review",
        description: "Investigate linked reports involving the same accounts.",
        status: "pending_review",
        priority: "critical",
        assigned_moderator_id: 2002,
        created_by_moderator_id: 2001,
        created_at: "2026-08-12T09:00:00Z",
        updated_at: "2026-08-13T14:15:00Z",
      }),
    );
    getCaseEventsMock.mockResolvedValueOnce([]);
    renderDetails();

    const summary = await screen.findByRole("region", {
      name: "Case information",
    });
    expect(
      within(summary).getByRole("heading", { level: 2, name: "Case information" }),
    ).toBeInTheDocument();
    expect(within(summary).getByText("Case ID").nextElementSibling).toHaveTextContent(
      "456",
    );
    expect(within(summary).getByText("Title").nextElementSibling).toHaveTextContent(
      "Coordinated harassment review",
    );
    expect(within(summary).getByText("Pending review")).toHaveClass(
      "badge--warning",
    );
    expect(within(summary).getByText("Critical")).toHaveClass("badge--danger");
    expect(
      within(summary).getByText("Assigned moderator ID").nextElementSibling,
    ).toHaveTextContent("2002");
    expect(
      within(summary).getByText("Created by moderator ID").nextElementSibling,
    ).toHaveTextContent("2001");
    const times = summary.querySelectorAll("time");
    expect(times).toHaveLength(2);
    expect(times[0]).toHaveAttribute("datetime", "2026-08-12T09:00:00Z");
    expect(times[0]?.textContent).not.toBe("2026-08-12T09:00:00Z");
    expect(times[1]).toHaveAttribute("datetime", "2026-08-13T14:15:00Z");
    expect(
      within(summary).getByText(
        "Investigate linked reports involving the same accounts.",
      ),
    ).toBeInTheDocument();
    expect(within(summary).queryByText("Unassigned")).not.toBeInTheDocument();
  });

  it("renders safe fallbacks for missing description, assignee and malformed timestamps", async () => {
    getCaseMock.mockResolvedValueOnce(
      makeCase({
        description: null,
        assigned_moderator_id: null,
        created_at: "not-a-timestamp",
        updated_at: "",
      }),
    );
    getCaseEventsMock.mockResolvedValueOnce([
      makeCaseEvent({ created_at: "still-not-a-timestamp" }),
    ]);
    renderDetails();

    const summary = await screen.findByRole("region", {
      name: "Case information",
    });
    expect(within(summary).getByText("No description")).toBeInTheDocument();
    expect(
      within(summary).getByText("Assigned moderator ID").nextElementSibling,
    ).toHaveTextContent("Unassigned");
    expect(within(summary).getAllByText("Timestamp unavailable")).toHaveLength(2);

    const activity = await screen.findByRole("region", { name: "Case activity" });
    const eventCard = await within(activity).findByRole("article");
    expect(
      within(eventCard).getByText("Timestamp unavailable"),
    ).toBeInTheDocument();
  });

  it("shows a not-found state for a missing case without loading events", async () => {
    getCaseMock.mockRejectedValueOnce(
      new ApiError({
        status: 404,
        message: "Case not found",
        path: "/api/v1/cases/999",
      }),
    );
    renderDetails("/cases/999");

    expect(
      await screen.findByRole("heading", { level: 2, name: "Case not found" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/No case exists with ID 999/)).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Case information" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Case activity" }),
    ).not.toBeInTheDocument();
    expect(getCaseEventsMock).not.toHaveBeenCalled();
    expect(
      screen.getByRole("link", { name: "Back to Case Management" }),
    ).toHaveAttribute("href", "/cases");
  });

  it("shows a safe case error, retries case loading, and only then requests events", async () => {
    const user = userEvent.setup();
    const retryCase = deferred<InvestigationCase>();
    getCaseMock
      .mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "case secret traceback details",
          path: "/api/v1/cases/456",
        }),
      )
      .mockReturnValueOnce(retryCase.promise);
    renderDetails();

    expect(
      await screen.findByRole("heading", { level: 2, name: "Unable to load case" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/case secret traceback/)).not.toBeInTheDocument();
    expect(getCaseEventsMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect(
      screen.getByRole("heading", { level: 2, name: "Loading case" }),
    ).toBeInTheDocument();
    expect(getCaseMock).toHaveBeenCalledTimes(2);
    expect(getCaseEventsMock).not.toHaveBeenCalled();

    await act(async () => {
      retryCase.resolve(makeCase({ id: 456 }));
    });

    expect(
      await screen.findByRole("region", { name: "Case information" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(getCaseEventsMock).toHaveBeenCalledWith(456);
    });
    expect(
      await screen.findByRole("article", {
        name: "Case event 901: Case created",
      }),
    ).toBeInTheDocument();
  });

  it("shows empty activity and associated-report states after successful event loading", async () => {
    getCaseEventsMock.mockResolvedValueOnce([]);
    renderDetails();

    const activity = await screen.findByRole("region", { name: "Case activity" });
    expect(
      await within(activity).findByText(
        "No activity has been recorded for this case.",
      ),
    ).toBeInTheDocument();

    const associated = await screen.findByRole("region", {
      name: "Associated reports",
    });
    expect(
      within(associated).getByText("No reports are associated with this case."),
    ).toBeInTheDocument();
    expect(within(associated).queryByRole("link")).not.toBeInTheDocument();
  });

  it("keeps case information visible when activity fails and retries only activity", async () => {
    const user = userEvent.setup();
    const retryEvents = deferred<CaseEvent[]>();
    getCaseEventsMock
      .mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "activity secret traceback details",
          path: "/api/v1/cases/456/events",
        }),
      )
      .mockReturnValueOnce(retryEvents.promise);
    renderDetails();

    const summary = await screen.findByRole("region", {
      name: "Case information",
    });
    const activity = await screen.findByRole("region", { name: "Case activity" });

    expect(
      await within(activity).findByText(
        "Case activity could not be loaded. Please try again.",
      ),
    ).toBeInTheDocument();
    expect(within(activity).getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText(/activity secret traceback/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Associated reports" }),
    ).not.toBeInTheDocument();
    expect(within(summary).getByText("Coordinated harassment review")).toBeInTheDocument();

    await user.click(
      within(activity).getByRole("button", { name: "Retry activity" }),
    );

    await waitFor(() => {
      expect(getCaseEventsMock).toHaveBeenCalledTimes(2);
    });
    expect(within(activity).getByText("Loading case activity...")).toBeInTheDocument();
    expect(within(summary).getByText("Coordinated harassment review")).toBeInTheDocument();
    expect(getCaseMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      retryEvents.resolve([TEST_CASE_EVENT]);
    });

    expect(
      await within(activity).findByRole("article", {
        name: "Case event 901: Case created",
      }),
    ).toBeInTheDocument();
    expect(within(summary).getByText("Coordinated harassment review")).toBeInTheDocument();
    expect(getCaseMock).toHaveBeenCalledTimes(1);
    expect(getCaseEventsMock).toHaveBeenCalledTimes(2);
  });

  it("renders all six event types chronologically with event-specific labels and details", async () => {
    const events = [
      makeCaseEvent({
        id: 605,
        event_type: "case_created",
        details: {
          title: "Coordinated review",
          status: "open",
          priority: "normal",
        },
        created_at: "2026-08-12T09:00:00Z",
      }),
      makeCaseEvent({
        id: 601,
        event_type: "report_added",
        details: { report_id: 101 },
        created_at: "2026-08-12T09:05:00Z",
      }),
      makeCaseEvent({
        id: 604,
        event_type: "case_assigned",
        details: {
          previous_assigned_moderator_id: null,
          assigned_moderator_id: 2001,
        },
        created_at: "2026-08-12T09:10:00Z",
      }),
      makeCaseEvent({
        id: 602,
        event_type: "status_changed",
        details: { previous_status: "open", new_status: "investigating" },
        created_at: "2026-08-12T09:15:00Z",
      }),
      makeCaseEvent({
        id: 606,
        event_type: "priority_changed",
        details: { previous_priority: "normal", new_priority: "critical" },
        created_at: "2026-08-12T09:20:00Z",
      }),
      makeCaseEvent({
        id: 603,
        event_type: "case_unassigned",
        details: {
          previous_assigned_moderator_id: 2001,
          assigned_moderator_id: null,
        },
        created_at: "2026-08-12T09:25:00Z",
      }),
    ];
    getCaseEventsMock.mockResolvedValueOnce(events);
    renderDetails();

    const activity = await screen.findByRole("region", { name: "Case activity" });
    const cards = await within(activity).findAllByRole("article");
    expect(cards.map((card) => card.getAttribute("aria-label"))).toEqual([
      "Case event 605: Case created",
      "Case event 601: Report added",
      "Case event 604: Case assigned",
      "Case event 602: Status changed",
      "Case event 606: Priority changed",
      "Case event 603: Case unassigned",
    ]);

    const expectations = [
      {
        id: 605,
        label: "Case created",
        details: [
          ["Title", "Coordinated review"],
          ["Status", "Open"],
          ["Priority", "Normal"],
        ],
        createdAt: "2026-08-12T09:00:00Z",
      },
      {
        id: 601,
        label: "Report added",
        details: [["Report ID", "101"]],
        createdAt: "2026-08-12T09:05:00Z",
      },
      {
        id: 604,
        label: "Case assigned",
        details: [
          ["Previous assigned moderator ID", "Unassigned"],
          ["Assigned moderator ID", "2001"],
        ],
        createdAt: "2026-08-12T09:10:00Z",
      },
      {
        id: 602,
        label: "Status changed",
        details: [
          ["Previous status", "Open"],
          ["New status", "Investigating"],
        ],
        createdAt: "2026-08-12T09:15:00Z",
      },
      {
        id: 606,
        label: "Priority changed",
        details: [
          ["Previous priority", "Normal"],
          ["New priority", "Critical"],
        ],
        createdAt: "2026-08-12T09:20:00Z",
      },
      {
        id: 603,
        label: "Case unassigned",
        details: [
          ["Previous assigned moderator ID", "2001"],
          ["Assigned moderator ID", "Unassigned"],
        ],
        createdAt: "2026-08-12T09:25:00Z",
      },
    ];

    for (const expected of expectations) {
      const card = within(activity).getByRole("article", {
        name: `Case event ${expected.id}: ${expected.label}`,
      });
      expect(
        within(card).getByRole("heading", { level: 3, name: expected.label }),
      ).toBeInTheDocument();
      for (const [label, value] of expected.details) {
        expect(
          within(card).getByText(label).nextElementSibling,
        ).toHaveTextContent(value);
      }
      expect(
        within(card).getByText(`Event ID ${expected.id}`),
      ).toBeInTheDocument();
      expect(
        within(card).getByText("Moderator ID 2001"),
      ).toBeInTheDocument();
      const time = card.querySelector("time");
      expect(time).toHaveAttribute("datetime", expected.createdAt);
      expect(time?.textContent).not.toBe(expected.createdAt);
    }
  });

  it("derives unique associated report links from report_added events in order", async () => {
    const user = userEvent.setup();
    getCaseEventsMock.mockResolvedValueOnce([
      makeCaseEvent({
        id: 1,
        event_type: "report_added",
        details: { report_id: 101 },
      }),
      makeCaseEvent({
        id: 2,
        event_type: "status_changed",
        details: {
          previous_status: "open",
          new_status: "investigating",
          report_id: 999,
        },
      }),
      makeCaseEvent({
        id: 3,
        event_type: "report_added",
        details: { report_id: "101" },
      }),
      makeCaseEvent({
        id: 4,
        event_type: "report_added",
        details: { report_id: 0 },
      }),
      makeCaseEvent({
        id: 5,
        event_type: "report_added",
        details: { report_id: 202 },
      }),
      makeCaseEvent({
        id: 6,
        event_type: "report_added",
        details: { report_id: 101 },
      }),
      makeCaseEvent({
        id: 7,
        event_type: "report_added",
        details: null as unknown as Record<string, unknown>,
      }),
    ]);
    const { router } = renderDetails();

    const associated = await screen.findByRole("region", {
      name: "Associated reports",
    });
    const links = within(associated).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("aria-label"))).toEqual([
      "View report 101",
      "View report 202",
    ]);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/reports/101",
      "/reports/202",
    ]);
    expect(within(associated).queryByText("999")).not.toBeInTheDocument();

    await user.click(links[0]);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/reports/101");
    });
    expect(
      screen.getByRole("heading", { name: "Report details destination" }),
    ).toBeInTheDocument();
  });

  it("renders unknown events with a safe fallback and malformed details defensively", async () => {
    const maliciousTitle = `<img src=x onerror="alert(1)">`;
    getCaseEventsMock.mockResolvedValueOnce([
      makeCaseEvent({
        id: 701,
        event_type: "custom_audit-event",
        details: { secret: "raw-json-sentinel", nested: { value: 1 } },
        created_at: "not-a-timestamp",
      }),
      makeCaseEvent({
        id: 702,
        event_type: "status_changed",
        details: { previous_status: "open", new_status: "invalid_status" },
      }),
      makeCaseEvent({
        id: 703,
        event_type: "case_created",
        details: {
          title: maliciousTitle,
          status: "bogus",
          priority: null,
        },
      }),
      makeCaseEvent({
        id: 704,
        event_type: "priority_changed",
        details: null as unknown as Record<string, unknown>,
      }),
      makeCaseEvent({
        id: 705,
        event_type: "case_assigned",
        details: {
          previous_assigned_moderator_id: "2001",
          new_assigned_moderator_id: 2002,
        },
      }),
    ]);
    renderDetails();

    const activity = await screen.findByRole("region", { name: "Case activity" });
    const unknownCard = await within(activity).findByRole("article", {
      name: "Case event 701: Custom audit event",
    });
    expect(
      within(unknownCard).getByText(
        "No detailed information is available for this event.",
      ),
    ).toBeInTheDocument();
    expect(within(unknownCard).queryByText(/raw-json-sentinel/)).not.toBeInTheDocument();
    expect(within(unknownCard).queryByText(/nested/)).not.toBeInTheDocument();
    expect(
      within(unknownCard).getByText("Timestamp unavailable"),
    ).toBeInTheDocument();

    const statusCard = within(activity).getByRole("article", {
      name: "Case event 702: Status changed",
    });
    expect(
      within(statusCard).getByText("Previous status").nextElementSibling,
    ).toHaveTextContent("Open");
    expect(
      within(statusCard).getByText("New status").nextElementSibling,
    ).toHaveTextContent("Unavailable");

    const createdCard = within(activity).getByRole("article", {
      name: "Case event 703: Case created",
    });
    expect(within(createdCard).getByText(maliciousTitle)).toBeInTheDocument();
    expect(createdCard.querySelector("img")).toBeNull();
    expect(
      within(createdCard).getByText("Status").nextElementSibling,
    ).toHaveTextContent("Unavailable");
    expect(
      within(createdCard).getByText("Priority").nextElementSibling,
    ).toHaveTextContent("Unavailable");

    const priorityCard = within(activity).getByRole("article", {
      name: "Case event 704: Priority changed",
    });
    expect(
      within(priorityCard).getByText("Previous priority").nextElementSibling,
    ).toHaveTextContent("Unavailable");
    expect(
      within(priorityCard).getByText("New priority").nextElementSibling,
    ).toHaveTextContent("Unavailable");

    const assignedCard = within(activity).getByRole("article", {
      name: "Case event 705: Case assigned",
    });
    expect(
      within(assignedCard).getByText("Previous assigned moderator ID")
        .nextElementSibling,
    ).toHaveTextContent("Unavailable");
    expect(
      within(assignedCard).getByText("Assigned moderator ID").nextElementSibling,
    ).toHaveTextContent("Unavailable");
    expect(within(assignedCard).queryByText("2002")).not.toBeInTheDocument();
    expect(within(activity).queryByRole("img")).not.toBeInTheDocument();
    expect(document.querySelectorAll("script, iframe, object, embed").length).toBe(0);
  });

  it.each(["abc", "0", "-1", "01", "1.5", "456abc", "case-456"])(
    "shows an invalid case ID state for %s without requesting data",
    (rawId) => {
      renderDetails(`/cases/${rawId}`);

      expect(
        screen.getByRole("heading", { level: 2, name: "Invalid case ID" }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          "The case address must contain a positive whole-number case ID.",
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "Back to Case Management" }),
      ).toHaveAttribute("href", "/cases");
      expect(getCaseMock).not.toHaveBeenCalled();
      expect(getCaseEventsMock).not.toHaveBeenCalled();
    },
  );

  it("navigates back to the case list", async () => {
    const user = userEvent.setup();
    getCaseEventsMock.mockResolvedValueOnce([]);
    const { router } = renderDetails();

    await screen.findByRole("region", { name: "Case information" });
    await user.click(
      screen.getByRole("link", { name: "Back to Case Management" }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/cases");
    });
    expect(
      screen.getByRole("heading", { name: "Case management destination" }),
    ).toBeInTheDocument();
  });

  it("renders an accessible report-association form bound to the route case ID", async () => {
    getCaseEventsMock.mockResolvedValueOnce([]);
    renderDetails("/cases/456");

    expect(
      await screen.findByRole("heading", { level: 2, name: "Associate report" }),
    ).toBeInTheDocument();
    const form = await screen.findByRole("form", {
      name: "Associate report with case 456",
    });
    expect(
      within(form).getByText("Associating a report with case 456."),
    ).toBeInTheDocument();
    const reportId = within(form).getByLabelText("Report ID");
    expect(reportId).toHaveAttribute("type", "number");
    expect(reportId).toHaveAttribute("min", "1");
    expect(reportId).toHaveAttribute("step", "1");
    expect(reportId).toBeRequired();
    expect((reportId as HTMLInputElement).value).toBe("");
    expect(within(form).queryByLabelText(/case id/i)).toBeNull();
    expect(
      within(form).getByRole("button", { name: "Associate report" }),
    ).toBeEnabled();
  });

  it.each([
    "",
    "   ",
    "0",
    "-1",
    "-456",
    "1.5",
    "abc",
    "12abc",
    "1e3",
    "9007199254740992",
    "99999999999999999999",
  ])(
    "rejects invalid report ID %j before mutation and marks only the field invalid",
    async (invalidValue) => {
      const user = userEvent.setup();
      getCaseEventsMock.mockResolvedValueOnce([]);
      renderDetails();

      const form = await screen.findByRole("form", {
        name: "Associate report with case 456",
      });
      const reportId = within(form).getByLabelText("Report ID");

      fireEvent.change(reportId, { target: { value: invalidValue } });
      await user.click(
        within(form).getByRole("button", { name: "Associate report" }),
      );

      expect(addReportToCaseMock).not.toHaveBeenCalled();
      expect(reportId).toHaveAttribute("aria-invalid", "true");
      expect(reportId).toHaveAttribute(
        "aria-describedby",
        "report-association-report-id-error",
      );
      const fieldError = within(form).getByRole("alert");
      expect(fieldError).toHaveAttribute(
        "id",
        "report-association-report-id-error",
      );
      expect(fieldError).toHaveTextContent(
        /Enter a (positive whole-number )?report ID\./,
      );
      expect(within(form).queryByRole("status")).toBeNull();

      fireEvent.change(reportId, { target: { value: "103" } });
      expect(reportId).not.toHaveAttribute("aria-invalid");
      expect(reportId).not.toHaveAttribute("aria-describedby");
      expect(within(form).queryByRole("alert")).toBeNull();
    },
  );

  it("prevents duplicate association while pending and refreshes the event-derived report list after success", async () => {
    const user = userEvent.setup();
    const pendingAssociation = deferred<CaseReport>();
    const initialEvents = [
      makeCaseEvent({
        id: 1,
        case_id: 456,
        event_type: "report_added",
        details: { report_id: 101 },
      }),
    ];
    const refreshedEvents = [
      ...initialEvents,
      makeCaseEvent({
        id: 2,
        case_id: 456,
        event_type: "report_added",
        details: { report_id: 103 },
        created_at: "2026-08-18T12:00:00Z",
      }),
    ];
    getCaseEventsMock.mockReset();
    getCaseEventsMock
      .mockResolvedValueOnce(initialEvents)
      .mockResolvedValueOnce(refreshedEvents);
    addReportToCaseMock.mockReturnValueOnce(pendingAssociation.promise);
    renderDetails();

    const form = await screen.findByRole("form", {
      name: "Associate report with case 456",
    });
    const associated = await screen.findByRole("region", {
      name: "Associated reports",
    });
    expect(
      await within(associated).findByRole("link", { name: "View report 101" }),
    ).toBeInTheDocument();
    const reportId = within(form).getByLabelText("Report ID");
    fireEvent.change(reportId, { target: { value: "103" } });
    await user.click(
      within(form).getByRole("button", { name: "Associate report" }),
    );

    await waitFor(() => {
      expect(addReportToCaseMock).toHaveBeenCalledTimes(1);
    });
    expect(addReportToCaseMock).toHaveBeenCalledWith(456, { report_id: 103 });
    expect(form).toHaveAttribute("aria-busy", "true");
    expect(
      within(form).getByRole("button", { name: "Associating report..." }),
    ).toBeDisabled();
    expect(within(form).getByRole("status")).toHaveTextContent(
      "Associating report...",
    );

    fireEvent.submit(form);
    fireEvent.click(
      within(form).getByRole("button", { name: "Associating report..." }),
    );
    expect(addReportToCaseMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      pendingAssociation.resolve(
        makeCaseReport({
          id: 951,
          case_id: 456,
          report_id: 103,
          added_at: "2026-08-18T12:00:00Z",
        }),
      );
    });

    expect(await within(form).findByRole("status")).toHaveTextContent(
      "Report 103 associated with case 456.",
    );
    expect((reportId as HTMLInputElement).value).toBe("");
    expect(reportId).not.toHaveAttribute("aria-invalid");
    expect(reportId).not.toHaveAttribute("aria-describedby");
    const refreshedAssociated = await screen.findByRole("region", {
      name: "Associated reports",
    });
    expect(
      await within(refreshedAssociated).findByRole("link", {
        name: "View report 103",
      }),
    ).toHaveAttribute("href", "/reports/103");
    expect(
      within(refreshedAssociated).getByRole("link", {
        name: "View report 101",
      }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(getCaseEventsMock).toHaveBeenCalledTimes(2);
    });
    expect(getCaseMock.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it.each(REPORT_ASSOCIATION_ERROR_CASES)(
    "preserves the report ID and shows a safe error for a %s association failure",
    async (_label, failure, expectedMessage) => {
      const user = userEvent.setup();
      const initialEvents = [
        makeCaseEvent({
          id: 1,
          case_id: 456,
          event_type: "report_added",
          details: { report_id: 101 },
        }),
      ];
      getCaseEventsMock.mockReset();
      getCaseEventsMock.mockResolvedValueOnce(initialEvents);
      addReportToCaseMock.mockRejectedValueOnce(failure);
      renderDetails();

      const form = await screen.findByRole("form", {
        name: "Associate report with case 456",
      });
      const associated = await screen.findByRole("region", {
        name: "Associated reports",
      });
      expect(
        await within(associated).findByRole("link", {
          name: "View report 101",
        }),
      ).toBeInTheDocument();
      const reportId = within(form).getByLabelText("Report ID");
      fireEvent.change(reportId, { target: { value: "103" } });
      await user.click(
        within(form).getByRole("button", { name: "Associate report" }),
      );

      const alert = await within(form).findByRole("alert");
      expect(alert).toHaveAttribute("id", "report-association-error");
      expect(alert).toHaveTextContent(expectedMessage);
      expect((reportId as HTMLInputElement).value).toBe("103");
      expect(reportId).not.toHaveAttribute("aria-invalid");
      expect(reportId).not.toHaveAttribute("aria-describedby");
      expect(within(form).queryByText(/Enter a .*report ID\./)).toBeNull();
      expect(within(form).queryByRole("status")).toBeNull();
      expect(addReportToCaseMock).toHaveBeenCalledTimes(1);
      expect(getCaseMock).toHaveBeenCalledTimes(1);
      expect(getCaseEventsMock).toHaveBeenCalledTimes(1);
      expect(
        within(associated).getByRole("link", { name: "View report 101" }),
      ).toBeInTheDocument();
      expect(
        within(associated).queryByRole("link", { name: "View report 103" }),
      ).toBeNull();
      const rawDetail = failure instanceof Error ? failure.message : "";
      if (rawDetail) {
        expect(document.body.textContent ?? "").not.toContain(rawDetail);
      }
    },
  );
});
