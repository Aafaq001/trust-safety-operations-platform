import type { QueryClient } from "@tanstack/react-query";
import {
  QueryClient as TanStackQueryClient,
  useQueryClient,
} from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../app/providers";
import { useAuth } from "../features/auth/hooks/useAuth";
import {
  createQueryClient,
  QUERY_GC_TIME,
  QUERY_STALE_TIME,
  queryClient,
} from "../lib/query/queryClient";

describe("query client configuration", () => {
  it("exports one client with the approved query defaults", () => {
    expect(queryClient).toBeInstanceOf(TanStackQueryClient);
    expect(QUERY_STALE_TIME).toBe(30_000);
    expect(QUERY_GC_TIME).toBe(5 * 60_000);
    expect(queryClient.getDefaultOptions()).toMatchObject({
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
        staleTime: 30_000,
        gcTime: 5 * 60_000,
      },
    });
    expect(createQueryClient()).not.toBe(queryClient);
  });

  it("provides both query and auth contexts through AppProviders", async () => {
    const observed = {} as {
      client: QueryClient;
      auth: ReturnType<typeof useAuth>;
    };

    function ProviderProbe() {
      observed.client = useQueryClient();
      observed.auth = useAuth();
      return <p>Provider probe</p>;
    }

    render(
      <AppProviders>
        <ProviderProbe />
      </AppProviders>,
    );

    expect(screen.getByText("Provider probe")).toBeInTheDocument();
    expect(observed.client).toBe(queryClient);
    expect(observed.auth.status).toBe("initializing");
    expect(observed.auth).not.toHaveProperty("queryClient");
    expect(observed.auth).not.toHaveProperty("token");

    await waitFor(() => {
      expect(observed.auth.status).toBe("unauthenticated");
    });
  });
});
