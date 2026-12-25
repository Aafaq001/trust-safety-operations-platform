import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../../../lib/query/queryKeys";
import { investigationApi } from "../api/investigationApi";
import type { ReportEvidenceCreate } from "../types/investigation";

export interface CreateReportEvidenceVariables {
  reportId: number;
  request: ReportEvidenceCreate;
}

export function useCreateReportEvidence() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ reportId, request }: CreateReportEvidenceVariables) =>
      investigationApi.createReportEvidence(reportId, request),
    onSuccess: (_evidence, { reportId }) =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.investigation.evidence(reportId),
        exact: true,
      }),
  });
}
