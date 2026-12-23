import { apiClient } from "../../../lib/api/apiClient";
import { ApiContractError, ApiError } from "../../../lib/api/apiError";
import { isValidEntityId } from "../../../lib/api/identifiers";
import {
  isNonEmptyString,
  isNullableEntityId,
  isRecord,
} from "../../../lib/api/validation";
import { isCasePriority, isCaseStatus } from "../types/case";
import type {
  CaseAssignmentUpdate,
  CaseEvent,
  CasePriority,
  CasePriorityUpdate,
  CaseReport,
  CaseReportCreate,
  CaseStatusUpdate,
  InvestigationCase,
  InvestigationCaseCreate,
} from "../types/case";

const CASES_PATH = "/api/v1/cases";
const INVALID_CASE_ID_MESSAGE = "Case ID must be a positive integer.";
const INVALID_REPORT_ID_MESSAGE = "Report ID must be a positive integer.";
const INVALID_MODERATOR_ID_MESSAGE = "Moderator ID must be a positive integer.";
const INVALID_CASE_TITLE_MESSAGE =
  "Case title must contain non-whitespace text.";
const INVALID_CASE_DESCRIPTION_MESSAGE =
  "Case description must be null or text.";
const INVALID_CASE_PRIORITY_MESSAGE = "Case priority is invalid.";
const INVALID_CASE_STATUS_MESSAGE = "Case status is invalid.";
const INVALID_CASE_LIST_MESSAGE =
  "The server returned an invalid case list response.";
const INVALID_CASE_MESSAGE = "The server returned an invalid case response.";
const INVALID_CASE_EVENTS_MESSAGE =
  "The server returned an invalid case event list response.";
const INVALID_CASE_REPORT_MESSAGE =
  "The server returned an invalid case report response.";

function isInvestigationCase(value: unknown): value is InvestigationCase {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isValidEntityId(value.id) &&
    typeof value.title === "string" &&
    (value.description === null || typeof value.description === "string") &&
    isCaseStatus(value.status) &&
    isCasePriority(value.priority) &&
    isNullableEntityId(value.assigned_moderator_id) &&
    isValidEntityId(value.created_by_moderator_id) &&
    isNonEmptyString(value.created_at) &&
    isNonEmptyString(value.updated_at)
  );
}

function isCaseEvent(value: unknown): value is CaseEvent {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isValidEntityId(value.id) &&
    isValidEntityId(value.case_id) &&
    isValidEntityId(value.moderator_id) &&
    isNonEmptyString(value.event_type) &&
    isRecord(value.details) &&
    isNonEmptyString(value.created_at)
  );
}

function isCaseReport(value: unknown): value is CaseReport {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isValidEntityId(value.id) &&
    isValidEntityId(value.case_id) &&
    isValidEntityId(value.report_id) &&
    isValidEntityId(value.added_by_moderator_id) &&
    isNonEmptyString(value.added_at)
  );
}

function assertCaseId(caseId: number): void {
  if (!isValidEntityId(caseId)) {
    throw new ApiError({
      status: 0,
      message: INVALID_CASE_ID_MESSAGE,
      path: CASES_PATH,
    });
  }
}

function assertCaseCreateRequest(request: InvestigationCaseCreate): void {
  if (!isRecord(request) || !isNonEmptyString(request.title)) {
    throw new ApiError({
      status: 0,
      message: INVALID_CASE_TITLE_MESSAGE,
      path: CASES_PATH,
    });
  }
  if (
    request.description !== undefined &&
    request.description !== null &&
    typeof request.description !== "string"
  ) {
    throw new ApiError({
      status: 0,
      message: INVALID_CASE_DESCRIPTION_MESSAGE,
      path: CASES_PATH,
    });
  }
  if (request.priority !== undefined && !isCasePriority(request.priority)) {
    throw new ApiError({
      status: 0,
      message: INVALID_CASE_PRIORITY_MESSAGE,
      path: CASES_PATH,
    });
  }
}

function assertCaseReportCreateRequest(request: CaseReportCreate): void {
  if (!isRecord(request) || !isValidEntityId(request.report_id)) {
    throw new ApiError({
      status: 0,
      message: INVALID_REPORT_ID_MESSAGE,
      path: CASES_PATH,
    });
  }
}

function assertCaseAssignmentUpdate(request: CaseAssignmentUpdate): void {
  if (!isRecord(request) || !isValidEntityId(request.target_moderator_id)) {
    throw new ApiError({
      status: 0,
      message: INVALID_MODERATOR_ID_MESSAGE,
      path: CASES_PATH,
    });
  }
}

function assertCaseStatusUpdate(request: CaseStatusUpdate): void {
  if (!isRecord(request) || !isCaseStatus(request.status)) {
    throw new ApiError({
      status: 0,
      message: INVALID_CASE_STATUS_MESSAGE,
      path: CASES_PATH,
    });
  }
}

function assertCasePriorityUpdate(request: CasePriorityUpdate): void {
  if (!isRecord(request) || !isCasePriority(request.priority)) {
    throw new ApiError({
      status: 0,
      message: INVALID_CASE_PRIORITY_MESSAGE,
      path: CASES_PATH,
    });
  }
}

async function listCases(): Promise<InvestigationCase[]> {
  const response = await apiClient.get<unknown>(CASES_PATH);
  if (!Array.isArray(response) || !response.every(isInvestigationCase)) {
    throw new ApiContractError(INVALID_CASE_LIST_MESSAGE, CASES_PATH);
  }
  return response;
}

async function getCase(caseId: number): Promise<InvestigationCase> {
  assertCaseId(caseId);
  const path = `${CASES_PATH}/${caseId}`;
  const response = await apiClient.get<unknown>(path);
  if (!isInvestigationCase(response)) {
    throw new ApiContractError(INVALID_CASE_MESSAGE, path);
  }
  return response;
}

async function getCaseEvents(caseId: number): Promise<CaseEvent[]> {
  assertCaseId(caseId);
  const path = `${CASES_PATH}/${caseId}/events`;
  const response = await apiClient.get<unknown>(path);
  if (!Array.isArray(response) || !response.every(isCaseEvent)) {
    throw new ApiContractError(INVALID_CASE_EVENTS_MESSAGE, path);
  }
  return response;
}

async function createCase(
  request: InvestigationCaseCreate,
): Promise<InvestigationCase> {
  assertCaseCreateRequest(request);

  const payload: {
    title: string;
    description?: string | null;
    priority?: CasePriority;
  } = { title: request.title };
  if (
    request.description === null ||
    (typeof request.description === "string" &&
      request.description.trim() !== "")
  ) {
    payload.description = request.description;
  }
  if (request.priority !== undefined) {
    payload.priority = request.priority;
  }

  const response = await apiClient.post<unknown>(CASES_PATH, {
    kind: "json",
    value: payload,
  });

  if (!isInvestigationCase(response)) {
    throw new ApiContractError(INVALID_CASE_MESSAGE, CASES_PATH);
  }
  return response;
}

async function addReportToCase(
  caseId: number,
  request: CaseReportCreate,
): Promise<CaseReport> {
  assertCaseId(caseId);
  assertCaseReportCreateRequest(request);

  const path = `${CASES_PATH}/${caseId}/reports`;
  const response = await apiClient.post<unknown>(path, {
    kind: "json",
    value: { report_id: request.report_id },
  });

  if (
    !isCaseReport(response) ||
    response.case_id !== caseId ||
    response.report_id !== request.report_id
  ) {
    throw new ApiContractError(INVALID_CASE_REPORT_MESSAGE, path);
  }
  return response;
}

async function assignCase(
  caseId: number,
  request: CaseAssignmentUpdate,
): Promise<InvestigationCase> {
  assertCaseId(caseId);
  assertCaseAssignmentUpdate(request);

  const path = `${CASES_PATH}/${caseId}/assignment`;
  const response = await apiClient.patch<unknown>(path, {
    kind: "json",
    value: { target_moderator_id: request.target_moderator_id },
  });

  if (!isInvestigationCase(response) || response.id !== caseId) {
    throw new ApiContractError(INVALID_CASE_MESSAGE, path);
  }
  return response;
}

async function unassignCase(caseId: number): Promise<InvestigationCase> {
  assertCaseId(caseId);

  const path = `${CASES_PATH}/${caseId}/assignment`;
  const response = await apiClient.del<unknown>(path);

  if (!isInvestigationCase(response) || response.id !== caseId) {
    throw new ApiContractError(INVALID_CASE_MESSAGE, path);
  }
  return response;
}

async function updateCaseStatus(
  caseId: number,
  request: CaseStatusUpdate,
): Promise<InvestigationCase> {
  assertCaseId(caseId);
  assertCaseStatusUpdate(request);

  const path = `${CASES_PATH}/${caseId}/status`;
  const response = await apiClient.patch<unknown>(path, {
    kind: "json",
    value: { status: request.status },
  });

  if (!isInvestigationCase(response) || response.id !== caseId) {
    throw new ApiContractError(INVALID_CASE_MESSAGE, path);
  }
  return response;
}

async function updateCasePriority(
  caseId: number,
  request: CasePriorityUpdate,
): Promise<InvestigationCase> {
  assertCaseId(caseId);
  assertCasePriorityUpdate(request);

  const path = `${CASES_PATH}/${caseId}/priority`;
  const response = await apiClient.patch<unknown>(path, {
    kind: "json",
    value: { priority: request.priority },
  });

  if (!isInvestigationCase(response) || response.id !== caseId) {
    throw new ApiContractError(INVALID_CASE_MESSAGE, path);
  }
  return response;
}

export const casesApi = {
  listCases,
  getCase,
  getCaseEvents,
  createCase,
  addReportToCase,
  assignCase,
  unassignCase,
  updateCaseStatus,
  updateCasePriority,
};
