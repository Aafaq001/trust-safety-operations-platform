import { afterEach, describe, expect, it, vi } from "vitest";

async function importConfig(baseUrl: string | undefined) {
  vi.resetModules();
  vi.stubEnv("VITE_API_BASE_URL", baseUrl);
  return import("../lib/config");
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("API base URL configuration", () => {
  it("uses the documented local development default when unset", async () => {
    const { API_BASE_URL } = await importConfig(undefined);

    expect(API_BASE_URL).toBe("http://127.0.0.1:8000");
  });

  it("uses the documented local development default when empty", async () => {
    const { API_BASE_URL } = await importConfig("");

    expect(API_BASE_URL).toBe("http://127.0.0.1:8000");
  });

  it("trims whitespace and removes trailing slashes", async () => {
    const { API_BASE_URL } = await importConfig(
      "  http://localhost:9000/api///  ",
    );

    expect(API_BASE_URL).toBe("http://localhost:9000/api");
  });

  it("removes the trailing slash from an absolute URL", async () => {
    const { API_BASE_URL } = await importConfig("http://localhost:9000/");

    expect(API_BASE_URL).toBe("http://localhost:9000");
  });

  it("uses same-origin mode when the configured value is a single slash", async () => {
    const { API_BASE_URL } = await importConfig("/");

    expect(API_BASE_URL).toBe("");
  });

  it("accepts a single slash surrounded by whitespace as same-origin mode", async () => {
    const { API_BASE_URL } = await importConfig("  /  ");

    expect(API_BASE_URL).toBe("");
  });

  it("uses the development default for whitespace-only configuration", async () => {
    const { API_BASE_URL } = await importConfig("   ");

    expect(API_BASE_URL).toBe("http://127.0.0.1:8000");
  });

  it("uses the default when the configured value has no usable host", async () => {
    const { API_BASE_URL } = await importConfig("   ///   ");

    expect(API_BASE_URL).toBe("http://127.0.0.1:8000");
  });
});
