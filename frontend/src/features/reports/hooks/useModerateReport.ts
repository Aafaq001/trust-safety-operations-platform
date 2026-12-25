import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../../../lib/query/queryKeys";
import { reportsApi } from "../api/reportsApi";
import type { ModerationRequest } from "../types/moderation";

export interface ModerateReportVariables {
  reportId: number;
  request: ModerationRequest;
}

export function useModerateReport() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ reportId, request }: ModerateReportVariables) =>
      reportsApi.moderateReport(reportId, request),
    onSuccess: (data) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.reports.all }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.moderationHistory.user(
            data.report.reported_user_id,
          ),
          exact: true,
        }),
      ]),
  });
}
