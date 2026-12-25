import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../../../lib/query/queryKeys";
import { casesApi } from "../api/casesApi";
import type { CaseReportCreate } from "../types/case";

export interface AddReportToCaseVariables {
  caseId: number;
  request: CaseReportCreate;
}

export function useAddReportToCase() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ caseId, request }: AddReportToCaseVariables) =>
      casesApi.addReportToCase(caseId, request),
    onSuccess: (_association, { caseId }) =>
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
