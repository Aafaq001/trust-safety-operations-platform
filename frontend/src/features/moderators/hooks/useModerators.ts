import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "../../../lib/query/queryKeys";
import { moderatorsApi } from "../api/moderatorsApi";

export function useModerators() {
  return useQuery({
    queryKey: queryKeys.moderators.list(),
    queryFn: () => moderatorsApi.listModerators(),
  });
}
