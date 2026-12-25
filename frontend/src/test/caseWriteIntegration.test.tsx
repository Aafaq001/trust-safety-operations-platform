import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getToken } from "../services/auth/authStorage";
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

describe("Case write workflow integration", () => {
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

  it("creates a case from case management, navigates to its details, and refreshes the case list", async () => {
    const api = createSyntheticApi();
    const { router } = renderApp("/cases");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Case Management",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("link", { name: "View case 456" }),
    ).toBeInTheDocument();
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(1);
    expect(
      queryClient.getQueryState(queryKeys.cases.list())?.isInvalidated,
    ).toBe(false);

    const title = "Synthetic integration creation case";
    const description =
      "  Synthetic integration description with surrounding spaces.  ";
    const form = screen.getByRole("form", {
      name: "Create investigation case",
    });
    fireEvent.change(within(form).getByLabelText("Title"), {
      target: { value: title },
    });
    fireEvent.change(within(form).getByLabelText("Priority"), {
      target: { value: "critical" },
    });
    fireEvent.change(within(form).getByLabelText("Description (optional)"), {
      target: { value: description },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Create case" }));

    await waitFor(() => {
      expect(api.countCalls("POST", "/api/v1/cases")).toBe(1);
    });
    const createPost = findCall(api.calls, "POST", "/api/v1/cases");
    expect(createPost).toBeDefined();
    expect(createPost?.headers.get("Authorization")).toBe(
      `Bearer ${TEST_SESSION_TOKEN}`,
    );
    expect(createPost?.headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(createPost?.body))).toEqual({
      title,
      description,
      priority: "critical",
    });

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/cases/458");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Case Details" }),
    ).toBeInTheDocument();
    const summary = await screen.findByRole("region", {
      name: "Case information",
    });
    expect(within(summary).getByText(title)).toBeInTheDocument();
    expect(
      within(summary).getByText(
        "Synthetic integration description with surrounding spaces.",
      ),
    ).toBeInTheDocument();
    expect(
      summary.querySelector(".report-summary__description p")?.textContent,
    ).toBe(description);
    expect(within(summary).getByText("Critical")).toBeInTheDocument();
    expect(within(summary).getByText("Open")).toBeInTheDocument();

    const activityRegion = await screen.findByRole("region", {
      name: "Case activity",
    });
    const createdEvent = await within(activityRegion).findByRole("article", {
      name: "Case event 912: Case created",
    });
    expect(within(createdEvent).getByText(title)).toBeInTheDocument();
    expect(
      await screen.findByRole("region", { name: "Associated reports" }),
    ).toHaveTextContent("No reports are associated with this case.");

    await waitFor(() => {
      expect(api.countCalls("GET", "/api/v1/cases")).toBe(2);
    });
    expect(api.countCalls("GET", "/api/v1/cases/458")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/458/events")).toBe(1);
    expect(api.data.cases).toHaveLength(3);
    expect(api.data.cases[2]).toMatchObject({
      id: 458,
      title,
      description,
      status: "open",
      priority: "critical",
      assigned_moderator_id: null,
      created_by_moderator_id: 2001,
      created_at: "2026-08-18T12:00:00Z",
      updated_at: "2026-08-18T12:00:00Z",
    });
    expect(api.data.caseEvents[458]).toHaveLength(1);
    expect(api.data.caseEvents[458][0]).toMatchObject({
      id: 912,
      case_id: 458,
      moderator_id: 2001,
      event_type: "case_created",
      details: { title, status: "open", priority: "critical" },
      created_at: "2026-08-18T12:00:00Z",
    });
    expect(queryClient.getQueryData(queryKeys.cases.list())).toEqual(
      api.data.cases,
    );
    expect(queryClient.getQueryData(queryKeys.cases.detail(458))).toEqual(
      api.data.cases[2],
    );
    expect(queryClient.getQueryData(queryKeys.cases.events(458))).toEqual(
      api.data.caseEvents[458],
    );

    fireEvent.click(
      screen.getByRole("link", { name: "Back to Case Management" }),
    );
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/cases");
    });
    expect(
      await screen.findByRole("link", { name: "View case 458" }),
    ).toBeInTheDocument();
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(2);
    expect(
      api.calls.every(
        (call) =>
          call.headers.get("Authorization") ===
          `Bearer ${TEST_SESSION_TOKEN}`,
      ),
    ).toBe(true);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("associates a report from case details and refreshes activity and associated reports", async () => {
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
    expect(
      await screen.findByRole("heading", { level: 1, name: "Case Details" }),
    ).toBeInTheDocument();
    const initialAssociated = await screen.findByRole("region", {
      name: "Associated reports",
    });
    expect(
      await within(initialAssociated).findByRole("link", {
        name: "View report 101",
      }),
    ).toBeInTheDocument();
    expect(
      within(initialAssociated).getByRole("link", { name: "View report 102" }),
    ).toBeInTheDocument();
    expect(
      within(initialAssociated).queryByRole("link", {
        name: "View report 103",
      }),
    ).toBeNull();
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);
    const cachedList = structuredClone(
      queryClient.getQueryData(queryKeys.cases.list()),
    );

    const form = await screen.findByRole("form", {
      name: "Associate report with case 456",
    });
    const reportId = within(form).getByLabelText("Report ID");
    fireEvent.change(reportId, { target: { value: "103" } });
    fireEvent.click(
      within(form).getByRole("button", { name: "Associate report" }),
    );

    await waitFor(() => {
      expect(api.countCalls("POST", "/api/v1/cases/456/reports")).toBe(1);
    });
    const associationPost = findCall(
      api.calls,
      "POST",
      "/api/v1/cases/456/reports",
    );
    expect(associationPost).toBeDefined();
    expect(associationPost?.headers.get("Authorization")).toBe(
      `Bearer ${TEST_SESSION_TOKEN}`,
    );
    expect(associationPost?.headers.get("Content-Type")).toBe(
      "application/json",
    );
    expect(JSON.parse(String(associationPost?.body))).toEqual({
      report_id: 103,
    });

    expect(await within(form).findByRole("status")).toHaveTextContent(
      "Report 103 associated with case 456.",
    );
    expect((reportId as HTMLInputElement).value).toBe("");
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
    expect(
      within(refreshedAssociated).getByRole("link", {
        name: "View report 102",
      }),
    ).toBeInTheDocument();
    const activityRegion = screen.getByRole("region", {
      name: "Case activity",
    });
    const reportEvent = await within(activityRegion).findByRole("article", {
      name: "Case event 912: Report added",
    });
    expect(within(reportEvent).getByText("Report ID")).toBeInTheDocument();
    expect(within(reportEvent).getByText("103")).toBeInTheDocument();

    await waitFor(() => {
      expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(2);
      expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(2);
    });
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(1);
    expect(
      queryClient.getQueryState(queryKeys.cases.list())?.isInvalidated,
    ).toBe(true);
    expect(queryClient.getQueryData(queryKeys.cases.list())).toEqual(
      cachedList,
    );
    expect(api.data.caseEvents[456]).toHaveLength(6);
    expect(api.data.caseEvents[456][5]).toMatchObject({
      id: 912,
      case_id: 456,
      moderator_id: 2001,
      event_type: "report_added",
      details: { report_id: 103 },
      created_at: "2026-08-18T12:00:00Z",
    });
    expect(queryClient.getQueryData(queryKeys.cases.events(456))).toEqual(
      api.data.caseEvents[456],
    );
    expect(queryClient.getQueryData(queryKeys.cases.detail(456))).toEqual(
      api.data.cases.find((caseItem) => caseItem.id === 456),
    );
    expect(
      api.calls.every(
        (call) =>
          call.headers.get("Authorization") ===
          `Bearer ${TEST_SESSION_TOKEN}`,
      ),
    ).toBe(true);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("keeps failed case creation values, leaves the case list unchanged, and does not invalidate case queries", async () => {
    const rawDetail =
      "Synthetic creation conflict detail that must stay hidden.";
    const api = createSyntheticApi({
      intercept: (request) => {
        if (request.method === "POST" && request.path === "/api/v1/cases") {
          return jsonResponse({ detail: rawDetail }, 409);
        }
        return undefined;
      },
    });
    const originalCases = structuredClone(api.data.cases);
    const { router } = renderApp("/cases");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Case Management",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("link", { name: "View case 456" }),
    ).toBeInTheDocument();
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(1);
    expect(
      queryClient.getQueryState(queryKeys.cases.list())?.isInvalidated,
    ).toBe(false);

    const title = "Preserved failed creation case";
    const description = "Preserved failed creation description.";
    const form = screen.getByRole("form", {
      name: "Create investigation case",
    });
    const titleInput = within(form).getByLabelText("Title");
    const priority = within(form).getByLabelText("Priority");
    const descriptionInput = within(form).getByLabelText(
      "Description (optional)",
    );
    fireEvent.change(titleInput, { target: { value: title } });
    fireEvent.change(priority, { target: { value: "high" } });
    fireEvent.change(descriptionInput, { target: { value: description } });
    fireEvent.click(within(form).getByRole("button", { name: "Create case" }));

    await waitFor(() => {
      expect(api.countCalls("POST", "/api/v1/cases")).toBe(1);
    });
    const alert = await within(form).findByRole("alert");
    expect(alert).toHaveAttribute("id", "case-create-error");
    expect(alert).toHaveTextContent(
      "The case could not be created because of a conflict. Refresh the case list and try again.",
    );
    expect(within(form).getAllByRole("alert")).toHaveLength(1);
    expect(document.body.textContent ?? "").not.toContain(rawDetail);
    expect(titleInput).toHaveValue(title);
    expect(priority).toHaveValue("high");
    expect(descriptionInput).toHaveValue(description);
    expect(titleInput).not.toHaveAttribute("aria-invalid");
    expect(titleInput).not.toHaveAttribute("aria-describedby");
    expect(priority).not.toHaveAttribute("aria-invalid");
    expect(descriptionInput).not.toHaveAttribute("aria-invalid");
    expect(form).toHaveAttribute("aria-busy", "false");
    expect(
      within(form).getByRole("button", { name: "Create case" }),
    ).toBeEnabled();
    expect(router.state.location.pathname).toBe("/cases");
    expect(
      screen.queryByRole("link", { name: "View case 458" }),
    ).toBeNull();
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(1);
    expect(
      queryClient.getQueryState(queryKeys.cases.list())?.isInvalidated,
    ).toBe(false);
    expect(queryClient.getQueryData(queryKeys.cases.list())).toEqual(
      originalCases,
    );
    expect(api.data.cases).toEqual(originalCases);
    expect(queryClient.getQueryData(queryKeys.cases.detail(458))).toBeUndefined();
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("keeps the failed report ID and leaves case detail, activity, and list queries unchanged", async () => {
    const rawDetail =
      "Synthetic association conflict detail that must stay hidden.";
    const api = createSyntheticApi({
      intercept: (request) => {
        if (
          request.method === "POST" &&
          request.path === "/api/v1/cases/456/reports"
        ) {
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
    fireEvent.click(
      await screen.findByRole("link", { name: "View case 456" }),
    );
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/cases/456");
    });
    const initialAssociated = await screen.findByRole("region", {
      name: "Associated reports",
    });
    expect(
      await within(initialAssociated).findByRole("link", {
        name: "View report 101",
      }),
    ).toBeInTheDocument();
    expect(
      within(initialAssociated).getByRole("link", { name: "View report 102" }),
    ).toBeInTheDocument();

    const originalList = structuredClone(
      queryClient.getQueryData(queryKeys.cases.list()),
    );
    const originalDetail = structuredClone(
      queryClient.getQueryData(queryKeys.cases.detail(456)),
    );
    const originalEvents = structuredClone(api.data.caseEvents[456]);
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);

    const form = await screen.findByRole("form", {
      name: "Associate report with case 456",
    });
    const reportId = within(form).getByLabelText("Report ID");
    fireEvent.change(reportId, { target: { value: "103" } });
    fireEvent.click(
      within(form).getByRole("button", { name: "Associate report" }),
    );

    await waitFor(() => {
      expect(api.countCalls("POST", "/api/v1/cases/456/reports")).toBe(1);
    });
    const alert = await within(form).findByRole("alert");
    expect(alert).toHaveAttribute("id", "report-association-error");
    expect(alert).toHaveTextContent(
      "This report is already associated with the case or conflicts with its current state. Refresh the activity and try again.",
    );
    expect(within(form).getAllByRole("alert")).toHaveLength(1);
    expect(document.body.textContent ?? "").not.toContain(rawDetail);
    expect((reportId as HTMLInputElement).value).toBe("103");
    expect(reportId).not.toHaveAttribute("aria-invalid");
    expect(reportId).not.toHaveAttribute("aria-describedby");
    expect(within(form).queryByRole("status")).toBeNull();
    expect(form).toHaveAttribute("aria-busy", "false");
    expect(
      within(form).getByRole("button", { name: "Associate report" }),
    ).toBeEnabled();
    expect(
      within(initialAssociated).getByRole("link", { name: "View report 101" }),
    ).toBeInTheDocument();
    expect(
      within(initialAssociated).getByRole("link", { name: "View report 102" }),
    ).toBeInTheDocument();
    expect(
      within(initialAssociated).queryByRole("link", {
        name: "View report 103",
      }),
    ).toBeNull();
    expect(
      screen.queryByRole("article", { name: "Case event 912: Report added" }),
    ).toBeNull();
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);
    expect(
      queryClient.getQueryState(queryKeys.cases.list())?.isInvalidated,
    ).toBe(false);
    expect(
      queryClient.getQueryState(queryKeys.cases.detail(456))?.isInvalidated,
    ).toBe(false);
    expect(
      queryClient.getQueryState(queryKeys.cases.events(456))?.isInvalidated,
    ).toBe(false);
    expect(queryClient.getQueryData(queryKeys.cases.list())).toEqual(
      originalList,
    );
    expect(queryClient.getQueryData(queryKeys.cases.detail(456))).toEqual(
      originalDetail,
    );
    expect(api.data.caseEvents[456]).toEqual(originalEvents);
    expect(queryClient.getQueryData(queryKeys.cases.events(456))).toEqual(
      originalEvents,
    );
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("follows the session-expiry lifecycle when case creation receives 401", async () => {
    const rawDetail = "Synthetic expired case creation detail.";
    const api = createSyntheticApi({
      intercept: (request) => {
        if (request.method === "POST" && request.path === "/api/v1/cases") {
          return jsonResponse({ detail: rawDetail }, 401);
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
    const form = await screen.findByRole("form", {
      name: "Create investigation case",
    });
    expect(getToken()).toBe(TEST_SESSION_TOKEN);
    expect(queryClient.getQueryData(queryKeys.cases.list())).toEqual(
      api.data.cases,
    );
    fireEvent.change(within(form).getByLabelText("Title"), {
      target: { value: "Case that triggers an expired session." },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Create case" }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/login");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Sign in" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Your session has expired. Sign in again.",
    );
    expect(router.state.location.state).toEqual({ from: "/cases" });
    expect(getToken()).toBeNull();
    expect(window.sessionStorage.length).toBe(0);
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(queryClient.getQueryData(queryKeys.cases.list())).toBeUndefined();
    expect(
      screen.queryByRole("heading", { level: 1, name: "Case Management" }),
    ).toBeNull();
    expect(document.body.textContent ?? "").not.toContain(rawDetail);
    expect(api.countCalls("POST", "/api/v1/cases")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases")).toBe(1);
    expect(api.data.cases).toHaveLength(2);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("follows the session-expiry lifecycle when report association receives 401", async () => {
    const rawDetail = "Synthetic expired association detail.";
    const api = createSyntheticApi({
      intercept: (request) => {
        if (
          request.method === "POST" &&
          request.path === "/api/v1/cases/456/reports"
        ) {
          return jsonResponse({ detail: rawDetail }, 401);
        }
        return undefined;
      },
    });
    const { router } = renderApp("/cases/456");

    expect(
      await screen.findByRole("heading", { level: 1, name: "Case Details" }),
    ).toBeInTheDocument();
    const form = await screen.findByRole("form", {
      name: "Associate report with case 456",
    });
    expect(
      await within(
        await screen.findByRole("region", { name: "Associated reports" }),
      ).findByRole("link", { name: "View report 101" }),
    ).toBeInTheDocument();
    expect(getToken()).toBe(TEST_SESSION_TOKEN);
    expect(queryClient.getQueryData(queryKeys.cases.events(456))).toEqual(
      api.data.caseEvents[456],
    );
    fireEvent.change(within(form).getByLabelText("Report ID"), {
      target: { value: "103" },
    });
    fireEvent.click(
      within(form).getByRole("button", { name: "Associate report" }),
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
    expect(
      queryClient.getQueryData(queryKeys.cases.detail(456)),
    ).toBeUndefined();
    expect(
      queryClient.getQueryData(queryKeys.cases.events(456)),
    ).toBeUndefined();
    expect(
      screen.queryByRole("heading", { level: 1, name: "Case Details" }),
    ).toBeNull();
    expect(document.body.textContent ?? "").not.toContain(rawDetail);
    expect(api.countCalls("POST", "/api/v1/cases/456/reports")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456")).toBe(1);
    expect(api.countCalls("GET", "/api/v1/cases/456/events")).toBe(1);
    expect(api.data.caseEvents[456]).toHaveLength(5);
    expect(api.unexpectedRequests).toEqual([]);
  });
});
