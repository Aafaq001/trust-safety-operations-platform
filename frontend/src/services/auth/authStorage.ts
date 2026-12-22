const TOKEN_STORAGE_KEY = "trust_safety_access_token";

export type TokenReadResult =
  | { status: "available"; token: string | null }
  | { status: "unavailable" };

function getSessionStorage(): Storage | null {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) {
      return null;
    }
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function readToken(): TokenReadResult {
  const storage = getSessionStorage();
  if (!storage) {
    return { status: "unavailable" };
  }

  try {
    const token = storage.getItem(TOKEN_STORAGE_KEY);
    if (token === null || token.trim() === "") {
      return { status: "available", token: null };
    }
    return { status: "available", token };
  } catch {
    return { status: "unavailable" };
  }
}

export function getToken(): string | null {
  const result = readToken();
  return result.status === "available" ? result.token : null;
}

export function setToken(token: string): boolean {
  if (typeof token !== "string" || token.trim() === "") {
    return false;
  }

  const storage = getSessionStorage();
  if (!storage) {
    return false;
  }

  try {
    storage.setItem(TOKEN_STORAGE_KEY, token);
    return true;
  } catch {
    return false;
  }
}

export function clearToken(): void {
  const storage = getSessionStorage();
  if (!storage) {
    return;
  }

  try {
    storage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Clearing is best-effort when browser storage is inaccessible.
  }
}

export function hasToken(): boolean {
  return getToken() !== null;
}
