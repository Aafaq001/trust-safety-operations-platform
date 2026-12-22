import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { investigationApi } from "../features/investigation/api/investigationApi";
import { reportsApi } from "../features/reports/api/reportsApi";
import { ApiError } from "../lib/api/apiError";
import { createQueryClient } from "../lib/query/queryClient";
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
  },
}));

const listReportsMock = vi.mocked(reportsApi.listReports);
const getReportMock = vi.mocked(reportsApi.getReport);
const listNotesMock = vi.mocked(investigationApi.listInvestigationNotes);
const listEvidenceMock = vi.mocked(investigationApi.listReportEvidence);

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

  listReportsMock.mockResolvedValue([makeReport()]);
  getReportMock.mockResolvedValue(makeReport());
  listNotesMock.mockResolvedValue([TEST_INVESTIGATION_NOTE]);
  listEvidenceMock.mockResolvedValue([TEST_REPORT_EVIDENCE]);
});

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
    expect(within(evidence).getByText("Text reference")).toBeInTheDocument();
    expect(within(evidence).getByText("URL")).toBeInTheDocument();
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
    expect(within(evidence).getByText("Text reference")).toBeInTheDocument();
    expect(within(evidence).getByText("External reference")).toBeInTheDocument();
    expect(within(evidence).getByText("javascript:alert(1)")).toBeInTheDocument();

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
