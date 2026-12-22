import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "../../../lib/query/queryKeys";
import { casesApi } from "../api/casesApi";

export function useCases() {
  return useQuery({
    queryKey: queryKeys.cases.list(),
    queryFn: () => casesApi.listCases(),
  });
}
