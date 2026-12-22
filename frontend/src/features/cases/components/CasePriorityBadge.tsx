import type { CasePriority } from "../types/case";
import { getCasePriorityPresentation } from "../utils/casePresentation";

export function CasePriorityBadge({ priority }: { priority: CasePriority }) {
  const { label, tone } = getCasePriorityPresentation(priority);
  return (
    <span className={`badge badge--${tone}`} data-priority={priority}>
      {label}
    </span>
  );
}
