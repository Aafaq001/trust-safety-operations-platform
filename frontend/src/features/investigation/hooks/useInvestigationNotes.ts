import { useQuery } from "@tanstack/react-query";
import { isValidEntityId } from "../../../lib/api/identifiers";
import { queryKeys } from "../../../lib/query/queryKeys";
import { investigationApi } from "../api/investigationApi";

export function useInvestigationNotes(reportId: number) {
  return useQuery({
    queryKey: queryKeys.investigation.notes(reportId),
    queryFn: () => investigationApi.listInvestigationNotes(reportId),
    enabled: isValidEntityId(reportId),
  });
}
