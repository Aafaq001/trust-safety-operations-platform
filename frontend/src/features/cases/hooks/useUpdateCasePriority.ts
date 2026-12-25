import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../../../lib/query/queryKeys";
import { casesApi } from "../api/casesApi";
import type { CasePriorityUpdate } from "../types/case";

export interface UpdateCasePriorityVariables {
  caseId: number;
  request: CasePriorityUpdate;
}

export function useUpdateCasePriority() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ caseId, request }: UpdateCasePriorityVariables) =>
      casesApi.updateCasePriority(caseId, request),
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
