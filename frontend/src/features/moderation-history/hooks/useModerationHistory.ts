import { useQuery } from "@tanstack/react-query";
import { isValidEntityId } from "../../../lib/api/identifiers";
import { queryKeys } from "../../../lib/query/queryKeys";
import { moderationHistoryApi } from "../api/moderationHistoryApi";

export function useModerationHistory(userId: number) {
  return useQuery({
    queryKey: queryKeys.moderationHistory.user(userId),
    queryFn: () => moderationHistoryApi.listUserModerationActions(userId),
    enabled: isValidEntityId(userId),
  });
}
