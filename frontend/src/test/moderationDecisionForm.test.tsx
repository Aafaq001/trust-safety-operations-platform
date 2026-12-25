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
import { reportsApi } from "../features/reports/api/reportsApi";
import type {
  ModerationDecision,
  ModerationWorkflowResponse,
} from "../features/reports/types/moderation";
import type { Report, ReportStatus } from "../features/reports/types/report";
import { usersApi } from "../features/users/api/usersApi";
import {
  ApiContractError,
  ApiError,
  ApiNetworkError,
} from "../lib/api/apiError";
import { createQueryClient } from "../lib/query/queryClient";
import { ReportDetailsPage } from "../pages/ReportDetailsPage";
import { deferred } from "./testAuth";
import { makeModerationAction, makeReport, makeUser } from "./testFixtures";

vi.mock("../features/reports/api/reportsApi", () => ({
  reportsApi: {
    listReports: vi.fn(),
    getReport: vi.fn(),
    moderateReport: vi.fn(),
  },
}));

vi.mock("../features/users/api/usersApi", () => ({
  usersApi: {
    getUser: vi.fn(),
  },
}));

const getReportMock = vi.mocked(reportsApi.getReport);
const moderateReportMock = vi.mocked(reportsApi.moderateReport);
const getUserMock = vi.mocked(usersApi.getUser);

const RAW_ERROR_DETAIL =
  "Synthetic raw moderation detail that must stay hidden from the interface.";
const MODERATION_PATH = "/api/v1/reports/101/moderation";

function renderDetails(initialEntry = "/reports/101") {
  const router = createMemoryRouter(
    [
      { path: "/reports/:reportId", element: <ReportDetailsPage /> },
      { path: "/reports", element: <h1>Report queue destination</h1> },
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

async function openModerationForm(report: Report = makeReport()) {
  getReportMock.mockResolvedValue(report);
  getUserMock.mockImplementation(async (userId) =>
    makeUser({ id: userId, username: `user_${userId}` }),
  );
  const view = renderDetails(`/reports/${report.id}`);
  const form = await screen.findByRole("form", {
    name: `Record moderation decision for report ${report.id}`,
  });
  const select = within(form).getByLabelText("Decision") as HTMLSelectElement;
  const reason = within(form).getByLabelText("Reason") as HTMLTextAreaElement;
  return { ...view, form, select, reason };
}

function getConfirmation(container: HTMLElement, reportId = 101) {
  return within(container).getByRole("region", {
    name: `Confirm moderation decision for report ${reportId}`,
  });
}

function getConfirmationValue(
  confirmation: HTMLElement,
  label: string,
): string {
  const term = within(confirmation).getByText(label);
  return term.nextElementSibling?.textContent ?? "";
}

function makeResponse(
  decision: ModerationDecision,
  status: ReportStatus,
  actionId = 304,
): ModerationWorkflowResponse {
  const reason = `Reason for ${decision}.`;
  return {
    report: makeReport({
      id: 101,
      reported_user_id: 22,
      status,
      assigned_moderator_id: 2001,
    }),
    action: makeModerationAction({
      id: actionId,
      user_id: 22,
      moderator_id: 2001,
      report_id: 101,
      action: decision,
      reason,
    }),
  };
}

interface DecisionCase {
  decision: "warning" | "suspension" | "ban" | "dismissal";
  label: string;
  status: ReportStatus;
  statusLabel: string;
}

const DECISION_CASES: DecisionCase[] = [
  {
    decision: "warning",
    label: "Warning",
    status: "resolved",
    statusLabel: "Resolved",
  },
  {
    decision: "suspension",
    label: "Suspension",
    status: "resolved",
    statusLabel: "Resolved",
  },
  {
    decision: "ban",
    label: "Ban",
    status: "resolved",
    statusLabel: "Resolved",
  },
  {
    decision: "dismissal",
    label: "Dismissal",
    status: "dismissed",
    statusLabel: "Dismissed",
  },
];

interface ErrorScenario {
  name: string;
  createError: () => unknown;
  expectedMessage: string;
}

const ERROR_SCENARIOS: ErrorScenario[] = [
  {
    name: "session expiry",
    createError: () =>
      new ApiError({
        status: 401,
        message: RAW_ERROR_DETAIL,
        detail: RAW_ERROR_DETAIL,
        path: MODERATION_PATH,
      }),
    expectedMessage: "Your session has expired. Please sign in again.",
  },
  {
    name: "permission denial",
    createError: () =>
      new ApiError({
        status: 403,
        message: RAW_ERROR_DETAIL,
        detail: RAW_ERROR_DETAIL,
        path: MODERATION_PATH,
      }),
    expectedMessage:
      "You are not permitted to record this moderation decision.",
  },
  {
    name: "missing record",
    createError: () =>
      new ApiError({
        status: 404,
        message: RAW_ERROR_DETAIL,
        detail: RAW_ERROR_DETAIL,
        path: MODERATION_PATH,
      }),
    expectedMessage:
      "The report or a related record could not be found. Refresh the report and try again.",
  },
  {
    name: "workflow conflict",
    createError: () =>
      new ApiError({
        status: 409,
        message: RAW_ERROR_DETAIL,
        detail: RAW_ERROR_DETAIL,
        path: MODERATION_PATH,
      }),
    expectedMessage:
      "The report's current state conflicts with the requested decision. Refresh the report and try again.",
  },
  {
    name: "validation rejection",
    createError: () =>
      new ApiError({
        status: 422,
        message: RAW_ERROR_DETAIL,
        detail: RAW_ERROR_DETAIL,
        path: MODERATION_PATH,
      }),
    expectedMessage:
      "The submitted decision or reason could not be validated. Review your entry and try again.",
  },
  {
    name: "network failure",
    createError: () => new ApiNetworkError(MODERATION_PATH, RAW_ERROR_DETAIL),
    expectedMessage:
      "Unable to reach the server. Check your connection and try again.",
  },
  {
    name: "unexpected failure",
    createError: () => new Error(RAW_ERROR_DETAIL),
    expectedMessage:
      "The moderation decision could not be recorded. Please try again.",
  },
  {
    name: "malformed workflow response",
    createError: () => new ApiContractError(RAW_ERROR_DETAIL, MODERATION_PATH),
    expectedMessage:
      "The server returned an unexpected moderation response. Refresh the report and try again.",
  },
];

async function fillAndOpenConfirmation(
  form: HTMLElement,
  decision: DecisionCase["decision"],
  reason: string,
) {
  const select = within(form).getByLabelText("Decision") as HTMLSelectElement;
  const textarea = within(form).getByLabelText("Reason") as HTMLTextAreaElement;
  fireEvent.change(select, { target: { value: decision } });
  fireEvent.change(textarea, { target: { value: reason } });
  fireEvent.click(
    within(form).getByRole("button", { name: "Review moderation decision" }),
  );
  const confirmation = getConfirmation(form);
  return { select, textarea, confirmation };
}

beforeEach(() => {
  getReportMock.mockReset();
  moderateReportMock.mockReset();
  getUserMock.mockReset();
});

describe("ModerationDecisionForm", () => {
  it("offers all four decisions with no decision preselected", async () => {
    const { form, select, reason } = await openModerationForm();

    expect(select).toHaveValue("");
    const options = within(select).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "Select a decision",
      "Warning",
      "Suspension",
      "Ban",
      "Dismissal",
    ]);
    expect(
      options.map((option) => (option as HTMLOptionElement).value),
    ).toEqual(["", "warning", "suspension", "ban", "dismissal"]);
    expect(select).toBeEnabled();
    expect(reason).toHaveValue("");
    expect(reason).toBeEnabled();
    expect(
      within(form).getByRole("button", { name: "Review moderation decision" }),
    ).toBeEnabled();
  });

  it("rejects missing decisions and blank, whitespace-only, or newline-only reasons locally", async () => {
    const { form, select, reason } = await openModerationForm();
    const reviewButton = within(form).getByRole("button", {
      name: "Review moderation decision",
    });

    fireEvent.click(reviewButton);

    expect(
      within(form).getByText("Select a moderation decision."),
    ).toBeInTheDocument();
    expect(
      within(form).getByText("Enter a moderation reason."),
    ).toBeInTheDocument();
    expect(select).toHaveAttribute("aria-invalid", "true");
    expect(select).toHaveAttribute(
      "aria-describedby",
      "moderation-decision-error",
    );
    expect(reason).toHaveAttribute("aria-invalid", "true");
    expect(reason).toHaveAttribute("aria-describedby", "moderation-reason-error");
    expect(
      within(form).queryByRole("region", {
        name: "Confirm moderation decision for report 101",
      }),
    ).toBeNull();
    expect(moderateReportMock).not.toHaveBeenCalled();

    fireEvent.change(select, { target: { value: "warning" } });
    fireEvent.change(reason, { target: { value: "   \n\t  " } });
    expect(select).not.toHaveAttribute("aria-invalid");
    fireEvent.click(reviewButton);

    expect(select).not.toHaveAttribute("aria-invalid");
    expect(select).not.toHaveAttribute("aria-describedby");
    expect(reason).toHaveAttribute("aria-invalid", "true");
    expect(reason).toHaveAttribute("aria-describedby", "moderation-reason-error");
    expect(
      within(form).queryByRole("region", {
        name: "Confirm moderation decision for report 101",
      }),
    ).toBeNull();
    expect(moderateReportMock).not.toHaveBeenCalled();

    fireEvent.change(reason, { target: { value: "\n\n" } });
    fireEvent.click(reviewButton);
    expect(reason).toHaveAttribute("aria-invalid", "true");
    expect(
      within(form).queryByRole("region", {
        name: "Confirm moderation decision for report 101",
      }),
    ).toBeNull();

    fireEvent.change(select, { target: { value: "" } });
    fireEvent.change(reason, { target: { value: "Valid rationale." } });
    fireEvent.click(reviewButton);
    expect(select).toHaveAttribute("aria-invalid", "true");
    expect(reason).not.toHaveAttribute("aria-invalid");
    expect(reason).not.toHaveAttribute("aria-describedby");
    expect(moderateReportMock).not.toHaveBeenCalled();
  });

  it("preserves the exact entered reason for confirmation and the request payload", async () => {
    const enteredReason = "  Keep leading and trailing spacing.\nSecond line.  ";
    moderateReportMock.mockResolvedValueOnce(
      makeResponse("warning", "resolved"),
    );
    const { form } = await openModerationForm();
    const { confirmation } = await fillAndOpenConfirmation(
      form,
      "warning",
      enteredReason,
    );

    expect(getConfirmationValue(confirmation, "Reason")).toBe(enteredReason);
    expect(moderateReportMock).not.toHaveBeenCalled();

    fireEvent.click(
      within(confirmation).getByRole("button", { name: "Confirm decision" }),
    );

    await waitFor(() => {
      expect(moderateReportMock).toHaveBeenCalledTimes(1);
    });
    expect(moderateReportMock).toHaveBeenCalledWith(101, {
      decision: "warning",
      reason: enteredReason,
    });
    const payload = moderateReportMock.mock.calls[0]?.[1];
    expect(Object.keys(payload ?? {})).toEqual(["decision", "reason"]);
    const success = await within(form).findByText(
      /Moderation decision recorded:/,
    );
    expect(success).toHaveAttribute("role", "status");
    expect(success).toHaveTextContent(
      "Moderation decision recorded: Warning action (ID 304) for report 101.",
    );
  });

  it.each(DECISION_CASES)(
    "requires confirmation before submitting a $decision decision and shows the resulting $statusLabel status",
    async ({ decision, label, status, statusLabel }) => {
      const reason = `Reason for ${decision}.`;
      moderateReportMock.mockResolvedValueOnce(makeResponse(decision, status));
      const { form } = await openModerationForm();
      const { select, textarea, confirmation } = await fillAndOpenConfirmation(
        form,
        decision,
        reason,
      );

      expect(confirmation).toHaveTextContent(
        `You are about to record a ${label} moderation action for report 101. The report will be marked ${statusLabel} and the action will be added to the reported user's moderation history. This operation does not directly change the user's account status.`,
      );
      expect(getConfirmationValue(confirmation, "Report ID")).toBe("101");
      expect(getConfirmationValue(confirmation, "Decision")).toBe(label);
      expect(
        getConfirmationValue(confirmation, "Resulting report status"),
      ).toBe(statusLabel);
      expect(getConfirmationValue(confirmation, "Reason")).toBe(reason);
      expect(select).toBeDisabled();
      expect(textarea).toBeDisabled();
      expect(moderateReportMock).not.toHaveBeenCalled();

      fireEvent.click(
        within(confirmation).getByRole("button", { name: "Confirm decision" }),
      );

      await waitFor(() => {
        expect(moderateReportMock).toHaveBeenCalledTimes(1);
      });
      expect(moderateReportMock).toHaveBeenCalledWith(101, {
        decision,
        reason,
      });
      const success = await within(form).findByText(
        /Moderation decision recorded:/,
      );
      expect(success).toHaveAttribute("role", "status");
      expect(success).toHaveTextContent(
        `Moderation decision recorded: ${label} action (ID 304) for report 101. Report status is now ${statusLabel}.`,
      );
      expect(success).toHaveTextContent(
        "does not directly change the user's account status.",
      );
      expect(
        within(form).queryByRole("region", {
          name: "Confirm moderation decision for report 101",
        }),
      ).toBeNull();
      expect(select).toBeEnabled();
      expect(textarea).toBeEnabled();
    },
  );

  it("cancels confirmation without making a request and preserves the editable decision and reason", async () => {
    const reason = "Keep this rationale while editing.";
    const { form } = await openModerationForm();
    const { select, textarea, confirmation } = await fillAndOpenConfirmation(
      form,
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
    expect(
      within(form).getByRole("button", { name: "Review moderation decision" }),
    ).toBeEnabled();
    expect(moderateReportMock).not.toHaveBeenCalled();
    expect(within(form).queryByRole("alert")).toBeNull();
    expect(within(form).queryByRole("status")).toBeNull();

    fireEvent.click(
      within(form).getByRole("button", { name: "Review moderation decision" }),
    );
    expect(getConfirmation(form)).toHaveTextContent(
      "You are about to record a Warning moderation action for report 101.",
    );
    expect(moderateReportMock).not.toHaveBeenCalled();
  });

  it("disables controls, exposes pending feedback, and prevents duplicate submissions while pending", async () => {
    const pending = deferred<ModerationWorkflowResponse>();
    moderateReportMock.mockReturnValueOnce(pending.promise);
    const reason = "Pending ban rationale.";
    const { form } = await openModerationForm();
    const { select, textarea, confirmation } = await fillAndOpenConfirmation(
      form,
      "ban",
      reason,
    );

    fireEvent.click(
      within(confirmation).getByRole("button", { name: "Confirm decision" }),
    );

    await waitFor(() => {
      expect(moderateReportMock).toHaveBeenCalledTimes(1);
    });
    expect(form).toHaveAttribute("aria-busy", "true");
    expect(within(form).getByRole("status")).toHaveTextContent(
      "Recording moderation decision...",
    );
    expect(select).toBeDisabled();
    expect(textarea).toBeDisabled();
    const pendingConfirm = within(confirmation).getByRole("button", {
      name: "Recording decision...",
    });
    const cancel = within(confirmation).getByRole("button", { name: "Cancel" });
    expect(pendingConfirm).toBeDisabled();
    expect(cancel).toBeDisabled();

    fireEvent.click(pendingConfirm);
    fireEvent.click(cancel);
    await act(async () => {
      await Promise.resolve();
    });
    expect(moderateReportMock).toHaveBeenCalledTimes(1);
    expect(within(form).queryByText(/Moderation decision recorded:/)).toBeNull();

    await act(async () => {
      pending.resolve(makeResponse("ban", "resolved"));
    });

    const success = await within(form).findByText(
      /Moderation decision recorded:/,
    );
    expect(success).toHaveAttribute("role", "status");
    expect(success).toHaveTextContent(
      "Moderation decision recorded: Ban action (ID 304) for report 101. Report status is now Resolved.",
    );
    expect(form).toHaveAttribute("aria-busy", "false");
  });

  it("uses the returned response as authoritative for the success message", async () => {
    const requestedReason = "Selected warning rationale.";
    moderateReportMock.mockResolvedValueOnce({
      report: makeReport({
        id: 101,
        reported_user_id: 22,
        status: "dismissed",
        assigned_moderator_id: 2001,
      }),
      action: makeModerationAction({
        id: 987,
        user_id: 22,
        moderator_id: 2001,
        report_id: 101,
        action: "dismissal",
        reason: "Server-returned rationale.",
      }),
    });
    const { form } = await openModerationForm();
    const { confirmation } = await fillAndOpenConfirmation(
      form,
      "warning",
      requestedReason,
    );

    fireEvent.click(
      within(confirmation).getByRole("button", { name: "Confirm decision" }),
    );

    const success = await within(form).findByText(
      /Moderation decision recorded:/,
    );
    expect(success).toHaveAttribute("role", "status");
    expect(success).toHaveTextContent(
      "Moderation decision recorded: Dismissal action (ID 987) for report 101. Report status is now Dismissed.",
    );
    expect(success).not.toHaveTextContent("Warning action");
    expect(success).not.toHaveTextContent("Resolved");
  });

  it("keeps the moderation form available for assigned non-pending reports", async () => {
    const report = makeReport({
      id: 104,
      reporter_id: 1001,
      reported_user_id: 1002,
      status: "under_review",
      assigned_moderator_id: 2001,
    });
    const { form, select, reason } = await openModerationForm(report);

    expect(form).toBeInTheDocument();
    expect(select).toBeEnabled();
    expect(reason).toBeEnabled();
    expect(
      within(form).getByRole("button", { name: "Review moderation decision" }),
    ).toBeEnabled();
  });

  it.each(ERROR_SCENARIOS)(
    "shows a safe message and preserves both inputs after a $name failure",
    async ({ createError, expectedMessage }) => {
      const reason = "Preserve this rationale after failure.";
      const { form } = await openModerationForm();
      moderateReportMock.mockRejectedValueOnce(createError());
      const { select, textarea, confirmation } = await fillAndOpenConfirmation(
        form,
        "warning",
        reason,
      );

      fireEvent.click(
        within(confirmation).getByRole("button", { name: "Confirm decision" }),
      );

      const alert = await within(form).findByRole("alert");
      expect(alert).toHaveAttribute("id", "moderation-submit-error");
      expect(alert).toHaveTextContent(expectedMessage);
      expect(document.body.textContent ?? "").not.toContain(RAW_ERROR_DETAIL);
      expect(within(form).queryByRole("status")).toBeNull();
      expect(
        within(form).queryByText(/Moderation decision recorded:/),
      ).toBeNull();
      expect(select).toHaveValue("warning");
      expect(textarea).toHaveValue(reason);
      expect(select).toBeEnabled();
      expect(textarea).toBeEnabled();
      expect(select).not.toHaveAttribute("aria-invalid");
      expect(select).not.toHaveAttribute("aria-describedby");
      expect(textarea).not.toHaveAttribute("aria-invalid");
      expect(textarea).not.toHaveAttribute("aria-describedby");
      expect(
        within(form).queryByRole("region", {
          name: "Confirm moderation decision for report 101",
        }),
      ).toBeNull();
      expect(
        within(form).getByRole("button", { name: "Review moderation decision" }),
      ).toBeEnabled();
      expect(form).toHaveAttribute("aria-busy", "false");
      expect(moderateReportMock).toHaveBeenCalledTimes(1);
    },
  );
});
