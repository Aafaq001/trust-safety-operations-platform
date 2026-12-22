import { apiClient } from "../../../lib/api/apiClient";
import { ApiContractError, ApiError } from "../../../lib/api/apiError";
import { isValidEntityId } from "../../../lib/api/identifiers";
import {
  isNonEmptyString,
  isNullableEntityId,
  isRecord,
} from "../../../lib/api/validation";
import { isCasePriority, isCaseStatus } from "../types/case";
import type { CaseEvent, InvestigationCase } from "../types/case";

const CASES_PATH = "/api/v1/cases";
const INVALID_CASE_ID_MESSAGE = "Case ID must be a positive integer.";
const INVALID_CASE_LIST_MESSAGE =
  "The server returned an invalid case list response.";
const INVALID_CASE_MESSAGE = "The server returned an invalid case response.";
const INVALID_CASE_EVENTS_MESSAGE =
  "The server returned an invalid case event list response.";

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

function assertCaseId(caseId: number): void {
  if (!isValidEntityId(caseId)) {
    throw new ApiError({
      status: 0,
      message: INVALID_CASE_ID_MESSAGE,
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

export const casesApi = {
  listCases,
  getCase,
  getCaseEvents,
};
