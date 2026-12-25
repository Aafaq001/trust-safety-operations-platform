import { Link, useParams } from "react-router-dom";
import { PageHeader } from "../components/layout/PageHeader";
import { CaseActivity } from "../features/cases/components/CaseActivity";
import { CaseOperationsPanel } from "../features/cases/components/CaseOperationsPanel";
import { CaseSummary } from "../features/cases/components/CaseSummary";
import { ReportAssociationForm } from "../features/cases/components/ReportAssociationForm";
import { useCase } from "../features/cases/hooks/useCase";
import { ApiError, ApiNetworkError } from "../lib/api/apiError";
import { parseEntityId } from "../lib/api/identifiers";

function getCaseErrorMessage(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return "Unable to reach the server. Check your connection and try again.";
  }
  return "The case could not be loaded. Please try again.";
}

function CaseDetailsContent({ caseId }: { caseId: number }) {
  const caseQuery = useCase(caseId);

  if (caseQuery.isPending) {
    return (
      <section className="report-state" role="status" aria-live="polite">
        <h2>Loading case</h2>
        <p>Fetching case details from the server...</p>
      </section>
    );
  }

  if (caseQuery.isError) {
    if (caseQuery.error instanceof ApiError && caseQuery.error.status === 404) {
      return (
        <section
          className="report-state report-state--error"
          role="alert"
          aria-labelledby="case-not-found-title"
        >
          <h2 id="case-not-found-title">Case not found</h2>
          <p>
            No case exists with ID {caseId}. Check the address or return to the
            case list.
          </p>
        </section>
      );
    }

    return (
      <section
        className="report-state report-state--error"
        role="alert"
        aria-labelledby="case-error-title"
      >
        <h2 id="case-error-title">Unable to load case</h2>
        <p>{getCaseErrorMessage(caseQuery.error)}</p>
        <button
          type="button"
          className="button-primary"
          onClick={() => {
            void caseQuery.refetch();
          }}
          disabled={caseQuery.isFetching}
        >
          {caseQuery.isFetching ? "Retrying..." : "Retry"}
        </button>
      </section>
    );
  }

  const caseItem = caseQuery.data;
  return (
    <div className="report-details">
      <CaseSummary caseItem={caseItem} />
      <CaseOperationsPanel
        key={`operations-${caseItem.id}`}
        caseItem={caseItem}
      />
      <ReportAssociationForm
        key={`association-${caseId}`}
        caseId={caseId}
      />
      <CaseActivity caseId={caseItem.id} />
    </div>
  );
}

export function CaseDetailsPage() {
  const { caseId: rawCaseId } = useParams<{ caseId: string }>();
  const caseId = parseEntityId(rawCaseId);

  return (
    <>
      <PageHeader
        title="Case Details"
        description="Inspect a single case, its activity, and associated reports."
      />
      <p className="report-back">
        <Link to="/cases" className="report-back__link">
          Back to Case Management
        </Link>
      </p>

      {caseId === null ? (
        <section
          className="report-state report-state--error"
          role="alert"
          aria-labelledby="invalid-case-id-title"
        >
          <h2 id="invalid-case-id-title">Invalid case ID</h2>
          <p>
            The case address must contain a positive whole-number case ID.
          </p>
        </section>
      ) : (
        <CaseDetailsContent caseId={caseId} />
      )}
    </>
  );
}
