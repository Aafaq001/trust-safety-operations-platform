import { PageHeader } from "../components/layout/PageHeader";
import { CasePriorityBreakdown } from "../features/dashboard/components/CasePriorityBreakdown";
import { CaseStatusBreakdown } from "../features/dashboard/components/CaseStatusBreakdown";
import { DashboardNavigation } from "../features/dashboard/components/DashboardNavigation";
import { DashboardSummary } from "../features/dashboard/components/DashboardSummary";
import { RecentCases } from "../features/dashboard/components/RecentCases";
import { RecentReports } from "../features/dashboard/components/RecentReports";
import { ReportStatusBreakdown } from "../features/dashboard/components/ReportStatusBreakdown";
import { useDashboardData } from "../features/dashboard/hooks/useDashboardData";

export function DashboardPage() {
  const { reportsQuery, casesQuery, usersQuery, moderatorsQuery } =
    useDashboardData();

  return (
    <>
      <PageHeader
        title="Operations Dashboard"
        description="Overview of Trust & Safety work across reports, users, moderators, and investigation cases."
      />
      <div className="dashboard-layout">
        <DashboardSummary
          reportsQuery={reportsQuery}
          casesQuery={casesQuery}
          usersQuery={usersQuery}
          moderatorsQuery={moderatorsQuery}
        />
        <DashboardNavigation />
        <div className="dashboard-grid">
          <ReportStatusBreakdown reportsQuery={reportsQuery} />
          <CaseStatusBreakdown casesQuery={casesQuery} />
          <CasePriorityBreakdown casesQuery={casesQuery} />
        </div>
        <div className="dashboard-grid">
          <RecentReports reportsQuery={reportsQuery} />
          <RecentCases casesQuery={casesQuery} />
        </div>
      </div>
    </>
  );
}
