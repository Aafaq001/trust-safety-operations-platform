import { describe, expect, it, vi } from "vitest";
import { moderatorsApi } from "../features/moderators/api/moderatorsApi";
import {
  ApiContractError,
  ApiError,
  ApiNetworkError,
} from "../lib/api/apiError";
import {
  TEST_MODERATOR,
  establishAuthenticatedSession,
  jsonResponse,
} from "./testAuth";

function installFetchMock() {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("moderatorsApi", () => {
  it("lists all moderators with authentication without filtering inactive records", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const moderators = [
      TEST_MODERATOR,
      {
        ...TEST_MODERATOR,
        id: 2002,
        username: "mod_omar",
        is_active: false,
      },
    ];
    fetchMock.mockResolvedValueOnce(jsonResponse(moderators));

    await expect(moderatorsApi.listModerators()).resolves.toEqual(moderators);

    const [input, init] = fetchMock.mock.calls[0];
    expect(new URL(String(input)).toString()).toBe(
      "http://127.0.0.1:8000/api/v1/moderators",
    );
    expect(init?.method).toBe("GET");
    expect(new Headers(init?.headers).get("Authorization")).toBe(
      "Bearer test-session-token",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns an empty moderator list unchanged", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse([]));

    await expect(moderatorsApi.listModerators()).resolves.toEqual([]);
  });

  it.each([
    ["non-array response", { moderators: [] }],
    ["invalid moderator ID", [{ ...TEST_MODERATOR, id: 0 }]],
    ["missing username", [{ ...TEST_MODERATOR, username: null }]],
    ["non-boolean active flag", [{ ...TEST_MODERATOR, is_active: "true" }]],
    ["blank timestamp", [{ ...TEST_MODERATOR, created_at: "   " }]],
  ])("rejects malformed moderator list responses: %s", async (_label, body) => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse(body));

    const error = await moderatorsApi
      .listModerators()
      .catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiContractError);
    expect(error).toMatchObject({
      message: "The server returned an invalid moderator list response.",
      path: "/api/v1/moderators",
    });
  });

  it("propagates typed HTTP errors", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Moderator account is inactive." }, 403),
    );

    const error = await moderatorsApi
      .listModerators()
      .catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 403,
      message: "Moderator account is inactive.",
      path: "/api/v1/moderators",
    });
  });

  it("propagates network errors", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await expect(moderatorsApi.listModerators()).rejects.toBeInstanceOf(
      ApiNetworkError,
    );
  });
});
