import { readToken } from "../../services/auth/authStorage";
import { API_BASE_URL } from "../config";
import { ApiError, ApiNetworkError } from "./apiError";
import { getAuthGeneration, notifyUnauthorized } from "./authEvents";

export type HttpMethod = "GET" | "POST" | "PATCH" | "DELETE";

export type QueryValue = string | number | boolean | null | undefined;

export type ApiBody =
  | { kind: "json"; value: unknown }
  | { kind: "form"; value: Record<string, string> };

export interface ApiRequestOptions {
  method?: HttpMethod;
  auth?: boolean;
  query?: Record<string, QueryValue>;
  body?: ApiBody;
  signal?: AbortSignal;
}

const INVALID_PATH_MESSAGE =
  "API request paths must be relative paths on the configured API server.";
const INVALID_BASE_URL_MESSAGE = "The configured API base URL is invalid.";
const INVALID_RESPONSE_MESSAGE = "The server returned an invalid response.";
const SERVER_ERROR_MESSAGE =
  "The server encountered an error. Please try again later.";
const STORAGE_UNAVAILABLE_MESSAGE = "Browser session storage is unavailable.";

function safePathContext(path: unknown): string {
  if (typeof path !== "string") {
    return "/";
  }
  const trimmed = path.trim();
  if (!trimmed) {
    return "/";
  }
  const withoutQuery = trimmed.split(/[?#]/, 1)[0] ?? "/";
  return withoutQuery.slice(0, 200) || "/";
}

function validatePath(path: string): string {
  if (
    typeof path !== "string" ||
    !path.startsWith("/") ||
    path.startsWith("//") ||
    path.includes("\\") ||
    path.includes("?") ||
    path.includes("#")
  ) {
    throw new ApiError({
      status: 0,
      message: INVALID_PATH_MESSAGE,
      path: safePathContext(path),
    });
  }
  return path;
}

function buildUrl(path: string, query?: Record<string, QueryValue>): URL {
  let baseUrl: URL;
  try {
    const configuredBaseUrl = API_BASE_URL
      ? API_BASE_URL.replace(/\/+$/, "")
      : window.location.origin;
    baseUrl = new URL(`${configuredBaseUrl}/`);
  } catch {
    throw new ApiError({
      status: 0,
      message: INVALID_BASE_URL_MESSAGE,
      path,
    });
  }

  const url = new URL(path.replace(/^\/+/, ""), baseUrl);
  if (url.origin !== baseUrl.origin) {
    throw new ApiError({
      status: 0,
      message: INVALID_PATH_MESSAGE,
      path,
    });
  }

  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null) {
        continue;
      }
      url.searchParams.append(key, String(value));
    }
  }

  return url;
}

function serializeBody(body: ApiBody | undefined, headers: Headers): BodyInit | undefined {
  if (!body) {
    return undefined;
  }

  if (body.kind === "json") {
    headers.set("Content-Type", "application/json");
    return JSON.stringify(body.value);
  }

  const form = new URLSearchParams();
  for (const [key, value] of Object.entries(body.value)) {
    form.append(key, value);
  }
  headers.set("Content-Type", "application/x-www-form-urlencoded");
  return form.toString();
}

function extractDetail(payload: unknown): string | undefined {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "detail" in payload &&
    typeof payload.detail === "string" &&
    payload.detail.trim() !== ""
  ) {
    return payload.detail;
  }
  return undefined;
}

function errorMessageForStatus(status: number, detail?: string): string {
  if (status >= 500) {
    return SERVER_ERROR_MESSAGE;
  }
  if (detail) {
    return detail;
  }
  switch (status) {
    case 401:
      return "Authentication is required.";
    case 403:
      return "You do not have permission to perform this action.";
    case 404:
      return "The requested resource was not found.";
    case 409:
      return "The request conflicts with the current state.";
    case 422:
      return "The request could not be processed.";
    default:
      return "The request could not be completed.";
  }
}

async function parseErrorResponse(response: Response): Promise<unknown> {
  try {
    const text = await response.text();
    if (!text.trim()) {
      return null;
    }
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export async function request<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const auth = options.auth ?? true;
  const validatedPath = validatePath(path);
  const url = buildUrl(validatedPath, options.query);
  const headers = new Headers();

  const requestGeneration = auth ? getAuthGeneration() : null;
  if (auth) {
    const tokenResult = readToken();
    if (tokenResult.status === "unavailable") {
      throw new ApiError({
        status: 0,
        message: STORAGE_UNAVAILABLE_MESSAGE,
        path: validatedPath,
      });
    }
    if (tokenResult.token) {
      headers.set("Authorization", `Bearer ${tokenResult.token}`);
    }
  }

  const body = serializeBody(options.body, headers);
  const init: RequestInit = {
    method,
    headers,
    body,
  };
  if (options.signal) {
    init.signal = options.signal;
  }

  let response: Response;
  try {
    response = await fetch(url.toString(), init);
  } catch {
    throw new ApiNetworkError(validatedPath);
  }

  if (!response.ok) {
    if (response.status === 401 && auth && requestGeneration !== null) {
      notifyUnauthorized(requestGeneration);
    }

    const errorPayload = await parseErrorResponse(response);
    const detail =
      response.status < 500 ? extractDetail(errorPayload) : undefined;
    throw new ApiError({
      status: response.status,
      message: errorMessageForStatus(response.status, detail),
      detail,
      path: validatedPath,
    });
  }

  if (response.status === 204 || response.status === 205) {
    return undefined as T;
  }

  let text: string;
  try {
    text = await response.text();
  } catch {
    throw new ApiError({
      status: response.status,
      message: INVALID_RESPONSE_MESSAGE,
      path: validatedPath,
    });
  }

  if (!text.trim()) {
    return undefined as T;
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError({
      status: response.status,
      message: INVALID_RESPONSE_MESSAGE,
      path: validatedPath,
    });
  }
}

export function get<T>(
  path: string,
  options: Omit<ApiRequestOptions, "method" | "body"> = {},
): Promise<T> {
  return request<T>(path, { ...options, method: "GET" });
}

export function post<T>(
  path: string,
  body: ApiBody,
  options: Omit<ApiRequestOptions, "method" | "body"> = {},
): Promise<T> {
  return request<T>(path, { ...options, method: "POST", body });
}

export function patch<T>(
  path: string,
  body: ApiBody,
  options: Omit<ApiRequestOptions, "method" | "body"> = {},
): Promise<T> {
  return request<T>(path, { ...options, method: "PATCH", body });
}

export function del<T>(
  path: string,
  options: Omit<ApiRequestOptions, "method" | "body"> = {},
): Promise<T> {
  return request<T>(path, { ...options, method: "DELETE" });
}

export const apiClient = {
  request,
  get,
  post,
  patch,
  del,
};
