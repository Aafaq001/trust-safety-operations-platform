import { apiClient } from "../../../lib/api/apiClient";
import { ApiContractError } from "../../../lib/api/apiError";
import { isValidEntityId } from "../../../lib/api/identifiers";
import { isNonEmptyString, isRecord } from "../../../lib/api/validation";
import type { Moderator } from "../../auth/types/auth";

const MODERATORS_PATH = "/api/v1/moderators";
const INVALID_MODERATOR_LIST_MESSAGE =
  "The server returned an invalid moderator list response.";

function isModerator(value: unknown): value is Moderator {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isValidEntityId(value.id) &&
    typeof value.username === "string" &&
    typeof value.display_name === "string" &&
    typeof value.email === "string" &&
    typeof value.role === "string" &&
    typeof value.is_active === "boolean" &&
    isNonEmptyString(value.created_at)
  );
}

async function listModerators(): Promise<Moderator[]> {
  const response = await apiClient.get<unknown>(MODERATORS_PATH);

  if (!Array.isArray(response) || !response.every(isModerator)) {
    throw new ApiContractError(INVALID_MODERATOR_LIST_MESSAGE, MODERATORS_PATH);
  }
  return response;
}

export const moderatorsApi = {
  listModerators,
};
