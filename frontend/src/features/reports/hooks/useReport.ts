import { useQuery } from "@tanstack/react-query";
import { isValidEntityId } from "../../../lib/api/identifiers";
import { queryKeys } from "../../../lib/query/queryKeys";
import { reportsApi } from "../api/reportsApi";

export function useReport(reportId: number) {
  return useQuery({
    queryKey: queryKeys.reports.detail(reportId),
    queryFn: () => reportsApi.getReport(reportId),
    enabled: isValidEntityId(reportId),
  });
}
