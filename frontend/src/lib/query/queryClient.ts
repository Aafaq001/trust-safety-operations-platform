import { QueryClient } from "@tanstack/react-query";

export const QUERY_STALE_TIME = 30_000;
export const QUERY_GC_TIME = 5 * 60_000;

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
        staleTime: QUERY_STALE_TIME,
        gcTime: QUERY_GC_TIME,
      },
    },
  });
}

export const queryClient = createQueryClient();
