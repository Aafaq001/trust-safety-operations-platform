import { Link } from "react-router-dom";
import type { InvestigationCase } from "../types/case";
import { formatCaseTimestamp } from "../utils/casePresentation";
import { CasePriorityBadge } from "./CasePriorityBadge";
import { CaseStatusBadge } from "./CaseStatusBadge";

interface CaseTableProps {
  cases: InvestigationCase[];
}

export function CaseTable({ cases }: CaseTableProps) {
  return (
    <div
      className="report-table-wrapper"
      role="region"
      aria-label="Cases table"
      tabIndex={0}
    >
      <table className="report-table case-table">
        <caption>Investigation cases</caption>
        <thead>
          <tr>
            <th scope="col">Case ID</th>
            <th scope="col">Title</th>
            <th scope="col">Description</th>
            <th scope="col">Status</th>
            <th scope="col">Priority</th>
            <th scope="col">Assigned moderator ID</th>
            <th scope="col">Created by moderator ID</th>
            <th scope="col">Created</th>
            <th scope="col">Updated</th>
          </tr>
        </thead>
        <tbody>
          {cases.map((caseItem) => (
            <tr key={caseItem.id}>
              <td>
                <Link
                  className="case-table__link"
                  to={`/cases/${caseItem.id}`}
                  aria-label={`View case ${caseItem.id}`}
                >
                  {caseItem.id}
                </Link>
              </td>
              <td className="case-table__title">{caseItem.title}</td>
              <td
                className={
                  caseItem.description === null
                    ? "case-table__description case-table__description--empty"
                    : "case-table__description"
                }
              >
                {caseItem.description ?? "No description"}
              </td>
              <td>
                <CaseStatusBadge status={caseItem.status} />
              </td>
              <td>
                <CasePriorityBadge priority={caseItem.priority} />
              </td>
              <td>{caseItem.assigned_moderator_id ?? "Unassigned"}</td>
              <td>{caseItem.created_by_moderator_id}</td>
              <td>
                <time dateTime={caseItem.created_at}>
                  {formatCaseTimestamp(caseItem.created_at)}
                </time>
              </td>
              <td>
                <time dateTime={caseItem.updated_at}>
                  {formatCaseTimestamp(caseItem.updated_at)}
                </time>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
