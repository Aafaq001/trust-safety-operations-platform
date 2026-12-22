import { Link } from "react-router-dom";
import type { Report } from "../types/report";
import { formatTimestamp } from "../utils/reportPresentation";
import { ReportSeverityBadge } from "./ReportSeverityBadge";
import { ReportStatusBadge } from "./ReportStatusBadge";

interface ReportTableProps {
  reports: Report[];
}

export function ReportTable({ reports }: ReportTableProps) {
  return (
    <div
      className="report-table-wrapper"
      role="region"
      aria-label="Reports table"
      tabIndex={0}
    >
      <table className="report-table">
        <caption>Reports</caption>
        <thead>
          <tr>
            <th scope="col">Report ID</th>
            <th scope="col">Category</th>
            <th scope="col">Severity</th>
            <th scope="col">Status</th>
            <th scope="col">Reporter ID</th>
            <th scope="col">Reported user ID</th>
            <th scope="col">Assigned moderator ID</th>
            <th scope="col">Created</th>
          </tr>
        </thead>
        <tbody>
          {reports.map((report) => (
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
                <ReportSeverityBadge severity={report.severity} />
              </td>
              <td>
                <ReportStatusBadge status={report.status} />
              </td>
              <td>{report.reporter_id}</td>
              <td>{report.reported_user_id}</td>
              <td>{report.assigned_moderator_id ?? "Unassigned"}</td>
              <td>
                <time dateTime={report.created_at}>
                  {formatTimestamp(report.created_at)}
                </time>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
