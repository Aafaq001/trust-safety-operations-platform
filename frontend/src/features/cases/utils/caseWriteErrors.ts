import { ApiError, ApiNetworkError } from "../../../lib/api/apiError";

interface CaseWriteErrorMessages {
  forbidden: string;
  conflict: string;
  validation: string;
  fallback: string;
  notFound?: string;
}

const SESSION_EXPIRED_MESSAGE =
  "Your session has expired. Please sign in again.";
const NOT_FOUND_MESSAGE =
  "The case or report could not be found. Refresh and try again.";
const NETWORK_ERROR_MESSAGE =
  "Unable to reach the server. Check your connection and try again.";

export function getCaseWriteErrorMessage(
  error: unknown,
  messages: CaseWriteErrorMessages,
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
        return messages.notFound ?? NOT_FOUND_MESSAGE;
      case 409:
        return messages.conflict;
      case 422:
        return messages.validation;
    }
  }
  return messages.fallback;
}
