import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { queryClient } from "../lib/query/queryClient";
import { queryKeys } from "../lib/query/queryKeys";
import {
  createSyntheticApi,
  renderApplication,
  type SyntheticFetchCall,
} from "./applicationHarness";
import {
  TEST_SESSION_TOKEN,
  establishAuthenticatedSession,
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

function getSummaryValue(regionName: string, label: string): string {
  const summary = screen.getByRole("region", { name: regionName });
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

function clickNavLink(name: string) {
  const navigation = screen.getByRole("navigation", {
    name: "Primary navigation",
  });
  fireEvent.click(within(navigation).getByRole("link", { name }));
}

describe("Cross-feature write workflow integration", () => {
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

  it("completes investigation, case association and controls, and moderation while keeping each workflow independent", async () => {
    const api = createSyntheticApi();
    const originalUsers = structuredClone(api.data.users);
    const originalModerationActions = structuredClone(
      api.data.moderationActions,
    );
    const originalReport101 = structuredClone(
      api.data.reports.find((report) => report.id === 101),
    );
    expect(originalReport101).toMatchObject({
      status: "pending",
      assigned_moderator_id: null,
    });
    expect(originalModerationActions[22]).toBeUndefined();

    const { router } = renderApp("/investigations");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Investigation Workspace",
      }),
    ).toBeInTheDocument();
    const reportSelect = await screen.findByLabelText("Report");
    await waitFor(() => {
      expect(
        within(reportSelect).getByRole("option", {
          name: "Report 101 — harassment (Pending)",
        }),
      ).toBeInTheDocument();
    });
    fireEvent.change(reportSelect, { target: { value: "101" } });
    await waitFor(() => {
      expect(router.state.location.search).toBe("?report_id=101");
    });

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Report information",
      }),
    ).toBeInTheDocument();
    const notesRegion = await screen.findByRole("region", {
      name: "Investigation notes",
    });
    const evidenceRegion = screen.getByRole("region", { name: "Evidence" });
    expect(
      await within(notesRegion).findByText(
        "Initial review confirms the reported thread.",
      ),
    ).toBeInTheDocument();
    expect(
      await within(evidenceRegion).findByText(
        "https://example.com/evidence/1",
      ),
    ).toBeInTheDocument();

    const noteContent =
      "Integrated synthetic note added before case and moderation work.";
    const noteForm = within(notesRegion).getByRole("form", {
      name: "Add investigation note to report 101",
    });
    fireEvent.change(within(noteForm).getByLabelText("Note content"), {
      target: { value: noteContent },
    });
    fireEvent.click(
      within(noteForm).getByRole("button", { name: "Add note" }),
    );
    await waitFor(() => {
      expect(api.countCalls("POST", "/api/v1/reports/101/notes")).toBe(1);
    });
    expect(await within(noteForm).findByRole("status")).toHaveTextContent(
      "Note added to report 101.",
    );
    await waitFor(() => {
      expect(
        within(notesRegion).getByText(noteContent),
      ).toBeInTheDocument();
      expect(api.countCalls("GET", "/api/v1/reports/101/notes")).toBe(2);
    });

    const evidenceReference = "Integrated synthetic archive reference 101";
    const evidenceDescription =
      "Integrated synthetic evidence detail that remains attached to report 101.";
    const evidenceForm = within(evidenceRegion).getByRole("form", {
      name: "Add evidence to report 101",
    });
    fireEvent.change(within(evidenceForm).getByLabelText("Evidence type"), {
      target: { value: "external_reference" },
    });
    fireEvent.change(within(evidenceForm).getByLabelText("Reference"), {
      target: { value: evidenceReference },
    });
    fireEvent.change(within(evidenceForm).getByLabelText("Description"), {
      target: { value: evidenceDescription },
    });
    fireEvent.click(
      within(evidenceForm).getByRole("button", { name: "Add evidence" }),
    );
    await waitFor(() => {
      expect(api.countCalls("POST", "/api/v1/reports/101/evidence")).toBe(1);
    });
    expect(await within(evidenceForm).findByRole("status")).toHaveTextContent(
      "Evidence added to report 101.",
    );
    await waitFor(() => {
      expect(
        within(evidenceRegion).getByText(evidenceReference),
      ).toBeInTheDocument();
      expect(api.countCalls("GET", "/api/v1/reports/101/evidence")).toBe(2);
    });
    expect(api.data.investigationNotes[101]).toHaveLength(2);
    expect(api.data.investigationNotes[101][1]).toMatchObject({
      report_id: 101,
      moderator_id: 2001,
      content: noteContent,
    });
    expect(api.data.reportEvidence[101]).toHaveLength(2);
    expect(api.data.reportEvidence[101][1]).toMatchObject({
      report_id: 101,
      submitted_by_moderator_id: 2001,
      evidence_type: "external_reference",
      reference: evidenceReference,
      description: evidenceDescription,
    });
    expect(
      queryClient.getQueryData(queryKeys.investigation.notes(101)),
    ).toEqual(api.data.investigationNotes[101]);
    expect(
      queryClient.getQueryData(queryKeys.investigation.evidence(101)),
    ).toEqual(api.data.reportEvidence[101]);
    expect(api.data.reports.find((report) => report.id === 101)).toEqual(
      originalReport101,
    );
    expect(api.data.moderationActions).toEqual(originalModerationActions);
    expect(api.data.users).toEqual(originalUsers);

    clickNavLink("Case Management");
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Case Management",
      }),
    ).toBeInTheDocument();
    const createForm = await screen.findByRole("form", {
      name: "Create investigation case",
    });
    const caseTitle = "Integrated synthetic multi-workflow review";
    const caseDescription =
      "Synthetic case created to verify cross-feature integration.";
    fireEvent.change(within(createForm).getByLabelText("Title"), {
      target: { value: caseTitle },
    });
    fireEvent.change(
      within(createForm).getByLabelText("Description (optional)"),
      { target: { value: caseDescription } },
    );
    fireEvent.click(
      within(createForm).getByRole("button", { name: "Create case" }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/cases/458");
    });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Case Details",
      }),
    ).toBeInTheDocument();
    await screen.findByRole("region", { name: "Case information" });
    expect(getSummaryValue("Case information", "Case ID")).toBe("458");
    expect(getSummaryValue("Case information", "Title")).toBe(caseTitle);
    expect(getSummaryValue("Case information", "Status")).toBe("Open");
    expect(getSummaryValue("Case information", "Priority")).toBe("Normal");
    expect(
      getSummaryValue("Case information", "Assigned moderator ID"),
    ).toBe("Unassigned");
    await screen.findByRole("article", {
      name: "Case event 912: Case created",
    });
    expect(api.data.cases.find((caseItem) => caseItem.id === 458)).toMatchObject(
      {
        title: caseTitle,
        description: caseDescription,
        status: "open",
        priority: "normal",
        assigned_moderator_id: null,
        created_by_moderator_id: 2001,
      },
    );
    expect(api.data.caseEvents[458]).toHaveLength(1);

    const associationForm = await screen.findByRole("form", {
      name: "Associate report with case 458",
    });
    fireEvent.change(within(associationForm).getByLabelText("Report ID"), {
      target: { value: "101" },
    });
    fireEvent.click(
      within(associationForm).getByRole("button", {
        name: "Associate report",
      }),
    );
    await waitFor(() => {
      expect(api.countCalls("POST", "/api/v1/cases/458/reports")).toBe(1);
    });
    expect(await within(associationForm).findByRole("status")).toHaveTextContent(
      "Report 101 associated with case 458.",
    );
    const reportAddedEvent = await screen.findByRole("article", {
      name: "Case event 913: Report added",
    });
    expect(
      within(reportAddedEvent).getByText("Report ID"),
    ).toBeInTheDocument();
    expect(within(reportAddedEvent).getByText("101")).toBeInTheDocument();
    await waitFor(() => {
      expect(api.countCalls("GET", "/api/v1/cases/458/events")).toBe(2);
    });
    const associatedReportsRegion = screen.getByRole("region", {
      name: "Associated reports",
    });
    expect(
      within(associatedReportsRegion).getByRole("link", {
        name: "View report 101",
      }),
    ).toBeInTheDocument();
    expect(api.data.reports.find((report) => report.id === 101)).toEqual(
      originalReport101,
    );
    expect(api.data.moderationActions).toEqual(originalModerationActions);
    expect(api.data.users).toEqual(originalUsers);

    const assignForm = await screen.findByRole("form", {
      name: "Assign case 458",
    });
    const assignmentSelect = (await within(assignForm).findByLabelText(
      "Assignment target",
    )) as HTMLSelectElement;
    await waitFor(() => {
      expect(
        within(assignmentSelect).getByRole("option", {
          name: /Sarah Khan \(mod_sarah\) — ID 2001/,
        }),
      ).toBeInTheDocument();
    });
    fireEvent.change(assignmentSelect, { target: { value: "2001" } });
    fireEvent.click(
      within(assignForm).getByRole("button", { name: "Assign case" }),
    );
    await waitFor(() => {
      expect(
        api.countCalls("PATCH", "/api/v1/cases/458/assignment"),
      ).toBe(1);
    });
    expect(await within(assignForm).findByRole("status")).toHaveTextContent(
      "Case 458 assigned to Sarah Khan (mod_sarah, ID 2001).",
    );
    await screen.findByRole("article", {
      name: "Case event 914: Case assigned",
    });
    await waitFor(() => {
      expect(
        getSummaryValue("Case information", "Assigned moderator ID"),
      ).toBe("2001");
    });

    const priorityForm = screen.getByRole("form", {
      name: "Update priority for case 458",
    });
    fireEvent.change(within(priorityForm).getByLabelText("New priority"), {
      target: { value: "high" },
    });
    fireEvent.click(
      within(priorityForm).getByRole("button", { name: "Update priority" }),
    );
    await waitFor(() => {
      expect(
        api.countCalls("PATCH", "/api/v1/cases/458/priority"),
      ).toBe(1);
    });
    expect(await within(priorityForm).findByRole("status")).toHaveTextContent(
      "Case 458 priority updated to High.",
    );
    await screen.findByRole("article", {
      name: "Case event 915: Priority changed",
    });
    await waitFor(() => {
      expect(getSummaryValue("Case information", "Priority")).toBe("High");
    });

    const statusForm = screen.getByRole("form", {
      name: "Update status for case 458",
    });
    async function applyStatusTransition(
      status: string,
      statusLabel: string,
      eventId: number,
    ) {
      fireEvent.change(within(statusForm).getByLabelText("New status"), {
        target: { value: status },
      });
      fireEvent.click(
        within(statusForm).getByRole("button", { name: "Update status" }),
      );
      await screen.findByRole("article", {
        name: `Case event ${eventId}: Status changed`,
      });
      expect(await within(statusForm).findByRole("status")).toHaveTextContent(
        `Case 458 status updated to ${statusLabel}.`,
      );
      await waitFor(() => {
        expect(getSummaryValue("Case information", "Status")).toBe(
          statusLabel,
        );
      });
    }

    await applyStatusTransition("investigating", "Investigating", 916);
    await applyStatusTransition("pending_review", "Pending review", 917);
    await applyStatusTransition("resolved", "Resolved", 918);

    fireEvent.change(within(statusForm).getByLabelText("New status"), {
      target: { value: "closed" },
    });
    const closeConfirmation = within(statusForm).getByRole("region", {
      name: "Confirm closing case 458",
    });
    expect(closeConfirmation).toHaveTextContent(
      "You are about to close case 458. The status changes only after the server confirms the request.",
    );
    expect(api.countCalls("PATCH", "/api/v1/cases/458/status")).toBe(3);
    fireEvent.click(
      within(closeConfirmation).getByRole("button", {
        name: "Confirm close",
      }),
    );
    await screen.findByRole("article", {
      name: "Case event 919: Status changed",
    });
    expect(await within(statusForm).findByRole("status")).toHaveTextContent(
      "Case 458 status updated to Closed.",
    );
    await waitFor(() => {
      expect(getSummaryValue("Case information", "Status")).toBe("Closed");
    });

    const activityRegion = screen.getByRole("region", {
      name: "Case activity",
    });
    expect(within(activityRegion).getAllByRole("article")).toHaveLength(8);
    expect(api.data.caseEvents[458].map((event) => event.id)).toEqual([
      912, 913, 914, 915, 916, 917, 918, 919,
    ]);
    expect(api.data.caseEvents[458].map((event) => event.event_type)).toEqual([
      "case_created",
      "report_added",
      "case_assigned",
      "priority_changed",
      "status_changed",
      "status_changed",
      "status_changed",
      "status_changed",
    ]);
    expect(api.data.cases.find((caseItem) => caseItem.id === 458)).toMatchObject(
      {
        status: "closed",
        priority: "high",
        assigned_moderator_id: 2001,
      },
    );

    clickNavLink("Case Management");
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Case Management",
      }),
    ).toBeInTheDocument();
    const updatedCaseLink = await screen.findByRole("link", {
      name: "View case 458",
    });
    const updatedCaseRow = updatedCaseLink.closest("tr");
    expect(updatedCaseRow).not.toBeNull();
    expect(
      within(updatedCaseRow as HTMLTableRowElement).getByText(caseTitle),
    ).toBeInTheDocument();
    expect(
      within(updatedCaseRow as HTMLTableRowElement).getByText("Closed"),
    ).toBeInTheDocument();
    expect(
      within(updatedCaseRow as HTMLTableRowElement).getByText("High"),
    ).toBeInTheDocument();
    expect(
      within(updatedCaseRow as HTMLTableRowElement).getAllByText("2001"),
    ).toHaveLength(2);
    expect(api.data.moderationActions).toEqual(originalModerationActions);
    expect(api.data.reports.find((report) => report.id === 101)).toEqual(
      originalReport101,
    );
    expect(api.data.users).toEqual(originalUsers);

    clickNavLink("Report Queue");
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Report Queue",
      }),
    ).toBeInTheDocument();
    const reportFilters = screen.getByRole("navigation", {
      name: "Filter reports by status",
    });
    fireEvent.click(within(reportFilters).getByRole("link", { name: "Pending" }));
    await waitFor(() => {
      expect(router.state.location.search).toBe("?status=pending");
    });
    expect(
      await screen.findByRole("region", { name: "Reports table" }),
    ).toBeInTheDocument();
    const pendingReportLink = await screen.findByRole("link", {
      name: "View report 101",
    });
    expect(api.countCalls("GET", "/api/v1/reports", "?status=pending")).toBe(1);
    fireEvent.click(pendingReportLink);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/reports/101");
    });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Report Details",
      }),
    ).toBeInTheDocument();
    await screen.findByRole("region", { name: "Report information" });
    expect(getSummaryValue("Report information", "Status")).toBe("Pending");
    expect(
      getSummaryValue("Report information", "Assigned moderator ID"),
    ).toBe("Unassigned");
    const moderationForm = await screen.findByRole("form", {
      name: "Record moderation decision for report 101",
    });
    await waitFor(() => {
      expect(api.countCalls("GET", "/api/v1/users/22")).toBe(1);
    });

    const caseBeforeModeration = structuredClone(
      api.data.cases.find((caseItem) => caseItem.id === 458),
    );
    const caseEventsBeforeModeration = structuredClone(
      api.data.caseEvents[458],
    );
    const usersBeforeModeration = structuredClone(api.data.users);

    const moderationReason =
      "Integrated synthetic warning rationale for report 101.";
    fireEvent.change(within(moderationForm).getByLabelText("Decision"), {
      target: { value: "warning" },
    });
    fireEvent.change(within(moderationForm).getByLabelText("Reason"), {
      target: { value: moderationReason },
    });
    fireEvent.click(
      within(moderationForm).getByRole("button", {
        name: "Review moderation decision",
      }),
    );
    const moderationConfirmation = within(moderationForm).getByRole("region", {
      name: "Confirm moderation decision for report 101",
    });
    fireEvent.click(
      within(moderationConfirmation).getByRole("button", {
        name: "Confirm decision",
      }),
    );

    await waitFor(() => {
      expect(
        api.countCalls("POST", "/api/v1/reports/101/moderation"),
      ).toBe(1);
    });
    const moderationSuccess = await within(moderationForm).findByText(
      /Moderation decision recorded:/,
    );
    expect(moderationSuccess).toHaveAttribute("role", "status");
    expect(moderationSuccess).toHaveTextContent(
      "Moderation decision recorded: Warning action (ID 304) for report 101. Report status is now Resolved. This decision was added to moderation history and does not directly change the user's account status.",
    );
    await waitFor(() => {
      expect(api.countCalls("GET", "/api/v1/reports/101")).toBe(2);
      expect(getSummaryValue("Report information", "Status")).toBe("Resolved");
      expect(
        getSummaryValue("Report information", "Assigned moderator ID"),
      ).toBe("2001");
    });
    expect(api.data.reports.find((report) => report.id === 101)).toMatchObject(
      {
        status: "resolved",
        assigned_moderator_id: 2001,
      },
    );
    expect(api.data.moderationActions[22]).toHaveLength(1);
    expect(api.data.moderationActions[22][0]).toMatchObject({
      id: 304,
      user_id: 22,
      moderator_id: 2001,
      report_id: 101,
      action: "warning",
      reason: moderationReason,
    });
    expect(api.data.moderationActions[1001]).toEqual(
      originalModerationActions[1001],
    );
    expect(api.data.moderationActions[1002]).toEqual(
      originalModerationActions[1002],
    );
    expect(api.data.cases.find((caseItem) => caseItem.id === 458)).toEqual(
      caseBeforeModeration,
    );
    expect(api.data.caseEvents[458]).toEqual(caseEventsBeforeModeration);
    expect(api.data.users).toEqual(usersBeforeModeration);
    expect(api.data.investigationNotes[101]).toHaveLength(2);
    expect(api.data.reportEvidence[101]).toHaveLength(2);

    clickNavLink("Moderation History");
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Moderation History",
      }),
    ).toBeInTheDocument();
    const userSelect = (await screen.findByLabelText("User")) as HTMLSelectElement;
    await waitFor(() => {
      expect(
        within(userSelect).getByRole("option", {
          name: "User 22 — reported_twenty_two (restricted)",
        }),
      ).toBeInTheDocument();
    });
    fireEvent.change(userSelect, { target: { value: "22" } });
    await waitFor(() => {
      expect(router.state.location.search).toBe("?user_id=22");
    });
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Moderation history for user 22",
      }),
    ).toBeInTheDocument();
    const historyTable = await screen.findByRole("region", {
      name: "Moderation history table",
    });
    const historyReportLink = await within(historyTable).findByRole("link", {
      name: "View report 101",
    });
    const historyRow = historyReportLink.closest("tr");
    expect(historyRow).not.toBeNull();
    expect(
      within(historyRow as HTMLTableRowElement).getByText("304"),
    ).toBeInTheDocument();
    expect(
      within(historyRow as HTMLTableRowElement).getByText("Warning"),
    ).toBeInTheDocument();
    expect(
      within(historyRow as HTMLTableRowElement).getAllByText("22"),
    ).toHaveLength(1);
    expect(
      within(historyRow as HTMLTableRowElement).getByText("2001"),
    ).toBeInTheDocument();
    expect(
      within(historyRow as HTMLTableRowElement).getByText(moderationReason),
    ).toBeInTheDocument();
    expect(api.countCalls("GET", "/api/v1/users/22/moderation-actions")).toBe(1);
    expect(api.data.moderationActions[22][0].id).toBe(304);

    clickNavLink("Report Queue");
    await screen.findByRole("heading", { level: 1, name: "Report Queue" });
    const queueFilters = screen.getByRole("navigation", {
      name: "Filter reports by status",
    });
    fireEvent.click(within(queueFilters).getByRole("link", { name: "Pending" }));
    await waitFor(() => {
      expect(router.state.location.search).toBe("?status=pending");
    });
    await waitFor(() => {
      expect(
        api.countCalls("GET", "/api/v1/reports", "?status=pending"),
      ).toBe(2);
    });
    expect(
      await screen.findByRole("link", { name: "View report 102" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "View report 101" }),
    ).toBeNull();

    const pendingFilters = screen.getByRole("navigation", {
      name: "Filter reports by status",
    });
    fireEvent.click(
      within(pendingFilters).getByRole("link", { name: "Resolved" }),
    );
    await waitFor(() => {
      expect(router.state.location.search).toBe("?status=resolved");
    });
    const resolvedReportLink = await screen.findByRole("link", {
      name: "View report 101",
    });
    const resolvedRow = resolvedReportLink.closest("tr");
    expect(resolvedRow).not.toBeNull();
    expect(
      within(resolvedRow as HTMLTableRowElement).getByText("Resolved"),
    ).toBeInTheDocument();
    expect(
      within(resolvedRow as HTMLTableRowElement).getByText("2001"),
    ).toBeInTheDocument();

    clickNavLink("Investigation Workspace");
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Investigation Workspace",
      }),
    ).toBeInTheDocument();
    const finalReportSelect = await screen.findByLabelText("Report");
    await waitFor(() => {
      expect(
        within(finalReportSelect).getByRole("option", {
          name: "Report 101 — harassment (Resolved)",
        }),
      ).toBeInTheDocument();
    });
    fireEvent.change(finalReportSelect, { target: { value: "101" } });
    await waitFor(() => {
      expect(router.state.location.search).toBe("?report_id=101");
    });
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Report information",
      }),
    ).toBeInTheDocument();
    expect(getSummaryValue("Report information", "Status")).toBe("Resolved");
    const finalNotesRegion = await screen.findByRole("region", {
      name: "Investigation notes",
    });
    const finalEvidenceRegion = screen.getByRole("region", {
      name: "Evidence",
    });
    expect(
      await within(finalNotesRegion).findByText(noteContent),
    ).toBeInTheDocument();
    expect(
      await within(finalEvidenceRegion).findByText(evidenceReference),
    ).toBeInTheDocument();
    expect(api.data.investigationNotes[101]).toHaveLength(2);
    expect(api.data.reportEvidence[101]).toHaveLength(2);
    expect(
      findCall(api.calls, "POST", "/api/v1/reports/101/notes"),
    ).toBeDefined();
    expect(
      findCall(api.calls, "POST", "/api/v1/reports/101/evidence"),
    ).toBeDefined();
    expect(findCall(api.calls, "POST", "/api/v1/cases")).toBeDefined();
    expect(
      findCall(api.calls, "POST", "/api/v1/cases/458/reports"),
    ).toBeDefined();
    expect(
      findCall(api.calls, "PATCH", "/api/v1/cases/458/assignment"),
    ).toBeDefined();
    expect(
      findCall(api.calls, "PATCH", "/api/v1/cases/458/priority"),
    ).toBeDefined();
    expect(
      findCall(api.calls, "PATCH", "/api/v1/cases/458/status"),
    ).toBeDefined();
    expect(
      findCall(api.calls, "POST", "/api/v1/reports/101/moderation"),
    ).toBeDefined();
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  }, 15_000);
});
