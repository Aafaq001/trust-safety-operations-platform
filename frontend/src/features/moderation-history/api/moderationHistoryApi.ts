import { apiClient } from "../../../lib/api/apiClient";
import { ApiContractError, ApiError } from "../../../lib/api/apiError";
import { isValidEntityId } from "../../../lib/api/identifiers";
import {
  isNonEmptyString,
  isNullableEntityId,
  isRecord,
} from "../../../lib/api/validation";
import type { ModerationAction } from "../types/moderationAction";

const USERS_PATH = "/api/v1/users";
const INVALID_USER_ID_MESSAGE = "User ID must be a positive integer.";
const INVALID_HISTORY_MESSAGE =
  "The server returned an invalid moderation history response.";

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
    typeof value.reason === "string" &&
    isNonEmptyString(value.created_at)
  );
}

async function listUserModerationActions(
  userId: number,
): Promise<ModerationAction[]> {
  if (!isValidEntityId(userId)) {
    throw new ApiError({
      status: 0,
      message: INVALID_USER_ID_MESSAGE,
      path: USERS_PATH,
    });
  }

  const path = `${USERS_PATH}/${userId}/moderation-actions`;
  const response = await apiClient.get<unknown>(path);

  if (!Array.isArray(response) || !response.every(isModerationAction)) {
    throw new ApiContractError(INVALID_HISTORY_MESSAGE, path);
  }
  return response;
}

export const moderationHistoryApi = {
  listUserModerationActions,
};
