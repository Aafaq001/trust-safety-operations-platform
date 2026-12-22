export const REPORT_STATUSES = [
  "pending",
  "under_review",
  "resolved",
  "dismissed",
] as const;

export type ReportStatus = (typeof REPORT_STATUSES)[number];

export interface Report {
  id: number;
  reporter_id: number;
  reported_user_id: number;
  category: string;
  description: string;
  severity: string;
  status: ReportStatus;
  assigned_moderator_id: number | null;
  created_at: string;
}

export function isReportStatus(value: unknown): value is ReportStatus {
  return (
    typeof value === "string" &&
    (REPORT_STATUSES as readonly string[]).includes(value)
  );
}
