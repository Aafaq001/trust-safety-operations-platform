import { apiClient } from "../../../lib/api/apiClient";
import { ApiContractError, ApiError } from "../../../lib/api/apiError";
import { isValidEntityId } from "../../../lib/api/identifiers";
import { isNonEmptyString, isRecord } from "../../../lib/api/validation";
import { isEvidenceType } from "../types/investigation";
import type {
  InvestigationNote,
  InvestigationNoteCreate,
  ReportEvidence,
  ReportEvidenceCreate,
} from "../types/investigation";

const REPORTS_PATH = "/api/v1/reports";
const INVALID_REPORT_ID_MESSAGE = "Report ID must be a positive integer.";
const INVALID_NOTES_MESSAGE =
  "The server returned an invalid investigation note list response.";
const INVALID_EVIDENCE_MESSAGE =
  "The server returned an invalid evidence list response.";
const INVALID_NOTE_CONTENT_MESSAGE =
  "Investigation note content must contain non-whitespace text.";
const INVALID_EVIDENCE_TYPE_MESSAGE = "Evidence type is invalid.";
const INVALID_EVIDENCE_REFERENCE_MESSAGE =
  "Evidence reference must contain non-whitespace text.";
const INVALID_EVIDENCE_DESCRIPTION_MESSAGE =
  "Evidence description must contain non-whitespace text.";
const INVALID_NOTE_RESPONSE_MESSAGE =
  "The server returned an invalid investigation note response.";
const INVALID_EVIDENCE_RESPONSE_MESSAGE =
  "The server returned an invalid evidence response.";

function isInvestigationNote(value: unknown): value is InvestigationNote {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isValidEntityId(value.id) &&
    isValidEntityId(value.report_id) &&
    isValidEntityId(value.moderator_id) &&
    typeof value.content === "string" &&
    isNonEmptyString(value.created_at)
  );
}

function isReportEvidence(value: unknown): value is ReportEvidence {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isValidEntityId(value.id) &&
    isValidEntityId(value.report_id) &&
    isValidEntityId(value.submitted_by_moderator_id) &&
    isEvidenceType(value.evidence_type) &&
    typeof value.reference === "string" &&
    typeof value.description === "string" &&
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

function assertNoteCreateRequest(request: InvestigationNoteCreate): void {
  if (!isRecord(request) || !isNonEmptyString(request.content)) {
    throw new ApiError({
      status: 0,
      message: INVALID_NOTE_CONTENT_MESSAGE,
      path: REPORTS_PATH,
    });
  }
}

function assertEvidenceCreateRequest(request: ReportEvidenceCreate): void {
  if (!isRecord(request) || !isEvidenceType(request.evidence_type)) {
    throw new ApiError({
      status: 0,
      message: INVALID_EVIDENCE_TYPE_MESSAGE,
      path: REPORTS_PATH,
    });
  }
  if (!isNonEmptyString(request.reference)) {
    throw new ApiError({
      status: 0,
      message: INVALID_EVIDENCE_REFERENCE_MESSAGE,
      path: REPORTS_PATH,
    });
  }
  if (!isNonEmptyString(request.description)) {
    throw new ApiError({
      status: 0,
      message: INVALID_EVIDENCE_DESCRIPTION_MESSAGE,
      path: REPORTS_PATH,
    });
  }
}

async function listInvestigationNotes(
  reportId: number,
): Promise<InvestigationNote[]> {
  assertReportId(reportId);
  const path = `${REPORTS_PATH}/${reportId}/notes`;
  const response = await apiClient.get<unknown>(path);
  if (!Array.isArray(response) || !response.every(isInvestigationNote)) {
    throw new ApiContractError(INVALID_NOTES_MESSAGE, path);
  }
  return response;
}

async function listReportEvidence(reportId: number): Promise<ReportEvidence[]> {
  assertReportId(reportId);
  const path = `${REPORTS_PATH}/${reportId}/evidence`;
  const response = await apiClient.get<unknown>(path);
  if (!Array.isArray(response) || !response.every(isReportEvidence)) {
    throw new ApiContractError(INVALID_EVIDENCE_MESSAGE, path);
  }
  return response;
}

async function createInvestigationNote(
  reportId: number,
  request: InvestigationNoteCreate,
): Promise<InvestigationNote> {
  assertReportId(reportId);
  assertNoteCreateRequest(request);

  const path = `${REPORTS_PATH}/${reportId}/notes`;
  const response = await apiClient.post<unknown>(path, {
    kind: "json",
    value: { content: request.content },
  });

  if (!isInvestigationNote(response) || response.report_id !== reportId) {
    throw new ApiContractError(INVALID_NOTE_RESPONSE_MESSAGE, path);
  }
  return response;
}

async function createReportEvidence(
  reportId: number,
  request: ReportEvidenceCreate,
): Promise<ReportEvidence> {
  assertReportId(reportId);
  assertEvidenceCreateRequest(request);

  const path = `${REPORTS_PATH}/${reportId}/evidence`;
  const response = await apiClient.post<unknown>(path, {
    kind: "json",
    value: {
      evidence_type: request.evidence_type,
      reference: request.reference,
      description: request.description,
    },
  });

  if (!isReportEvidence(response) || response.report_id !== reportId) {
    throw new ApiContractError(INVALID_EVIDENCE_RESPONSE_MESSAGE, path);
  }
  return response;
}

export const investigationApi = {
  listInvestigationNotes,
  listReportEvidence,
  createInvestigationNote,
  createReportEvidence,
};
