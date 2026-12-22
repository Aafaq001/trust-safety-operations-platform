import type { UseQueryResult } from "@tanstack/react-query";
import { CasePriorityBadge } from "../../cases/components/CasePriorityBadge";
import {
  CASE_PRIORITIES,
  type InvestigationCase,
} from "../../cases/types/case";
import { countCasesByPriority } from "../utils/dashboardMetrics";

interface CasePriorityBreakdownProps {
  casesQuery: UseQueryResult<InvestigationCase[]>;
}

export function CasePriorityBreakdown({
  casesQuery,
}: CasePriorityBreakdownProps) {
  const { data: cases, isError, isFetching, isPending, refetch } = casesQuery;
  const counts = cases ? countCasesByPriority(cases) : null;

  return (
    <section
      className="report-summary dashboard-card"
      aria-labelledby="case-priority-breakdown-title"
    >
      <h2 id="case-priority-breakdown-title">Case priority breakdown</h2>
      <p className="record-section__description">
        Distribution of investigation cases across each priority level.
      </p>

      {isPending ? (
        <p className="record-section__state" role="status">
          Loading case priority breakdown...
        </p>
      ) : null}

      {isError ? (
        <div className="record-section__error" role="alert">
          <p>Case priority breakdown is unavailable right now.</p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              void refetch();
            }}
            disabled={isFetching}
          >
            {isFetching ? "Retrying..." : "Retry case priority breakdown"}
          </button>
        </div>
      ) : null}

      <dl className="dashboard-breakdown">
        {CASE_PRIORITIES.map((priority) => (
          <div className="dashboard-breakdown__row" key={priority}>
            <dt>
              <CasePriorityBadge priority={priority} />
            </dt>
            <dd>
              {isPending
                ? "Loading..."
                : isError || counts === null
                  ? "Unavailable"
                  : counts[priority]}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
