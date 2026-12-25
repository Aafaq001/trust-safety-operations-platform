import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ModerationDecision } from "../features/reports/types/moderation";
import type { ReportStatus } from "../features/reports/types/report";
import { queryClient } from "../lib/query/queryClient";
import { queryKeys } from "../lib/query/queryKeys";
import { getToken } from "../services/auth/authStorage";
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
import { makeModerationAction, makeReport } from "./testFixtures";

const mountedApplications: Array<{ unmount: () => void }> = [];

const RAW_ERROR_DETAIL =
  "Synthetic raw moderation server detail that must stay hidden from the interface.";
const MODERATION_PATH_101 = "/api/v1/reports/101/moderation";
const MODERATION_PATH_102 = "/api/v1/reports/102/moderation";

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
  const summary = screen.getByRole("region", { name: "Report information" });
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
  for (const control of [
    ...screen.getAllByRole("combobox"),
    ...screen.getAllByRole("textbox"),
  ]) {
    expect(control).not.toHaveAttribute("aria-invalid");
    expect(control).not.toHaveAttribute("aria-describedby");
  }
}

async function openModerationForm(reportId: number) {
  return screen.findByRole("form", {
    name: `Record moderation decision for report ${reportId}`,
  });
}

async function fillAndReviewDecision(
  form: HTMLElement,
  reportId: number,
  decision: ModerationDecision,
  reason: string,
) {
  const select = within(form).getByLabelText("Decision") as HTMLSelectElement;
  const textarea = within(form).getByLabelText("Reason") as HTMLTextAreaElement;
  fireEvent.change(select, { target: { value: decision } });
  fireEvent.change(textarea, { target: { value: reason } });
  fireEvent.click(
    within(form).getByRole("button", { name: "Review moderation decision" }),
  );
  const confirmation = within(form).getByRole("region", {
    name: `Confirm moderation decision for report ${reportId}`,
  });
  return { select, textarea, confirmation };
}

function confirmDecision(confirmation: HTMLElement) {
  fireEvent.click(
    within(confirmation).getByRole("button", { name: "Confirm decision" }),
  );
}

async function waitForModerationSuccess(form: HTMLElement) {
  const success = await within(form).findByText(
    /Moderation decision recorded:/,
  );
  expect(success).toHaveAttribute("role", "status");
  return success;
}

interface DecisionCase {
  decision: ModerationDecision;
  label: string;
  status: ReportStatus;
  statusLabel: string;
  reason: string;
}

const DECISION_CASES: DecisionCase[] = [
  {
    decision: "warning",
    label: "Warning",
    status: "resolved",
    statusLabel: "Resolved",
    reason: "  Confirmed warning rationale.  ",
  },
  {
    decision: "suspension",
    label: "Suspension",
    status: "resolved",
    statusLabel: "Resolved",
    reason: "Confirmed suspension rationale.",
  },
  {
    decision: "ban",
    label: "Ban",
    status: "resolved",
    statusLabel: "Resolved",
    reason: "Confirmed ban rationale.",
  },
  {
    decision: "dismissal",
    label: "Dismissal",
    status: "dismissed",
    statusLabel: "Dismissed",
    reason: "Confirmed dismissal rationale.",
  },
];

interface InterceptErrorCase {
  name: string;
  status: number;
  detail: unknown;
  expectedMessage: string;
}

const INTERCEPT_ERROR_CASES: InterceptErrorCase[] = [
  {
    name: "403",
    status: 403,
    detail: RAW_ERROR_DETAIL,
    expectedMessage:
      "You are not permitted to record this moderation decision.",
  },
  {
    name: "404",
    status: 404,
    detail: RAW_ERROR_DETAIL,
    expectedMessage:
      "The report or a related record could not be found. Refresh the report and try again.",
  },
  {
    name: "422",
    status: 422,
    detail: [
      {
        loc: ["body", "reason"],
        msg: RAW_ERROR_DETAIL,
      },
    ],
    expectedMessage:
      "The submitted decision or reason could not be validated. Review your entry and try again.",
  },
  {
    name: "unexpected server error",
    status: 500,
    detail: RAW_ERROR_DETAIL,
    expectedMessage:
      "The moderation decision could not be recorded. Please try again.",
  },
];

describe("Moderation decision workflow integration", () => {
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

  it.each(DECISION_CASES)(
    "records a $decision decision through the transactional workflow and refreshes report details",
    async ({ decision, label, status, statusLabel, reason }) => {
      const api = createSyntheticApi();
      renderApp("/reports/101");
      const form = await openModerationForm(101);
      await waitFor(() => {
        expect(api.countCalls("GET", "/api/v1/users/22")).toBe(1);
        expect(api.countCalls("GET", "/api/v1/users/11")).toBe(1);
      });
      expect(api.countCalls("GET", "/api/v1/reports/101")).toBe(1);
      expect(getSummaryValue("Status")).toBe("Pending");
      expect(getSummaryValue("Assigned moderator ID")).toBe("Unassigned");

      const { select, textarea, confirmation } = await fillAndReviewDecision(
        form,
        101,
        decision,
        reason,
      );
      expect(confirmation).toHaveTextContent(
        `You are about to record a ${label} moderation action for report 101. The report will be marked ${statusLabel} and the action will be added to the reported user's moderation history. This operation does not directly change the user's account status.`,
      );
      expect(api.countCalls("POST", MODERATION_PATH_101)).toBe(0);
      expect(select).toBeDisabled();
      expect(textarea).toBeDisabled();

      confirmDecision(confirmation);

      await waitFor(() => {
        expect(api.countCalls("POST", MODERATION_PATH_101)).toBe(1);
      });
      const postCall = findCall(api.calls, "POST", MODERATION_PATH_101);
      expect(postCall).toBeDefined();
      expect(postCall?.headers.get("Authorization")).toBe(
        `Bearer ${TEST_SESSION_TOKEN}`,
      );
      expect(postCall?.headers.get("Content-Type")).toBe("application/json");
      const requestBody = JSON.parse(String(postCall?.body)) as Record<
        string,
        unknown
      >;
      expect(requestBody).toEqual({ decision, reason });
      expect(Object.keys(requestBody)).toEqual(["decision", "reason"]);

      const success = await waitForModerationSuccess(form);
      expect(success).toHaveTextContent(
        `Moderation decision recorded: ${label} action (ID 304) for report 101. Report status is now ${statusLabel}.`,
      );
      expect(success).toHaveTextContent(
        "This decision was added to moderation history and does not directly change the user's account status.",
      );
      expect(select).toBeEnabled();
      expect(textarea).toBeEnabled();

      await waitFor(() => {
        expect(api.countCalls("GET", "/api/v1/reports/101")).toBe(2);
        expect(getSummaryValue("Status")).toBe(statusLabel);
        expect(getSummaryValue("Assigned moderator ID")).toBe("2001");
      });
      expect(
        queryClient.getQueryData(queryKeys.reports.detail(101)),
      ).toMatchObject({
        id: 101,
        status,
        assigned_moderator_id: 2001,
      });
      expect(
        queryClient.getQueryData(queryKeys.reports.list("pending")),
      ).toBeUndefined();

      expect(api.data.reports.find((report) => report.id === 101)).toMatchObject(
        {
          id: 101,
          status,
          assigned_moderator_id: 2001,
        },
      );
      expect(api.data.moderationActions[22]).toHaveLength(1);
      expect(api.data.moderationActions[22]?.[0]).toMatchObject({
        id: 304,
        user_id: 22,
        moderator_id: 2001,
        report_id: 101,
        action: decision,
        reason,
        created_at: "2026-08-18T12:00:00Z",
      });
      expect(api.data.moderationActions[22]?.[0]?.reason).toBe(reason);

      expect(api.countCalls("GET", "/api/v1/users/22")).toBe(1);
      expect(api.countCalls("GET", "/api/v1/users/11")).toBe(1);
      expect(
        queryClient.getQueryState(queryKeys.users.detail(22))?.isInvalidated,
      ).toBe(false);
      expect(
        queryClient.getQueryState(queryKeys.users.detail(11))?.isInvalidated,
      ).toBe(false);
      expect(
        queryClient.getQueryData(queryKeys.moderationHistory.user(22)),
      ).toBeUndefined();
      expectAllCallsAuthenticated(api);
      expect(api.unexpectedRequests).toEqual([]);
    },
  );

  it("shows the new moderation action in server-backed history after invalidation and navigation", async () => {
    const api = createSyntheticApi();
    const { router } = renderApp("/moderation?user_id=22");

    const initialRegion = await screen.findByRole("region", {
      name: "Moderation history for user 22",
    });
    expect(
      await within(initialRegion).findByText(
        "No moderation actions have been recorded for user 22.",
      ),
    ).toBeInTheDocument();
    expect(
      api.countCalls("GET", "/api/v1/users/22/moderation-actions"),
    ).toBe(1);

    await act(async () => {
      await router.navigate("/reports/101");
    });
    const form = await openModerationForm(101);
    const reason = "History workflow rationale.";
    const { confirmation } = await fillAndReviewDecision(
      form,
      101,
      "warning",
      reason,
    );
    confirmDecision(confirmation);
    const success = await waitForModerationSuccess(form);
    expect(success).toHaveTextContent(
      "Moderation decision recorded: Warning action (ID 304) for report 101.",
    );
    expect(
      queryClient.getQueryState(queryKeys.moderationHistory.user(22))
        ?.isInvalidated,
    ).toBe(true);

    await act(async () => {
      await router.navigate("/moderation?user_id=22");
    });
    const historyRegion = await screen.findByRole("region", {
      name: "Moderation history for user 22",
    });
    await waitFor(() => {
      expect(
        api.countCalls("GET", "/api/v1/users/22/moderation-actions"),
      ).toBe(2);
    });
    expect(await within(historyRegion).findByText("304")).toBeInTheDocument();
    expect(within(historyRegion).getByText("Warning")).toBeInTheDocument();
    expect(within(historyRegion).getByText(reason)).toBeInTheDocument();
    expect(
      within(historyRegion).getByRole("link", { name: "View report 101" }),
    ).toBeInTheDocument();
    expect(
      queryClient.getQueryData(queryKeys.moderationHistory.user(22)),
    ).toEqual(api.data.moderationActions[22]);
    expect(api.data.moderationActions[22]).toHaveLength(1);
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it.each([
    {
      decision: "warning" as const,
      status: "resolved" as const,
      statusLabel: "Resolved",
    },
    {
      decision: "dismissal" as const,
      status: "dismissed" as const,
      statusLabel: "Dismissed",
    },
  ])(
    "updates the pending and $status report queue filters after invalidation",
    async ({ decision, status, statusLabel }) => {
      const api = createSyntheticApi();
      const { router } = renderApp("/reports?status=pending");

      expect(
        await screen.findByRole("link", { name: "View report 101" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "View report 102" }),
      ).toBeInTheDocument();
      expect(
        api.countCalls("GET", "/api/v1/reports", "?status=pending"),
      ).toBe(1);

      fireEvent.click(screen.getByRole("link", { name: "View report 101" }));
      await waitFor(() => {
        expect(router.state.location.pathname).toBe("/reports/101");
      });
      const form = await openModerationForm(101);
      const { confirmation } = await fillAndReviewDecision(
        form,
        101,
        decision,
        `Queue rationale for ${decision}.`,
      );
      confirmDecision(confirmation);
      await waitForModerationSuccess(form);
      await waitFor(() => {
        expect(getSummaryValue("Status")).toBe(statusLabel);
      });

      await act(async () => {
        await router.navigate("/reports?status=pending");
      });
      await waitFor(() => {
        expect(
          api.countCalls("GET", "/api/v1/reports", "?status=pending"),
        ).toBe(2);
      });
      await waitFor(() => {
        expect(
          screen.queryByRole("link", { name: "View report 101" }),
        ).toBeNull();
      });
      expect(
        screen.getByRole("link", { name: "View report 102" }),
      ).toBeInTheDocument();

      await act(async () => {
        await router.navigate(`/reports?status=${status}`);
      });
      expect(
        await screen.findByRole("link", { name: "View report 101" }),
      ).toBeInTheDocument();
      expect(
        api.countCalls("GET", "/api/v1/reports", `?status=${status}`),
      ).toBe(1);
      expectAllCallsAuthenticated(api);
      expect(api.unexpectedRequests).toEqual([]);
    },
  );

  it("cancels confirmation without an API request or any state change", async () => {
    const api = createSyntheticApi();
    renderApp("/reports/101");
    const form = await openModerationForm(101);
    const reason = "Canceled rationale that should remain.";
    const { select, textarea, confirmation } = await fillAndReviewDecision(
      form,
      101,
      "warning",
      reason,
    );

    fireEvent.click(
      within(confirmation).getByRole("button", { name: "Cancel" }),
    );

    expect(
      within(form).queryByRole("region", {
        name: "Confirm moderation decision for report 101",
      }),
    ).toBeNull();
    expect(select).toHaveValue("warning");
    expect(textarea).toHaveValue(reason);
    expect(select).toBeEnabled();
    expect(textarea).toBeEnabled();
    expect(api.countCalls("POST", MODERATION_PATH_101)).toBe(0);
    expect(api.countCalls("GET", "/api/v1/reports/101")).toBe(1);
    expect(
      queryClient.getQueryState(queryKeys.reports.detail(101))?.isInvalidated,
    ).toBe(false);
    expect(api.data.reports.find((report) => report.id === 101)).toMatchObject({
      status: "pending",
      assigned_moderator_id: null,
    });
    expect(api.data.moderationActions[22]).toBeUndefined();
    expect(
      within(form).queryByText(/Moderation decision recorded:/),
    ).toBeNull();
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("preserves report and history state when an ineligible report is rejected with 409", async () => {
    const api = createSyntheticApi();
    const originalReports = structuredClone(api.data.reports);
    const originalActions = structuredClone(api.data.moderationActions);
    renderApp("/reports/102");
    const form = await openModerationForm(102);
    const originalDetail = queryClient.getQueryData(
      queryKeys.reports.detail(102),
    );
    expect(getSummaryValue("Status")).toBe("Pending");
    expect(getSummaryValue("Assigned moderator ID")).toBe("2001");

    const reason = "Conflict rationale.";
    const { select, textarea, confirmation } = await fillAndReviewDecision(
      form,
      102,
      "warning",
      reason,
    );
    confirmDecision(confirmation);

    await waitFor(() => {
      expect(api.countCalls("POST", MODERATION_PATH_102)).toBe(1);
    });
    const alert = await within(form).findByRole("alert");
    expect(alert).toHaveAttribute("id", "moderation-submit-error");
    expect(alert).toHaveTextContent(
      "The report's current state conflicts with the requested decision. Refresh the report and try again.",
    );
    expect(document.body.textContent ?? "").not.toContain(
      "Synthetic moderation ineligible report detail that must stay hidden.",
    );
    expect(select).toHaveValue("warning");
    expect(textarea).toHaveValue(reason);
    expect(select).toBeEnabled();
    expect(textarea).toBeEnabled();
    expectNoAriaInvalidControls();
    expect(form).toHaveAttribute("aria-busy", "false");
    expect(
      within(form).queryByRole("region", {
        name: "Confirm moderation decision for report 102",
      }),
    ).toBeNull();
    expect(
      within(form).queryByText(/Moderation decision recorded:/),
    ).toBeNull();
    expect(api.countCalls("GET", "/api/v1/reports/102")).toBe(1);
    expect(
      queryClient.getQueryState(queryKeys.reports.detail(102))?.isInvalidated,
    ).toBe(false);
    expect(queryClient.getQueryData(queryKeys.reports.detail(102))).toEqual(
      originalDetail,
    );
    expect(getSummaryValue("Status")).toBe("Pending");
    expect(getSummaryValue("Assigned moderator ID")).toBe("2001");
    expect(api.data.reports).toEqual(originalReports);
    expect(api.data.moderationActions).toEqual(originalActions);
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it.each(INTERCEPT_ERROR_CASES)(
    "handles a $name moderation response safely without mutation or invalidation",
    async ({ status, detail, expectedMessage }) => {
      const api = createSyntheticApi({
        intercept: (request) => {
          if (
            request.method === "POST" &&
            request.path === MODERATION_PATH_101
          ) {
            return jsonResponse({ detail }, status);
          }
          return undefined;
        },
      });
      const originalReports = structuredClone(api.data.reports);
      const originalActions = structuredClone(api.data.moderationActions);
      renderApp("/reports/101");
      const form = await openModerationForm(101);
      const originalDetail = queryClient.getQueryData(
        queryKeys.reports.detail(101),
      );
      const reason = `Failure rationale for ${status}.`;
      const { select, textarea, confirmation } = await fillAndReviewDecision(
        form,
        101,
        "warning",
        reason,
      );

      confirmDecision(confirmation);

      await waitFor(() => {
        expect(api.countCalls("POST", MODERATION_PATH_101)).toBe(1);
      });
      const alert = await within(form).findByRole("alert");
      expect(alert).toHaveAttribute("id", "moderation-submit-error");
      expect(alert).toHaveTextContent(expectedMessage);
      expect(document.body.textContent ?? "").not.toContain(RAW_ERROR_DETAIL);
      expect(select).toHaveValue("warning");
      expect(textarea).toHaveValue(reason);
      expect(select).toBeEnabled();
      expect(textarea).toBeEnabled();
      expectNoAriaInvalidControls();
      expect(form).toHaveAttribute("aria-busy", "false");
      expect(
        within(form).queryByRole("region", {
          name: "Confirm moderation decision for report 101",
        }),
      ).toBeNull();
      expect(
        within(form).queryByText(/Moderation decision recorded:/),
      ).toBeNull();
      expect(api.countCalls("GET", "/api/v1/reports/101")).toBe(1);
      expect(
        queryClient.getQueryState(queryKeys.reports.detail(101))?.isInvalidated,
      ).toBe(false);
      expect(queryClient.getQueryData(queryKeys.reports.detail(101))).toEqual(
        originalDetail,
      );
      expect(
        queryClient.getQueryState(queryKeys.moderationHistory.user(22))
          ?.isInvalidated,
      ).not.toBe(true);
      expect(api.data.reports).toEqual(originalReports);
      expect(api.data.moderationActions).toEqual(originalActions);
      expect(getSummaryValue("Status")).toBe("Pending");
      expect(getSummaryValue("Assigned moderator ID")).toBe("Unassigned");
      expectAllCallsAuthenticated(api);
      expect(api.unexpectedRequests).toEqual([]);
    },
  );

  it("follows the session-expiry lifecycle when moderation receives 401", async () => {
    const rawDetail = "Synthetic expired moderation detail.";
    const api = createSyntheticApi({
      intercept: (request) => {
        if (
          request.method === "POST" &&
          request.path === MODERATION_PATH_101
        ) {
          return jsonResponse({ detail: rawDetail }, 401);
        }
        return undefined;
      },
    });
    const originalReports = structuredClone(api.data.reports);
    const { router } = renderApp("/reports/101");
    const form = await openModerationForm(101);
    const { confirmation } = await fillAndReviewDecision(
      form,
      101,
      "warning",
      "Expired session rationale.",
    );
    expect(getToken()).toBe(TEST_SESSION_TOKEN);
    expect(queryClient.getQueryData(queryKeys.reports.detail(101))).toEqual(
      api.data.reports.find((report) => report.id === 101),
    );
    expect(api.countCalls("GET", "/api/v1/reports/101")).toBe(1);

    confirmDecision(confirmation);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/login");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Sign in" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Your session has expired. Sign in again.",
    );
    expect(router.state.location.state).toEqual({ from: "/reports/101" });
    expect(getToken()).toBeNull();
    expect(window.sessionStorage.length).toBe(0);
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(
      queryClient.getQueryData(queryKeys.reports.detail(101)),
    ).toBeUndefined();
    expect(
      screen.queryByRole("heading", { level: 1, name: "Report Details" }),
    ).toBeNull();
    expect(document.body.textContent ?? "").not.toContain(rawDetail);
    expect(api.data.reports).toEqual(originalReports);
    expect(api.data.moderationActions[22]).toBeUndefined();
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  });

  it("treats a malformed moderation workflow response as a safe failure without success UI or invalidation", async () => {
    const malformedReason = "Malformed action rationale that must stay hidden.";
    const api = createSyntheticApi({
      intercept: (request) => {
        if (
          request.method === "POST" &&
          request.path === MODERATION_PATH_101
        ) {
          return jsonResponse({
            report: makeReport({
              id: 101,
              reported_user_id: 22,
              status: "resolved",
              assigned_moderator_id: 2001,
            }),
            action: makeModerationAction({
              id: 304,
              user_id: 22,
              moderator_id: 2001,
              report_id: 999,
              action: "warning",
              reason: malformedReason,
              created_at: "2026-08-18T12:00:00Z",
            }),
          });
        }
        return undefined;
      },
    });
    const originalReports = structuredClone(api.data.reports);
    const originalActions = structuredClone(api.data.moderationActions);
    renderApp("/reports/101");
    const form = await openModerationForm(101);
    const originalDetail = queryClient.getQueryData(
      queryKeys.reports.detail(101),
    );
    const reason = "Malformed response input rationale.";
    const { select, textarea, confirmation } = await fillAndReviewDecision(
      form,
      101,
      "warning",
      reason,
    );

    confirmDecision(confirmation);

    await waitFor(() => {
      expect(api.countCalls("POST", MODERATION_PATH_101)).toBe(1);
    });
    const alert = await within(form).findByRole("alert");
    expect(alert).toHaveTextContent(
      "The server returned an unexpected moderation response. Refresh the report and try again.",
    );
    expect(document.body.textContent ?? "").not.toContain(malformedReason);
    expect(
      within(form).queryByText(/Moderation decision recorded:/),
    ).toBeNull();
    expect(select).toHaveValue("warning");
    expect(textarea).toHaveValue(reason);
    expect(select).toBeEnabled();
    expect(textarea).toBeEnabled();
    expectNoAriaInvalidControls();
    expect(form).toHaveAttribute("aria-busy", "false");
    expect(api.countCalls("GET", "/api/v1/reports/101")).toBe(1);
    expect(
      queryClient.getQueryState(queryKeys.reports.detail(101))?.isInvalidated,
    ).toBe(false);
    expect(queryClient.getQueryData(queryKeys.reports.detail(101))).toEqual(
      originalDetail,
    );
    expect(api.data.reports).toEqual(originalReports);
    expect(api.data.moderationActions).toEqual(originalActions);
    expect(getSummaryValue("Status")).toBe("Pending");
    expect(getSummaryValue("Assigned moderator ID")).toBe("Unassigned");
    expectAllCallsAuthenticated(api);
    expect(api.unexpectedRequests).toEqual([]);
  });
});
