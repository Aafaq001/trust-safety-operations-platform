import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../../../lib/query/queryKeys";
import { casesApi } from "../api/casesApi";
import type { CaseAssignmentUpdate } from "../types/case";

export interface AssignCaseVariables {
  caseId: number;
  request: CaseAssignmentUpdate;
}

export function useAssignCase() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ caseId, request }: AssignCaseVariables) =>
      casesApi.assignCase(caseId, request),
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
