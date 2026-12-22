import { useQuery } from "@tanstack/react-query";
import { isValidEntityId } from "../../../lib/api/identifiers";
import { queryKeys } from "../../../lib/query/queryKeys";
import { casesApi } from "../api/casesApi";

export function useCaseEvents(caseId: number) {
  return useQuery({
    queryKey: queryKeys.cases.events(caseId),
    queryFn: () => casesApi.getCaseEvents(caseId),
    enabled: isValidEntityId(caseId),
  });
}
