import type { UseQueryResult } from "@tanstack/react-query";
import { ReportStatusBadge } from "../../reports/components/ReportStatusBadge";
import { REPORT_STATUSES, type Report } from "../../reports/types/report";
import { countReportsByStatus } from "../utils/dashboardMetrics";

interface ReportStatusBreakdownProps {
  reportsQuery: UseQueryResult<Report[]>;
}

export function ReportStatusBreakdown({
  reportsQuery,
}: ReportStatusBreakdownProps) {
  const { data: reports, isError, isFetching, isPending, refetch } = reportsQuery;
  const counts = reports ? countReportsByStatus(reports) : null;

  return (
    <section
      className="report-summary dashboard-card"
      aria-labelledby="report-status-breakdown-title"
    >
      <h2 id="report-status-breakdown-title">Report status breakdown</h2>
      <p className="record-section__description">
        Distribution of reports across each workflow status.
      </p>

      {isPending ? (
        <p className="record-section__state" role="status">
          Loading report status breakdown...
        </p>
      ) : null}

      {isError ? (
        <div className="record-section__error" role="alert">
          <p>Report status breakdown is unavailable right now.</p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              void refetch();
            }}
            disabled={isFetching}
          >
            {isFetching ? "Retrying..." : "Retry report status breakdown"}
          </button>
        </div>
      ) : null}

      <dl className="dashboard-breakdown">
        {REPORT_STATUSES.map((status) => (
          <div className="dashboard-breakdown__row" key={status}>
            <dt>
              <ReportStatusBadge status={status} />
            </dt>
            <dd>
              {isPending
                ? "Loading..."
                : isError || counts === null
                  ? "Unavailable"
                  : counts[status]}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
