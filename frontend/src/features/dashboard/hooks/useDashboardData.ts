import { useCases } from "../../cases/hooks/useCases";
import { useModerators } from "../../moderators/hooks/useModerators";
import { useReports } from "../../reports/hooks/useReports";
import { useUsers } from "../../users/hooks/useUsers";

export function useDashboardData() {
  const reportsQuery = useReports();
  const casesQuery = useCases();
  const usersQuery = useUsers();
  const moderatorsQuery = useModerators();

  return { reportsQuery, casesQuery, usersQuery, moderatorsQuery };
}
