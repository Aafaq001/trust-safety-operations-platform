import type { UseQueryResult } from "@tanstack/react-query";
import { CaseStatusBadge } from "../../cases/components/CaseStatusBadge";
import {
  CASE_STATUSES,
  type InvestigationCase,
} from "../../cases/types/case";
import { countCasesByStatus } from "../utils/dashboardMetrics";

interface CaseStatusBreakdownProps {
  casesQuery: UseQueryResult<InvestigationCase[]>;
}

export function CaseStatusBreakdown({
  casesQuery,
}: CaseStatusBreakdownProps) {
  const { data: cases, isError, isFetching, isPending, refetch } = casesQuery;
  const counts = cases ? countCasesByStatus(cases) : null;

  return (
    <section
      className="report-summary dashboard-card"
      aria-labelledby="case-status-breakdown-title"
    >
      <h2 id="case-status-breakdown-title">Case status breakdown</h2>
      <p className="record-section__description">
        Distribution of investigation cases across each workflow status.
      </p>

      {isPending ? (
        <p className="record-section__state" role="status">
          Loading case status breakdown...
        </p>
      ) : null}

      {isError ? (
        <div className="record-section__error" role="alert">
          <p>Case status breakdown is unavailable right now.</p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              void refetch();
            }}
            disabled={isFetching}
          >
            {isFetching ? "Retrying..." : "Retry case status breakdown"}
          </button>
        </div>
      ) : null}

      <dl className="dashboard-breakdown">
        {CASE_STATUSES.map((status) => (
          <div className="dashboard-breakdown__row" key={status}>
            <dt>
              <CaseStatusBadge status={status} />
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
