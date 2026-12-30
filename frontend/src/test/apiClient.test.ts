import { afterEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../lib/api/apiClient";
import {
  ApiContractError,
  ApiError,
  ApiNetworkError,
} from "../lib/api/apiError";
import {
  getAuthGeneration,
  subscribeToUnauthorized,
} from "../lib/api/authEvents";
import {
  getToken,
  setToken,
} from "../services/auth/authStorage";
import { jsonResponse } from "./testAuth";

function installFetchMock() {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function calledRequest(fetchMock: ReturnType<typeof installFetchMock>) {
  const [input, init] = fetchMock.mock.calls[0];
  return {
    url: new URL(String(input)),
    init: init ?? {},
    headers: new Headers(init?.headers),
  };
}

describe("API client requests", () => {
  it("uses the configured base URL and safely encodes query parameters", async () => {
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse({ items: [] }));

    const result = await apiClient.get<{ items: unknown[] }>(
      "/api/v1/reports",
      {
        auth: false,
        query: {
          search: "abuse & spam",
          page: 2,
          active: true,
          ignored: undefined,
          empty: null,
        },
      },
    );

    expect(result).toEqual({ items: [] });
    const { url, init, headers } = calledRequest(fetchMock);
    expect(url.origin).toBe("http://127.0.0.1:8000");
    expect(url.pathname).toBe("/api/v1/reports");
    expect(url.searchParams.get("search")).toBe("abuse & spam");
    expect(url.searchParams.get("page")).toBe("2");
    expect(url.searchParams.get("active")).toBe("true");
    expect(url.searchParams.has("ignored")).toBe(false);
    expect(url.searchParams.has("empty")).toBe(false);
    expect(init.method).toBe("GET");
    expect(headers.get("Authorization")).toBeNull();
    expect(headers.get("Content-Type")).toBeNull();
  });

  it("performs a GET request and parses a JSON response", async () => {
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse({ status: "ok" }));

    await expect(
      apiClient.get<{ status: string }>("/health", { auth: false }),
    ).resolves.toEqual({ status: "ok" });

    const { url, init } = calledRequest(fetchMock);
    expect(url.toString()).toBe("http://127.0.0.1:8000/health");
    expect(init.method).toBe("GET");
    expect(init.body).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends a JSON POST request with the JSON content type", async () => {
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ access_token: "token", token_type: "bearer" }),
    );

    await apiClient.post(
      "/api/v1/auth/token",
      {
        kind: "json",
        value: { username: "mod_sarah", password: "test password" },
      },
      { auth: false },
    );

    const { init, headers } = calledRequest(fetchMock);
    expect(init.method).toBe("POST");
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual({
      username: "mod_sarah",
      password: "test password",
    });
    expect(headers.get("Authorization")).toBeNull();
  });

  it("sends a form-urlencoded POST request with encoded fields", async () => {
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }));

    await apiClient.post(
      "/api/v1/example",
      {
        kind: "form",
        value: {
          username: "user name",
          password: "p&w=1",
        },
      },
      { auth: false },
    );

    const { init, headers } = calledRequest(fetchMock);
    expect(init.method).toBe("POST");
    expect(headers.get("Content-Type")).toBe(
      "application/x-www-form-urlencoded",
    );
    const encodedBody = String(init.body);
    expect(encodedBody).toContain("username=user+name");
    expect(encodedBody).toContain("password=p%26w%3D1");
    expect(encodedBody).not.toContain("p&w=1");
    const parsed = new URLSearchParams(encodedBody);
    expect(parsed.get("username")).toBe("user name");
    expect(parsed.get("password")).toBe("p&w=1");
  });

  it("injects the bearer token for authenticated requests", async () => {
    setToken("stored-token");
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse([]));

    await apiClient.get("/api/v1/moderators");

    const { headers } = calledRequest(fetchMock);
    expect(headers.get("Authorization")).toBe("Bearer stored-token");
    expect(getToken()).toBe("stored-token");
  });

  it("does not attach a token to explicitly public requests", async () => {
    setToken("stored-token");
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse({ status: "ok" }));

    await apiClient.get("/health", { auth: false });

    const { headers } = calledRequest(fetchMock);
    expect(headers.get("Authorization")).toBeNull();
  });

  it("returns undefined for successful empty responses", async () => {
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    fetchMock.mockResolvedValueOnce(new Response("", { status: 200 }));

    await expect(
      apiClient.get("/api/v1/empty", { auth: false }),
    ).resolves.toBeUndefined();
    await expect(
      apiClient.get("/api/v1/empty", { auth: false }),
    ).resolves.toBeUndefined();
  });

  it("rejects absolute URLs and protocol-relative paths before fetching", async () => {
    setToken("stored-token");
    const fetchMock = installFetchMock();

    for (const path of [
      "https://example.com/steal",
      "//example.com/steal",
      "/api/\\example.com",
      "/api/v1/reports?manual=query",
    ]) {
      await expect(apiClient.get(path, { auth: false })).rejects.toBeInstanceOf(
        ApiError,
      );
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns a typed storage error when authenticated storage is blocked", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    const fetchMock = installFetchMock();

    await expect(apiClient.get("/api/v1/moderators")).rejects.toMatchObject({
      name: "ApiError",
      status: 0,
      path: "/api/v1/moderators",
      message: "Browser session storage is unavailable.",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("API client error handling", () => {
  it("notifies unauthorized listeners on 401 with the request generation", async () => {
    setToken("expired-token");
    const generation = getAuthGeneration();
    const listener = vi.fn();
    const unsubscribe = subscribeToUnauthorized(listener);
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Invalid or expired access token." }, 401),
    );

    try {
      await apiClient.get("/api/v1/moderators");
      throw new Error("Expected the request to fail.");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      const apiError = error as ApiError;
      expect(apiError.status).toBe(401);
      expect(apiError.detail).toBe("Invalid or expired access token.");
      expect(apiError.path).toBe("/api/v1/moderators");
      expect(apiError.message).not.toContain("expired-token");
    }

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(generation);
    unsubscribe();
  });

  it("returns useful 403 information without notifying unauthorized listeners", async () => {
    setToken("inactive-token");
    const listener = vi.fn();
    const unsubscribe = subscribeToUnauthorized(listener);
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Moderator account is inactive." }, 403),
    );

    await expect(apiClient.get("/api/v1/moderators")).rejects.toMatchObject({
      name: "ApiError",
      status: 403,
      detail: "Moderator account is inactive.",
      message: "Moderator account is inactive.",
      path: "/api/v1/moderators",
    });

    expect(listener).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("does not expose raw 5xx details", async () => {
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Internal database password leaked" }, 500),
    );

    const error = await apiClient
      .get("/api/v1/reports", { auth: false })
      .catch((caught: unknown) => caught);

    expect(error).toMatchObject({
      name: "ApiError",
      status: 500,
      message: "The server encountered an error. Please try again later.",
      detail: undefined,
      path: "/api/v1/reports",
    });
    expect(String(error)).not.toContain("password");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns a safe typed error for invalid JSON and does not retry", async () => {
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      new Response("{not-json", {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(
      apiClient.get("/api/v1/reports", { auth: false }),
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 200,
      message: "The server returned an invalid response.",
      path: "/api/v1/reports",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns a safe network error without leaking raw fetch exceptions", async () => {
    const fetchMock = installFetchMock();
    fetchMock.mockRejectedValueOnce(
      new TypeError("Failed to fetch token-secret-value from internal host"),
    );

    const error = await apiClient
      .get("/api/v1/reports", { auth: false })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiNetworkError);
    const networkError = error as ApiNetworkError;
    expect(networkError.message).toBe(
      "Unable to reach the server. Check your connection and try again.",
    );
    expect(networkError.path).toBe("/api/v1/reports");
    expect(String(networkError)).not.toContain("token-secret-value");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("never includes the token or password in errors", async () => {
    setToken("secret-token-value");
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Invalid username or password." }, 401),
    );

    const loginError = await apiClient
      .post(
        "/api/v1/auth/token",
        {
          kind: "json",
          value: {
            username: "mod_sarah",
            password: "secret-password-value",
          },
        },
        { auth: false },
      )
      .catch((caught: unknown) => caught);

    expect(loginError).toBeInstanceOf(ApiError);
    const serializedLoginError = [
      String(loginError),
      (loginError as ApiError).message,
      (loginError as ApiError).detail,
      (loginError as ApiError).path,
    ].join(" ");
    expect(serializedLoginError).not.toContain("secret-password-value");
    expect(serializedLoginError).not.toContain("secret-token-value");

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Invalid or expired access token." }, 401),
    );
    const protectedError = await apiClient
      .get("/api/v1/moderators")
      .catch((caught: unknown) => caught);
    expect(String(protectedError)).not.toContain("secret-token-value");
    expect(
      (protectedError as ApiError).path,
    ).not.toContain("secret-token-value");
  });

  it("preserves contract errors as distinct typed errors", () => {
    const error = new ApiContractError("Invalid response", "/api/v1/test");
    expect(error.name).toBe("ApiContractError");
    expect(error.path).toBe("/api/v1/test");
  });
});

describe("API client PATCH and DELETE helpers", () => {
  it("sends a PATCH request with the correct method, JSON body, and content type", async () => {
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse({ status: "investigating" }));

    await expect(
      apiClient.patch<{ status: string }>("/api/v1/cases/456/status", {
        kind: "json",
        value: { status: "investigating" },
      }, { auth: false }),
    ).resolves.toEqual({ status: "investigating" });

    const { url, init, headers } = calledRequest(fetchMock);
    expect(url.toString()).toBe(
      "http://127.0.0.1:8000/api/v1/cases/456/status",
    );
    expect(init.method).toBe("PATCH");
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual({
      status: "investigating",
    });
    expect(headers.get("Authorization")).toBeNull();
  });

  it("includes the bearer token on PATCH requests", async () => {
    setToken("stored-token");
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: 456 }));

    await apiClient.patch("/api/v1/cases/456/priority", {
      kind: "json",
      value: { priority: "high" },
    });

    const { headers } = calledRequest(fetchMock);
    expect(headers.get("Authorization")).toBe("Bearer stored-token");
    expect(getToken()).toBe("stored-token");
  });

  it("sends a DELETE request with no body or content type", async () => {
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: 456 }));

    await expect(
      apiClient.del<{ id: number }>("/api/v1/cases/456/assignment", {
        auth: false,
      }),
    ).resolves.toEqual({ id: 456 });

    const { url, init, headers } = calledRequest(fetchMock);
    expect(url.toString()).toBe(
      "http://127.0.0.1:8000/api/v1/cases/456/assignment",
    );
    expect(init.method).toBe("DELETE");
    expect(init.body).toBeUndefined();
    expect(headers.get("Content-Type")).toBeNull();
  });

  it("includes the bearer token on DELETE requests", async () => {
    setToken("stored-token");
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: 456 }));

    await apiClient.del("/api/v1/cases/456/assignment");

    const { headers } = calledRequest(fetchMock);
    expect(headers.get("Authorization")).toBe("Bearer stored-token");
    expect(getToken()).toBe("stored-token");
  });

  it("propagates typed HTTP errors from PATCH and DELETE", async () => {
    setToken("stored-token");
    const fetchMock = installFetchMock();

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Case transition is not allowed." }, 409),
    );
    await expect(
      apiClient.patch("/api/v1/cases/456/status", {
        kind: "json",
        value: { status: "closed" },
      }),
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 409,
      detail: "Case transition is not allowed.",
      message: "Case transition is not allowed.",
      path: "/api/v1/cases/456/status",
    });

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Not permitted to unassign this case." }, 403),
    );
    await expect(
      apiClient.del("/api/v1/cases/456/assignment"),
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 403,
      detail: "Not permitted to unassign this case.",
      path: "/api/v1/cases/456/assignment",
    });

    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        { detail: [{ loc: ["body", "status"], msg: "Invalid status" }] },
        422,
      ),
    );
    const validationError = await apiClient
      .patch("/api/v1/cases/456/status", {
        kind: "json",
        value: { status: "invalid" },
      })
      .catch((caught: unknown) => caught);
    expect(validationError).toBeInstanceOf(ApiError);
    expect(validationError).toMatchObject({
      status: 422,
      detail: undefined,
      message: "The request could not be processed.",
      path: "/api/v1/cases/456/status",
    });
    expect(String(validationError)).not.toContain("loc");
  });

  it("triggers the existing unauthorized event for authenticated PATCH and DELETE 401 responses", async () => {
    setToken("expired-token");
    const generation = getAuthGeneration();
    const listener = vi.fn();
    const unsubscribe = subscribeToUnauthorized(listener);
    const fetchMock = installFetchMock();
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ detail: "Invalid or expired access token." }, 401),
      )
      .mockResolvedValueOnce(
        jsonResponse({ detail: "Invalid or expired access token." }, 401),
      );

    try {
      await expect(
        apiClient.patch("/api/v1/cases/456/status", {
          kind: "json",
          value: { status: "investigating" },
        }),
      ).rejects.toMatchObject({ name: "ApiError", status: 401 });
      await expect(
        apiClient.del("/api/v1/cases/456/assignment"),
      ).rejects.toMatchObject({ name: "ApiError", status: 401 });

      expect(listener).toHaveBeenCalledTimes(2);
      expect(listener).toHaveBeenNthCalledWith(1, generation);
      expect(listener).toHaveBeenNthCalledWith(2, generation);
    } finally {
      unsubscribe();
    }
  });

  it("rejects invalid paths for PATCH and DELETE before fetching", async () => {
    setToken("stored-token");
    const fetchMock = installFetchMock();

    for (const path of [
      "https://example.com/steal",
      "//example.com/steal",
      "/api/\\example.com",
      "/api/v1/cases?manual=query",
    ]) {
      await expect(
        apiClient.patch(path, { kind: "json", value: {} }),
      ).rejects.toBeInstanceOf(ApiError);
      await expect(apiClient.del(path)).rejects.toBeInstanceOf(ApiError);
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses centralized response and network error handling for PATCH and DELETE", async () => {
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      new Response("{not-json", {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await expect(
      apiClient.patch(
        "/api/v1/cases/456/status",
        { kind: "json", value: { status: "investigating" } },
        { auth: false },
      ),
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 200,
      message: "The server returned an invalid response.",
      path: "/api/v1/cases/456/status",
    });
    await expect(
      apiClient.del("/api/v1/cases/456/assignment", { auth: false }),
    ).rejects.toBeInstanceOf(ApiNetworkError);
  });
});

async function importApiClientWithBaseUrl(baseUrl: string) {
  vi.resetModules();
  vi.stubEnv("VITE_API_BASE_URL", baseUrl);
  const [{ apiClient: client }, { ApiError: DynamicApiError }] =
    await Promise.all([
      import("../lib/api/apiClient"),
      import("../lib/api/apiError"),
    ]);
  return { apiClient: client, ApiError: DynamicApiError };
}

describe("API client same-origin mode", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("uses the current browser origin when the API base is configured as '/'", async () => {
    const { apiClient: sameOriginClient } =
      await importApiClientWithBaseUrl("/");
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse({ items: [] }));

    await sameOriginClient.get("/api/v1/reports", { auth: false });

    const { url } = calledRequest(fetchMock);
    expect(url.origin).toBe(window.location.origin);
    expect(url.origin).not.toBe("http://127.0.0.1:8000");
    expect(url.pathname).toBe("/api/v1/reports");
    expect(url.search).toBe("");
  });

  it("preserves the API path and query parameters in same-origin mode", async () => {
    const { apiClient: sameOriginClient } =
      await importApiClientWithBaseUrl("  /  ");
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse({ items: [] }));

    await sameOriginClient.get("/api/v1/reports/101", {
      auth: false,
      query: {
        search: "abuse & spam",
        page: 2,
        active: true,
        ignored: undefined,
        empty: null,
      },
    });

    const { url } = calledRequest(fetchMock);
    expect(url.origin).toBe(window.location.origin);
    expect(url.pathname).toBe("/api/v1/reports/101");
    expect(url.searchParams.get("search")).toBe("abuse & spam");
    expect(url.searchParams.get("page")).toBe("2");
    expect(url.searchParams.get("active")).toBe("true");
    expect(url.searchParams.has("ignored")).toBe(false);
    expect(url.searchParams.has("empty")).toBe(false);
  });

  it("preserves a configured absolute API base URL", async () => {
    const { apiClient: absoluteClient } =
      await importApiClientWithBaseUrl("http://localhost:9000/");
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse({ status: "ok" }));

    await absoluteClient.get("/api/v1/moderators", { auth: false });

    const { url } = calledRequest(fetchMock);
    expect(url.origin).toBe("http://localhost:9000");
    expect(url.origin).not.toBe(window.location.origin);
    expect(url.pathname).toBe("/api/v1/moderators");
  });

  it("rejects invalid paths in same-origin mode before fetching", async () => {
    const {
      apiClient: sameOriginClient,
      ApiError: SameOriginApiError,
    } = await importApiClientWithBaseUrl("/");
    const fetchMock = installFetchMock();

    for (const path of [
      "api/v1/reports",
      "https://example.com/steal",
      "//example.com/steal",
      "/api/\\example.com",
      "/api/v1/reports?manual=query",
      "/api/v1/reports#fragment",
    ]) {
      await expect(
        sameOriginClient.get(path, { auth: false }),
      ).rejects.toBeInstanceOf(SameOriginApiError);
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns a safe configuration error for an invalid base URL", async () => {
    const { apiClient: invalidBaseClient, ApiError: InvalidBaseApiError } =
      await importApiClientWithBaseUrl("not a valid base URL");
    const fetchMock = installFetchMock();

    const error = await invalidBaseClient
      .get("/api/v1/reports", { auth: false })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(InvalidBaseApiError);
    expect(error).toMatchObject({
      name: "ApiError",
      status: 0,
      message: "The configured API base URL is invalid.",
      path: "/api/v1/reports",
    });
    expect(String(error)).not.toContain("not a valid base URL");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
