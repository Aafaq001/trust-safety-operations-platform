const DEFAULT_API_BASE_URL = "http://127.0.0.1:8000";

function normalizeApiBaseUrl(rawValue: string | undefined): string {
  const trimmedValue = rawValue?.trim() ?? "";
  if (!trimmedValue) {
    return DEFAULT_API_BASE_URL;
  }
  const normalizedValue = trimmedValue.replace(/\/+$/, "");
  return normalizedValue || DEFAULT_API_BASE_URL;
}

/**
 * Central FastAPI base URL for browser requests.
 * Defaults to the local development backend when VITE_API_BASE_URL is unset.
 * VITE_ variables are exposed to browser code, so never place secrets here.
 */
export const API_BASE_URL = normalizeApiBaseUrl(
  import.meta.env.VITE_API_BASE_URL,
);
