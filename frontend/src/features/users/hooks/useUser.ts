import { useQuery } from "@tanstack/react-query";
import { isValidEntityId } from "../../../lib/api/identifiers";
import { queryKeys } from "../../../lib/query/queryKeys";
import { usersApi } from "../api/usersApi";

export function useUser(userId: number) {
  return useQuery({
    queryKey: queryKeys.users.detail(userId),
    queryFn: () => usersApi.getUser(userId),
    enabled: isValidEntityId(userId),
  });
}
