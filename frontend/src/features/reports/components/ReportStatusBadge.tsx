import type { ReportStatus } from "../types/report";
import {
  REPORT_STATUS_LABELS,
  REPORT_STATUS_TONES,
} from "../utils/reportPresentation";

interface ReportStatusBadgeProps {
  status: ReportStatus;
}

export function ReportStatusBadge({ status }: ReportStatusBadgeProps) {
  return (
    <span
      className={`badge badge--${REPORT_STATUS_TONES[status]}`}
      data-status={status}
    >
      {REPORT_STATUS_LABELS[status]}
    </span>
  );
}
