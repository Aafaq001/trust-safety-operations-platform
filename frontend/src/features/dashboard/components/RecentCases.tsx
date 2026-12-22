import type { UseQueryResult } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { formatSafeTimestamp } from "../../../lib/format/timestamp";
import { CasePriorityBadge } from "../../cases/components/CasePriorityBadge";
import { CaseStatusBadge } from "../../cases/components/CaseStatusBadge";
import type { InvestigationCase } from "../../cases/types/case";
import { getRecentCases } from "../utils/dashboardMetrics";

interface RecentCasesProps {
  casesQuery: UseQueryResult<InvestigationCase[]>;
}

export function RecentCases({ casesQuery }: RecentCasesProps) {
  const { data: cases, isError, isFetching, isPending, refetch } = casesQuery;
  const recentCases = cases ? getRecentCases(cases, 5) : [];

  return (
    <section
      className="report-summary dashboard-card"
      aria-labelledby="recent-cases-title"
    >
      <h2 id="recent-cases-title">Recent cases</h2>
      <p className="record-section__description">
        The five most recently created investigation cases.
      </p>

      {isPending ? (
        <p className="record-section__state" role="status">
          Loading recent cases...
        </p>
      ) : isError ? (
        <div className="record-section__error" role="alert">
          <p>Recent cases are unavailable right now.</p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              void refetch();
            }}
            disabled={isFetching}
          >
            {isFetching ? "Retrying..." : "Retry recent cases"}
          </button>
        </div>
      ) : recentCases.length === 0 ? (
        <p className="record-section__empty">No cases are available.</p>
      ) : (
        <div
          className="report-table-wrapper dashboard-table-wrapper"
          role="region"
          aria-label="Recent cases table"
          tabIndex={0}
        >
          <table className="report-table dashboard-table">
            <caption>Recent cases</caption>
            <thead>
              <tr>
                <th scope="col">Case ID</th>
                <th scope="col">Title</th>
                <th scope="col">Status</th>
                <th scope="col">Priority</th>
                <th scope="col">Created</th>
              </tr>
            </thead>
            <tbody>
              {recentCases.map((caseItem) => (
                <tr key={caseItem.id}>
                  <td>
                    <Link
                      className="report-table__link"
                      to={`/cases/${caseItem.id}`}
                      aria-label={`View case ${caseItem.id}`}
                    >
                      {caseItem.id}
                    </Link>
                  </td>
                  <td className="dashboard-table__title">{caseItem.title}</td>
                  <td>
                    <CaseStatusBadge status={caseItem.status} />
                  </td>
                  <td>
                    <CasePriorityBadge priority={caseItem.priority} />
                  </td>
                  <td>
                    <time dateTime={caseItem.created_at}>
                      {formatSafeTimestamp(caseItem.created_at)}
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
