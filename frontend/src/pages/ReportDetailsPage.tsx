import { Link, useParams } from "react-router-dom";
import { PageHeader } from "../components/layout/PageHeader";
import { ModerationDecisionForm } from "../features/reports/components/ModerationDecisionForm";
import { ReportSummary } from "../features/reports/components/ReportSummary";
import { useReport } from "../features/reports/hooks/useReport";
import { UserProfileCard } from "../features/users/components/UserProfileCard";
import { ApiError, ApiNetworkError } from "../lib/api/apiError";
import { parseEntityId } from "../lib/api/identifiers";

function getReportErrorMessage(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return "Unable to reach the server. Check your connection and try again.";
  }
  return "The report could not be loaded. Please try again.";
}

function ReportDetailsContent({ reportId }: { reportId: number }) {
  const reportQuery = useReport(reportId);

  if (reportQuery.isPending) {
    return (
      <section className="report-state" role="status" aria-live="polite">
        <h2>Loading report</h2>
        <p>Fetching report details from the server...</p>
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
          aria-labelledby="report-not-found-title"
        >
          <h2 id="report-not-found-title">Report not found</h2>
          <p>
            No report exists with ID {reportId}. Check the address or return to
            the report queue.
          </p>
        </section>
      );
    }

    return (
      <section
        className="report-state report-state--error"
        role="alert"
        aria-labelledby="report-error-title"
      >
        <h2 id="report-error-title">Unable to load report</h2>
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
      <ReportSummary report={report} />
      <ModerationDecisionForm
        key={`moderation-${report.id}`}
        reportId={report.id}
      />
      <div className="report-profiles">
        <UserProfileCard userId={report.reporter_id} role="reporter" />
        <UserProfileCard userId={report.reported_user_id} role="reported" />
      </div>
    </div>
  );
}

export function ReportDetailsPage() {
  const { reportId: rawReportId } = useParams<{ reportId: string }>();
  const reportId = parseEntityId(rawReportId);

  return (
    <>
      <PageHeader
        title="Report Details"
        description="Inspect an individual report and its workflow state."
      />
      <p className="report-back">
        <Link to="/reports" className="report-back__link">
          Back to Report Queue
        </Link>
      </p>

      {reportId === null ? (
        <section
          className="report-state report-state--error"
          role="alert"
          aria-labelledby="invalid-report-id-title"
        >
          <h2 id="invalid-report-id-title">Invalid report ID</h2>
          <p>
            The report address must contain a positive whole-number report ID.
          </p>
        </section>
      ) : (
        <ReportDetailsContent reportId={reportId} />
      )}
    </>
  );
}
