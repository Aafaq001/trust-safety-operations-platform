import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../../../lib/query/queryKeys";
import { casesApi } from "../api/casesApi";
import type { CaseStatusUpdate } from "../types/case";

export interface UpdateCaseStatusVariables {
  caseId: number;
  request: CaseStatusUpdate;
}

export function useUpdateCaseStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ caseId, request }: UpdateCaseStatusVariables) =>
      casesApi.updateCaseStatus(caseId, request),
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
