import { describe, expect, it, vi } from "vitest";
import { usersApi } from "../features/users/api/usersApi";
import { ApiContractError, ApiError, ApiNetworkError } from "../lib/api/apiError";
import { establishAuthenticatedSession, jsonResponse } from "./testAuth";
import { makeUser } from "./testFixtures";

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

describe("usersApi", () => {
  it("lists users with authentication", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const users = [
      makeUser({ id: 7 }),
      makeUser({ id: 8, username: "second_user" }),
    ];
    fetchMock.mockResolvedValueOnce(jsonResponse(users));

    await expect(usersApi.listUsers()).resolves.toEqual(users);

    const { url, init, headers } = calledRequest(fetchMock);
    expect(url.toString()).toBe("http://127.0.0.1:8000/api/v1/users");
    expect(init.method).toBe("GET");
    expect(headers.get("Authorization")).toBe("Bearer test-session-token");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns an empty user list unchanged", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse([]));

    await expect(usersApi.listUsers()).resolves.toEqual([]);
  });

  it.each([
    ["non-array response", { users: [] }],
    ["malformed user record", [makeUser({ id: 7 }), { ...makeUser(), id: 0 }]],
    ["invalid count", [{ ...makeUser(), warnings_count: -1 }]],
    ["blank timestamp", [makeUser({ created_at: "   " })]],
  ])("rejects malformed user list responses: %s", async (_label, body) => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse(body));

    const error = await usersApi.listUsers().catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiContractError);
    expect(error).toMatchObject({
      message: "The server returned an invalid user list response.",
      path: "/api/v1/users",
    });
  });

  it("gets a user by ID with authentication", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const user = makeUser({ id: 7 });
    fetchMock.mockResolvedValueOnce(jsonResponse(user));

    await expect(usersApi.getUser(7)).resolves.toEqual(user);

    const { url, init, headers } = calledRequest(fetchMock);
    expect(url.toString()).toBe("http://127.0.0.1:8000/api/v1/users/7");
    expect(init.method).toBe("GET");
    expect(headers.get("Authorization")).toBe("Bearer test-session-token");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([0, -5, 3.25, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    "rejects invalid user ID %s before making a request",
    async (invalidId) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await usersApi.getUser(invalidId).catch((caught) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message: "User ID must be a positive integer.",
        path: "/api/v1/users",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("propagates typed HTTP errors from the API client", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "User not found" }, 404),
    );

    const error = await usersApi.getUser(404).catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 404,
      message: "User not found",
      path: "/api/v1/users/404",
    });
  });

  it("propagates network errors from the API client", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await expect(usersApi.getUser(7)).rejects.toBeInstanceOf(ApiNetworkError);
  });

  it("rejects malformed user responses as contract errors", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ ...makeUser(), warnings_count: -1 }),
    );

    await expect(usersApi.getUser(7)).rejects.toBeInstanceOf(ApiContractError);
  });
});
