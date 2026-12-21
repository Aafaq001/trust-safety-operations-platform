import { afterEach, describe, expect, it, vi } from "vitest";

async function importConfig(baseUrl: string) {
  vi.resetModules();
  vi.stubEnv("VITE_API_BASE_URL", baseUrl);
  return import("../lib/config");
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("API base URL configuration", () => {
  it("uses the documented local development default when unset", async () => {
    const { API_BASE_URL } = await importConfig("");

    expect(API_BASE_URL).toBe("http://127.0.0.1:8000");
  });

  it("trims whitespace and removes trailing slashes", async () => {
    const { API_BASE_URL } = await importConfig(
      "  http://localhost:9000/api///  ",
    );

    expect(API_BASE_URL).toBe("http://localhost:9000/api");
  });

  it("uses the default when the configured value has no usable host", async () => {
    const { API_BASE_URL } = await importConfig("   ///   ");

    expect(API_BASE_URL).toBe("http://127.0.0.1:8000");
  });
});
