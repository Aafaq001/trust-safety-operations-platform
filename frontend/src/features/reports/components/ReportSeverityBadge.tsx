import { getSeverityPresentation } from "../utils/reportPresentation";

interface ReportSeverityBadgeProps {
  severity: string;
}

export function ReportSeverityBadge({ severity }: ReportSeverityBadgeProps) {
  const { label, tone } = getSeverityPresentation(severity);
  return <span className={`badge badge--${tone}`}>{label}</span>;
}
