import { describe, expect, it, vi } from "vitest";
import { moderationHistoryApi } from "../features/moderation-history/api/moderationHistoryApi";
import {
  ApiContractError,
  ApiError,
  ApiNetworkError,
} from "../lib/api/apiError";
import { establishAuthenticatedSession, jsonResponse } from "./testAuth";
import { makeModerationAction } from "./testFixtures";

function installFetchMock() {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("moderationHistoryApi", () => {
  it("loads a user's action history with authentication and preserves API order", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    const actions = [
      makeModerationAction({ id: 301, action: "warning" }),
      makeModerationAction({
        id: 302,
        action: "reinstatement",
        reason: "Appeal accepted.",
        created_at: "2026-08-15T12:00:00Z",
      }),
      makeModerationAction({
        id: 303,
        action: "custom_historical_action",
        report_id: null,
        created_at: "2026-08-16T12:00:00Z",
      }),
    ];
    fetchMock.mockResolvedValueOnce(jsonResponse(actions));

    await expect(
      moderationHistoryApi.listUserModerationActions(11),
    ).resolves.toEqual(actions);

    const [input, init] = fetchMock.mock.calls[0];
    expect(new URL(String(input)).toString()).toBe(
      "http://127.0.0.1:8000/api/v1/users/11/moderation-actions",
    );
    expect(init?.method).toBe("GET");
    expect(new Headers(init?.headers).get("Authorization")).toBe(
      "Bearer test-session-token",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns an empty action history unchanged", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse([]));

    await expect(
      moderationHistoryApi.listUserModerationActions(11),
    ).resolves.toEqual([]);
  });

  it.each([0, -5, 3.25, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    "rejects invalid user ID %s before making a request",
    async (invalidId) => {
      establishAuthenticatedSession();
      const fetchMock = installFetchMock();

      const error = await moderationHistoryApi
        .listUserModerationActions(invalidId)
        .catch((caught) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 0,
        message: "User ID must be a positive integer.",
        path: "/api/v1/users",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["non-array response", { actions: [] }],
    ["non-object record", [null]],
    ["invalid action ID", [makeModerationAction({ id: 0 })]],
    ["invalid affected user ID", [makeModerationAction({ user_id: -1 })]],
    ["invalid moderator ID", [makeModerationAction({ moderator_id: 1.5 })]],
    ["invalid report ID", [makeModerationAction({ report_id: 0 })]],
    ["string report ID", [makeModerationAction({ report_id: "101" as never })]],
    ["blank action", [makeModerationAction({ action: "   " })]],
    ["non-string action", [makeModerationAction({ action: 5 as never })]],
    ["non-string reason", [makeModerationAction({ reason: null as never })]],
    ["blank timestamp", [makeModerationAction({ created_at: " " })]],
  ])("rejects malformed history responses: %s", async (_label, body) => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(jsonResponse(body));

    const error = await moderationHistoryApi
      .listUserModerationActions(11)
      .catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiContractError);
    expect(error).toMatchObject({
      message: "The server returned an invalid moderation history response.",
      path: "/api/v1/users/11/moderation-actions",
    });
  });

  it("propagates user-not-found errors", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "User not found" }, 404),
    );

    const error = await moderationHistoryApi
      .listUserModerationActions(999999)
      .catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 404,
      message: "User not found",
      path: "/api/v1/users/999999/moderation-actions",
    });
  });

  it("propagates network errors", async () => {
    establishAuthenticatedSession();
    const fetchMock = installFetchMock();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await expect(
      moderationHistoryApi.listUserModerationActions(11),
    ).rejects.toBeInstanceOf(ApiNetworkError);
  });
});
