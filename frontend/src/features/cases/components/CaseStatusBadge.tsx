import type { CaseStatus } from "../types/case";
import { getCaseStatusPresentation } from "../utils/casePresentation";

export function CaseStatusBadge({ status }: { status: CaseStatus }) {
  const { label, tone } = getCaseStatusPresentation(status);
  return (
    <span className={`badge badge--${tone}`} data-status={status}>
      {label}
    </span>
  );
}
