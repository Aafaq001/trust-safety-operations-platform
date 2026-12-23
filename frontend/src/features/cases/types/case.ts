export const CASE_STATUSES = [
  "open",
  "investigating",
  "pending_review",
  "resolved",
  "closed",
] as const;

export type CaseStatus = (typeof CASE_STATUSES)[number];

export const CASE_PRIORITIES = [
  "low",
  "normal",
  "high",
  "critical",
] as const;

export type CasePriority = (typeof CASE_PRIORITIES)[number];

export interface InvestigationCaseCreate {
  title: string;
  description?: string | null;
  priority?: CasePriority;
}

export interface CaseReportCreate {
  report_id: number;
}

export interface CaseReport {
  id: number;
  case_id: number;
  report_id: number;
  added_by_moderator_id: number;
  added_at: string;
}

export interface CaseAssignmentUpdate {
  target_moderator_id: number;
}

export interface CaseStatusUpdate {
  status: CaseStatus;
}

export interface CasePriorityUpdate {
  priority: CasePriority;
}

export interface InvestigationCase {
  id: number;
  title: string;
  description: string | null;
  status: CaseStatus;
  priority: CasePriority;
  assigned_moderator_id: number | null;
  created_by_moderator_id: number;
  created_at: string;
  updated_at: string;
}

export interface CaseEvent {
  id: number;
  case_id: number;
  moderator_id: number;
  event_type: string;
  details: Record<string, unknown>;
  created_at: string;
}

export function isCaseStatus(value: unknown): value is CaseStatus {
  return (
    typeof value === "string" &&
    (CASE_STATUSES as readonly string[]).includes(value)
  );
}

export function isCasePriority(value: unknown): value is CasePriority {
  return (
    typeof value === "string" &&
    (CASE_PRIORITIES as readonly string[]).includes(value)
  );
}
