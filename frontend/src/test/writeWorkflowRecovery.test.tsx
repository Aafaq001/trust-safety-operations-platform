import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { queryClient } from "../lib/query/queryClient";
import { queryKeys } from "../lib/query/queryKeys";
import {
  createSyntheticApi,
  renderApplication,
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

function expectNoAriaInvalidControls() {
  const controls = document.querySelectorAll<HTMLElement>(
    "input, select, textarea",
  );
  controls.forEach((control) => {
    expect(control).not.toHaveAttribute("aria-invalid");
    expect(control).not.toHaveAttribute("aria-describedby");
  });
}

function expectNoQueryInvalidated() {
  for (const query of queryClient.getQueryCache().getAll()) {
    expect(query.state.isInvalidated).toBe(false);
  }
}

function expectNoSuccessFeedback(form: HTMLElement) {
  expect(form.querySelector(".form-success")).toBeNull();
  expect(within(form).queryByRole("status")).toBeNull();
}

describe("Cross-feature write failure isolation and recovery", () => {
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

  it("keeps notes, caches, and fields isolated when a note write is rejected, then recovers on retry", async () => {
    const rawDetail =
      "Synthetic raw investigation note conflict detail that must stay hidden.";
    let rejectFirstNote = true;
    const api = createSyntheticApi({
      intercept: (request) => {
        if (
          rejectFirstNote &&
          request.method === "POST" &&
          request.path === "/api/v1/reports/101/notes"
        ) {
          rejectFirstNote = false;
          return jsonResponse({ detail: rawDetail }, 409);
        }
        return undefined;
      },
    });
    const { router } = renderApp("/investigations?report_id=101");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Investigation Workspace",
      }),
    ).toBeInTheDocument();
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

    const originalNotes = structuredClone(api.data.investigationNotes[101]);
    const originalEvidence = structuredClone(api.data.reportEvidence[101]);
    const originalReport = structuredClone(
      api.data.reports.find((report) => report.id === 101),
    );
    expect(api.countCalls("GET", "/api/v1/reports/101/notes")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/101/evidence")).toBe(1);

    const noteForm = within(notesRegion).getByRole("form", {
      name: "Add investigation note to report 101",
    });
    const noteContent = within(noteForm).getByLabelText(
      "Note content",
    ) as HTMLTextAreaElement;
    const draft = "Note draft that must survive a rejected write.";
    fireEvent.change(noteContent, { target: { value: draft } });
    fireEvent.click(
      within(noteForm).getByRole("button", { name: "Add note" }),
    );

    await waitFor(() => {
      expect(api.countCalls("POST", "/api/v1/reports/101/notes")).toBe(1);
    });
    const alert = await within(noteForm).findByRole("alert");
    expect(alert).toHaveAttribute("id", "investigation-note-error");
    expect(alert).toHaveTextContent(
      "The note conflicts with the current state of the report. Refresh the workspace and try again.",
    );
    expect(document.body.textContent ?? "").not.toContain(rawDetail);
    expect(noteContent).toHaveValue(draft);
    expect(noteContent).toBeEnabled();
    expect(noteForm).toHaveAttribute("aria-busy", "false");
    expectNoSuccessFeedback(noteForm);
    expectNoAriaInvalidControls();
    expectNoQueryInvalidated();
    expect(api.data.investigationNotes[101]).toEqual(originalNotes);
    expect(api.data.reportEvidence[101]).toEqual(originalEvidence);
    expect(api.data.reports.find((report) => report.id === 101)).toEqual(
      originalReport,
    );
    expect(queryClient.getQueryData(queryKeys.investigation.notes(101))).toEqual(
      originalNotes,
    );
    expect(
      queryClient.getQueryData(queryKeys.investigation.evidence(101)),
    ).toEqual(originalEvidence);
    expect(api.countCalls("GET", "/api/v1/reports/101/notes")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/101/evidence")).toBe(1);
    expect(router.state.location.pathname).toBe("/investigations");
    expect(router.state.location.search).toBe("?report_id=101");

    fireEvent.click(
      within(noteForm).getByRole("button", { name: "Add note" }),
    );
    await waitFor(() => {
      expect(api.countCalls("POST", "/api/v1/reports/101/notes")).toBe(2);
    });
    expect(await within(noteForm).findByRole("status")).toHaveTextContent(
      "Note added to report 101.",
    );
    await waitFor(() => {
      expect(api.countCalls("GET", "/api/v1/reports/101/notes")).toBe(2);
    });
    expect(within(noteForm).queryByRole("alert")).toBeNull();
    expect(noteContent).toHaveValue("");
    expect(api.data.investigationNotes[101]).toHaveLength(2);
    expect(
      within(notesRegion).getByText(draft),
    ).toBeInTheDocument();
    expect(router.state.location.search).toBe("?report_id=101");
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("keeps evidence, caches, and fields isolated when server validation rejects evidence, then recovers on retry", async () => {
    const rawDetail =
      "Synthetic raw evidence validation server detail that must stay hidden.";
    let rejectFirstEvidence = true;
    const api = createSyntheticApi({
      intercept: (request) => {
        if (
          rejectFirstEvidence &&
          request.method === "POST" &&
          request.path === "/api/v1/reports/101/evidence"
        ) {
          rejectFirstEvidence = false;
          return jsonResponse(
            {
              detail: [
                { loc: ["body", "reference"], msg: rawDetail },
              ],
            },
            422,
          );
        }
        return undefined;
      },
    });
    renderApp("/investigations?report_id=101");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Investigation Workspace",
      }),
    ).toBeInTheDocument();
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

    const originalEvidence = structuredClone(api.data.reportEvidence[101]);
    const originalNotes = structuredClone(api.data.investigationNotes[101]);
    expect(api.countCalls("GET", "/api/v1/reports/101/evidence")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/101/notes")).toBe(1);

    const evidenceForm = within(evidenceRegion).getByRole("form", {
      name: "Add evidence to report 101",
    });
    const typeSelect = within(evidenceForm).getByLabelText(
      "Evidence type",
    ) as HTMLSelectElement;
    const referenceInput = within(evidenceForm).getByLabelText(
      "Reference",
    ) as HTMLInputElement;
    const descriptionInput = within(evidenceForm).getByLabelText(
      "Description",
    ) as HTMLTextAreaElement;
    const reference = "https://example.com/evidence/integration-retry";
    const description = "Synthetic evidence draft retained after rejection.";
    fireEvent.change(typeSelect, { target: { value: "url" } });
    fireEvent.change(referenceInput, { target: { value: reference } });
    fireEvent.change(descriptionInput, { target: { value: description } });
    fireEvent.click(
      within(evidenceForm).getByRole("button", { name: "Add evidence" }),
    );

    await waitFor(() => {
      expect(api.countCalls("POST", "/api/v1/reports/101/evidence")).toBe(1);
    });
    const alert = await within(evidenceForm).findByRole("alert");
    expect(alert).toHaveAttribute("id", "report-evidence-error");
    expect(alert).toHaveTextContent(
      "The evidence reference could not be validated. Check the entered information and try again.",
    );
    expect(document.body.textContent ?? "").not.toContain(rawDetail);
    expect(typeSelect).toHaveValue("url");
    expect(referenceInput).toHaveValue(reference);
    expect(descriptionInput).toHaveValue(description);
    expect(typeSelect).toBeEnabled();
    expect(referenceInput).toBeEnabled();
    expect(descriptionInput).toBeEnabled();
    expect(evidenceForm).toHaveAttribute("aria-busy", "false");
    expectNoSuccessFeedback(evidenceForm);
    expectNoAriaInvalidControls();
    expectNoQueryInvalidated();
    expect(api.data.reportEvidence[101]).toEqual(originalEvidence);
    expect(api.data.investigationNotes[101]).toEqual(originalNotes);
    expect(
      queryClient.getQueryData(queryKeys.investigation.evidence(101)),
    ).toEqual(originalEvidence);
    expect(queryClient.getQueryData(queryKeys.investigation.notes(101))).toEqual(
      originalNotes,
    );
    expect(api.countCalls("GET", "/api/v1/reports/101/evidence")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/101/notes")).toBe(1);

    fireEvent.click(
      within(evidenceForm).getByRole("button", { name: "Add evidence" }),
    );
    await waitFor(() => {
      expect(api.countCalls("POST", "/api/v1/reports/101/evidence")).toBe(2);
    });
    expect(await within(evidenceForm).findByRole("status")).toHaveTextContent(
      "Evidence added to report 101.",
    );
    await waitFor(() => {
      expect(api.countCalls("GET", "/api/v1/reports/101/evidence")).toBe(2);
    });
    expect(within(evidenceForm).queryByRole("alert")).toBeNull();
    expect(typeSelect).toHaveValue("");
    expect(referenceInput).toHaveValue("");
    expect(descriptionInput).toHaveValue("");
    expect(api.data.reportEvidence[101]).toHaveLength(2);
    expect(
      within(evidenceRegion).getByText(reference),
    ).toBeInTheDocument();
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("keeps case creation isolated on rejection and recovers by creating the case without reloading", async () => {
    const rawDetail =
      "Synthetic raw case creation conflict detail that must stay hidden.";
    let rejectFirstCreate = true;
    const api = createSyntheticApi({
      intercept: (request) => {
        if (
          rejectFirstCreate &&
          request.method === "POST" &&
          request.path === "/api/v1/cases"
        ) {
          rejectFirstCreate = false;
          return jsonResponse({ detail: rawDetail }, 409);
        }
        return undefined;
      },
    });
    const { router } = renderApp("/cases");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Case Management",
      }),
    ).toBeInTheDocument();
    const createForm = await screen.findByRole("form", {
      name: "Create investigation case",
    });
    const originalCases = structuredClone(api.data.cases);
    const originalEvents = structuredClone(api.data.caseEvents);
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(1);

    const title = "Synthetic rejected-then-created case";
    const description = "Case draft retained across a rejected creation.";
    const titleInput = within(createForm).getByLabelText(
      "Title",
    ) as HTMLInputElement;
    const prioritySelect = within(createForm).getByLabelText(
      "Priority",
    ) as HTMLSelectElement;
    const descriptionInput = within(createForm).getByLabelText(
      "Description (optional)",
    ) as HTMLTextAreaElement;
    fireEvent.change(titleInput, { target: { value: title } });
    fireEvent.change(prioritySelect, { target: { value: "high" } });
    fireEvent.change(descriptionInput, { target: { value: description } });
    fireEvent.click(
      within(createForm).getByRole("button", { name: "Create case" }),
    );

    await waitFor(() => {
      expect(api.countCalls("POST", "/api/v1/cases")).toBe(1);
    });
    const alert = await within(createForm).findByRole("alert");
    expect(alert).toHaveAttribute("id", "case-create-error");
    expect(alert).toHaveTextContent(
      "The case could not be created because of a conflict. Refresh the case list and try again.",
    );
    expect(document.body.textContent ?? "").not.toContain(rawDetail);
    expect(router.state.location.pathname).toBe("/cases");
    expect(titleInput).toHaveValue(title);
    expect(prioritySelect).toHaveValue("high");
    expect(descriptionInput).toHaveValue(description);
    expect(titleInput).toBeEnabled();
    expect(prioritySelect).toBeEnabled();
    expect(descriptionInput).toBeEnabled();
    expect(createForm).toHaveAttribute("aria-busy", "false");
    expectNoSuccessFeedback(createForm);
    expectNoAriaInvalidControls();
    expectNoQueryInvalidated();
    expect(api.data.cases).toEqual(originalCases);
    expect(api.data.caseEvents).toEqual(originalEvents);
    expect(queryClient.getQueryData(queryKeys.cases.list())).toEqual(
      originalCases,
    );
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(1);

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
    expect(getSummaryValue("Case information", "Title")).toBe(title);
    expect(getSummaryValue("Case information", "Priority")).toBe("High");
    expect(api.data.cases).toHaveLength(3);
    expect(api.data.cases.find((caseItem) => caseItem.id === 458)).toMatchObject(
      {
        title,
        description,
        status: "open",
        priority: "high",
      },
    );
    expect(api.data.caseEvents[458]).toHaveLength(1);
    expect(api.data.caseEvents[458][0]).toMatchObject({
      id: 912,
      event_type: "case_created",
    });
    expect(api.countCalls("POST", "/api/v1/cases")).toBe(2);
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("keeps case association isolated on conflict and recovers with another report without reloading", async () => {
    const api = createSyntheticApi();
    const { router } = renderApp("/cases/456");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Case Details",
      }),
    ).toBeInTheDocument();
    await screen.findByRole("article", {
      name: "Case event 905: Priority changed",
    });
    const associationForm = await screen.findByRole("form", {
      name: "Associate report with case 456",
    });
    const originalCase = structuredClone(
      api.data.cases.find((caseItem) => caseItem.id === 456),
    );
    const originalEvents = structuredClone(api.data.caseEvents[456]);
    const originalReport = structuredClone(
      api.data.reports.find((report) => report.id === 101),
    );
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);

    const reportIdInput = within(associationForm).getByLabelText(
      "Report ID",
    ) as HTMLInputElement;
    fireEvent.change(reportIdInput, { target: { value: "101" } });
    fireEvent.click(
      within(associationForm).getByRole("button", {
        name: "Associate report",
      }),
    );

    await waitFor(() => {
      expect(api.countCalls("POST", "/api/v1/cases/456/reports")).toBe(1);
    });
    const alert = await within(associationForm).findByRole("alert");
    expect(alert).toHaveAttribute("id", "report-association-error");
    expect(alert).toHaveTextContent(
      "This report is already associated with the case or conflicts with its current state. Refresh the activity and try again.",
    );
    expect(document.body.textContent ?? "").not.toContain(
      "Report is already associated with this case.",
    );
    expect(reportIdInput).toHaveValue(101);
    expect(reportIdInput).toBeEnabled();
    expect(associationForm).toHaveAttribute("aria-busy", "false");
    expectNoSuccessFeedback(associationForm);
    expectNoAriaInvalidControls();
    expectNoQueryInvalidated();
    expect(api.data.cases.find((caseItem) => caseItem.id === 456)).toEqual(
      originalCase,
    );
    expect(api.data.caseEvents[456]).toEqual(originalEvents);
    expect(api.data.reports.find((report) => report.id === 101)).toEqual(
      originalReport,
    );
    expect(queryClient.getQueryData(queryKeys.cases.events(456))).toEqual(
      originalEvents,
    );
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);
    expect(router.state.location.pathname).toBe("/cases/456");

    fireEvent.change(reportIdInput, { target: { value: "103" } });
    fireEvent.click(
      within(associationForm).getByRole("button", {
        name: "Associate report",
      }),
    );
    await waitFor(() => {
      expect(api.countCalls("POST", "/api/v1/cases/456/reports")).toBe(2);
    });
    expect(await within(associationForm).findByRole("status")).toHaveTextContent(
      "Report 103 associated with case 456.",
    );
    await screen.findByRole("article", {
      name: "Case event 912: Report added",
    });
    await waitFor(() => {
      expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(2);
    });
    expect(within(associationForm).queryByRole("alert")).toBeNull();
    expect(reportIdInput).toHaveValue(null);
    expect(api.data.caseEvents[456]).toHaveLength(6);
    expect(api.data.caseEvents[456][5]).toMatchObject({
      id: 912,
      event_type: "report_added",
      details: { report_id: 103 },
    });
    expect(router.state.location.pathname).toBe("/cases/456");
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("keeps case assignment unchanged on rejection and recovers with a permitted moderator", async () => {
    const api = createSyntheticApi();
    renderApp("/cases/456");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Case Details",
      }),
    ).toBeInTheDocument();
    const assignForm = await screen.findByRole("form", {
      name: "Assign case 456",
    });
    await screen.findByRole("article", {
      name: "Case event 905: Priority changed",
    });
    const targetSelect = (await within(assignForm).findByLabelText(
      "Assignment target",
    )) as HTMLSelectElement;
    await waitFor(() => {
      expect(
        within(targetSelect).getByRole("option", {
          name: /Daniel Diaz \(mod_daniel\) — ID 2002/,
        }),
      ).toBeInTheDocument();
    });
    const originalCases = structuredClone(api.data.cases);
    const originalEvents = structuredClone(api.data.caseEvents[456]);
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);
    const moderatorRequestsBeforeFailure = api.countCalls(
      "GET",
      "/api/v1/moderators",
    );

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
    expectNoSuccessFeedback(assignForm);
    expectNoAriaInvalidControls();
    expectNoQueryInvalidated();
    expect(api.data.cases).toEqual(originalCases);
    expect(api.data.caseEvents[456]).toEqual(originalEvents);
    expect(queryClient.getQueryData(queryKeys.cases.detail(456))).toEqual(
      originalCases.find((caseItem) => caseItem.id === 456),
    );
    expect(queryClient.getQueryData(queryKeys.cases.events(456))).toEqual(
      originalEvents,
    );
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/moderators")).toBe(
      moderatorRequestsBeforeFailure,
    );
    expect(
      getSummaryValue("Case information", "Assigned moderator ID"),
    ).toBe("Unassigned");

    fireEvent.change(targetSelect, { target: { value: "2001" } });
    fireEvent.click(
      within(assignForm).getByRole("button", { name: "Assign case" }),
    );
    await waitFor(() => {
      expect(
        api.countCalls("PATCH", "/api/v1/cases/456/assignment"),
      ).toBe(2);
    });
    expect(await within(assignForm).findByRole("status")).toHaveTextContent(
      "Case 456 assigned to Sarah Khan (mod_sarah, ID 2001).",
    );
    await screen.findByRole("article", {
      name: "Case event 912: Case assigned",
    });
    await waitFor(() => {
      expect(
        getSummaryValue("Case information", "Assigned moderator ID"),
      ).toBe("2001");
    });
    expect(api.data.cases.find((caseItem) => caseItem.id === 456)).toMatchObject(
      { assigned_moderator_id: 2001 },
    );
    expect(api.data.caseEvents[456]).toHaveLength(6);
    expect(api.data.caseEvents[456][5]).toMatchObject({
      id: 912,
      event_type: "case_assigned",
      details: {
        previous_assigned_moderator_id: null,
        assigned_moderator_id: 2001,
      },
    });
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("keeps case status and event history unchanged on rejection and recovers with a valid transition", async () => {
    const api = createSyntheticApi();
    renderApp("/cases/457");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Case Details",
      }),
    ).toBeInTheDocument();
    await screen.findByRole("article", {
      name: "Case event 911: Case created",
    });
    const statusForm = await screen.findByRole("form", {
      name: "Update status for case 457",
    });
    const statusSelect = within(statusForm).getByLabelText(
      "New status",
    ) as HTMLSelectElement;
    const originalCases = structuredClone(api.data.cases);
    const originalEvents = structuredClone(api.data.caseEvents[457]);
    expect(api.countCalls("GET", "/api/v1/cases/457")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/457/events")).toBe(1);
    expect(getSummaryValue("Case information", "Status")).toBe("Open");

    fireEvent.change(statusSelect, { target: { value: "resolved" } });
    fireEvent.click(
      within(statusForm).getByRole("button", { name: "Update status" }),
    );

    await waitFor(() => {
      expect(api.countCalls("PATCH", "/api/v1/cases/457/status")).toBe(1);
    });
    const alert = await within(statusForm).findByRole("alert");
    expect(alert).toHaveAttribute("id", "case-status-error");
    expect(alert).toHaveTextContent(
      "The requested status change conflicts with the case's current state. Refresh the case and try again.",
    );
    expect(document.body.textContent ?? "").not.toContain(
      "Synthetic invalid status transition detail that must stay hidden.",
    );
    expect(statusSelect).toHaveValue("resolved");
    expect(statusSelect).toBeEnabled();
    expect(statusForm).toHaveAttribute("aria-busy", "false");
    expectNoSuccessFeedback(statusForm);
    expectNoAriaInvalidControls();
    expectNoQueryInvalidated();
    expect(api.data.cases).toEqual(originalCases);
    expect(api.data.caseEvents[457]).toEqual(originalEvents);
    expect(queryClient.getQueryData(queryKeys.cases.detail(457))).toEqual(
      originalCases.find((caseItem) => caseItem.id === 457),
    );
    expect(queryClient.getQueryData(queryKeys.cases.events(457))).toEqual(
      originalEvents,
    );
    expect(api.countCalls("GET", "/api/v1/cases/457")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/457/events")).toBe(1);
    expect(getSummaryValue("Case information", "Status")).toBe("Open");

    fireEvent.change(statusSelect, { target: { value: "investigating" } });
    fireEvent.click(
      within(statusForm).getByRole("button", { name: "Update status" }),
    );
    await waitFor(() => {
      expect(api.countCalls("PATCH", "/api/v1/cases/457/status")).toBe(2);
    });
    expect(await within(statusForm).findByRole("status")).toHaveTextContent(
      "Case 457 status updated to Investigating.",
    );
    await screen.findByRole("article", {
      name: "Case event 912: Status changed",
    });
    await waitFor(() => {
      expect(getSummaryValue("Case information", "Status")).toBe(
        "Investigating",
      );
    });
    expect(api.data.cases.find((caseItem) => caseItem.id === 457)).toMatchObject(
      { status: "investigating" },
    );
    expect(api.data.caseEvents[457]).toHaveLength(2);
    expect(api.data.caseEvents[457][1]).toMatchObject({
      id: 912,
      event_type: "status_changed",
      details: { previous_status: "open", new_status: "investigating" },
    });
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("keeps case priority and event history unchanged on rejection and recovers on retry", async () => {
    const rawDetail =
      "Synthetic raw case priority conflict detail that must stay hidden.";
    let rejectFirstPriority = true;
    const api = createSyntheticApi({
      intercept: (request) => {
        if (
          rejectFirstPriority &&
          request.method === "PATCH" &&
          request.path === "/api/v1/cases/457/priority"
        ) {
          rejectFirstPriority = false;
          return jsonResponse({ detail: rawDetail }, 409);
        }
        return undefined;
      },
    });
    renderApp("/cases/457");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Case Details",
      }),
    ).toBeInTheDocument();
    await screen.findByRole("article", {
      name: "Case event 911: Case created",
    });
    const priorityForm = await screen.findByRole("form", {
      name: "Update priority for case 457",
    });
    const prioritySelect = within(priorityForm).getByLabelText(
      "New priority",
    ) as HTMLSelectElement;
    const originalCases = structuredClone(api.data.cases);
    const originalEvents = structuredClone(api.data.caseEvents[457]);
    expect(api.countCalls("GET", "/api/v1/cases/457")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/457/events")).toBe(1);
    expect(getSummaryValue("Case information", "Priority")).toBe("Critical");

    fireEvent.change(prioritySelect, { target: { value: "high" } });
    fireEvent.click(
      within(priorityForm).getByRole("button", { name: "Update priority" }),
    );

    await waitFor(() => {
      expect(api.countCalls("PATCH", "/api/v1/cases/457/priority")).toBe(1);
    });
    const alert = await within(priorityForm).findByRole("alert");
    expect(alert).toHaveAttribute("id", "case-priority-error");
    expect(alert).toHaveTextContent(
      "The requested priority change conflicts with the case's current state. Refresh the case and try again.",
    );
    expect(document.body.textContent ?? "").not.toContain(rawDetail);
    expect(prioritySelect).toHaveValue("high");
    expect(prioritySelect).toBeEnabled();
    expect(priorityForm).toHaveAttribute("aria-busy", "false");
    expectNoSuccessFeedback(priorityForm);
    expectNoAriaInvalidControls();
    expectNoQueryInvalidated();
    expect(api.data.cases).toEqual(originalCases);
    expect(api.data.caseEvents[457]).toEqual(originalEvents);
    expect(queryClient.getQueryData(queryKeys.cases.detail(457))).toEqual(
      originalCases.find((caseItem) => caseItem.id === 457),
    );
    expect(queryClient.getQueryData(queryKeys.cases.events(457))).toEqual(
      originalEvents,
    );
    expect(api.countCalls("GET", "/api/v1/cases/457")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/457/events")).toBe(1);
    expect(getSummaryValue("Case information", "Priority")).toBe("Critical");

    fireEvent.click(
      within(priorityForm).getByRole("button", { name: "Update priority" }),
    );
    await waitFor(() => {
      expect(api.countCalls("PATCH", "/api/v1/cases/457/priority")).toBe(2);
    });
    expect(await within(priorityForm).findByRole("status")).toHaveTextContent(
      "Case 457 priority updated to High.",
    );
    await screen.findByRole("article", {
      name: "Case event 912: Priority changed",
    });
    await waitFor(() => {
      expect(getSummaryValue("Case information", "Priority")).toBe("High");
    });
    expect(api.data.cases.find((caseItem) => caseItem.id === 457)).toMatchObject(
      { priority: "high" },
    );
    expect(api.data.caseEvents[457]).toHaveLength(2);
    expect(api.data.caseEvents[457][1]).toMatchObject({
      id: 912,
      event_type: "priority_changed",
      details: { previous_priority: "critical", new_priority: "high" },
    });
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("keeps report and moderation history unchanged when moderation is rejected with 409, then recovers through the queue without reloading", async () => {
    const api = createSyntheticApi();
    const { router } = renderApp("/reports/102");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Report Details",
      }),
    ).toBeInTheDocument();
    const moderationForm = await screen.findByRole("form", {
      name: "Record moderation decision for report 102",
    });
    await waitFor(() => {
      expect(api.countCalls("GET", "/api/v1/users/22")).toBe(1);
      expect(api.countCalls("GET", "/api/v1/users/11")).toBe(1);
    });
    expect(getSummaryValue("Report information", "Status")).toBe("Pending");
    expect(
      getSummaryValue("Report information", "Assigned moderator ID"),
    ).toBe("2001");

    const originalReports = structuredClone(api.data.reports);
    const originalActions = structuredClone(api.data.moderationActions);
    const originalCases = structuredClone(api.data.cases);
    const originalCaseEvents = structuredClone(api.data.caseEvents);
    const originalUsers = structuredClone(api.data.users);
    expect(api.countCalls("GET", "/api/v1/reports/102")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users/22/moderation-actions")).toBe(0);

    const decisionSelect = within(moderationForm).getByLabelText(
      "Decision",
    ) as HTMLSelectElement;
    const reasonInput = within(moderationForm).getByLabelText(
      "Reason",
    ) as HTMLTextAreaElement;
    const rejectedReason = "Synthetic moderation reason for ineligible report.";
    fireEvent.change(decisionSelect, { target: { value: "warning" } });
    fireEvent.change(reasonInput, { target: { value: rejectedReason } });
    fireEvent.click(
      within(moderationForm).getByRole("button", {
        name: "Review moderation decision",
      }),
    );
    const confirmation = within(moderationForm).getByRole("region", {
      name: "Confirm moderation decision for report 102",
    });
    fireEvent.click(
      within(confirmation).getByRole("button", { name: "Confirm decision" }),
    );

    await waitFor(() => {
      expect(
        api.countCalls("POST", "/api/v1/reports/102/moderation"),
      ).toBe(1);
    });
    const alert = await within(moderationForm).findByRole("alert");
    expect(alert).toHaveAttribute("id", "moderation-submit-error");
    expect(alert).toHaveTextContent(
      "The report's current state conflicts with the requested decision. Refresh the report and try again.",
    );
    expect(document.body.textContent ?? "").not.toContain(
      "Synthetic moderation ineligible report detail that must stay hidden.",
    );
    expect(
      within(moderationForm).queryByRole("region", {
        name: "Confirm moderation decision for report 102",
      }),
    ).toBeNull();
    expect(decisionSelect).toHaveValue("warning");
    expect(reasonInput).toHaveValue(rejectedReason);
    expect(decisionSelect).toBeEnabled();
    expect(reasonInput).toBeEnabled();
    expect(moderationForm).toHaveAttribute("aria-busy", "false");
    expectNoSuccessFeedback(moderationForm);
    expectNoAriaInvalidControls();
    expectNoQueryInvalidated();
    expect(api.data.reports).toEqual(originalReports);
    expect(api.data.moderationActions).toEqual(originalActions);
    expect(api.data.cases).toEqual(originalCases);
    expect(api.data.caseEvents).toEqual(originalCaseEvents);
    expect(api.data.users).toEqual(originalUsers);
    expect(queryClient.getQueryData(queryKeys.reports.detail(102))).toEqual(
      originalReports.find((report) => report.id === 102),
    );
    expect(api.countCalls("GET", "/api/v1/reports/102")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/users/22/moderation-actions")).toBe(0);
    expect(router.state.location.pathname).toBe("/reports/102");

    fireEvent.click(screen.getByRole("link", { name: "Back to Report Queue" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/reports");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Report Queue" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("region", { name: "Reports table" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "View report 101" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/reports/101");
    });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Report Details",
      }),
    ).toBeInTheDocument();
    const recoveryForm = await screen.findByRole("form", {
      name: "Record moderation decision for report 101",
    });
    const recoveryReason = "Recovered moderation decision for eligible report.";
    fireEvent.change(within(recoveryForm).getByLabelText("Decision"), {
      target: { value: "warning" },
    });
    fireEvent.change(within(recoveryForm).getByLabelText("Reason"), {
      target: { value: recoveryReason },
    });
    fireEvent.click(
      within(recoveryForm).getByRole("button", {
        name: "Review moderation decision",
      }),
    );
    const recoveryConfirmation = within(recoveryForm).getByRole("region", {
      name: "Confirm moderation decision for report 101",
    });
    fireEvent.click(
      within(recoveryConfirmation).getByRole("button", {
        name: "Confirm decision",
      }),
    );
    await waitFor(() => {
      expect(
        api.countCalls("POST", "/api/v1/reports/101/moderation"),
      ).toBe(1);
    });
    expect(
      await within(recoveryForm).findByText(/Moderation decision recorded:/),
    ).toHaveTextContent(
      "Moderation decision recorded: Warning action (ID 304) for report 101. Report status is now Resolved. This decision was added to moderation history and does not directly change the user's account status.",
    );
    expect(api.data.reports.find((report) => report.id === 102)).toEqual(
      originalReports.find((report) => report.id === 102),
    );
    expect(api.data.reports.find((report) => report.id === 101)).toMatchObject({
      status: "resolved",
      assigned_moderator_id: 2001,
    });
    expect(api.data.moderationActions[22]).toHaveLength(1);
    expect(api.data.moderationActions[22][0]).toMatchObject({
      id: 304,
      report_id: 101,
      reason: recoveryReason,
    });
    expect(api.data.cases).toEqual(originalCases);
    expect(api.data.caseEvents).toEqual(originalCaseEvents);
    expect(api.data.users).toEqual(originalUsers);
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  });
});
