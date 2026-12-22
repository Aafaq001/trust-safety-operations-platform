import { apiClient } from "../../../lib/api/apiClient";
import { ApiContractError, ApiError } from "../../../lib/api/apiError";
import { isValidEntityId } from "../../../lib/api/identifiers";
import type { User } from "../types/user";

const USERS_PATH = "/api/v1/users";
const INVALID_USER_ID_MESSAGE = "User ID must be a positive integer.";
const INVALID_USER_LIST_MESSAGE =
  "The server returned an invalid user list response.";
const INVALID_USER_MESSAGE = "The server returned an invalid user response.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isUser(value: unknown): value is User {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isValidEntityId(value.id) &&
    typeof value.username === "string" &&
    typeof value.country === "string" &&
    typeof value.account_status === "string" &&
    isCount(value.warnings_count) &&
    isCount(value.bans_count) &&
    typeof value.is_banned === "boolean" &&
    typeof value.created_at === "string" &&
    value.created_at.trim() !== ""
  );
}

async function listUsers(): Promise<User[]> {
  const response = await apiClient.get<unknown>(USERS_PATH);

  if (!Array.isArray(response) || !response.every(isUser)) {
    throw new ApiContractError(INVALID_USER_LIST_MESSAGE, USERS_PATH);
  }
  return response;
}

async function getUser(userId: number): Promise<User> {
  if (!isValidEntityId(userId)) {
    throw new ApiError({
      status: 0,
      message: INVALID_USER_ID_MESSAGE,
      path: USERS_PATH,
    });
  }

  const path = `${USERS_PATH}/${userId}`;
  const response = await apiClient.get<unknown>(path);

  if (!isUser(response)) {
    throw new ApiContractError(INVALID_USER_MESSAGE, path);
  }
  return response;
}

export const usersApi = {
  listUsers,
  getUser,
};
