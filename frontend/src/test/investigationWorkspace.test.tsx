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
import { investigationApi } from "../features/investigation/api/investigationApi";
import { reportsApi } from "../features/reports/api/reportsApi";
import { ApiError, ApiNetworkError } from "../lib/api/apiError";
import { createQueryClient } from "../lib/query/queryClient";
import { queryKeys } from "../lib/query/queryKeys";
import { InvestigationWorkspacePage } from "../pages/InvestigationWorkspacePage";
import { deferred } from "./testAuth";
import {
  makeInvestigationNote,
  makeReport,
  makeReportEvidence,
  TEST_INVESTIGATION_NOTE,
  TEST_REPORT_EVIDENCE,
} from "./testFixtures";

vi.mock("../features/reports/api/reportsApi", () => ({
  reportsApi: {
    listReports: vi.fn(),
    getReport: vi.fn(),
  },
}));

vi.mock("../features/investigation/api/investigationApi", () => ({
  investigationApi: {
    listInvestigationNotes: vi.fn(),
    listReportEvidence: vi.fn(),
    createInvestigationNote: vi.fn(),
    createReportEvidence: vi.fn(),
  },
}));

const listReportsMock = vi.mocked(reportsApi.listReports);
const getReportMock = vi.mocked(reportsApi.getReport);
const listNotesMock = vi.mocked(investigationApi.listInvestigationNotes);
const listEvidenceMock = vi.mocked(investigationApi.listReportEvidence);
const createNoteMock = vi.mocked(investigationApi.createInvestigationNote);
const createEvidenceMock = vi.mocked(investigationApi.createReportEvidence);

function renderWorkspace(initialEntry = "/investigations") {
  const router = createMemoryRouter(
    [
      { path: "/investigations", element: <InvestigationWorkspacePage /> },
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

function fillNotes(reportId: number) {
  return [
    makeInvestigationNote({
      id: 702,
      report_id: reportId,
      content: "Second note added during review.",
      created_at: "2026-08-12T11:00:00Z",
    }),
    makeInvestigationNote({
      id: 701,
      report_id: reportId,
      content: "First note added during review.",
      created_at: "2026-08-11T10:00:00Z",
    }),
  ];
}

function fillEvidence(reportId: number) {
  return [
    makeReportEvidence({
      id: 802,
      report_id: reportId,
      evidence_type: "text_reference",
      reference: "Channel #reports message 88",
    }),
    makeReportEvidence({
      id: 801,
      report_id: reportId,
      evidence_type: "url",
      reference: "https://example.com/evidence/1",
    }),
  ];
}

beforeEach(() => {
  listReportsMock.mockReset();
  getReportMock.mockReset();
  listNotesMock.mockReset();
  listEvidenceMock.mockReset();
  createNoteMock.mockReset();
  createEvidenceMock.mockReset();

  listReportsMock.mockResolvedValue([makeReport()]);
  getReportMock.mockResolvedValue(makeReport());
  listNotesMock.mockResolvedValue([TEST_INVESTIGATION_NOTE]);
  listEvidenceMock.mockResolvedValue([TEST_REPORT_EVIDENCE]);
});

async function renderReport101Workspace() {
  const rendered = renderWorkspace("/investigations?report_id=101");
  const notes = await screen.findByRole("region", {
    name: "Investigation notes",
  });
  const evidence = screen.getByRole("region", { name: "Evidence" });
  return { ...rendered, notes, evidence };
}

function getNoteForm(notes: HTMLElement, reportId = 101) {
  return within(notes).getByRole("form", {
    name: `Add investigation note to report ${reportId}`,
  });
}

function getEvidenceForm(evidence: HTMLElement, reportId = 101) {
  return within(evidence).getByRole("form", {
    name: `Add evidence to report ${reportId}`,
  });
}

function expectRawErrorTextNotVisible(...rawValues: string[]) {
  const pageText = document.body.textContent ?? "";
  for (const rawValue of rawValues) {
    expect(pageText).not.toContain(rawValue);
  }
}

describe("InvestigationWorkspacePage", () => {
  it("shows a no-selection prompt and populated report selector without loading report data", async () => {
    renderWorkspace();

    expect(
      screen.getByRole("heading", { name: "Investigation Workspace" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "No report selected" }),
    ).toBeInTheDocument();
    expect(getReportMock).not.toHaveBeenCalled();
    expect(listNotesMock).not.toHaveBeenCalled();
    expect(listEvidenceMock).not.toHaveBeenCalled();

    const select = await screen.findByLabelText("Report");
    expect(within(select).getByRole("option", { name: "Select a report" })).toBeInTheDocument();
    expect(
      within(select).getByRole("option", {
        name: "Report 101 — harassment (Pending)",
      }),
    ).toBeInTheDocument();
    expect(getReportMock).not.toHaveBeenCalled();
    expect(listNotesMock).not.toHaveBeenCalled();
    expect(listEvidenceMock).not.toHaveBeenCalled();
  });

  it("updates the URL when a report is selected and clears it when selection is cleared", async () => {
    const user = userEvent.setup();
    const { router } = renderWorkspace();
    const select = await screen.findByLabelText("Report");

    await user.selectOptions(select, "101");

    await waitFor(() => {
      expect(router.state.location.search).toBe("?report_id=101");
    });
    expect(
      await screen.findByRole("region", { name: "Report information" }),
    ).toBeInTheDocument();
    expect(getReportMock).toHaveBeenCalledWith(101);
    expect(listNotesMock).toHaveBeenCalledWith(101);
    expect(listEvidenceMock).toHaveBeenCalledWith(101);

    await user.selectOptions(screen.getByLabelText("Report"), "");

    await waitFor(() => {
      expect(router.state.location.search).toBe("");
    });
    expect(
      screen.getByRole("heading", { name: "No report selected" }),
    ).toBeInTheDocument();
  });

  it("restores a valid direct URL selection and keeps notes and evidence gated on report success", async () => {
    const pendingReport = deferred<ReturnType<typeof makeReport>>();
    getReportMock.mockReturnValueOnce(pendingReport.promise);
    renderWorkspace("/investigations?report_id=101");

    expect(
      screen.getByRole("heading", { level: 2, name: "Loading report" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(getReportMock).toHaveBeenCalledWith(101);
    });
    expect(await screen.findByLabelText("Report")).toHaveValue("101");
    expect(getReportMock).toHaveBeenCalledTimes(1);
    expect(listNotesMock).not.toHaveBeenCalled();
    expect(listEvidenceMock).not.toHaveBeenCalled();

    await act(async () => {
      pendingReport.resolve(makeReport({ id: 101 }));
    });

    const summary = await screen.findByRole("region", {
      name: "Report information",
    });
    expect(within(summary).getByText("harassment")).toBeInTheDocument();
    expect(within(summary).getByText("Pending")).toBeInTheDocument();
    await waitFor(() => {
      expect(listNotesMock).toHaveBeenCalledWith(101);
      expect(listEvidenceMock).toHaveBeenCalledWith(101);
    });

    const notes = await screen.findByRole("region", {
      name: "Investigation notes",
    });
    const evidence = screen.getByRole("region", { name: "Evidence" });
    expect(
      await within(notes).findByRole("article", {
        name: "Investigation note 701",
      }),
    ).toBeInTheDocument();
    expect(
      await within(evidence).findByRole("article", { name: "Evidence 801" }),
    ).toBeInTheDocument();
  });

  it("renders report summary details, report link, notes and evidence", async () => {
    const user = userEvent.setup();
    const { router } = renderWorkspace("/investigations?report_id=101");

    const summary = await screen.findByRole("region", {
      name: "Report information",
    });
    expect(within(summary).getByText("101")).toBeInTheDocument();
    expect(within(summary).getByText("harassment")).toBeInTheDocument();
    expect(within(summary).getByText("Pending")).toBeInTheDocument();

    const link = screen.getByRole("link", {
      name: "View report 101 details",
    });
    expect(link).toHaveAttribute("href", "/reports/101");

    const notes = await screen.findByRole("region", {
      name: "Investigation notes",
    });
    const noteCard = await within(notes).findByRole("article", {
      name: "Investigation note 701",
    });
    expect(within(noteCard).getByText("Note ID").nextElementSibling).toHaveTextContent("701");
    expect(
      within(noteCard).getByText("Author moderator ID").nextElementSibling,
    ).toHaveTextContent("2001");
    expect(within(noteCard).getByText("Content")).toBeInTheDocument();
    expect(
      within(noteCard).getByText("Initial review confirms the reported thread."),
    ).toBeInTheDocument();
    const noteTime = noteCard.querySelector("time");
    expect(noteTime).toHaveAttribute("datetime", "2026-08-11T10:00:00Z");
    expect(noteTime?.textContent).not.toBe("2026-08-11T10:00:00Z");

    const evidence = screen.getByRole("region", { name: "Evidence" });
    const evidenceCard = await within(evidence).findByRole("article", {
      name: "Evidence 801",
    });
    expect(within(evidenceCard).getByText("Evidence ID").nextElementSibling).toHaveTextContent("801");
    expect(within(evidenceCard).getByText("URL")).toBeInTheDocument();
    expect(
      within(evidenceCard).getByText("Submitted by moderator ID").nextElementSibling,
    ).toHaveTextContent("2001");
    expect(
      within(evidenceCard).getByText("Public post containing the reported message."),
    ).toBeInTheDocument();
    expect(
      within(evidenceCard).getByText("https://example.com/evidence/1"),
    ).toBeInTheDocument();
    const evidenceTime = evidenceCard.querySelector("time");
    expect(evidenceTime).toHaveAttribute("datetime", "2026-08-11T10:30:00Z");

    await user.click(link);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/reports/101");
    });
    expect(
      screen.getByRole("heading", { name: "Report details destination" }),
    ).toBeInTheDocument();
  });

  it.each(["abc", "0", "-1", "01", "1.5", "101abc", ""])(
    "normalizes invalid report_id parameter %s without requesting report data",
    async (rawId) => {
      const { router } = renderWorkspace(`/investigations?report_id=${rawId}`);

      await screen.findByLabelText("Report");
      await waitFor(() => {
        expect(router.state.location.search).toBe("");
      });
      expect(
        screen.getByRole("heading", { name: "No report selected" }),
      ).toBeInTheDocument();
      expect(getReportMock).not.toHaveBeenCalled();
      expect(listNotesMock).not.toHaveBeenCalled();
      expect(listEvidenceMock).not.toHaveBeenCalled();
    },
  );

  it("removes only the invalid report_id parameter while preserving other query parameters", async () => {
    const { router } = renderWorkspace(
      "/investigations?view=summary&report_id=abc&sort=recent",
    );

    await screen.findByLabelText("Report");
    await waitFor(() => {
      expect(router.state.location.search).toBe("?view=summary&sort=recent");
    });
    expect(getReportMock).not.toHaveBeenCalled();
    expect(listNotesMock).not.toHaveBeenCalled();
    expect(listEvidenceMock).not.toHaveBeenCalled();
  });

  it("shows a report not-found state without requesting notes or evidence", async () => {
    getReportMock.mockRejectedValueOnce(
      new ApiError({
        status: 404,
        message: "Report not found",
        path: "/api/v1/reports/999",
      }),
    );
    renderWorkspace("/investigations?report_id=999");

    expect(
      await screen.findByRole("heading", { level: 2, name: "Report not found" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/No report exists with ID 999/)).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Report information" }),
    ).not.toBeInTheDocument();
    expect(listNotesMock).not.toHaveBeenCalled();
    expect(listEvidenceMock).not.toHaveBeenCalled();
  });

  it("shows a safe report error, retries loading, and only then requests notes and evidence", async () => {
    const user = userEvent.setup();
    const retryReport = deferred<ReturnType<typeof makeReport>>();
    getReportMock
      .mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "report secret traceback details",
          path: "/api/v1/reports/101",
        }),
      )
      .mockReturnValueOnce(retryReport.promise);
    renderWorkspace("/investigations?report_id=101");

    expect(
      await screen.findByRole("heading", { level: 2, name: "Unable to load report" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/report secret traceback/)).not.toBeInTheDocument();
    expect(listNotesMock).not.toHaveBeenCalled();
    expect(listEvidenceMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect(
      screen.getByRole("heading", { level: 2, name: "Loading report" }),
    ).toBeInTheDocument();
    expect(getReportMock).toHaveBeenCalledTimes(2);
    expect(listNotesMock).not.toHaveBeenCalled();
    expect(listEvidenceMock).not.toHaveBeenCalled();

    await act(async () => {
      retryReport.resolve(makeReport({ id: 101 }));
    });

    expect(
      await screen.findByRole("region", { name: "Report information" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(listNotesMock).toHaveBeenCalledWith(101);
      expect(listEvidenceMock).toHaveBeenCalledWith(101);
    });
  });

  it("preserves API ordering and shows independent notes and evidence loading states", async () => {
    const pendingNotes = deferred<ReturnType<typeof makeInvestigationNote>[]>();
    const pendingEvidence = deferred<ReturnType<typeof makeReportEvidence>[]>();
    listNotesMock.mockReturnValueOnce(pendingNotes.promise);
    listEvidenceMock.mockReturnValueOnce(pendingEvidence.promise);
    renderWorkspace("/investigations?report_id=101");

    const notes = await screen.findByRole("region", {
      name: "Investigation notes",
    });
    const evidence = screen.getByRole("region", { name: "Evidence" });
    expect(within(notes).getByText("Loading investigation notes...")).toBeInTheDocument();
    expect(within(evidence).getByText("Loading evidence...")).toBeInTheDocument();

    await act(async () => {
      pendingNotes.resolve(fillNotes(101));
    });

    expect(
      (
        await within(notes).findAllByRole("article")
      ).map((article) => article.getAttribute("aria-label")),
    ).toEqual(["Investigation note 702", "Investigation note 701"]);
    expect(within(evidence).getByText("Loading evidence...")).toBeInTheDocument();

    await act(async () => {
      pendingEvidence.resolve(fillEvidence(101));
    });

    expect(
      (
        await within(evidence).findAllByRole("article")
      ).map((article) => article.getAttribute("aria-label")),
    ).toEqual(["Evidence 802", "Evidence 801"]);
    const evidenceList = within(evidence).getByRole("list");
    expect(within(evidenceList).getByText("Text reference")).toBeInTheDocument();
    expect(within(evidenceList).getByText("URL")).toBeInTheDocument();
  });

  it("shows empty states when notes and evidence are absent", async () => {
    listNotesMock.mockResolvedValueOnce([]);
    listEvidenceMock.mockResolvedValueOnce([]);
    renderWorkspace("/investigations?report_id=101");

    const notes = await screen.findByRole("region", {
      name: "Investigation notes",
    });
    const evidence = screen.getByRole("region", { name: "Evidence" });
    expect(
      await within(notes).findByText(
        "No investigation notes have been added to this report.",
      ),
    ).toBeInTheDocument();
    expect(
      await within(evidence).findByText(
        "No evidence has been recorded for this report.",
      ),
    ).toBeInTheDocument();
  });

  it("isolates a notes failure and retries only notes while keeping evidence intact", async () => {
    const user = userEvent.setup();
    const retryNotes = deferred<ReturnType<typeof makeInvestigationNote>[]>();
    listNotesMock
      .mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "notes secret traceback details",
          path: "/api/v1/reports/101/notes",
        }),
      )
      .mockReturnValueOnce(retryNotes.promise);
    renderWorkspace("/investigations?report_id=101");

    const notes = await screen.findByRole("region", {
      name: "Investigation notes",
    });
    const evidence = screen.getByRole("region", { name: "Evidence" });

    expect(
      await within(notes).findByText(
        "Investigation notes could not be loaded. Please try again.",
      ),
    ).toBeInTheDocument();
    expect(within(notes).getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText(/notes secret traceback/)).not.toBeInTheDocument();
    expect(
      await within(evidence).findByRole("article", { name: "Evidence 801" }),
    ).toBeInTheDocument();

    await user.click(within(notes).getByRole("button", { name: "Retry notes" }));

    await waitFor(() => {
      expect(listNotesMock).toHaveBeenCalledTimes(2);
    });
    expect(within(notes).getByText("Loading investigation notes...")).toBeInTheDocument();
    expect(within(evidence).getByRole("article", { name: "Evidence 801" })).toBeInTheDocument();

    await act(async () => {
      retryNotes.resolve([TEST_INVESTIGATION_NOTE]);
    });

    expect(
      await within(notes).findByRole("article", {
        name: "Investigation note 701",
      }),
    ).toBeInTheDocument();
    expect(listEvidenceMock).toHaveBeenCalledTimes(1);
    expect(within(evidence).getByRole("article", { name: "Evidence 801" })).toBeInTheDocument();
  });

  it("isolates an evidence failure from notes and retries only evidence", async () => {
    const user = userEvent.setup();
    listEvidenceMock
      .mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "evidence secret traceback details",
          path: "/api/v1/reports/101/evidence",
        }),
      )
      .mockResolvedValueOnce([TEST_REPORT_EVIDENCE]);
    renderWorkspace("/investigations?report_id=101");

    const notes = await screen.findByRole("region", {
      name: "Investigation notes",
    });
    const evidence = screen.getByRole("region", { name: "Evidence" });

    expect(
      await within(evidence).findByText(
        "Evidence could not be loaded. Please try again.",
      ),
    ).toBeInTheDocument();
    expect(within(evidence).getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText(/evidence secret traceback/)).not.toBeInTheDocument();
    expect(
      await within(notes).findByRole("article", {
        name: "Investigation note 701",
      }),
    ).toBeInTheDocument();

    await user.click(within(evidence).getByRole("button", { name: "Retry evidence" }));

    await waitFor(() => {
      expect(listEvidenceMock).toHaveBeenCalledTimes(2);
    });
    expect(
      await within(evidence).findByRole("article", { name: "Evidence 801" }),
    ).toBeInTheDocument();
    expect(listNotesMock).toHaveBeenCalledTimes(1);
    expect(
      within(notes).getByRole("article", { name: "Investigation note 701" }),
    ).toBeInTheDocument();
  });

  it("renders untrusted note content and evidence references as plain text without active markup", async () => {
    const maliciousNote = `<script>alert("note")</script>`;
    const maliciousReference = `<a href="javascript:alert(1)">https://evil.example/x</a>`;
    const maliciousDescription = `<img src=x onerror="alert(1)">`;
    listNotesMock.mockResolvedValueOnce([
      makeInvestigationNote({ content: maliciousNote }),
    ]);
    listEvidenceMock.mockResolvedValueOnce([
      makeReportEvidence({
        evidence_type: "text_reference",
        reference: maliciousReference,
        description: maliciousDescription,
      }),
      makeReportEvidence({
        id: 802,
        evidence_type: "external_reference",
        reference: "javascript:alert(1)",
        description: "<iframe src=\"https://evil.example\"></iframe>",
      }),
    ]);
    renderWorkspace("/investigations?report_id=101");

    const notes = await screen.findByRole("region", {
      name: "Investigation notes",
    });
    const evidence = screen.getByRole("region", { name: "Evidence" });

    expect(await within(notes).findByText(maliciousNote)).toBeInTheDocument();
    expect(
      await within(evidence).findByText(maliciousReference),
    ).toBeInTheDocument();
    expect(within(evidence).getByText(maliciousDescription)).toBeInTheDocument();
    const evidenceList = within(evidence).getByRole("list");
    expect(within(evidenceList).getByText("Text reference")).toBeInTheDocument();
    expect(
      within(evidenceList).getByText("External reference"),
    ).toBeInTheDocument();
    expect(within(evidenceList).getByText("javascript:alert(1)")).toBeInTheDocument();

    expect(within(notes).queryByRole("link")).not.toBeInTheDocument();
    expect(within(evidence).queryByRole("link")).not.toBeInTheDocument();
    expect(within(evidence).queryByRole("img")).not.toBeInTheDocument();
    expect(
      document.querySelectorAll("script, iframe, object, embed").length,
    ).toBe(0);
    expect(
      within(evidence).getByText(maliciousReference).querySelector("a"),
    ).toBeNull();
  });

  it("shows a safe timestamp fallback for malformed note, evidence and report timestamps", async () => {
    getReportMock.mockResolvedValueOnce(
      makeReport({ created_at: "not-a-timestamp" }),
    );
    listNotesMock.mockResolvedValueOnce([
      makeInvestigationNote({ created_at: "still-not-a-timestamp" }),
    ]);
    listEvidenceMock.mockResolvedValueOnce([
      makeReportEvidence({ created_at: "" }),
    ]);
    renderWorkspace("/investigations?report_id=101");

    const summary = await screen.findByRole("region", {
      name: "Report information",
    });
    const notes = await screen.findByRole("region", {
      name: "Investigation notes",
    });
    const evidence = screen.getByRole("region", { name: "Evidence" });

    expect(within(summary).getByText("Timestamp unavailable")).toBeInTheDocument();
    expect(
      await within(notes).findByText("Timestamp unavailable"),
    ).toBeInTheDocument();
    expect(
      await within(evidence).findByText("Timestamp unavailable"),
    ).toBeInTheDocument();
    expect(within(summary).queryByText("not-a-timestamp")).not.toBeInTheDocument();
  });

  it("keeps direct report inspection working when the selector request is pending", async () => {
    const pendingReports = deferred<ReturnType<typeof makeReport>[]>();
    listReportsMock.mockReturnValueOnce(pendingReports.promise);
    renderWorkspace("/investigations?report_id=101");

    const selector = screen.getByRole("region", { name: "Report selection" });
    expect(
      within(selector).getByText("Loading reports for selection..."),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("region", { name: "Report information" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("article", { name: "Investigation note 701" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("article", { name: "Evidence 801" }),
    ).toBeInTheDocument();
  });

  it("keeps direct report inspection working when the selector request fails and retries only the selector", async () => {
    const user = userEvent.setup();
    listReportsMock
      .mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "selector secret traceback details",
          path: "/api/v1/reports",
        }),
      )
      .mockResolvedValueOnce([makeReport()]);
    renderWorkspace("/investigations?report_id=101");

    const summary = await screen.findByRole("region", {
      name: "Report information",
    });
    expect(within(summary).getByText("101")).toBeInTheDocument();
    expect(
      await screen.findByRole("article", { name: "Investigation note 701" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("article", { name: "Evidence 801" }),
    ).toBeInTheDocument();

    const selector = screen.getByRole("region", { name: "Report selection" });
    expect(
      await within(selector).findByText(
        "Reports could not be loaded for selection. Please try again.",
      ),
    ).toBeInTheDocument();
    expect(within(selector).getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText(/selector secret traceback/)).not.toBeInTheDocument();
    expect(getReportMock).toHaveBeenCalledTimes(1);
    expect(listNotesMock).toHaveBeenCalledTimes(1);
    expect(listEvidenceMock).toHaveBeenCalledTimes(1);

    await user.click(
      within(selector).getByRole("button", { name: "Retry report list" }),
    );

    await waitFor(() => {
      expect(listReportsMock).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByLabelText("Report")).toHaveValue("101");
    expect(getReportMock).toHaveBeenCalledTimes(1);
    expect(listNotesMock).toHaveBeenCalledTimes(1);
    expect(listEvidenceMock).toHaveBeenCalledTimes(1);
  });
});

describe("Investigation write workflows", () => {
  const NOTE_CONTENT = "Follow-up note for report 101.";
  const EVIDENCE_REFERENCE = "Channel #mod message 99";
  const EVIDENCE_DESCRIPTION = "Relevant message in the moderation channel.";

  it("renders separated note and evidence forms with accessible labels and report association", async () => {
    const { notes, evidence } = await renderReport101Workspace();

    const noteForm = getNoteForm(notes);
    expect(
      within(noteForm).getByRole("heading", {
        level: 3,
        name: "Add investigation note",
      }),
    ).toBeInTheDocument();
    expect(
      within(noteForm).getByText("Adding a note to report 101."),
    ).toBeInTheDocument();
    const noteContent = within(noteForm).getByLabelText("Note content");
    expect(noteContent.tagName).toBe("TEXTAREA");
    expect(noteContent).toHaveValue("");
    expect(
      within(noteForm).getByRole("button", { name: "Add note" }),
    ).toBeEnabled();

    const evidenceForm = getEvidenceForm(evidence);
    expect(
      within(evidenceForm).getByRole("heading", {
        level: 3,
        name: "Add evidence reference",
      }),
    ).toBeInTheDocument();
    expect(
      within(evidenceForm).getByText(
        "Adding an evidence reference to report 101.",
      ),
    ).toBeInTheDocument();
    const evidenceType = within(evidenceForm).getByLabelText("Evidence type");
    expect(evidenceType).toHaveValue("");
    expect(
      Array.from(evidenceType.querySelectorAll("option")).map((option) => ({
        label: option.textContent,
        value: option.value,
      })),
    ).toEqual([
      { label: "Select evidence type", value: "" },
      { label: "URL", value: "url" },
      { label: "Text reference", value: "text_reference" },
      { label: "External reference", value: "external_reference" },
    ]);
    const reference = within(evidenceForm).getByLabelText("Reference");
    expect(reference.tagName).toBe("INPUT");
    expect(reference).toHaveAttribute("type", "text");
    const description = within(evidenceForm).getByLabelText("Description");
    expect(description.tagName).toBe("TEXTAREA");
    expect(
      within(evidenceForm).getByRole("button", { name: "Add evidence" }),
    ).toBeEnabled();
  });

  it("does not render write forms without a selected report", async () => {
    renderWorkspace();

    await screen.findByLabelText("Report");
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Note content")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Evidence type")).not.toBeInTheDocument();
    expect(createNoteMock).not.toHaveBeenCalled();
    expect(createEvidenceMock).not.toHaveBeenCalled();
  });

  it.each(["", "   ", "\n\t"])(
    "rejects blank note content %j before invoking the mutation and marks only the note textarea invalid",
    async (content) => {
      const user = userEvent.setup();
      const { notes, evidence } = await renderReport101Workspace();
      const noteForm = getNoteForm(notes);
      const textarea = within(noteForm).getByLabelText("Note content");

      fireEvent.change(textarea, { target: { value: content } });
      await user.click(
        within(noteForm).getByRole("button", { name: "Add note" }),
      );

      const fieldError = within(noteForm).getByText("Enter note content.");
      expect(fieldError).toHaveAttribute(
        "id",
        "investigation-note-content-error",
      );
      expect(fieldError).toHaveAttribute("role", "alert");
      expect(within(noteForm).getByRole("alert")).toHaveTextContent(
        "Enter note content.",
      );
      expect(document.getElementById("investigation-note-error")).toBeNull();
      expect(textarea).toHaveAttribute("aria-invalid", "true");
      expect(textarea).toHaveAttribute(
        "aria-describedby",
        "investigation-note-content-error",
      );

      const evidenceForm = getEvidenceForm(evidence);
      for (const label of ["Evidence type", "Reference", "Description"]) {
        const control = within(evidenceForm).getByLabelText(label);
        expect(control).not.toHaveAttribute("aria-invalid");
        expect(control).not.toHaveAttribute("aria-describedby");
      }
      expect(createNoteMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    {
      label: "missing evidence type",
      selectedType: "",
      referenceValue: "Channel #mod message 99",
      descriptionValue: "Relevant message.",
      expectedMessage: "Select an evidence type.",
      invalidField: "type",
      errorId: "report-evidence-type-error",
    },
    {
      label: "blank reference",
      selectedType: "url",
      referenceValue: "   ",
      descriptionValue: "Relevant message.",
      expectedMessage: "Enter an evidence reference.",
      invalidField: "reference",
      errorId: "report-evidence-reference-error",
    },
    {
      label: "blank description",
      selectedType: "url",
      referenceValue: "Channel #mod message 99",
      descriptionValue: "\n\t",
      expectedMessage: "Enter an evidence description.",
      invalidField: "description",
      errorId: "report-evidence-description-error",
    },
  ])(
    "rejects $label before invoking the mutation and marks only $invalidField invalid",
    async ({
      selectedType,
      referenceValue,
      descriptionValue,
      expectedMessage,
      invalidField,
      errorId,
    }) => {
      const user = userEvent.setup();
      const { notes, evidence } = await renderReport101Workspace();
      const evidenceForm = getEvidenceForm(evidence);
      const typeSelect = within(evidenceForm).getByLabelText("Evidence type");
      const referenceInput = within(evidenceForm).getByLabelText("Reference");
      const descriptionInput =
        within(evidenceForm).getByLabelText("Description");

      if (selectedType) {
        await user.selectOptions(typeSelect, selectedType);
      }
      fireEvent.change(referenceInput, {
        target: { value: referenceValue },
      });
      fireEvent.change(descriptionInput, {
        target: { value: descriptionValue },
      });
      await user.click(
        within(evidenceForm).getByRole("button", { name: "Add evidence" }),
      );

      const fieldError = within(evidenceForm).getByText(expectedMessage);
      expect(fieldError).toHaveAttribute("id", errorId);
      expect(fieldError).toHaveAttribute("role", "alert");
      expect(within(evidenceForm).getByRole("alert")).toHaveTextContent(
        expectedMessage,
      );
      expect(document.getElementById("report-evidence-error")).toBeNull();

      const controls = {
        type: typeSelect,
        reference: referenceInput,
        description: descriptionInput,
      };
      for (const [fieldName, control] of Object.entries(controls)) {
        if (fieldName === invalidField) {
          expect(control).toHaveAttribute("aria-invalid", "true");
          expect(control).toHaveAttribute("aria-describedby", errorId);
        } else {
          expect(control).not.toHaveAttribute("aria-invalid");
          expect(control).not.toHaveAttribute("aria-describedby");
        }
      }

      const noteForm = getNoteForm(notes);
      const noteContent = within(noteForm).getByLabelText("Note content");
      expect(noteContent).not.toHaveAttribute("aria-invalid");
      expect(noteContent).not.toHaveAttribute("aria-describedby");
      expect(createEvidenceMock).not.toHaveBeenCalled();
    },
  );

  it("adds a note, refreshes only the notes list, clears only the note form, and announces success", async () => {
    const user = userEvent.setup();
    const created = makeInvestigationNote({
      id: 703,
      report_id: 101,
      content: NOTE_CONTENT,
    });
    listNotesMock
      .mockResolvedValueOnce([TEST_INVESTIGATION_NOTE])
      .mockResolvedValueOnce([TEST_INVESTIGATION_NOTE, created]);
    createNoteMock.mockResolvedValueOnce(created);
    const { notes, evidence } = await renderReport101Workspace();
    await within(notes).findByRole("article", {
      name: "Investigation note 701",
    });
    await within(evidence).findByRole("article", { name: "Evidence 801" });

    const evidenceForm = getEvidenceForm(evidence);
    await user.selectOptions(
      within(evidenceForm).getByLabelText("Evidence type"),
      "url",
    );
    await user.type(
      within(evidenceForm).getByLabelText("Reference"),
      "https://example.com/keep-this-reference",
    );
    await user.type(
      within(evidenceForm).getByLabelText("Description"),
      "Keep this evidence draft.",
    );

    const noteForm = getNoteForm(notes);
    const textarea = within(noteForm).getByLabelText("Note content");
    await user.type(textarea, NOTE_CONTENT);
    await user.click(
      within(noteForm).getByRole("button", { name: "Add note" }),
    );

    await waitFor(() => {
      expect(createNoteMock).toHaveBeenCalledWith(101, {
        content: NOTE_CONTENT,
      });
    });
    expect(createNoteMock).toHaveBeenCalledTimes(1);
    expect(within(noteForm).getByRole("status")).toHaveTextContent(
      "Note added to report 101.",
    );
    expect(textarea).toHaveValue("");
    await waitFor(() => {
      expect(
        within(notes).getByRole("article", {
          name: "Investigation note 703",
        }),
      ).toBeInTheDocument();
    });
    expect(
      within(notes).getByText(NOTE_CONTENT),
    ).toBeInTheDocument();
    expect(listNotesMock).toHaveBeenCalledTimes(2);
    expect(listEvidenceMock).toHaveBeenCalledTimes(1);
    expect(createEvidenceMock).not.toHaveBeenCalled();
    expect(
      within(evidenceForm).getByLabelText("Evidence type"),
    ).toHaveValue("url");
    expect(
      within(evidenceForm).getByLabelText("Reference"),
    ).toHaveValue("https://example.com/keep-this-reference");
    expect(
      within(evidenceForm).getByLabelText("Description"),
    ).toHaveValue("Keep this evidence draft.");
  });

  it("prevents duplicate note submissions while pending", async () => {
    const user = userEvent.setup();
    const pending = deferred<ReturnType<typeof makeInvestigationNote>>();
    const created = makeInvestigationNote({
      id: 704,
      report_id: 101,
      content: NOTE_CONTENT,
    });
    createNoteMock.mockReturnValueOnce(pending.promise);
    listNotesMock
      .mockResolvedValueOnce([TEST_INVESTIGATION_NOTE])
      .mockResolvedValueOnce([TEST_INVESTIGATION_NOTE, created]);
    const { notes } = await renderReport101Workspace();
    await within(notes).findByRole("article", {
      name: "Investigation note 701",
    });
    const noteForm = getNoteForm(notes);
    const textarea = within(noteForm).getByLabelText("Note content");

    await user.type(textarea, NOTE_CONTENT);
    await user.click(
      within(noteForm).getByRole("button", { name: "Add note" }),
    );

    await waitFor(() => {
      expect(
        within(noteForm).getByRole("button", { name: "Adding note..." }),
      ).toBeDisabled();
    });
    expect(noteForm).toHaveAttribute("aria-busy", "true");
    expect(within(noteForm).getByRole("status")).toHaveTextContent(
      "Adding note...",
    );
    fireEvent.submit(noteForm);
    expect(createNoteMock).toHaveBeenCalledTimes(1);
    expect(createNoteMock).toHaveBeenCalledWith(101, {
      content: NOTE_CONTENT,
    });

    await act(async () => {
      pending.resolve(created);
    });

    await waitFor(() => {
      expect(
        within(noteForm).getByRole("button", { name: "Add note" }),
      ).toBeEnabled();
    });
    expect(noteForm).toHaveAttribute("aria-busy", "false");
    expect(textarea).toHaveValue("");
    expect(within(noteForm).getByRole("status")).toHaveTextContent(
      "Note added to report 101.",
    );
  });

  it("adds evidence, refreshes only the evidence list, clears only the evidence form, and announces success", async () => {
    const user = userEvent.setup();
    const created = makeReportEvidence({
      id: 803,
      report_id: 101,
      evidence_type: "text_reference",
      reference: EVIDENCE_REFERENCE,
      description: EVIDENCE_DESCRIPTION,
    });
    listEvidenceMock
      .mockResolvedValueOnce([TEST_REPORT_EVIDENCE])
      .mockResolvedValueOnce([TEST_REPORT_EVIDENCE, created]);
    createEvidenceMock.mockResolvedValueOnce(created);
    const { notes, evidence } = await renderReport101Workspace();
    await within(notes).findByRole("article", {
      name: "Investigation note 701",
    });
    await within(evidence).findByRole("article", { name: "Evidence 801" });

    const noteForm = getNoteForm(notes);
    const noteContent = within(noteForm).getByLabelText("Note content");
    await user.type(noteContent, "Keep this note draft.");

    const evidenceForm = getEvidenceForm(evidence);
    const typeSelect = within(evidenceForm).getByLabelText("Evidence type");
    const reference = within(evidenceForm).getByLabelText("Reference");
    const description = within(evidenceForm).getByLabelText("Description");
    await user.selectOptions(typeSelect, "text_reference");
    await user.type(reference, EVIDENCE_REFERENCE);
    await user.type(description, EVIDENCE_DESCRIPTION);
    await user.click(
      within(evidenceForm).getByRole("button", { name: "Add evidence" }),
    );

    await waitFor(() => {
      expect(createEvidenceMock).toHaveBeenCalledWith(101, {
        evidence_type: "text_reference",
        reference: EVIDENCE_REFERENCE,
        description: EVIDENCE_DESCRIPTION,
      });
    });
    expect(createEvidenceMock).toHaveBeenCalledTimes(1);
    expect(within(evidenceForm).getByRole("status")).toHaveTextContent(
      "Evidence added to report 101.",
    );
    expect(typeSelect).toHaveValue("");
    expect(reference).toHaveValue("");
    expect(description).toHaveValue("");
    await waitFor(() => {
      expect(
        within(evidence).getByRole("article", { name: "Evidence 803" }),
      ).toBeInTheDocument();
    });
    expect(within(evidence).getByText(EVIDENCE_REFERENCE)).toBeInTheDocument();
    expect(listEvidenceMock).toHaveBeenCalledTimes(2);
    expect(listNotesMock).toHaveBeenCalledTimes(1);
    expect(createNoteMock).not.toHaveBeenCalled();
    expect(noteContent).toHaveValue("Keep this note draft.");
  });

  it("prevents duplicate evidence submissions while pending", async () => {
    const user = userEvent.setup();
    const pending = deferred<ReturnType<typeof makeReportEvidence>>();
    const created = makeReportEvidence({
      id: 804,
      report_id: 101,
      evidence_type: "external_reference",
      reference: EVIDENCE_REFERENCE,
      description: EVIDENCE_DESCRIPTION,
    });
    createEvidenceMock.mockReturnValueOnce(pending.promise);
    listEvidenceMock
      .mockResolvedValueOnce([TEST_REPORT_EVIDENCE])
      .mockResolvedValueOnce([TEST_REPORT_EVIDENCE, created]);
    const { evidence } = await renderReport101Workspace();
    await within(evidence).findByRole("article", { name: "Evidence 801" });
    const evidenceForm = getEvidenceForm(evidence);
    const typeSelect = within(evidenceForm).getByLabelText("Evidence type");
    const reference = within(evidenceForm).getByLabelText("Reference");
    const description = within(evidenceForm).getByLabelText("Description");

    await user.selectOptions(typeSelect, "external_reference");
    await user.type(reference, EVIDENCE_REFERENCE);
    await user.type(description, EVIDENCE_DESCRIPTION);
    await user.click(
      within(evidenceForm).getByRole("button", { name: "Add evidence" }),
    );

    await waitFor(() => {
      expect(
        within(evidenceForm).getByRole("button", { name: "Adding evidence..." }),
      ).toBeDisabled();
    });
    expect(evidenceForm).toHaveAttribute("aria-busy", "true");
    expect(within(evidenceForm).getByRole("status")).toHaveTextContent(
      "Adding evidence...",
    );
    fireEvent.submit(evidenceForm);
    expect(createEvidenceMock).toHaveBeenCalledTimes(1);
    expect(createEvidenceMock).toHaveBeenCalledWith(101, {
      evidence_type: "external_reference",
      reference: EVIDENCE_REFERENCE,
      description: EVIDENCE_DESCRIPTION,
    });

    await act(async () => {
      pending.resolve(created);
    });

    await waitFor(() => {
      expect(
        within(evidenceForm).getByRole("button", { name: "Add evidence" }),
      ).toBeEnabled();
    });
    expect(evidenceForm).toHaveAttribute("aria-busy", "false");
    expect(typeSelect).toHaveValue("");
    expect(reference).toHaveValue("");
    expect(description).toHaveValue("");
    expect(within(evidenceForm).getByRole("status")).toHaveTextContent(
      "Evidence added to report 101.",
    );
  });

  const noteErrorCases = [
    {
      label: "403",
      error: new ApiError({
        status: 403,
        message: "RAW_NOTE_403_MESSAGE",
        detail: "RAW_NOTE_403_DETAIL",
        path: "/api/v1/reports/101/notes",
      }),
      raw: "RAW_NOTE_403",
      expected: "You are not permitted to add notes to this report.",
    },
    {
      label: "401",
      error: new ApiError({
        status: 401,
        message: "RAW_NOTE_401_MESSAGE",
        path: "/api/v1/reports/101/notes",
      }),
      raw: "RAW_NOTE_401",
      expected: "Your session has expired. Please sign in again.",
    },
    {
      label: "404",
      error: new ApiError({
        status: 404,
        message: "RAW_NOTE_404_MESSAGE",
        path: "/api/v1/reports/101/notes",
      }),
      raw: "RAW_NOTE_404",
      expected:
        "The selected report could not be found. Choose another report and try again.",
    },
    {
      label: "409",
      error: new ApiError({
        status: 409,
        message: "RAW_NOTE_409_MESSAGE",
        path: "/api/v1/reports/101/notes",
      }),
      raw: "RAW_NOTE_409",
      expected:
        "The note conflicts with the current state of the report. Refresh the workspace and try again.",
    },
    {
      label: "422",
      error: new ApiError({
        status: 422,
        message: "RAW_NOTE_422_MESSAGE",
        detail: '[{"loc":["body","content"],"msg":"raw detail"}]',
        path: "/api/v1/reports/101/notes",
      }),
      raw: "RAW_NOTE_422",
      expected:
        "The note could not be validated. Check the entered information and try again.",
    },
    {
      label: "network failure",
      error: new ApiNetworkError(
        "/api/v1/reports/101/notes",
        "RAW_NOTE_NETWORK_MESSAGE",
      ),
      raw: "RAW_NOTE_NETWORK",
      expected:
        "Unable to reach the server. Check your connection and try again.",
    },
    {
      label: "unexpected failure",
      error: new Error("RAW_NOTE_UNEXPECTED_MESSAGE"),
      raw: "RAW_NOTE_UNEXPECTED",
      expected: "The note could not be added. Please try again.",
    },
  ];

  it.each(noteErrorCases)(
    "maps a note $label to a safe accessible error and preserves the draft",
    async ({ error, raw, expected }) => {
      const user = userEvent.setup();
      createNoteMock.mockRejectedValueOnce(error);
      const { notes, evidence, queryClient } = await renderReport101Workspace();
      await within(notes).findByRole("article", {
        name: "Investigation note 701",
      });
      const noteForm = getNoteForm(notes);
      const textarea = within(noteForm).getByLabelText("Note content");

      await user.type(textarea, NOTE_CONTENT);
      await user.click(
        within(noteForm).getByRole("button", { name: "Add note" }),
      );

      const alert = await within(noteForm).findByRole("alert");
      expect(alert).toHaveAttribute("id", "investigation-note-error");
      expect(alert).toHaveTextContent(expected);
      expectRawErrorTextNotVisible(raw, "raw detail");
      expect(textarea).toHaveValue(NOTE_CONTENT);
      expect(textarea).not.toHaveAttribute("aria-invalid");
      expect(textarea).not.toHaveAttribute("aria-describedby");
      expect(
        document.getElementById("investigation-note-content-error"),
      ).toBeNull();
      const evidenceForm = getEvidenceForm(evidence);
      for (const label of ["Evidence type", "Reference", "Description"]) {
        const control = within(evidenceForm).getByLabelText(label);
        expect(control).not.toHaveAttribute("aria-invalid");
        expect(control).not.toHaveAttribute("aria-describedby");
      }
      expect(createNoteMock).toHaveBeenCalledTimes(1);
      expect(listNotesMock).toHaveBeenCalledTimes(1);
      expect(
        queryClient.getQueryState(queryKeys.investigation.notes(101))
          ?.isInvalidated,
      ).toBe(false);
    },
  );

  const evidenceErrorCases = [
    {
      label: "403",
      error: new ApiError({
        status: 403,
        message: "RAW_EVIDENCE_403_MESSAGE",
        detail: "RAW_EVIDENCE_403_DETAIL",
        path: "/api/v1/reports/101/evidence",
      }),
      raw: "RAW_EVIDENCE_403",
      expected: "You are not permitted to add evidence to this report.",
    },
    {
      label: "401",
      error: new ApiError({
        status: 401,
        message: "RAW_EVIDENCE_401_MESSAGE",
        path: "/api/v1/reports/101/evidence",
      }),
      raw: "RAW_EVIDENCE_401",
      expected: "Your session has expired. Please sign in again.",
    },
    {
      label: "404",
      error: new ApiError({
        status: 404,
        message: "RAW_EVIDENCE_404_MESSAGE",
        path: "/api/v1/reports/101/evidence",
      }),
      raw: "RAW_EVIDENCE_404",
      expected:
        "The selected report could not be found. Choose another report and try again.",
    },
    {
      label: "409",
      error: new ApiError({
        status: 409,
        message: "RAW_EVIDENCE_409_MESSAGE",
        path: "/api/v1/reports/101/evidence",
      }),
      raw: "RAW_EVIDENCE_409",
      expected:
        "The evidence reference conflicts with the current state of the report. Refresh the workspace and try again.",
    },
    {
      label: "422",
      error: new ApiError({
        status: 422,
        message: "RAW_EVIDENCE_422_MESSAGE",
        detail: '[{"loc":["body","reference"],"msg":"raw detail"}]',
        path: "/api/v1/reports/101/evidence",
      }),
      raw: "RAW_EVIDENCE_422",
      expected:
        "The evidence reference could not be validated. Check the entered information and try again.",
    },
    {
      label: "network failure",
      error: new ApiNetworkError(
        "/api/v1/reports/101/evidence",
        "RAW_EVIDENCE_NETWORK_MESSAGE",
      ),
      raw: "RAW_EVIDENCE_NETWORK",
      expected:
        "Unable to reach the server. Check your connection and try again.",
    },
    {
      label: "unexpected failure",
      error: new Error("RAW_EVIDENCE_UNEXPECTED_MESSAGE"),
      raw: "RAW_EVIDENCE_UNEXPECTED",
      expected: "The evidence reference could not be added. Please try again.",
    },
  ];

  it.each(evidenceErrorCases)(
    "maps an evidence $label to a safe accessible error and preserves every field",
    async ({ error, raw, expected }) => {
      const user = userEvent.setup();
      createEvidenceMock.mockRejectedValueOnce(error);
      const { notes, evidence, queryClient } = await renderReport101Workspace();
      await within(evidence).findByRole("article", { name: "Evidence 801" });
      const evidenceForm = getEvidenceForm(evidence);
      const typeSelect = within(evidenceForm).getByLabelText("Evidence type");
      const reference = within(evidenceForm).getByLabelText("Reference");
      const description = within(evidenceForm).getByLabelText("Description");

      await user.selectOptions(typeSelect, "text_reference");
      await user.type(reference, EVIDENCE_REFERENCE);
      await user.type(description, EVIDENCE_DESCRIPTION);
      await user.click(
        within(evidenceForm).getByRole("button", { name: "Add evidence" }),
      );

      const alert = await within(evidenceForm).findByRole("alert");
      expect(alert).toHaveAttribute("id", "report-evidence-error");
      expect(alert).toHaveTextContent(expected);
      expectRawErrorTextNotVisible(raw, "raw detail");
      expect(typeSelect).toHaveValue("text_reference");
      expect(reference).toHaveValue(EVIDENCE_REFERENCE);
      expect(description).toHaveValue(EVIDENCE_DESCRIPTION);

      const controls = { typeSelect, reference, description };
      for (const control of Object.values(controls)) {
        expect(control).not.toHaveAttribute("aria-invalid");
        expect(control).not.toHaveAttribute("aria-describedby");
      }
      for (const id of [
        "report-evidence-type-error",
        "report-evidence-reference-error",
        "report-evidence-description-error",
      ]) {
        expect(document.getElementById(id)).toBeNull();
      }
      const noteForm = getNoteForm(notes);
      const noteContent = within(noteForm).getByLabelText("Note content");
      expect(noteContent).not.toHaveAttribute("aria-invalid");
      expect(noteContent).not.toHaveAttribute("aria-describedby");
      expect(createEvidenceMock).toHaveBeenCalledTimes(1);
      expect(listEvidenceMock).toHaveBeenCalledTimes(1);
      expect(
        queryClient.getQueryState(queryKeys.investigation.evidence(101))
          ?.isInvalidated,
      ).toBe(false);
    },
  );

  it("clears report-specific drafts when the selected report changes", async () => {
    const user = userEvent.setup();
    listReportsMock.mockResolvedValue([
      makeReport({ id: 101 }),
      makeReport({ id: 102, category: "spam" }),
    ]);
    getReportMock.mockImplementation(async (reportId) =>
      makeReport({
        id: reportId,
        category: reportId === 101 ? "harassment" : "spam",
      }),
    );
    listNotesMock.mockImplementation(async (reportId) =>
      reportId === 101
        ? [makeInvestigationNote({ id: 701, report_id: 101 })]
        : [
            makeInvestigationNote({
              id: 702,
              report_id: 102,
              content: "Synthetic note for report 102 only.",
            }),
          ],
    );
    listEvidenceMock.mockImplementation(async (reportId) =>
      reportId === 101
        ? [TEST_REPORT_EVIDENCE]
        : [
            makeReportEvidence({
              id: 802,
              report_id: 102,
              reference: "https://example.com/evidence/2",
              description: "Synthetic evidence for report 102 only.",
            }),
          ],
    );
    const { router } = await renderReport101Workspace();
    const noteContent101 = screen.getByLabelText("Note content");
    const evidenceType101 = screen.getByLabelText("Evidence type");
    const reference101 = screen.getByLabelText("Reference");
    const description101 = screen.getByLabelText("Description");

    await user.type(noteContent101, "Draft for report 101.");
    await user.selectOptions(evidenceType101, "url");
    await user.type(reference101, "https://example.com/report-101");
    await user.type(description101, "Draft evidence for report 101.");

    await user.selectOptions(screen.getByLabelText("Report"), "102");

    await waitFor(() => {
      expect(router.state.location.search).toBe("?report_id=102");
    });
    expect(
      await screen.findByRole("form", {
        name: "Add investigation note to report 102",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("form", { name: "Add evidence to report 102" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("form", {
        name: "Add investigation note to report 101",
      }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("Note content")).toHaveValue("");
    expect(screen.getByLabelText("Evidence type")).toHaveValue("");
    expect(screen.getByLabelText("Reference")).toHaveValue("");
    expect(screen.getByLabelText("Description")).toHaveValue("");
  });

  it("keeps a pending note submission bound to its original report after switching reports", async () => {
    const user = userEvent.setup();
    listReportsMock.mockResolvedValue([
      makeReport({ id: 101 }),
      makeReport({ id: 102, category: "spam" }),
    ]);
    getReportMock.mockImplementation(async (reportId) =>
      makeReport({
        id: reportId,
        category: reportId === 101 ? "harassment" : "spam",
      }),
    );
    const notes101 = [
      makeInvestigationNote({
        id: 701,
        report_id: 101,
        content: "Report 101 note.",
      }),
    ];
    const notes102 = [
      makeInvestigationNote({
        id: 702,
        report_id: 102,
        content: "Report 102 note.",
      }),
    ];
    const pending = deferred<ReturnType<typeof makeInvestigationNote>>();
    const created101 = makeInvestigationNote({
      id: 703,
      report_id: 101,
      content: "Pending note for report 101.",
    });
    const created102 = makeInvestigationNote({
      id: 704,
      report_id: 102,
      content: "New note for report 102.",
    });
    let notes102Result = notes102;
    listNotesMock.mockImplementation(async (reportId) =>
      reportId === 101 ? notes101 : notes102Result,
    );
    listEvidenceMock.mockImplementation(async (reportId) =>
      reportId === 101
        ? [TEST_REPORT_EVIDENCE]
        : [
            makeReportEvidence({
              id: 802,
              report_id: 102,
              reference: "https://example.com/evidence/2",
              description: "Synthetic evidence for report 102 only.",
            }),
          ],
    );
    createNoteMock.mockReturnValueOnce(pending.promise);
    const { router, queryClient } = await renderReport101Workspace();
    const notes101Region = await screen.findByRole("region", {
      name: "Investigation notes",
    });
    await within(notes101Region).findByText("Report 101 note.");
    const form101 = getNoteForm(notes101Region, 101);

    await user.type(
      within(form101).getByLabelText("Note content"),
      "Pending note for report 101.",
    );
    await user.click(
      within(form101).getByRole("button", { name: "Add note" }),
    );
    await waitFor(() => {
      expect(createNoteMock).toHaveBeenCalledWith(101, {
        content: "Pending note for report 101.",
      });
    });
    expect(
      within(form101).getByRole("button", { name: "Adding note..." }),
    ).toBeDisabled();

    await user.selectOptions(screen.getByLabelText("Report"), "102");
    await waitFor(() => {
      expect(router.state.location.search).toBe("?report_id=102");
    });
    const notes102Region = await screen.findByRole("region", {
      name: "Investigation notes",
    });
    await within(notes102Region).findByText("Report 102 note.");
    const form102 = getNoteForm(notes102Region, 102);
    expect(
      screen.queryByRole("form", {
        name: "Add investigation note to report 101",
      }),
    ).not.toBeInTheDocument();
    expect(within(form102).getByLabelText("Note content")).toHaveValue("");

    await act(async () => {
      pending.resolve(created101);
    });

    await waitFor(() => {
      expect(
        queryClient.getQueryState(queryKeys.investigation.notes(101))
          ?.isInvalidated,
      ).toBe(true);
    });
    expect(createNoteMock).toHaveBeenCalledTimes(1);
    expect(createNoteMock).not.toHaveBeenCalledWith(102, expect.anything());
    expect(
      queryClient.getQueryState(queryKeys.investigation.notes(102))
        ?.isInvalidated,
    ).toBe(false);
    expect(within(form102).getByLabelText("Note content")).toHaveValue("");

    notes102Result = [...notes102, created102];
    createNoteMock.mockResolvedValueOnce(created102);
    await user.type(
      within(form102).getByLabelText("Note content"),
      "New note for report 102.",
    );
    await user.click(
      within(form102).getByRole("button", { name: "Add note" }),
    );

    await waitFor(() => {
      expect(createNoteMock).toHaveBeenNthCalledWith(2, 102, {
        content: "New note for report 102.",
      });
    });
    await waitFor(() => {
      expect(within(notes102Region).getByText("New note for report 102.")).toBeInTheDocument();
    });
  });
});
