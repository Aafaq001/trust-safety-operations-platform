import { useQuery } from "@tanstack/react-query";
import { isValidEntityId } from "../../../lib/api/identifiers";
import { queryKeys } from "../../../lib/query/queryKeys";
import { investigationApi } from "../api/investigationApi";

export function useReportEvidence(reportId: number) {
  return useQuery({
    queryKey: queryKeys.investigation.evidence(reportId),
    queryFn: () => investigationApi.listReportEvidence(reportId),
    enabled: isValidEntityId(reportId),
  });
}
