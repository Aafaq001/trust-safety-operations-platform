import { apiClient } from "../../../lib/api/apiClient";
import { ApiContractError, ApiError } from "../../../lib/api/apiError";
import { isValidEntityId } from "../../../lib/api/identifiers";
import { isReportStatus } from "../types/report";
import type { Report, ReportStatus } from "../types/report";

const REPORTS_PATH = "/api/v1/reports";
const INVALID_REPORT_ID_MESSAGE = "Report ID must be a positive integer.";
const INVALID_REPORT_STATUS_MESSAGE = "Report status filter is invalid.";
const INVALID_REPORT_LIST_MESSAGE =
  "The server returned an invalid report list response.";
const INVALID_REPORT_MESSAGE = "The server returned an invalid report response.";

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

export const reportsApi = {
  listReports,
  getReport,
};
