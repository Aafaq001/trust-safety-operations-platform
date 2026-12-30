const DEFAULT_API_BASE_URL = "http://127.0.0.1:8000";
const SAME_ORIGIN_API_BASE_URL = "";

function normalizeApiBaseUrl(rawValue: string | undefined): string {
  const trimmedValue = rawValue?.trim() ?? "";
  if (!trimmedValue) {
    return DEFAULT_API_BASE_URL;
  }
  if (trimmedValue === "/") {
    return SAME_ORIGIN_API_BASE_URL;
  }
  const normalizedValue = trimmedValue.replace(/\/+$/, "");
  return normalizedValue || DEFAULT_API_BASE_URL;
}

/**
 * Central FastAPI base URL for browser requests.
 * Defaults to the local development backend when VITE_API_BASE_URL is unset.
 * A value of "/" selects same-origin mode, represented by an empty base URL.
 * VITE_ variables are build-time browser-visible configuration, so never place
 * secrets, JWT signing keys, passwords or private credentials here.
 */
export const API_BASE_URL = normalizeApiBaseUrl(
  import.meta.env.VITE_API_BASE_URL,
);
