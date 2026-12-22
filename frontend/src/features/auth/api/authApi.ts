import { apiClient } from "../../../lib/api/apiClient";
import { ApiContractError } from "../../../lib/api/apiError";
import type {
  LoginCredentials,
  Moderator,
  TokenResponse,
} from "../types/auth";

const LOGIN_PATH = "/api/v1/auth/token";
const MODERATORS_PATH = "/api/v1/moderators";

function isTokenResponse(value: unknown): value is TokenResponse {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.access_token === "string" &&
    candidate.access_token.trim() !== "" &&
    candidate.token_type === "bearer"
  );
}

async function login(credentials: LoginCredentials): Promise<TokenResponse> {
  const response = await apiClient.post<unknown>(
    LOGIN_PATH,
    { kind: "json", value: credentials },
    { auth: false },
  );

  if (!isTokenResponse(response)) {
    throw new ApiContractError(
      "The server returned an invalid login response.",
      LOGIN_PATH,
    );
  }
  return response;
}

async function verifySession(): Promise<Moderator[]> {
  const response = await apiClient.get<unknown>(MODERATORS_PATH, {
    auth: true,
  });

  if (!Array.isArray(response)) {
    throw new ApiContractError(
      "The server returned an invalid session verification response.",
      MODERATORS_PATH,
    );
  }
  return response as Moderator[];
}

export const authApi = {
  login,
  verifySession,
};
