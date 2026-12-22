import { ApiNetworkError } from "../../../lib/api/apiError";
import { formatSafeTimestamp } from "../../../lib/format/timestamp";
import { useReportEvidence } from "../hooks/useReportEvidence";
import type { EvidenceType } from "../types/investigation";

const EVIDENCE_TYPE_LABELS: Record<EvidenceType, string> = {
  url: "URL",
  text_reference: "Text reference",
  external_reference: "External reference",
};

function getEvidenceErrorMessage(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return "Unable to reach the server while loading evidence. Check your connection and try again.";
  }
  return "Evidence could not be loaded. Please try again.";
}

export function ReportEvidenceSection({ reportId }: { reportId: number }) {
  const evidenceQuery = useReportEvidence(reportId);
  const { data: evidence, error, isError, isFetching, isPending, refetch } =
    evidenceQuery;

  return (
    <section className="record-section" aria-labelledby="report-evidence-title">
      <h2 id="report-evidence-title">Evidence</h2>
      <p className="record-section__description">
        Stored evidence references for this report, ordered oldest first.
        References are displayed as plain text only.
      </p>

      {isPending ? (
        <p className="record-section__state" role="status">
          Loading evidence...
        </p>
      ) : isError ? (
        <div className="record-section__error" role="alert">
          <p>{getEvidenceErrorMessage(error)}</p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              void refetch();
            }}
            disabled={isFetching}
          >
            {isFetching ? "Retrying evidence..." : "Retry evidence"}
          </button>
        </div>
      ) : evidence.length === 0 ? (
        <p className="record-section__empty">
          No evidence has been recorded for this report.
        </p>
      ) : (
        <ol className="record-list">
          {evidence.map((item) => (
            <li key={item.id}>
              <article
                className="record-card"
                aria-label={`Evidence ${item.id}`}
              >
                <dl className="detail-grid">
                  <div>
                    <dt>Evidence ID</dt>
                    <dd>{item.id}</dd>
                  </div>
                  <div>
                    <dt>Evidence type</dt>
                    <dd>{EVIDENCE_TYPE_LABELS[item.evidence_type]}</dd>
                  </div>
                  <div>
                    <dt>Submitted by moderator ID</dt>
                    <dd>{item.submitted_by_moderator_id}</dd>
                  </div>
                  <div>
                    <dt>Created</dt>
                    <dd>
                      <time dateTime={item.created_at}>
                        {formatSafeTimestamp(item.created_at)}
                      </time>
                    </dd>
                  </div>
                </dl>
                <div className="record-card__content">
                  <h3>Reference</h3>
                  <p className="record-card__reference">{item.reference}</p>
                </div>
                <div className="record-card__content">
                  <h3>Description</h3>
                  <p>{item.description}</p>
                </div>
              </article>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
