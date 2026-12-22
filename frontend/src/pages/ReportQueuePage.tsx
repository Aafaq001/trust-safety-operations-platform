import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { PageHeader } from "../components/layout/PageHeader";
import { ReportFilters } from "../features/reports/components/ReportFilters";
import { ReportTable } from "../features/reports/components/ReportTable";
import { useReports } from "../features/reports/hooks/useReports";
import { isReportStatus } from "../features/reports/types/report";
import { REPORT_STATUS_LABELS } from "../features/reports/utils/reportPresentation";
import { ApiNetworkError } from "../lib/api/apiError";

function getReportsErrorMessage(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return "Unable to reach the server. Check your connection and try again.";
  }
  return "Reports are unavailable right now. Check your connection and try again.";
}

export function ReportQueuePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawStatus = searchParams.get("status");
  const selectedStatus = isReportStatus(rawStatus) ? rawStatus : undefined;

  useEffect(() => {
    if (rawStatus !== null && !isReportStatus(rawStatus)) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("status");
      setSearchParams(nextParams, { replace: true });
    }
  }, [rawStatus, searchParams, setSearchParams]);

  const reportsQuery = useReports(selectedStatus);
  const { data: reports, isError, error, isFetching, isPending, refetch } =
    reportsQuery;

  const refreshLabel = isFetching ? "Refreshing..." : "Refresh";

  return (
    <>
      <PageHeader
        title="Report Queue"
        description="Review incoming reports and track triage work."
      />

      <div className="report-toolbar">
        <ReportFilters selectedStatus={selectedStatus} />
        <button
          type="button"
          className="button-secondary report-refresh"
          onClick={() => {
            void refetch();
          }}
          disabled={isFetching}
        >
          {refreshLabel}
        </button>
      </div>

      {isPending ? (
        <section className="report-state" role="status" aria-live="polite">
          <h2>Loading reports</h2>
          <p>Fetching reports from the server...</p>
        </section>
      ) : isError ? (
        <section
          className="report-state report-state--error"
          role="alert"
          aria-labelledby="reports-error-title"
        >
          <h2 id="reports-error-title">Unable to load reports</h2>
          <p>{getReportsErrorMessage(error)}</p>
          <button
            type="button"
            className="button-primary"
            onClick={() => {
              void refetch();
            }}
            disabled={isFetching}
          >
            {isFetching ? "Retrying..." : "Retry"}
          </button>
        </section>
      ) : reports && reports.length > 0 ? (
        <ReportTable reports={reports} />
      ) : selectedStatus ? (
        <section className="empty-state" aria-label="No reports match this status">
          <h2>No reports match this status</h2>
          <p>
            No reports are currently marked &quot;
            {REPORT_STATUS_LABELS[selectedStatus]}&quot;. Choose another filter
            or view all reports.
          </p>
        </section>
      ) : (
        <section className="empty-state" aria-label="No reports yet">
          <h2>No reports yet</h2>
          <p>There are no reports in the queue right now.</p>
        </section>
      )}
    </>
  );
}
