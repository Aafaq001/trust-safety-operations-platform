import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "../../../lib/query/queryKeys";
import { reportsApi } from "../api/reportsApi";
import type { ReportStatus } from "../types/report";

export function useReports(status?: ReportStatus) {
  return useQuery({
    queryKey: queryKeys.reports.list(status),
    queryFn: () => reportsApi.listReports(status),
  });
}
