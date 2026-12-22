import type { InvestigationCase } from "../types/case";
import { formatCaseTimestamp } from "../utils/casePresentation";
import { CasePriorityBadge } from "./CasePriorityBadge";
import { CaseStatusBadge } from "./CaseStatusBadge";

export function CaseSummary({ caseItem }: { caseItem: InvestigationCase }) {
  return (
    <section
      className="report-summary"
      aria-labelledby="case-summary-title"
    >
      <h2 id="case-summary-title">Case information</h2>
      <dl className="detail-grid">
        <div>
          <dt>Case ID</dt>
          <dd>{caseItem.id}</dd>
        </div>
        <div>
          <dt>Title</dt>
          <dd>{caseItem.title}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>
            <CaseStatusBadge status={caseItem.status} />
          </dd>
        </div>
        <div>
          <dt>Priority</dt>
          <dd>
            <CasePriorityBadge priority={caseItem.priority} />
          </dd>
        </div>
        <div>
          <dt>Assigned moderator ID</dt>
          <dd>{caseItem.assigned_moderator_id ?? "Unassigned"}</dd>
        </div>
        <div>
          <dt>Created by moderator ID</dt>
          <dd>{caseItem.created_by_moderator_id}</dd>
        </div>
        <div>
          <dt>Created</dt>
          <dd>
            <time dateTime={caseItem.created_at}>
              {formatCaseTimestamp(caseItem.created_at)}
            </time>
          </dd>
        </div>
        <div>
          <dt>Updated</dt>
          <dd>
            <time dateTime={caseItem.updated_at}>
              {formatCaseTimestamp(caseItem.updated_at)}
            </time>
          </dd>
        </div>
      </dl>
      <div className="report-summary__description">
        <h3>Description</h3>
        <p>{caseItem.description ?? "No description"}</p>
      </div>
    </section>
  );
}
