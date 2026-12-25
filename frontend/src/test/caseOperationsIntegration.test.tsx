import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryClient } from "../lib/query/queryClient";
import { queryKeys } from "../lib/query/queryKeys";
import { getToken } from "../services/auth/authStorage";
import {
  createSyntheticApi,
  createSyntheticData,
  renderApplication,
  type SyntheticFetchCall,
} from "./applicationHarness";
import {
  TEST_SESSION_TOKEN,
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

function getSummaryValue(label: string): string {
  const summary = screen.getByRole("region", { name: "Case information" });
  const term = within(summary).getByText(label);
  return term.nextElementSibling?.textContent?.trim() ?? "";
}

function expectAllCallsAuthenticated(api: ReturnType<typeof createSyntheticApi>) {
  expect(
    api.calls.every(
      (call) =>
        call.headers.get("Authorization") ===
        `Bearer ${TEST_SESSION_TOKEN}`,
    ),
  ).toBe(true);
}

function expectNoAriaInvalidControls() {
  for (const combobox of screen.getAllByRole("combobox")) {
    expect(combobox).not.toHaveAttribute("aria-invalid");
  }
}

async function openCase456Forms() {
  expect(
    await screen.findByRole("heading", { level: 1, name: "Case Details" }),
  ).toBeInTheDocument();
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
  return { assignForm, unassignForm, statusForm, priorityForm };
}

describe("Case operational workflow integration", () => {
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

  it("assigns a case to the signed-in moderator and refreshes the summary, activity, and list invalidation", async () => {
    const api = createSyntheticApi();
    const { router } = renderApp("/cases");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Case Management",
      }),
    ).toBeInTheDocument();
    fireEvent.click(
      await screen.findByRole("link", { name: "View case 456" }),
    );
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/cases/456");
    });
    const { assignForm } = await openCase456Forms();
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);
    expect(getSummaryValue("Assigned moderator ID")).toBe("Unassigned");

    const targetSelect = (await within(assignForm).findByLabelText(
      "Assignment target",
    )) as HTMLSelectElement;
    fireEvent.change(targetSelect, { target: { value: "2001" } });
    fireEvent.click(
      within(assignForm).getByRole("button", { name: "Assign case" }),
    );

    await waitFor(() => {
      expect(
        api.countCalls("PATCH", "/api/v1/cases/456/assignment"),
      ).toBe(1);
    });
    const assignmentPatch = findCall(
      api.calls,
      "PATCH",
      "/api/v1/cases/456/assignment",
    );
    expect(assignmentPatch).toBeDefined();
    expect(assignmentPatch?.headers.get("Authorization")).toBe(
      `Bearer ${TEST_SESSION_TOKEN}`,
    );
    expect(assignmentPatch?.headers.get("Content-Type")).toBe(
      "application/json",
    );
    expect(JSON.parse(String(assignmentPatch?.body))).toEqual({
      target_moderator_id: 2001,
    });
    expect(await within(assignForm).findByRole("status")).toHaveTextContent(
      "Case 456 assigned to Sarah Khan (mod_sarah, ID 2001).",
    );

    await waitFor(() => {
      expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(2);
      expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(2);
    });
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(1);
    expect(
      queryClient.getQueryState(queryKeys.cases.list())?.isInvalidated,
    ).toBe(true);
    expect(getSummaryValue("Assigned moderator ID")).toBe("2001");
    const activityRegion = screen.getByRole("region", {
      name: "Case activity",
    });
    const assignedEvent = await within(activityRegion).findByRole("article", {
      name: "Case event 912: Case assigned",
    });
    expect(within(assignedEvent).getByText("Previous assigned moderator ID"))
      .toBeInTheDocument();
    expect(within(assignedEvent).getByText("Unassigned")).toBeInTheDocument();
    expect(within(assignedEvent).getByText("Assigned moderator ID"))
      .toBeInTheDocument();
    expect(within(assignedEvent).getByText("2001")).toBeInTheDocument();
    expect(api.data.cases.find((caseItem) => caseItem.id === 456)).toMatchObject(
      {
        assigned_moderator_id: 2001,
        updated_at: "2026-08-18T12:00:00Z",
      },
    );
    expect(api.data.caseEvents[456][5]).toMatchObject({
      id: 912,
      case_id: 456,
      moderator_id: 2001,
      event_type: "case_assigned",
      details: {
        previous_assigned_moderator_id: null,
        assigned_moderator_id: 2001,
      },
      created_at: "2026-08-18T12:00:00Z",
    });
    expect(queryClient.getQueryData(queryKeys.cases.events(456))).toEqual(
      api.data.caseEvents[456],
    );
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("unassigns a case and refreshes the summary and activity", async () => {
    const data = createSyntheticData();
    const case456 = data.cases.find((caseItem) => caseItem.id === 456);
    if (!case456) {
      throw new Error("Synthetic case 456 is required.");
    }
    case456.assigned_moderator_id = 2001;
    const api = createSyntheticApi({ data });
    renderApp("/cases/456");

    const { unassignForm } = await openCase456Forms();
    expect(getSummaryValue("Assigned moderator ID")).toBe("2001");
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);

    fireEvent.click(
      within(unassignForm).getByRole("button", { name: "Unassign case" }),
    );

    await waitFor(() => {
      expect(
        api.countCalls("DELETE", "/api/v1/cases/456/assignment"),
      ).toBe(1);
    });
    const unassignmentDelete = findCall(
      api.calls,
      "DELETE",
      "/api/v1/cases/456/assignment",
    );
    expect(unassignmentDelete?.headers.get("Authorization")).toBe(
      `Bearer ${TEST_SESSION_TOKEN}`,
    );
    expect(await within(unassignForm).findByRole("status")).toHaveTextContent(
      "Case 456 was unassigned.",
    );

    await waitFor(() => {
      expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(2);
      expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(2);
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
    expect(within(unassignedEvent).getByText("Assigned moderator ID"))
      .toBeInTheDocument();
    expect(within(unassignedEvent).getByText("Unassigned")).toBeInTheDocument();
    expect(api.data.cases.find((caseItem) => caseItem.id === 456)).toMatchObject(
      {
        assigned_moderator_id: null,
        updated_at: "2026-08-18T12:00:00Z",
      },
    );
    expect(api.data.caseEvents[456]).toHaveLength(6);
    expect(api.data.caseEvents[456][5]).toMatchObject({
      id: 912,
      event_type: "case_unassigned",
      details: {
        previous_assigned_moderator_id: 2001,
        assigned_moderator_id: null,
      },
    });
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("updates case status and refreshes the summary and new status event", async () => {
    const api = createSyntheticApi();
    renderApp("/cases/456");

    const { statusForm } = await openCase456Forms();
    const statusSelect = within(statusForm).getByLabelText(
      "New status",
    ) as HTMLSelectElement;
    expect(getSummaryValue("Status")).toBe("Investigating");
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);

    fireEvent.change(statusSelect, { target: { value: "pending_review" } });
    fireEvent.click(
      within(statusForm).getByRole("button", { name: "Update status" }),
    );

    await waitFor(() => {
      expect(api.countCalls("PATCH", "/api/v1/cases/456/status")).toBe(1);
    });
    const statusPatch = findCall(
      api.calls,
      "PATCH",
      "/api/v1/cases/456/status",
    );
    expect(statusPatch?.headers.get("Authorization")).toBe(
      `Bearer ${TEST_SESSION_TOKEN}`,
    );
    expect(statusPatch?.headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(statusPatch?.body))).toEqual({
      status: "pending_review",
    });
    expect(await within(statusForm).findByRole("status")).toHaveTextContent(
      "Case 456 status updated to Pending review.",
    );

    await waitFor(() => {
      expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(2);
      expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(2);
    });
    expect(getSummaryValue("Status")).toBe("Pending review");
    const activityRegion = screen.getByRole("region", {
      name: "Case activity",
    });
    const statusEvent = await within(activityRegion).findByRole("article", {
      name: "Case event 912: Status changed",
    });
    expect(within(statusEvent).getByText("Previous status"))
      .toBeInTheDocument();
    expect(within(statusEvent).getByText("Investigating"))
      .toBeInTheDocument();
    expect(within(statusEvent).getByText("New status")).toBeInTheDocument();
    expect(within(statusEvent).getByText("Pending review"))
      .toBeInTheDocument();
    expect(api.data.cases.find((caseItem) => caseItem.id === 456)).toMatchObject(
      {
        status: "pending_review",
        updated_at: "2026-08-18T12:00:00Z",
      },
    );
    expect(api.data.caseEvents[456]).toHaveLength(6);
    expect(api.data.caseEvents[456][5]).toMatchObject({
      id: 912,
      event_type: "status_changed",
      details: {
        previous_status: "investigating",
        new_status: "pending_review",
      },
    });
    expect(queryClient.getQueryData(queryKeys.cases.events(456))).toEqual(
      api.data.caseEvents[456],
    );
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("updates case priority and refreshes the summary and new priority event", async () => {
    const api = createSyntheticApi();
    renderApp("/cases/456");

    const { priorityForm } = await openCase456Forms();
    const prioritySelect = within(priorityForm).getByLabelText(
      "New priority",
    ) as HTMLSelectElement;
    expect(getSummaryValue("Priority")).toBe("High");
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);

    fireEvent.change(prioritySelect, { target: { value: "critical" } });
    fireEvent.click(
      within(priorityForm).getByRole("button", { name: "Update priority" }),
    );

    await waitFor(() => {
      expect(api.countCalls("PATCH", "/api/v1/cases/456/priority")).toBe(1);
    });
    const priorityPatch = findCall(
      api.calls,
      "PATCH",
      "/api/v1/cases/456/priority",
    );
    expect(priorityPatch?.headers.get("Authorization")).toBe(
      `Bearer ${TEST_SESSION_TOKEN}`,
    );
    expect(priorityPatch?.headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(priorityPatch?.body))).toEqual({
      priority: "critical",
    });
    expect(await within(priorityForm).findByRole("status")).toHaveTextContent(
      "Case 456 priority updated to Critical.",
    );

    await waitFor(() => {
      expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(2);
      expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(2);
    });
    expect(getSummaryValue("Priority")).toBe("Critical");
    const activityRegion = screen.getByRole("region", {
      name: "Case activity",
    });
    const priorityEvent = await within(activityRegion).findByRole("article", {
      name: "Case event 912: Priority changed",
    });
    expect(within(priorityEvent).getByText("Previous priority"))
      .toBeInTheDocument();
    expect(within(priorityEvent).getByText("High")).toBeInTheDocument();
    expect(within(priorityEvent).getByText("New priority"))
      .toBeInTheDocument();
    expect(within(priorityEvent).getByText("Critical")).toBeInTheDocument();
    expect(api.data.cases.find((caseItem) => caseItem.id === 456)).toMatchObject(
      {
        priority: "critical",
        updated_at: "2026-08-18T12:00:00Z",
      },
    );
    expect(api.data.caseEvents[456]).toHaveLength(6);
    expect(api.data.caseEvents[456][5]).toMatchObject({
      id: 912,
      event_type: "priority_changed",
      details: {
        previous_priority: "high",
        new_priority: "critical",
      },
    });
    expect(queryClient.getQueryData(queryKeys.cases.events(456))).toEqual(
      api.data.caseEvents[456],
    );
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("preserves server state and avoids invalidation or refetch when an assignment is rejected with 403", async () => {
    const api = createSyntheticApi();
    const originalCases = structuredClone(api.data.cases);
    const originalEvents = structuredClone(api.data.caseEvents[456]);
    renderApp("/cases/456");

    const { assignForm } = await openCase456Forms();
    const targetSelect = (await within(assignForm).findByLabelText(
      "Assignment target",
    )) as HTMLSelectElement;
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);

    fireEvent.change(targetSelect, { target: { value: "2002" } });
    fireEvent.click(
      within(assignForm).getByRole("button", { name: "Assign case" }),
    );

    await waitFor(() => {
      expect(
        api.countCalls("PATCH", "/api/v1/cases/456/assignment"),
      ).toBe(1);
    });
    const alert = await within(assignForm).findByRole("alert");
    expect(alert).toHaveAttribute("id", "case-assignment-error");
    expect(alert).toHaveTextContent(
      "You are not permitted to assign this case to the selected moderator.",
    );
    expect(document.body.textContent ?? "").not.toContain(
      "Synthetic assignment forbidden detail that must stay hidden.",
    );
    expect(targetSelect).toHaveValue("2002");
    expect(targetSelect).toBeEnabled();
    expect(assignForm).toHaveAttribute("aria-busy", "false");
    expectNoAriaInvalidControls();
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);
    expect(
      queryClient.getQueryState(queryKeys.cases.detail(456))?.isInvalidated,
    ).toBe(false);
    expect(
      queryClient.getQueryState(queryKeys.cases.events(456))?.isInvalidated,
    ).toBe(false);
    expect(queryClient.getQueryData(queryKeys.cases.detail(456))).toEqual(
      originalCases.find((caseItem) => caseItem.id === 456),
    );
    expect(queryClient.getQueryData(queryKeys.cases.events(456))).toEqual(
      originalEvents,
    );
    expect(api.data.cases).toEqual(originalCases);
    expect(api.data.caseEvents[456]).toEqual(originalEvents);
    expect(getSummaryValue("Assigned moderator ID")).toBe("Unassigned");
    expect(
      screen.queryByRole("article", { name: "Case event 912: Case assigned" }),
    ).toBeNull();
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("preserves server state when resolving without an associated report is rejected with 409", async () => {
    const data = createSyntheticData();
    data.caseEvents[456] = data.caseEvents[456].filter(
      (event) => event.event_type !== "report_added",
    );
    const api = createSyntheticApi({ data });
    const originalEvents = structuredClone(api.data.caseEvents[456]);
    renderApp("/cases/456");

    const { statusForm } = await openCase456Forms();
    const statusSelect = within(statusForm).getByLabelText(
      "New status",
    ) as HTMLSelectElement;
    expect(getSummaryValue("Status")).toBe("Investigating");

    fireEvent.change(statusSelect, { target: { value: "resolved" } });
    fireEvent.click(
      within(statusForm).getByRole("button", { name: "Update status" }),
    );

    await waitFor(() => {
      expect(api.countCalls("PATCH", "/api/v1/cases/456/status")).toBe(1);
    });
    const alert = await within(statusForm).findByRole("alert");
    expect(alert).toHaveAttribute("id", "case-status-error");
    expect(alert).toHaveTextContent(
      "The requested status change conflicts with the case's current state. Refresh the case and try again.",
    );
    expect(document.body.textContent ?? "").not.toContain(
      "Synthetic missing associated report detail that must stay hidden.",
    );
    expect(statusSelect).toHaveValue("resolved");
    expect(statusSelect).toBeEnabled();
    expect(statusForm).toHaveAttribute("aria-busy", "false");
    expectNoAriaInvalidControls();
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);
    expect(
      queryClient.getQueryState(queryKeys.cases.detail(456))?.isInvalidated,
    ).toBe(false);
    expect(
      queryClient.getQueryState(queryKeys.cases.events(456))?.isInvalidated,
    ).toBe(false);
    expect(api.data.cases.find((caseItem) => caseItem.id === 456)).toMatchObject(
      { status: "investigating" },
    );
    expect(api.data.caseEvents[456]).toEqual(originalEvents);
    expect(getSummaryValue("Status")).toBe("Investigating");
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("surfaces a safe error when the selected moderator no longer exists", async () => {
    const api = createSyntheticApi();
    renderApp("/cases/456");

    const { assignForm } = await openCase456Forms();
    const targetSelect = (await within(assignForm).findByLabelText(
      "Assignment target",
    )) as HTMLSelectElement;
    fireEvent.change(targetSelect, { target: { value: "2002" } });
    api.data.moderators = api.data.moderators.filter(
      (moderator) => moderator.id !== 2002,
    );
    fireEvent.click(
      within(assignForm).getByRole("button", { name: "Assign case" }),
    );

    await waitFor(() => {
      expect(
        api.countCalls("PATCH", "/api/v1/cases/456/assignment"),
      ).toBe(1);
    });
    const alert = await within(assignForm).findByRole("alert");
    expect(alert).toHaveTextContent(
      "The case or selected moderator could not be found. Refresh and try again.",
    );
    expect(document.body.textContent ?? "").not.toContain(
      "Synthetic assignment missing moderator detail.",
    );
    expect(targetSelect).toHaveValue("2002");
    expect(assignForm).toHaveAttribute("aria-busy", "false");
    expectNoAriaInvalidControls();
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);
    expect(
      queryClient.getQueryState(queryKeys.cases.detail(456))?.isInvalidated,
    ).toBe(false);
    expect(api.data.cases.find((caseItem) => caseItem.id === 456)).toMatchObject(
      { assigned_moderator_id: null },
    );
    expect(api.data.caseEvents[456]).toHaveLength(5);
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("follows the session-expiry lifecycle when an operational mutation receives 401", async () => {
    const rawDetail = "Synthetic expired priority detail.";
    const api = createSyntheticApi({
      intercept: (request) => {
        if (
          request.method === "PATCH" &&
          request.path === "/api/v1/cases/456/priority"
        ) {
          return jsonResponse({ detail: rawDetail }, 401);
        }
        return undefined;
      },
    });
    const { router } = renderApp("/cases/456");

    const { priorityForm } = await openCase456Forms();
    const prioritySelect = within(priorityForm).getByLabelText(
      "New priority",
    ) as HTMLSelectElement;
    expect(getToken()).toBe(TEST_SESSION_TOKEN);
    expect(queryClient.getQueryData(queryKeys.cases.detail(456))).toEqual(
      api.data.cases.find((caseItem) => caseItem.id === 456),
    );
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);

    fireEvent.change(prioritySelect, { target: { value: "critical" } });
    fireEvent.click(
      within(priorityForm).getByRole("button", { name: "Update priority" }),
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
    expect(router.state.location.state).toEqual({ from: "/cases/456" });
    expect(getToken()).toBeNull();
    expect(window.sessionStorage.length).toBe(0);
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(queryClient.getQueryData(queryKeys.cases.detail(456))).toBeUndefined();
    expect(
      queryClient.getQueryData(queryKeys.cases.events(456)),
    ).toBeUndefined();
    expect(
      screen.queryByRole("heading", { level: 1, name: "Case Details" }),
    ).toBeNull();
    expect(document.body.textContent ?? "").not.toContain(rawDetail);
    expect(api.countCalls("PATCH", "/api/v1/cases/456/priority")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);
    expect(api.data.cases.find((caseItem) => caseItem.id === 456)).toMatchObject(
      { priority: "high" },
    );
    expect(api.data.caseEvents[456]).toHaveLength(5);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("requires in-page close confirmation, supports cancel, and closes only after confirmation", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const data = createSyntheticData();
    const case456 = data.cases.find((caseItem) => caseItem.id === 456);
    if (!case456) {
      throw new Error("Synthetic case 456 is required.");
    }
    case456.status = "resolved";
    const api = createSyntheticApi({ data });
    renderApp("/cases/456");

    const { statusForm } = await openCase456Forms();
    const statusSelect = within(statusForm).getByLabelText(
      "New status",
    ) as HTMLSelectElement;
    expect(getSummaryValue("Status")).toBe("Resolved");
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);

    fireEvent.change(statusSelect, { target: { value: "closed" } });
    const confirmation = screen.getByRole("region", {
      name: "Confirm closing case 456",
    });
    expect(confirmation).toHaveTextContent(
      "You are about to close case 456. The status changes only after the server confirms the request.",
    );
    expect(api.countCalls("PATCH", "/api/v1/cases/456/status")).toBe(0);
    expect(confirmSpy).not.toHaveBeenCalled();

    fireEvent.click(
      within(confirmation).getByRole("button", { name: "Cancel" }),
    );
    expect(
      screen.queryByRole("region", { name: "Confirm closing case 456" }),
    ).toBeNull();
    expect(statusSelect).toHaveValue("resolved");
    expect(api.countCalls("PATCH", "/api/v1/cases/456/status")).toBe(0);
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(
      queryClient.getQueryState(queryKeys.cases.detail(456))?.isInvalidated,
    ).toBe(false);

    fireEvent.change(statusSelect, { target: { value: "closed" } });
    const reopenedConfirmation = screen.getByRole("region", {
      name: "Confirm closing case 456",
    });
    fireEvent.click(
      within(reopenedConfirmation).getByRole("button", {
        name: "Confirm close",
      }),
    );

    await waitFor(() => {
      expect(api.countCalls("PATCH", "/api/v1/cases/456/status")).toBe(1);
    });
    const statusPatch = findCall(
      api.calls,
      "PATCH",
      "/api/v1/cases/456/status",
    );
    expect(statusPatch?.headers.get("Authorization")).toBe(
      `Bearer ${TEST_SESSION_TOKEN}`,
    );
    expect(statusPatch?.headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(statusPatch?.body))).toEqual({ status: "closed" });
    expect(await within(statusForm).findByRole("status")).toHaveTextContent(
      "Case 456 status updated to Closed.",
    );
    expect(
      screen.queryByRole("region", { name: "Confirm closing case 456" }),
    ).toBeNull();
    expect(statusSelect).toHaveValue("closed");

    await waitFor(() => {
      expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(2);
      expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(2);
    });
    expect(getSummaryValue("Status")).toBe("Closed");
    const activityRegion = screen.getByRole("region", {
      name: "Case activity",
    });
    const closedEvent = await within(activityRegion).findByRole("article", {
      name: "Case event 912: Status changed",
    });
    expect(within(closedEvent).getByText("Previous status"))
      .toBeInTheDocument();
    expect(within(closedEvent).getByText("Resolved")).toBeInTheDocument();
    expect(within(closedEvent).getByText("New status")).toBeInTheDocument();
    expect(within(closedEvent).getByText("Closed")).toBeInTheDocument();
    expect(api.data.cases.find((caseItem) => caseItem.id === 456)).toMatchObject(
      {
        status: "closed",
        updated_at: "2026-08-18T12:00:00Z",
      },
    );
    expect(api.data.caseEvents[456]).toHaveLength(6);
    expect(api.data.caseEvents[456][5]).toMatchObject({
      id: 912,
      event_type: "status_changed",
      details: { previous_status: "resolved", new_status: "closed" },
    });
    expect(confirmSpy).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  });
});
