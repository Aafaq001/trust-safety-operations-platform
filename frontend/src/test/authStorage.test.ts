import { describe, expect, it, vi } from "vitest";
import {
  clearToken,
  getToken,
  hasToken,
  readToken,
  setToken,
} from "../services/auth/authStorage";

function blockStorage() {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("Blocked", "SecurityError");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Blocked", "SecurityError");
  });
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
    throw new DOMException("Blocked", "SecurityError");
  });
}

describe("authentication token storage", () => {
  it("reports no token when none is stored", () => {
    expect(getToken()).toBeNull();
    expect(hasToken()).toBe(false);
    expect(readToken()).toEqual({ status: "available", token: null });
  });

  it("stores and retrieves a token", () => {
    expect(setToken("session-token-value")).toBe(true);

    expect(getToken()).toBe("session-token-value");
    expect(hasToken()).toBe(true);
    expect(readToken()).toEqual({
      status: "available",
      token: "session-token-value",
    });
  });

  it("clears a stored token", () => {
    setToken("session-token-value");

    clearToken();

    expect(getToken()).toBeNull();
    expect(hasToken()).toBe(false);
  });

  it("rejects blank and whitespace-only tokens", () => {
    setToken("existing-token");

    for (const token of ["", "   ", "\n\t  "]) {
      expect(setToken(token)).toBe(false);
    }

    expect(getToken()).toBe("existing-token");
  });

  it("handles unavailable storage safely", () => {
    blockStorage();

    expect(readToken()).toEqual({ status: "unavailable" });
    expect(getToken()).toBeNull();
    expect(hasToken()).toBe(false);
    expect(setToken("session-token-value")).toBe(false);
    expect(() => clearToken()).not.toThrow();
  });

  it("reports unavailable storage when the storage getter throws", () => {
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });

    expect(readToken()).toEqual({ status: "unavailable" });
    expect(getToken()).toBeNull();
    expect(setToken("session-token-value")).toBe(false);
  });
});
