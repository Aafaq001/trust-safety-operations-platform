import { useReports } from "../../reports/hooks/useReports";
import { REPORT_STATUS_LABELS } from "../../reports/utils/reportPresentation";
import { ApiNetworkError } from "../../../lib/api/apiError";
import { parseEntityId } from "../../../lib/api/identifiers";

interface ReportSelectorProps {
  selectedReportId: number | null;
  onSelect: (reportId: number | null) => void;
}

function getReportListErrorMessage(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return "Unable to reach the server while loading reports. Check your connection and try again.";
  }
  return "Reports could not be loaded for selection. Please try again.";
}

export function ReportSelector({
  selectedReportId,
  onSelect,
}: ReportSelectorProps) {
  const reportsQuery = useReports();
  const {
    data: reports,
    error,
    isError,
    isFetching,
    isPending,
    refetch,
  } = reportsQuery;

  return (
    <section
      className="record-section"
      aria-labelledby="report-selector-title"
    >
      <h2 id="report-selector-title">Report selection</h2>
      <p className="record-section__description">
        Choose a report to inspect its notes and evidence.
      </p>

      {isPending ? (
        <p className="record-section__state" role="status">
          Loading reports for selection...
        </p>
      ) : isError ? (
        <div className="record-section__error" role="alert">
          <p>{getReportListErrorMessage(error)}</p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              void refetch();
            }}
            disabled={isFetching}
          >
            {isFetching ? "Retrying..." : "Retry report list"}
          </button>
        </div>
      ) : reports.length === 0 ? (
        <p className="record-section__empty">
          No reports are available to inspect.
        </p>
      ) : (
        <div className="form-field report-selector__field">
          <label htmlFor="report-selector">Report</label>
          <select
            id="report-selector"
            value={
              selectedReportId !== null ? String(selectedReportId) : ""
            }
            onChange={(event) => {
              const value = event.target.value;
              onSelect(
                value === "" ? null : parseEntityId(value),
              );
            }}
          >
            <option value="">Select a report</option>
            {reports.map((report) => (
              <option key={report.id} value={report.id}>
                {`Report ${report.id} — ${report.category} (${REPORT_STATUS_LABELS[report.status]})`}
              </option>
            ))}
          </select>
        </div>
      )}
    </section>
  );
}
