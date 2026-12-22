import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router-dom";
import type { InitialEntry } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { App } from "../app/App";
import { appRoutes } from "../app/router";
import { getSafeRedirectPath } from "../features/auth/utils/safeRedirect";
import {
  getAuthGeneration,
  notifyUnauthorized,
} from "../lib/api/authEvents";
import { getToken, setToken } from "../services/auth/authStorage";
import {
  TEST_MODERATOR,
  TEST_SESSION_TOKEN,
  deferred,
  establishAuthenticatedSession,
  jsonResponse,
  mockAuthenticatedFetch,
} from "./testAuth";
import { makeCase } from "./testFixtures";

function installFetchMock() {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderRoutes(initialEntries: InitialEntry[]) {
  const router = createMemoryRouter(appRoutes, { initialEntries });
  render(<App router={router} />);
  return router;
}

function locationState(router: ReturnType<typeof renderRoutes>) {
  return router.state.location.state as { from?: unknown } | null;
}

describe("getSafeRedirectPath", () => {
  it.each([
    ["https://example.com", "/"],
    ["http://example.com/reports", "/"],
    ["//example.com", "/"],
    ["/\\example.com", "/"],
    ["reports", "/"],
    ["/login", "/"],
    ["/login/reset", "/"],
    ["/reports\n", "/"],
    [undefined, "/"],
    [null, "/"],
    [42, "/"],
    ["/", "/"],
    ["/reports", "/reports"],
    ["/reports?tab=open#top", "/reports?tab=open#top"],
    ["/cases/case-456", "/cases/case-456"],
  ])("handles %j as %s", (value, expected) => {
    expect(getSafeRedirectPath(value)).toBe(expected);
  });
});

describe("login page", () => {
  it("is public, accessible, and rendered outside the application shell", async () => {
    const fetchMock = installFetchMock();
    const router = renderRoutes(["/login"]);

    expect(
      await screen.findByRole("heading", { level: 1, name: "Sign in" }),
    ).toBeInTheDocument();

    const username = screen.getByLabelText("Username");
    const password = screen.getByLabelText("Password");

    expect(username).toHaveAttribute("type", "text");
    expect(username).toHaveAttribute("autocomplete", "username");
    expect(username).toBeRequired();
    expect(password).toHaveAttribute("type", "password");
    expect(password).toHaveAttribute("autocomplete", "current-password");
    expect(password).toBeRequired();
    expect(
      screen.getByRole("button", { name: "Sign in" }),
    ).toBeInTheDocument();

    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("navigation", { name: "Primary navigation" }),
    ).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("validates required fields before sending any request", async () => {
    const user = userEvent.setup();
    const fetchMock = installFetchMock();
    renderRoutes(["/login"]);
    await screen.findByRole("heading", { level: 1, name: "Sign in" });

    const username = screen.getByLabelText("Username");
    const password = screen.getByLabelText("Password");
    const submit = screen.getByRole("button", { name: "Sign in" });

    await user.click(submit);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Enter your username and password.",
    );

    await user.type(username, "mod_sarah");
    await user.click(submit);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Enter your password.",
    );

    await user.clear(username);
    await user.type(username, "   ");
    await user.type(password, "secret");
    await user.click(submit);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Enter your username.",
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(getToken()).toBeNull();
  });

  it("redirects back to the original protected route after login", async () => {
    const user = userEvent.setup();
    const fetchMock = installFetchMock();
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: "login-session-token",
          token_type: "bearer",
        }),
      )
      .mockResolvedValueOnce(jsonResponse([TEST_MODERATOR]));
    const router = renderRoutes(["/reports/report-123?tab=activity#notes"]);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/login");
    });
    await screen.findByRole("heading", { level: 1, name: "Sign in" });
    expect(locationState(router)).toEqual({
      from: "/reports/report-123?tab=activity#notes",
    });

    await user.type(screen.getByLabelText("Username"), "  mod_sarah  ");
    await user.type(screen.getByLabelText("Password"), " secret {Enter}");

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/reports/report-123");
    });

    expect(
      await screen.findByRole("heading", { level: 1, name: "Report Details" }),
    ).toBeInTheDocument();
    expect(router.state.location.search).toBe("?tab=activity");
    expect(router.state.location.hash).toBe("#notes");
    expect(getToken()).toBe("login-session-token");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const [loginInput, loginInit] = fetchMock.mock.calls[0];
    expect(String(loginInput)).toBe(
      "http://127.0.0.1:8000/api/v1/auth/token",
    );
    expect(loginInit?.method).toBe("POST");
    expect(JSON.parse(String(loginInit?.body))).toEqual({
      username: "mod_sarah",
      password: " secret ",
    });

    const [verifyInput, verifyInit] = fetchMock.mock.calls[1];
    expect(String(verifyInput)).toBe(
      "http://127.0.0.1:8000/api/v1/moderators",
    );
    expect(new Headers(verifyInit?.headers).get("Authorization")).toBe(
      "Bearer login-session-token",
    );
  });

  it("disables submit and prevents duplicate requests while signing in", async () => {
    const user = userEvent.setup();
    const fetchMock = installFetchMock();
    const loginResponse = deferred<Response>();
    fetchMock
      .mockReturnValueOnce(loginResponse.promise)
      .mockResolvedValueOnce(jsonResponse([TEST_MODERATOR]));
    const router = renderRoutes(["/login"]);
    await screen.findByRole("heading", { level: 1, name: "Sign in" });

    await user.type(screen.getByLabelText("Username"), "mod_sarah");
    await user.type(screen.getByLabelText("Password"), "correct password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    const pendingButton = await screen.findByRole("button", {
      name: "Signing in...",
    });
    expect(pendingButton).toBeDisabled();
    expect(pendingButton.closest("form")).toHaveAttribute("aria-busy", "true");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await user.click(pendingButton);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      loginResponse.resolve(
        jsonResponse({
          access_token: "login-session-token",
          token_type: "bearer",
        }),
      );
    });

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/");
    });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Operations Dashboard",
      }),
    ).toBeInTheDocument();
    const loginRequests = fetchMock.mock.calls.filter(([input]) =>
      String(input).endsWith("/api/v1/auth/token"),
    );
    expect(loginRequests).toHaveLength(1);
    expect(String(fetchMock.mock.calls[1][0])).toBe(
      "http://127.0.0.1:8000/api/v1/moderators",
    );
  });

  it("shows a safe error and stores no token for invalid credentials", async () => {
    const user = userEvent.setup();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Invalid username or password." }, 401),
    );
    const router = renderRoutes(["/login"]);
    await screen.findByRole("heading", { level: 1, name: "Sign in" });

    await user.type(screen.getByLabelText("Username"), "mod_sarah");
    await user.type(screen.getByLabelText("Password"), "wrong password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Invalid username or password.",
    );
    expect(router.state.location.pathname).toBe("/login");
    expect(getToken()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("shows a safe error when the backend is unreachable during login", async () => {
    const user = userEvent.setup();
    const fetchMock = installFetchMock();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    renderRoutes(["/login"]);
    await screen.findByRole("heading", { level: 1, name: "Sign in" });

    await user.type(screen.getByLabelText("Username"), "mod_sarah");
    await user.type(screen.getByLabelText("Password"), "correct password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Unable to reach the server. Check your connection and try again.",
    );
    expect(screen.queryByText(/Failed to fetch/)).not.toBeInTheDocument();
    expect(getToken()).toBeNull();
  });

  it("shows the access-denied state without a redirect loop for an inactive moderator", async () => {
    const user = userEvent.setup();
    const fetchMock = installFetchMock();
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: "inactive-token",
          token_type: "bearer",
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ detail: "Moderator account is inactive." }, 403),
      );
    const router = renderRoutes(["/login"]);
    await screen.findByRole("heading", { level: 1, name: "Sign in" });

    await user.type(screen.getByLabelText("Username"), "mod_omar");
    await user.type(screen.getByLabelText("Password"), "correct password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(
        screen.getAllByText("Access denied. Your moderator account is inactive.")
          .length,
      ).toBeGreaterThan(0);
    });
    expect(router.state.location.pathname).toBe("/login");
    expect(getToken()).toBeNull();
    expect(
      screen.queryByText("Your session has expired. Sign in again."),
    ).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("shows a safe error when browser storage blocks the session", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    const user = userEvent.setup();
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        access_token: "login-session-token",
        token_type: "bearer",
      }),
    );
    renderRoutes(["/login"]);
    await screen.findByRole("heading", { level: 1, name: "Sign in" });

    await user.type(screen.getByLabelText("Username"), "mod_sarah");
    await user.type(screen.getByLabelText("Password"), "correct password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Browser storage unavailable",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/could not access session storage/),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getToken()).toBeNull();
  });
});

describe("protected routing and session states", () => {
  it("redirects unauthenticated visits to login while preserving the destination", async () => {
    const fetchMock = installFetchMock();
    const router = renderRoutes(["/cases/case-456?view=timeline#activity"]);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/login");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Sign in" }),
    ).toBeInTheDocument();
    expect(locationState(router)).toEqual({
      from: "/cases/case-456?view=timeline#activity",
    });
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 1, name: "Case Details" }),
    ).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never renders protected content before session verification completes", async () => {
    setToken(TEST_SESSION_TOKEN);
    const fetchMock = installFetchMock();
    const verifyResponse = deferred<Response>();
    fetchMock.mockReturnValueOnce(verifyResponse.promise);
    const router = renderRoutes(["/reports"]);

    expect(
      screen.getByRole("heading", { level: 1, name: "Checking your session" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 1, name: "Report Queue" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/reports");
    expect(getToken()).toBe(TEST_SESSION_TOKEN);

    await act(async () => {
      verifyResponse.resolve(jsonResponse([TEST_MODERATOR]));
    });

    expect(
      await screen.findByRole("heading", { level: 1, name: "Report Queue" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 1, name: "Checking your session" }),
    ).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/reports");
  });

  it("redirects authenticated visits to /login to the dashboard", async () => {
    setToken(TEST_SESSION_TOKEN);
    mockAuthenticatedFetch();
    const router = renderRoutes(["/login"]);

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Operations Dashboard",
      }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/");
    expect(
      screen.queryByRole("heading", { level: 1, name: "Sign in" }),
    ).not.toBeInTheDocument();
  });

  it.each([
    "https://example.com",
    "//example.com",
    "/\\example.com",
    "/login",
    "/login/again",
  ])(
    "rejects unsafe return destination %s and lands on the dashboard",
    async (unsafeFrom) => {
      setToken(TEST_SESSION_TOKEN);
      mockAuthenticatedFetch();
      const router = renderRoutes([
        { pathname: "/login", state: { from: unsafeFrom } },
      ]);

      await waitFor(() => {
        expect(router.state.location.pathname).toBe("/");
      });
      expect(
        await screen.findByRole("heading", {
          level: 1,
          name: "Operations Dashboard",
        }),
      ).toBeInTheDocument();
      expect(router.state.location.pathname).toBe("/");
    },
  );

  it("keeps the session and shows retry UI when verification is unavailable", async () => {
    const user = userEvent.setup();
    setToken(TEST_SESSION_TOKEN);
    const fetchMock = installFetchMock();
    fetchMock
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(jsonResponse([TEST_MODERATOR]))
      .mockResolvedValueOnce(jsonResponse([]));
    const router = renderRoutes(["/reports?status=pending"]);

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Unable to verify your session",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Your session has not been cleared\./)).toBeInTheDocument();
    expect(getToken()).toBe(TEST_SESSION_TOKEN);
    expect(
      screen.queryByRole("heading", { level: 1, name: "Report Queue" }),
    ).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/reports");
    expect(router.state.location.search).toBe("?status=pending");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole("button", { name: "Retry verification" }),
    );

    expect(
      await screen.findByRole("heading", { level: 1, name: "Report Queue" }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/reports");
    expect(router.state.location.search).toBe("?status=pending");
    expect(getToken()).toBe(TEST_SESSION_TOKEN);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "http://127.0.0.1:8000/api/v1/moderators",
    );
    expect(String(fetchMock.mock.calls[1][0])).toBe(
      "http://127.0.0.1:8000/api/v1/moderators",
    );
    expect(String(fetchMock.mock.calls[2][0])).toBe(
      "http://127.0.0.1:8000/api/v1/reports?status=pending",
    );
  });

  it("shows access denied after restoration returns 403 without a redirect loop", async () => {
    setToken(TEST_SESSION_TOKEN);
    const fetchMock = installFetchMock();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Moderator account is inactive." }, 403),
    );
    const router = renderRoutes(["/reports"]);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/login");
    });
    await waitFor(() => {
      expect(
        screen.getAllByText("Access denied. Your moderator account is inactive.")
          .length,
      ).toBeGreaterThan(0);
    });
    expect(getToken()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByText("Your session has expired. Sign in again."),
    ).not.toBeInTheDocument();
  });

  it("redirects to login on an unauthorized event and returns after re-authentication", async () => {
    const user = userEvent.setup();
    setToken(TEST_SESSION_TOKEN);
    const fetchMock = installFetchMock();
    fetchMock
      .mockResolvedValueOnce(jsonResponse([TEST_MODERATOR]))
      .mockResolvedValueOnce(jsonResponse([makeCase()]))
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: "second-session-token",
          token_type: "bearer",
        }),
      )
      .mockResolvedValueOnce(jsonResponse([TEST_MODERATOR]))
      .mockResolvedValueOnce(jsonResponse([makeCase()]));
    const router = renderRoutes(["/cases?filter=open#top"]);

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Case Management",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Coordinated harassment review"),
    ).toBeInTheDocument();

    act(() => {
      notifyUnauthorized(getAuthGeneration());
    });

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/login");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Sign in" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Your session has expired. Sign in again.",
    );
    expect(getToken()).toBeNull();
    expect(locationState(router)).toEqual({
      from: "/cases?filter=open#top",
    });

    await user.type(screen.getByLabelText("Username"), "mod_sarah");
    await user.type(screen.getByLabelText("Password"), "correct password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/cases");
    });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Case Management",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Coordinated harassment review"),
    ).toBeInTheDocument();
    expect(router.state.location.search).toBe("?filter=open");
    expect(router.state.location.hash).toBe("#top");
    expect(getToken()).toBe("second-session-token");
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(String(fetchMock.mock.calls[1][0])).toBe(
      "http://127.0.0.1:8000/api/v1/cases",
    );
    expect(String(fetchMock.mock.calls[4][0])).toBe(
      "http://127.0.0.1:8000/api/v1/cases",
    );
  });

  it("clears the session on logout and returns to the login page", async () => {
    const user = userEvent.setup();
    establishAuthenticatedSession();
    const fetchMock = mockAuthenticatedFetch();
    const router = renderRoutes(["/"]);

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Operations Dashboard",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("complementary")).toBeInTheDocument();
    await screen.findByText("No reports are available.");
    const callsBeforeLogout = fetchMock.mock.calls.length;

    await user.click(screen.getByRole("button", { name: "Sign out" }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/login");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Sign in" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(getToken()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(callsBeforeLogout);
  });

  it("shows a safe storage-unavailable screen instead of the login form", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    const fetchMock = installFetchMock();
    renderRoutes(["/login"]);

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Browser storage unavailable",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Username")).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
