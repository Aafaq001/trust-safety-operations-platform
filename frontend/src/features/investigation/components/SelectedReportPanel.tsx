import { Link } from "react-router-dom";
import { ReportSummary } from "../../reports/components/ReportSummary";
import { useReport } from "../../reports/hooks/useReport";
import { ApiError, ApiNetworkError } from "../../../lib/api/apiError";
import { InvestigationNotesSection } from "./InvestigationNotesSection";
import { ReportEvidenceSection } from "./ReportEvidenceSection";

function getReportErrorMessage(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return "Unable to reach the server. Check your connection and try again.";
  }
  return "The report could not be loaded. Please try again.";
}

export function SelectedReportPanel({ reportId }: { reportId: number }) {
  const reportQuery = useReport(reportId);

  if (reportQuery.isPending) {
    return (
      <section className="report-state" role="status" aria-live="polite">
        <h2>Loading report</h2>
        <p>Fetching the selected report from the server...</p>
      </section>
    );
  }

  if (reportQuery.isError) {
    if (
      reportQuery.error instanceof ApiError &&
      reportQuery.error.status === 404
    ) {
      return (
        <section
          className="report-state report-state--error"
          role="alert"
          aria-labelledby="workspace-report-not-found-title"
        >
          <h2 id="workspace-report-not-found-title">Report not found</h2>
          <p>
            No report exists with ID {reportId}. Choose another report or check
            the address.
          </p>
        </section>
      );
    }

    return (
      <section
        className="report-state report-state--error"
        role="alert"
        aria-labelledby="workspace-report-error-title"
      >
        <h2 id="workspace-report-error-title">Unable to load report</h2>
        <p>{getReportErrorMessage(reportQuery.error)}</p>
        <button
          type="button"
          className="button-primary"
          onClick={() => {
            void reportQuery.refetch();
          }}
          disabled={reportQuery.isFetching}
        >
          {reportQuery.isFetching ? "Retrying..." : "Retry"}
        </button>
      </section>
    );
  }

  const report = reportQuery.data;
  return (
    <div className="report-details">
      <p className="workspace-report-link">
        <Link
          to={`/reports/${report.id}`}
          className="report-back__link"
        >
          View report {report.id} details
        </Link>
      </p>
      <ReportSummary report={report} />
      <div className="investigation-panels">
        <InvestigationNotesSection reportId={report.id} />
        <ReportEvidenceSection reportId={report.id} />
      </div>
    </div>
  );
}
