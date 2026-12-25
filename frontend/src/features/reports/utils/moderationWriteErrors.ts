import {
  ApiContractError,
  ApiError,
  ApiNetworkError,
} from "../../../lib/api/apiError";

const SESSION_EXPIRED_MESSAGE =
  "Your session has expired. Please sign in again.";
const FORBIDDEN_MESSAGE =
  "You are not permitted to record this moderation decision.";
const NOT_FOUND_MESSAGE =
  "The report or a related record could not be found. Refresh the report and try again.";
const CONFLICT_MESSAGE =
  "The report's current state conflicts with the requested decision. Refresh the report and try again.";
const VALIDATION_MESSAGE =
  "The submitted decision or reason could not be validated. Review your entry and try again.";
const NETWORK_ERROR_MESSAGE =
  "Unable to reach the server. Check your connection and try again.";
const MALFORMED_RESPONSE_MESSAGE =
  "The server returned an unexpected moderation response. Refresh the report and try again.";
const FALLBACK_MESSAGE =
  "The moderation decision could not be recorded. Please try again.";

export function getModerationWriteErrorMessage(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return NETWORK_ERROR_MESSAGE;
  }

  if (error instanceof ApiError) {
    switch (error.status) {
      case 401:
        return SESSION_EXPIRED_MESSAGE;
      case 403:
        return FORBIDDEN_MESSAGE;
      case 404:
        return NOT_FOUND_MESSAGE;
      case 409:
        return CONFLICT_MESSAGE;
      case 422:
        return VALIDATION_MESSAGE;
      default:
        return FALLBACK_MESSAGE;
    }
  }

  if (error instanceof ApiContractError) {
    return MALFORMED_RESPONSE_MESSAGE;
  }

  return FALLBACK_MESSAGE;
}
