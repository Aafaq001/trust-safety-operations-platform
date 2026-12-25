import { ApiError, ApiNetworkError } from "../../../lib/api/apiError";

interface InvestigationWriteErrorMessages {
  forbidden: string;
  conflict: string;
  validation: string;
  fallback: string;
}

const SESSION_EXPIRED_MESSAGE =
  "Your session has expired. Please sign in again.";
const REPORT_NOT_FOUND_MESSAGE =
  "The selected report could not be found. Choose another report and try again.";
const NETWORK_ERROR_MESSAGE =
  "Unable to reach the server. Check your connection and try again.";

export function getInvestigationWriteErrorMessage(
  error: unknown,
  messages: InvestigationWriteErrorMessages,
): string {
  if (error instanceof ApiNetworkError) {
    return NETWORK_ERROR_MESSAGE;
  }
  if (error instanceof ApiError) {
    switch (error.status) {
      case 401:
        return SESSION_EXPIRED_MESSAGE;
      case 403:
        return messages.forbidden;
      case 404:
        return REPORT_NOT_FOUND_MESSAGE;
      case 409:
        return messages.conflict;
      case 422:
        return messages.validation;
    }
  }
  return messages.fallback;
}
