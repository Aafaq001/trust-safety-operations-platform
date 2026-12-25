import type { InvestigationCase } from "../types/case";
import { CaseAssignmentForm } from "./CaseAssignmentForm";
import { CasePriorityForm } from "./CasePriorityForm";
import { CaseStatusForm } from "./CaseStatusForm";

export function CaseOperationsPanel({
  caseItem,
}: {
  caseItem: InvestigationCase;
}) {
  return (
    <section
      className="record-section case-operations"
      aria-labelledby="case-operations-title"
    >
      <h2 id="case-operations-title">Case operations</h2>
      <p className="record-section__description">
        Manage case assignment, status, and priority. The server enforces
        permissions and allowed status transitions.
      </p>
      <div className="case-operations__forms">
        <CaseAssignmentForm caseItem={caseItem} />
        <CaseStatusForm caseItem={caseItem} />
        <CasePriorityForm caseItem={caseItem} />
      </div>
    </section>
  );
}
