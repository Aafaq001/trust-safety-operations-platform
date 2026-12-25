import { PageHeader } from "../components/layout/PageHeader";
import { CaseCreateForm } from "../features/cases/components/CaseCreateForm";
import { CaseTable } from "../features/cases/components/CaseTable";
import { useCases } from "../features/cases/hooks/useCases";
import { ApiNetworkError } from "../lib/api/apiError";

function getCasesErrorMessage(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return "Unable to reach the server. Check your connection and try again.";
  }
  return "Cases are unavailable right now. Check your connection and try again.";
}

export function CaseManagementPage() {
  const casesQuery = useCases();
  const { data: cases, error, isError, isFetching, isPending, refetch } =
    casesQuery;

  return (
    <>
      <PageHeader
        title="Case Management"
        description="Track investigation cases, assignments, and status."
      />

      <CaseCreateForm />

      <div className="report-toolbar">
        <button
          type="button"
          className="button-secondary report-refresh"
          onClick={() => {
            void refetch();
          }}
          disabled={isFetching}
        >
          {isFetching ? "Refreshing cases..." : "Refresh cases"}
        </button>
      </div>

      {isPending ? (
        <section className="report-state" role="status" aria-live="polite">
          <h2>Loading cases</h2>
          <p>Fetching cases from the server...</p>
        </section>
      ) : isError ? (
        <section
          className="report-state report-state--error"
          role="alert"
          aria-labelledby="cases-error-title"
        >
          <h2 id="cases-error-title">Unable to load cases</h2>
          <p>{getCasesErrorMessage(error)}</p>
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
      ) : cases && cases.length > 0 ? (
        <CaseTable cases={cases} />
      ) : (
        <section className="empty-state" aria-label="No cases yet">
          <h2>No cases yet</h2>
          <p>There are no investigation cases right now.</p>
        </section>
      )}
    </>
  );
}
