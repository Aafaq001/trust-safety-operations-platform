import { useQuery } from "@tanstack/react-query";
import { isValidEntityId } from "../../../lib/api/identifiers";
import { queryKeys } from "../../../lib/query/queryKeys";
import { casesApi } from "../api/casesApi";

export function useCase(caseId: number) {
  return useQuery({
    queryKey: queryKeys.cases.detail(caseId),
    queryFn: () => casesApi.getCase(caseId),
    enabled: isValidEntityId(caseId),
  });
}
