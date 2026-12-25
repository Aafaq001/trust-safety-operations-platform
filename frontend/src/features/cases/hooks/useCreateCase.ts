import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../../../lib/query/queryKeys";
import { casesApi } from "../api/casesApi";
import type { InvestigationCaseCreate } from "../types/case";

export function useCreateCase() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (request: InvestigationCaseCreate) =>
      casesApi.createCase(request),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.cases.list(),
        exact: true,
      }),
  });
}
