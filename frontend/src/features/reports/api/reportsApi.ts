import { apiClient } from "../../../lib/api/apiClient";
import { ApiContractError, ApiError } from "../../../lib/api/apiError";
import { isValidEntityId } from "../../../lib/api/identifiers";
import { isNullableEntityId } from "../../../lib/api/validation";
import type { ModerationAction } from "../../moderation-history/types/moderationAction";
import { isModerationDecision } from "../types/moderation";
import type {
  ModerationRequest,
  ModerationWorkflowResponse,
} from "../types/moderation";
import { isReportStatus } from "../types/report";
import type { Report, ReportStatus } from "../types/report";

const REPORTS_PATH = "/api/v1/reports";
const INVALID_REPORT_ID_MESSAGE = "Report ID must be a positive integer.";
const INVALID_REPORT_STATUS_MESSAGE = "Report status filter is invalid.";
const INVALID_REPORT_LIST_MESSAGE =
  "The server returned an invalid report list response.";
const INVALID_REPORT_MESSAGE = "The server returned an invalid report response.";
const INVALID_MODERATION_DECISION_MESSAGE =
  "Moderation decision is not supported.";
const INVALID_MODERATION_REASON_MESSAGE =
  "Moderation reason must contain non-whitespace text.";
const INVALID_MODERATION_RESPONSE_MESSAGE =
  "The server returned an invalid moderation workflow response.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function isReport(value: unknown): value is Report {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isValidEntityId(value.id) &&
    isValidEntityId(value.reporter_id) &&
    isValidEntityId(value.reported_user_id) &&
    typeof value.category === "string" &&
    typeof value.description === "string" &&
    typeof value.severity === "string" &&
    isReportStatus(value.status) &&
    (value.assigned_moderator_id === null ||
      isValidEntityId(value.assigned_moderator_id)) &&
    isNonEmptyString(value.created_at)
  );
}

function isNonEmptyTimestamp(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim() !== "" &&
    !Number.isNaN(Date.parse(value))
  );
}

function isModerationAction(value: unknown): value is ModerationAction {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isValidEntityId(value.id) &&
    isValidEntityId(value.user_id) &&
    isValidEntityId(value.moderator_id) &&
    isNullableEntityId(value.report_id) &&
    isNonEmptyString(value.action) &&
    isNonEmptyString(value.reason) &&
    isNonEmptyTimestamp(value.created_at)
  );
}

function isModerationWorkflowResponse(
  value: unknown,
  reportId: number,
): value is ModerationWorkflowResponse {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isReport(value.report) &&
    value.report.id === reportId &&
    isModerationAction(value.action) &&
    (value.action.report_id === null || value.action.report_id === reportId)
  );
}

function assertModerationRequest(request: ModerationRequest): void {
  if (!isRecord(request) || !isModerationDecision(request.decision)) {
    throw new ApiError({
      status: 0,
      message: INVALID_MODERATION_DECISION_MESSAGE,
      path: REPORTS_PATH,
    });
  }
  if (!isNonEmptyString(request.reason)) {
    throw new ApiError({
      status: 0,
      message: INVALID_MODERATION_REASON_MESSAGE,
      path: REPORTS_PATH,
    });
  }
}

function assertReportId(reportId: number): void {
  if (!isValidEntityId(reportId)) {
    throw new ApiError({
      status: 0,
      message: INVALID_REPORT_ID_MESSAGE,
      path: REPORTS_PATH,
    });
  }
}

async function listReports(status?: ReportStatus): Promise<Report[]> {
  if (status !== undefined && !isReportStatus(status)) {
    throw new ApiError({
      status: 0,
      message: INVALID_REPORT_STATUS_MESSAGE,
      path: REPORTS_PATH,
    });
  }

  const response = await apiClient.get<unknown>(
    REPORTS_PATH,
    status === undefined ? {} : { query: { status } },
  );

  if (!Array.isArray(response) || !response.every(isReport)) {
    throw new ApiContractError(INVALID_REPORT_LIST_MESSAGE, REPORTS_PATH);
  }
  return response;
}

async function getReport(reportId: number): Promise<Report> {
  assertReportId(reportId);
  const path = `${REPORTS_PATH}/${reportId}`;
  const response = await apiClient.get<unknown>(path);

  if (!isReport(response)) {
    throw new ApiContractError(INVALID_REPORT_MESSAGE, path);
  }
  return response;
}

async function moderateReport(
  reportId: number,
  request: ModerationRequest,
): Promise<ModerationWorkflowResponse> {
  assertReportId(reportId);
  assertModerationRequest(request);

  const path = `${REPORTS_PATH}/${reportId}/moderation`;
  const response = await apiClient.post<unknown>(path, {
    kind: "json",
    value: {
      decision: request.decision,
      reason: request.reason,
    },
  });

  if (!isModerationWorkflowResponse(response, reportId)) {
    throw new ApiContractError(INVALID_MODERATION_RESPONSE_MESSAGE, path);
  }
  return response;
}

export const reportsApi = {
  listReports,
  getReport,
  moderateReport,
};
