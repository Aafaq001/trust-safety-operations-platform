import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "../../../lib/query/queryKeys";
import { usersApi } from "../api/usersApi";

export function useUsers() {
  return useQuery({
    queryKey: queryKeys.users.list(),
    queryFn: () => usersApi.listUsers(),
  });
}
