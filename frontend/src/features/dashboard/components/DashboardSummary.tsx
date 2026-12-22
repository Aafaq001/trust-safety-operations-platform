import type { UseQueryResult } from "@tanstack/react-query";
import type { Moderator } from "../../auth/types/auth";
import type { InvestigationCase } from "../../cases/types/case";
import type { Report } from "../../reports/types/report";
import type { User } from "../../users/types/user";
import {
  getCaseSummaryMetrics,
  getReportSummaryMetrics,
} from "../utils/dashboardMetrics";

type SummaryState = "loading" | "error" | "ready";

interface SummaryMetric {
  label: string;
  value: string;
}

interface SummaryCardProps {
  titleId: string;
  title: string;
  state: SummaryState;
  metrics: SummaryMetric[];
  errorMessage: string;
  retryLabel: string;
  isFetching: boolean;
  onRetry: () => void;
}

function getSummaryMetricValue(
  state: SummaryState,
  value: number | undefined,
): string {
  if (state === "loading") {
    return "Loading...";
  }
  if (state === "error" || value === undefined) {
    return "Unavailable";
  }
  return String(value);
}

function SummaryCard({
  titleId,
  title,
  state,
  metrics,
  errorMessage,
  retryLabel,
  isFetching,
  onRetry,
}: SummaryCardProps) {
  return (
    <section
      className="report-summary dashboard-summary-card"
      aria-labelledby={titleId}
    >
      <h2 id={titleId}>{title}</h2>
      {state === "loading" ? (
        <p className="record-section__state" role="status">
          Loading {title.toLowerCase()}...
        </p>
      ) : null}
      {state === "error" ? (
        <div className="record-section__error" role="alert">
          <p>{errorMessage}</p>
          <button
            type="button"
            className="button-secondary"
            onClick={onRetry}
            disabled={isFetching}
          >
            {isFetching ? "Retrying..." : retryLabel}
          </button>
        </div>
      ) : null}
      <dl className="dashboard-metrics">
        {metrics.map((metric) => (
          <div className="dashboard-metrics__item" key={metric.label}>
            <dt>{metric.label}</dt>
            <dd>{metric.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

interface DashboardSummaryProps {
  reportsQuery: UseQueryResult<Report[]>;
  casesQuery: UseQueryResult<InvestigationCase[]>;
  usersQuery: UseQueryResult<User[]>;
  moderatorsQuery: UseQueryResult<Moderator[]>;
}

export function DashboardSummary({
  reportsQuery,
  casesQuery,
  usersQuery,
  moderatorsQuery,
}: DashboardSummaryProps) {
  const reportState: SummaryState = reportsQuery.isPending
    ? "loading"
    : reportsQuery.isError
      ? "error"
      : "ready";
  const caseState: SummaryState = casesQuery.isPending
    ? "loading"
    : casesQuery.isError
      ? "error"
      : "ready";
  const userState: SummaryState = usersQuery.isPending
    ? "loading"
    : usersQuery.isError
      ? "error"
      : "ready";
  const moderatorState: SummaryState = moderatorsQuery.isPending
    ? "loading"
    : moderatorsQuery.isError
      ? "error"
      : "ready";

  const reportMetrics = reportsQuery.data
    ? getReportSummaryMetrics(reportsQuery.data)
    : undefined;
  const caseMetrics = casesQuery.data
    ? getCaseSummaryMetrics(casesQuery.data)
    : undefined;
  const totalUsers = usersQuery.data?.length;
  const totalModerators = moderatorsQuery.data?.length;

  return (
    <div className="dashboard-summary-grid">
      <SummaryCard
        titleId="dashboard-report-summary-title"
        title="Report summary"
        state={reportState}
        errorMessage="Report metrics are unavailable. Check your connection and try again."
        retryLabel="Retry report summary"
        isFetching={reportsQuery.isFetching}
        onRetry={() => {
          void reportsQuery.refetch();
        }}
        metrics={[
          {
            label: "Total reports",
            value: getSummaryMetricValue(
              reportState,
              reportMetrics?.totalReports,
            ),
          },
          {
            label: "Pending reports",
            value: getSummaryMetricValue(
              reportState,
              reportMetrics?.pendingReports,
            ),
          },
          {
            label: "Under review reports",
            value: getSummaryMetricValue(
              reportState,
              reportMetrics?.underReviewReports,
            ),
          },
          {
            label: "Resolved reports",
            value: getSummaryMetricValue(
              reportState,
              reportMetrics?.resolvedReports,
            ),
          },
          {
            label: "Dismissed reports",
            value: getSummaryMetricValue(
              reportState,
              reportMetrics?.dismissedReports,
            ),
          },
        ]}
      />

      <SummaryCard
        titleId="dashboard-case-summary-title"
        title="Case summary"
        state={caseState}
        errorMessage="Case metrics are unavailable. Check your connection and try again."
        retryLabel="Retry case summary"
        isFetching={casesQuery.isFetching}
        onRetry={() => {
          void casesQuery.refetch();
        }}
        metrics={[
          {
            label: "Open cases",
            value: getSummaryMetricValue(caseState, caseMetrics?.openCases),
          },
          {
            label: "Active investigations",
            value: getSummaryMetricValue(
              caseState,
              caseMetrics?.activeInvestigations,
            ),
          },
          {
            label: "Critical-priority cases",
            value: getSummaryMetricValue(
              caseState,
              caseMetrics?.criticalPriorityCases,
            ),
          },
        ]}
      />

      <SummaryCard
        titleId="dashboard-user-summary-title"
        title="User summary"
        state={userState}
        errorMessage="User metrics are unavailable. Check your connection and try again."
        retryLabel="Retry user summary"
        isFetching={usersQuery.isFetching}
        onRetry={() => {
          void usersQuery.refetch();
        }}
        metrics={[
          {
            label: "Total users",
            value: getSummaryMetricValue(userState, totalUsers),
          },
        ]}
      />

      <SummaryCard
        titleId="dashboard-moderator-summary-title"
        title="Moderator summary"
        state={moderatorState}
        errorMessage="Moderator metrics are unavailable. Check your connection and try again."
        retryLabel="Retry moderator summary"
        isFetching={moderatorsQuery.isFetching}
        onRetry={() => {
          void moderatorsQuery.refetch();
        }}
        metrics={[
          {
            label: "Total moderators",
            value: getSummaryMetricValue(moderatorState, totalModerators),
          },
        ]}
      />
    </div>
  );
}
