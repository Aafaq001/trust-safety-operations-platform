import type { Report } from "../types/report";
import { formatTimestamp } from "../utils/reportPresentation";
import { ReportSeverityBadge } from "./ReportSeverityBadge";
import { ReportStatusBadge } from "./ReportStatusBadge";

interface ReportSummaryProps {
  report: Report;
}

export function ReportSummary({ report }: ReportSummaryProps) {
  return (
    <section
      className="report-summary"
      aria-labelledby="report-summary-title"
    >
      <h2 id="report-summary-title">Report information</h2>
      <dl className="detail-grid">
        <div>
          <dt>Report ID</dt>
          <dd>{report.id}</dd>
        </div>
        <div>
          <dt>Category</dt>
          <dd>{report.category}</dd>
        </div>
        <div>
          <dt>Severity</dt>
          <dd>
            <ReportSeverityBadge severity={report.severity} />
          </dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>
            <ReportStatusBadge status={report.status} />
          </dd>
        </div>
        <div>
          <dt>Created</dt>
          <dd>
            <time dateTime={report.created_at}>
              {formatTimestamp(report.created_at)}
            </time>
          </dd>
        </div>
        <div>
          <dt>Assigned moderator ID</dt>
          <dd>{report.assigned_moderator_id ?? "Unassigned"}</dd>
        </div>
      </dl>
      <div className="report-summary__description">
        <h3>Description</h3>
        <p>{report.description}</p>
      </div>
    </section>
  );
}
