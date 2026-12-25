import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../../../lib/query/queryKeys";
import { casesApi } from "../api/casesApi";

export interface UnassignCaseVariables {
  caseId: number;
}

export function useUnassignCase() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ caseId }: UnassignCaseVariables) =>
      casesApi.unassignCase(caseId),
    onSuccess: (_caseItem, { caseId }) =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.cases.detail(caseId),
          exact: true,
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.cases.events(caseId),
          exact: true,
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.cases.list(),
          exact: true,
        }),
      ]),
  });
}
