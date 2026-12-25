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
  jsonResponse,
} from "./testAuth";
import { getToken } from "../services/auth/authStorage";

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

describe("Investigation write workflow integration", () => {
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

  it("adds a note and evidence from the workspace and refreshes only the affected report lists", async () => {
    const api = createSyntheticApi();
    const { router } = renderApp("/investigations");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Investigation Workspace",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "No report selected",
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
    expect(api.countCalls("GET", "/api/v1/reports/101/notes")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/101/evidence")).toBe(1);

    const noteContent = "Fresh synthetic note from the integration workflow.";
    const noteForm = within(notesRegion).getByRole("form", {
      name: "Add investigation note to report 101",
    });
    fireEvent.change(
      within(noteForm).getByLabelText("Note content"),
      { target: { value: noteContent } },
    );
    fireEvent.click(
      within(noteForm).getByRole("button", { name: "Add note" }),
    );

    await waitFor(() => {
      expect(api.countCalls("POST", "/api/v1/reports/101/notes")).toBe(1);
    });
    const notePost = findCall(
      api.calls,
      "POST",
      "/api/v1/reports/101/notes",
    );
    expect(notePost).toBeDefined();
    expect(notePost?.headers.get("Authorization")).toBe(
      `Bearer ${TEST_SESSION_TOKEN}`,
    );
    expect(notePost?.headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(notePost?.body))).toEqual({
      content: noteContent,
    });
    expect(await within(noteForm).findByRole("status")).toHaveTextContent(
      "Note added to report 101.",
    );
    expect(within(noteForm).getByLabelText("Note content")).toHaveValue("");
    expect(
      await within(notesRegion).findByText(noteContent),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(api.countCalls("GET", "/api/v1/reports/101/notes")).toBe(2);
    });
    expect(api.countCalls("GET", "/api/v1/reports/101/evidence")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/102/notes")).toBe(0);
    expect(api.countCalls("GET", "/api/v1/reports/102/evidence")).toBe(0);
    expect(api.data.investigationNotes[101]).toHaveLength(2);
    expect(api.data.investigationNotes[101][1]).toMatchObject({
      report_id: 101,
      moderator_id: 2001,
      content: noteContent,
    });
    expect(queryClient.getQueryData(queryKeys.investigation.notes(101))).toEqual(
      api.data.investigationNotes[101],
    );

    const evidenceReference = "External case archive 44";
    const evidenceDescription =
      "Synthetic external reference created in the integration workflow.";
    const evidenceForm = within(evidenceRegion).getByRole("form", {
      name: "Add evidence to report 101",
    });
    fireEvent.change(
      within(evidenceForm).getByLabelText("Evidence type"),
      { target: { value: "external_reference" } },
    );
    fireEvent.change(
      within(evidenceForm).getByLabelText("Reference"),
      { target: { value: evidenceReference } },
    );
    fireEvent.change(
      within(evidenceForm).getByLabelText("Description"),
      { target: { value: evidenceDescription } },
    );
    fireEvent.click(
      within(evidenceForm).getByRole("button", { name: "Add evidence" }),
    );

    await waitFor(() => {
      expect(api.countCalls("POST", "/api/v1/reports/101/evidence")).toBe(1);
    });
    const evidencePost = findCall(
      api.calls,
      "POST",
      "/api/v1/reports/101/evidence",
    );
    expect(evidencePost).toBeDefined();
    expect(evidencePost?.headers.get("Authorization")).toBe(
      `Bearer ${TEST_SESSION_TOKEN}`,
    );
    expect(evidencePost?.headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(evidencePost?.body))).toEqual({
      evidence_type: "external_reference",
      reference: evidenceReference,
      description: evidenceDescription,
    });
    expect(await within(evidenceForm).findByRole("status")).toHaveTextContent(
      "Evidence added to report 101.",
    );
    expect(
      within(evidenceForm).getByLabelText("Evidence type"),
    ).toHaveValue("");
    expect(within(evidenceForm).getByLabelText("Reference")).toHaveValue("");
    expect(within(evidenceForm).getByLabelText("Description")).toHaveValue("");
    expect(
      await within(evidenceRegion).findByText(evidenceReference),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(api.countCalls("GET", "/api/v1/reports/101/evidence")).toBe(2);
    });
    expect(api.countCalls("GET", "/api/v1/reports/101/notes")).toBe(2);
    expect(api.data.reportEvidence[101]).toHaveLength(2);
    expect(api.data.reportEvidence[101][1]).toMatchObject({
      report_id: 101,
      submitted_by_moderator_id: 2001,
      evidence_type: "external_reference",
      reference: evidenceReference,
      description: evidenceDescription,
    });
    expect(
      queryClient.getQueryData(queryKeys.investigation.evidence(101)),
    ).toEqual(api.data.reportEvidence[101]);
    expect(
      api.calls.every(
        (call) =>
          call.headers.get("Authorization") ===
          `Bearer ${TEST_SESSION_TOKEN}`,
      ),
    ).toBe(true);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("keeps the failed note draft and existing list unchanged when a write conflicts", async () => {
    const rawDetail =
      "Synthetic state conflict detail that should not be rendered.";
    const api = createSyntheticApi({
      intercept: (request) => {
        if (
          request.method === "POST" &&
          request.path === "/api/v1/reports/101/notes"
        ) {
          return jsonResponse({ detail: rawDetail }, 409);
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
    expect(
      await within(notesRegion).findByText(
        "Initial review confirms the reported thread.",
      ),
    ).toBeInTheDocument();
    const originalNotes = [...api.data.investigationNotes[101]];
    expect(api.countCalls("GET", "/api/v1/reports/101/notes")).toBe(1);

    const draft = "Draft note that must survive a failed write.";
    const noteForm = within(notesRegion).getByRole("form", {
      name: "Add investigation note to report 101",
    });
    const noteContent = within(noteForm).getByLabelText("Note content");
    fireEvent.change(noteContent, { target: { value: draft } });
    fireEvent.click(
      within(noteForm).getByRole("button", { name: "Add note" }),
    );

    await waitFor(() => {
      expect(api.countCalls("POST", "/api/v1/reports/101/notes")).toBe(1);
    });
    expect(await within(noteForm).findByRole("alert")).toHaveTextContent(
      "The note conflicts with the current state of the report. Refresh the workspace and try again.",
    );
    expect(document.body.textContent ?? "").not.toContain(rawDetail);
    expect(noteContent).toHaveValue(draft);
    expect(noteContent).not.toHaveAttribute("aria-invalid");
    expect(noteContent).not.toHaveAttribute("aria-describedby");
    expect(notesRegion).toHaveTextContent(
      "Initial review confirms the reported thread.",
    );
    expect(api.data.investigationNotes[101]).toEqual(originalNotes);
    expect(queryClient.getQueryData(queryKeys.investigation.notes(101))).toEqual(
      originalNotes,
    );
    expect(within(notesRegion).getAllByRole("article")).toHaveLength(1);
    expect(api.countCalls("GET", "/api/v1/reports/101/notes")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/101/evidence")).toBe(1);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("follows the existing session-expiry lifecycle when a write receives 401", async () => {
    const rawDetail = "Synthetic expired write token detail.";
    const api = createSyntheticApi({
      intercept: (request) => {
        if (
          request.method === "POST" &&
          request.path === "/api/v1/reports/101/notes"
        ) {
          return jsonResponse({ detail: rawDetail }, 401);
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
    expect(
      await within(notesRegion).findByText(
        "Initial review confirms the reported thread.",
      ),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("article", { name: "Evidence 801" }),
    ).toBeInTheDocument();
    expect(getToken()).toBe(TEST_SESSION_TOKEN);
    expect(queryClient.getQueryData(queryKeys.investigation.notes(101))).toEqual(
      api.data.investigationNotes[101],
    );

    const noteForm = within(notesRegion).getByRole("form", {
      name: "Add investigation note to report 101",
    });
    fireEvent.change(
      within(noteForm).getByLabelText("Note content"),
      { target: { value: "Note that triggers an expired session." } },
    );
    fireEvent.click(
      within(noteForm).getByRole("button", { name: "Add note" }),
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
    expect(router.state.location.state).toEqual({
      from: "/investigations?report_id=101",
    });
    expect(getToken()).toBeNull();
    expect(window.sessionStorage.length).toBe(0);
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(
      queryClient.getQueryData(queryKeys.investigation.notes(101)),
    ).toBeUndefined();
    expect(screen.queryByRole("heading", { name: "Investigation Workspace" })).toBeNull();
    expect(document.body.textContent ?? "").not.toContain(rawDetail);
    expect(api.countCalls("POST", "/api/v1/reports/101/notes")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/reports/101/notes")).toBe(1);
    expect(api.unexpectedRequests).toEqual([]);
  });
});
