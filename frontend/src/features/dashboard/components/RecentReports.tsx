import type { UseQueryResult } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { formatSafeTimestamp } from "../../../lib/format/timestamp";
import { ReportStatusBadge } from "../../reports/components/ReportStatusBadge";
import type { Report } from "../../reports/types/report";
import { getRecentReports } from "../utils/dashboardMetrics";

interface RecentReportsProps {
  reportsQuery: UseQueryResult<Report[]>;
}

export function RecentReports({ reportsQuery }: RecentReportsProps) {
  const { data: reports, isError, isFetching, isPending, refetch } = reportsQuery;
  const recentReports = reports ? getRecentReports(reports, 5) : [];

  return (
    <section
      className="report-summary dashboard-card"
      aria-labelledby="recent-reports-title"
    >
      <h2 id="recent-reports-title">Recent reports</h2>
      <p className="record-section__description">
        The five most recently created reports.
      </p>

      {isPending ? (
        <p className="record-section__state" role="status">
          Loading recent reports...
        </p>
      ) : isError ? (
        <div className="record-section__error" role="alert">
          <p>Recent reports are unavailable right now.</p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              void refetch();
            }}
            disabled={isFetching}
          >
            {isFetching ? "Retrying..." : "Retry recent reports"}
          </button>
        </div>
      ) : recentReports.length === 0 ? (
        <p className="record-section__empty">No reports are available.</p>
      ) : (
        <div
          className="report-table-wrapper dashboard-table-wrapper"
          role="region"
          aria-label="Recent reports table"
          tabIndex={0}
        >
          <table className="report-table dashboard-table">
            <caption>Recent reports</caption>
            <thead>
              <tr>
                <th scope="col">Report ID</th>
                <th scope="col">Category</th>
                <th scope="col">Status</th>
                <th scope="col">Created</th>
              </tr>
            </thead>
            <tbody>
              {recentReports.map((report) => (
                <tr key={report.id}>
                  <td>
                    <Link
                      className="report-table__link"
                      to={`/reports/${report.id}`}
                      aria-label={`View report ${report.id}`}
                    >
                      {report.id}
                    </Link>
                  </td>
                  <td>{report.category}</td>
                  <td>
                    <ReportStatusBadge status={report.status} />
                  </td>
                  <td>
                    <time dateTime={report.created_at}>
                      {formatSafeTimestamp(report.created_at)}
                    </time>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
