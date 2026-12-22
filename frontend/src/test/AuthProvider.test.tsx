import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { useAuth } from "../features/auth/hooks/useAuth";
import type { AuthStatus } from "../features/auth/types/auth";
import {
  ApiContractError,
  ApiError,
  ApiNetworkError,
} from "../lib/api/apiError";
import {
  getAuthGeneration,
  notifyUnauthorized,
} from "../lib/api/authEvents";
import { createQueryClient } from "../lib/query/queryClient";
import { AuthProvider } from "../services/auth/AuthProvider";
import { getToken, setToken } from "../services/auth/authStorage";
import { TEST_MODERATOR, deferred, jsonResponse } from "./testAuth";

function renderAuth() {
  const queryClient = createQueryClient();
  function AuthWrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <AuthProvider>{children}</AuthProvider>
      </QueryClientProvider>
    );
  }
  const rendered = renderHook(() => useAuth(), { wrapper: AuthWrapper });
  return { ...rendered, queryClient };
}

function installFetchMock() {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function authorizationHeader(init?: RequestInit): string | null {
  return new Headers(init?.headers).get("Authorization");
}

async function waitForStatus(
  result: { current: ReturnType<typeof useAuth> },
  status: AuthStatus,
) {
  await waitFor(() => {
    expect(result.current.status).toBe(status);
  });
}

async function captureError(action: () => Promise<void>): Promise<unknown> {
  let error: unknown;
  await act(async () => {
    try {
      await action();
    } catch (caught) {
      error = caught;
    }
  });
  return error;
}

describe("AuthProvider session restoration", () => {
  it("starts initializing and becomes unauthenticated without a token", async () => {
    const fetchMock = installFetchMock();
    const { result } = renderAuth();

    expect(result.current.isInitializing).toBe(true);
    expect(result.current.isAuthenticated).toBe(false);

    await waitForStatus(result, "unauthenticated");

    expect(result.current.isInitializing).toBe(false);
    expect(result.current.isAuthenticated).toBe(false);
    expect(result.current.notice).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("restores a valid stored token after backend verification", async () => {
    setToken("stored-session-token");
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse([TEST_MODERATOR]));
    const { result } = renderAuth();

    await waitForStatus(result, "authenticated");

    expect(result.current.isAuthenticated).toBe(true);
    expect(result.current.isInitializing).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [input, init] = fetchMock.mock.calls[0];
    expect(String(input)).toBe("http://127.0.0.1:8000/api/v1/moderators");
    expect(init?.method).toBe("GET");
    expect(authorizationHeader(init)).toBe("Bearer stored-session-token");

    const contextKeys = Object.keys(result.current);
    expect(contextKeys).not.toContain("token");
    expect(contextKeys).not.toContain("accessToken");
    expect(JSON.stringify(result.current)).not.toContain(
      "stored-session-token",
    );
  });

  it("clears an invalid stored token after a 401 response", async () => {
    setToken("expired-session-token");
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Invalid or expired access token." }, 401),
    );
    const { result } = renderAuth();

    await waitForStatus(result, "unauthenticated");

    expect(result.current.notice).toBe("session_expired");
    expect(result.current.isAuthenticated).toBe(false);
    expect(getToken()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("handles a 403 restoration response as explicit access denied", async () => {
    setToken("inactive-session-token");
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Moderator account is inactive." }, 403),
    );
    const { result } = renderAuth();

    await waitForStatus(result, "access_denied");

    expect(result.current.isAuthenticated).toBe(false);
    expect(result.current.notice).toBeNull();
    expect(getToken()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps a stored token when restoration receives a 500", async () => {
    setToken("stored-session-token");
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Internal failure" }, 500),
    );
    fetchMock.mockResolvedValueOnce(jsonResponse([TEST_MODERATOR]));
    const { result } = renderAuth();

    await waitForStatus(result, "verification_unavailable");

    expect(result.current.isAuthenticated).toBe(false);
    expect(getToken()).toBe("stored-session-token");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.retrySessionVerification();
    });

    await waitForStatus(result, "authenticated");
    expect(getToken()).toBe("stored-session-token");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(authorizationHeader(fetchMock.mock.calls[1][1])).toBe(
      "Bearer stored-session-token",
    );
  });

  it("keeps a stored token on a network failure and retries successfully", async () => {
    setToken("stored-session-token");
    const fetchMock = installFetchMock();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    fetchMock.mockResolvedValueOnce(jsonResponse([TEST_MODERATOR]));
    const { result } = renderAuth();

    await waitForStatus(result, "verification_unavailable");

    expect(result.current.isAuthenticated).toBe(false);
    expect(getToken()).toBe("stored-session-token");

    await act(async () => {
      await result.current.retrySessionVerification();
    });

    await waitForStatus(result, "authenticated");
    expect(getToken()).toBe("stored-session-token");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("surfaces unavailable storage instead of treating it as logout", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    const fetchMock = installFetchMock();
    const { result } = renderAuth();

    await waitForStatus(result, "storage_unavailable");

    expect(result.current.isAuthenticated).toBe(false);
    expect(result.current.isInitializing).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("AuthProvider login and logout", () => {
  it("logs in, stores the token, and verifies the session", async () => {
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        access_token: "fresh-token-value",
        token_type: "bearer",
      }),
    );
    fetchMock.mockResolvedValueOnce(jsonResponse([TEST_MODERATOR]));
    const { result } = renderAuth();
    await waitForStatus(result, "unauthenticated");

    await act(async () => {
      await result.current.login("  mod_sarah  ", " pass word ");
    });

    expect(result.current.status).toBe("authenticated");
    expect(result.current.isAuthenticated).toBe(true);
    expect(getToken()).toBe("fresh-token-value");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const [loginInput, loginInit] = fetchMock.mock.calls[0];
    expect(String(loginInput)).toBe(
      "http://127.0.0.1:8000/api/v1/auth/token",
    );
    expect(loginInit?.method).toBe("POST");
    expect(new Headers(loginInit?.headers).get("Content-Type")).toBe(
      "application/json",
    );
    expect(JSON.parse(String(loginInit?.body))).toEqual({
      username: "mod_sarah",
      password: " pass word ",
    });
    expect(authorizationHeader(loginInit)).toBeNull();

    const [verifyInput, verifyInit] = fetchMock.mock.calls[1];
    expect(String(verifyInput)).toBe(
      "http://127.0.0.1:8000/api/v1/moderators",
    );
    expect(verifyInit?.method).toBe("GET");
    expect(authorizationHeader(verifyInit)).toBe("Bearer fresh-token-value");
    expect(JSON.stringify(result.current)).not.toContain("fresh-token-value");
  });

  it("handles invalid login credentials without storing a token", async () => {
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Invalid username or password." }, 401),
    );
    const { result } = renderAuth();
    await waitForStatus(result, "unauthenticated");

    const error = await captureError(() =>
      result.current.login("mod_sarah", "wrong password"),
    );

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(401);
    expect((error as ApiError).message).toBe("Invalid username or password.");
    expect(getToken()).toBeNull();
    expect(result.current.status).toBe("unauthenticated");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects an invalid login response structure without verifying", async () => {
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ access_token: "   ", token_type: "bearer" }),
    );
    const { result } = renderAuth();
    await waitForStatus(result, "unauthenticated");

    const error = await captureError(() =>
      result.current.login("mod_sarah", "correct password"),
    );

    expect(error).toBeInstanceOf(ApiContractError);
    expect(getToken()).toBeNull();
    expect(result.current.status).toBe("unauthenticated");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("clears the token when verification after login returns 401", async () => {
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        access_token: "unverified-token",
        token_type: "bearer",
      }),
    );
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Invalid or expired access token." }, 401),
    );
    const { result } = renderAuth();
    await waitForStatus(result, "unauthenticated");

    const error = await captureError(() =>
      result.current.login("mod_sarah", "correct password"),
    );

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(401);
    expect((error as ApiError).message).toBe(
      "Your session could not be verified. Please sign in again.",
    );
    expect(getToken()).toBeNull();
    expect(result.current.status).toBe("unauthenticated");
    expect(result.current.isAuthenticated).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("maps a 403 verification response after login to access denied", async () => {
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        access_token: "inactive-token",
        token_type: "bearer",
      }),
    );
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Moderator account is inactive." }, 403),
    );
    const { result } = renderAuth();
    await waitForStatus(result, "unauthenticated");

    const error = await captureError(() =>
      result.current.login("mod_omar", "correct password"),
    );

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(403);
    expect((error as ApiError).message).toBe(
      "Access denied. Your moderator account is inactive.",
    );
    expect(getToken()).toBeNull();
    expect(result.current.status).toBe("access_denied");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps the token and surfaces unavailable when post-login verification fails", async () => {
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        access_token: "fresh-token-value",
        token_type: "bearer",
      }),
    );
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    fetchMock.mockResolvedValueOnce(jsonResponse([TEST_MODERATOR]));
    const { result } = renderAuth();
    await waitForStatus(result, "unauthenticated");

    const error = await captureError(() =>
      result.current.login("mod_sarah", "correct password"),
    );

    expect(error).toBeInstanceOf(ApiNetworkError);
    expect(result.current.status).toBe("verification_unavailable");
    expect(result.current.isAuthenticated).toBe(false);
    expect(getToken()).toBe("fresh-token-value");

    await act(async () => {
      await result.current.retrySessionVerification();
    });

    await waitForStatus(result, "authenticated");
    expect(getToken()).toBe("fresh-token-value");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("surfaces storage failure during login instead of authenticating", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        access_token: "fresh-token-value",
        token_type: "bearer",
      }),
    );
    const { result } = renderAuth();
    await waitForStatus(result, "unauthenticated");

    const error = await captureError(() =>
      result.current.login("mod_sarah", "correct password"),
    );

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(0);
    expect((error as ApiError).message).toBe(
      "Your browser could not store the session. Check browser storage settings and try again.",
    );
    expect(result.current.status).toBe("storage_unavailable");
    expect(result.current.isAuthenticated).toBe(false);
    expect(getToken()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("clears the token and authenticated state on logout", async () => {
    setToken("stored-session-token");
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse([TEST_MODERATOR]));
    const { result } = renderAuth();
    await waitForStatus(result, "authenticated");

    act(() => {
      result.current.logout();
    });

    expect(result.current.status).toBe("unauthenticated");
    expect(result.current.isAuthenticated).toBe(false);
    expect(result.current.notice).toBeNull();
    expect(getToken()).toBeNull();
  });
});

describe("AuthProvider stale login attempts", () => {
  it("does not store a token when logout happens while login is pending", async () => {
    const fetchMock = installFetchMock();
    const loginResponse = deferred<Response>();
    fetchMock.mockReturnValueOnce(loginResponse.promise);
    const { result } = renderAuth();
    await waitForStatus(result, "unauthenticated");

    let loginPromise: Promise<void> = Promise.resolve();
    act(() => {
      loginPromise = result.current.login("mod_sarah", "correct password");
    });
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    act(() => {
      result.current.logout();
    });
    expect(result.current.status).toBe("unauthenticated");
    expect(getToken()).toBeNull();

    await act(async () => {
      loginResponse.resolve(
        jsonResponse({
          access_token: "stale-login-token",
          token_type: "bearer",
        }),
      );
      await loginPromise;
    });

    expect(getToken()).toBeNull();
    expect(result.current.status).toBe("unauthenticated");
    expect(result.current.isAuthenticated).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("prevents an older login attempt from overwriting a newer session token", async () => {
    const fetchMock = installFetchMock();
    const olderLoginResponse = deferred<Response>();
    fetchMock
      .mockReturnValueOnce(olderLoginResponse.promise)
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: "newer-session-token",
          token_type: "bearer",
        }),
      )
      .mockResolvedValueOnce(jsonResponse([TEST_MODERATOR]));
    const { result } = renderAuth();
    await waitForStatus(result, "unauthenticated");

    let olderLogin: Promise<void> = Promise.resolve();
    act(() => {
      olderLogin = result.current.login("mod_sarah", "older password");
    });
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      await result.current.login("mod_sarah", "newer password");
    });

    expect(result.current.status).toBe("authenticated");
    expect(getToken()).toBe("newer-session-token");
    expect(fetchMock).toHaveBeenCalledTimes(3);

    await act(async () => {
      olderLoginResponse.resolve(
        jsonResponse({
          access_token: "older-session-token",
          token_type: "bearer",
        }),
      );
      await olderLogin;
    });

    expect(getToken()).toBe("newer-session-token");
    expect(result.current.status).toBe("authenticated");
    expect(result.current.isAuthenticated).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("prevents a stale login verification failure from clearing a newer session", async () => {
    const fetchMock = installFetchMock();
    const olderVerificationResponse = deferred<Response>();
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: "older-verification-token",
          token_type: "bearer",
        }),
      )
      .mockReturnValueOnce(olderVerificationResponse.promise)
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: "newer-session-token",
          token_type: "bearer",
        }),
      )
      .mockResolvedValueOnce(jsonResponse([TEST_MODERATOR]));
    const { result } = renderAuth();
    await waitForStatus(result, "unauthenticated");

    let olderLogin: Promise<void> = Promise.resolve();
    act(() => {
      olderLogin = result.current.login("mod_sarah", "older password");
    });
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    expect(getToken()).toBe("older-verification-token");

    await act(async () => {
      await result.current.login("mod_sarah", "newer password");
    });
    expect(result.current.status).toBe("authenticated");
    expect(getToken()).toBe("newer-session-token");
    expect(fetchMock).toHaveBeenCalledTimes(4);

    await act(async () => {
      olderVerificationResponse.resolve(
        jsonResponse({ detail: "Invalid or expired access token." }, 401),
      );
      await olderLogin;
    });

    expect(getToken()).toBe("newer-session-token");
    expect(result.current.status).toBe("authenticated");
    expect(result.current.isAuthenticated).toBe(true);
  });
});

describe("AuthProvider 401 notifications", () => {
  it("clears the session when a current unauthorized notification arrives", async () => {
    setToken("stored-session-token");
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse([TEST_MODERATOR]));
    const { result } = renderAuth();
    await waitForStatus(result, "authenticated");

    act(() => {
      notifyUnauthorized(getAuthGeneration());
    });

    await waitForStatus(result, "unauthenticated");
    expect(result.current.notice).toBe("session_expired");
    expect(result.current.isAuthenticated).toBe(false);
    expect(getToken()).toBeNull();
  });

  it("ignores a stale unauthorized notification from an older session", async () => {
    const staleGeneration = getAuthGeneration();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        access_token: "new-session-token",
        token_type: "bearer",
      }),
    );
    fetchMock.mockResolvedValueOnce(jsonResponse([TEST_MODERATOR]));
    const { result } = renderAuth();
    await waitForStatus(result, "unauthenticated");

    await act(async () => {
      await result.current.login("mod_sarah", "correct password");
    });
    expect(result.current.status).toBe("authenticated");

    await act(async () => {
      notifyUnauthorized(staleGeneration);
      await Promise.resolve();
    });

    expect(result.current.status).toBe("authenticated");
    expect(result.current.isAuthenticated).toBe(true);
    expect(result.current.notice).toBeNull();
    expect(getToken()).toBe("new-session-token");
  });
});
