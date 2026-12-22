import { isValidEntityId } from "../../../lib/api/identifiers";
import { isRecord } from "../../../lib/api/validation";
import { formatSafeTimestamp } from "../../../lib/format/timestamp";
import type { BadgeTone } from "../../reports/utils/reportPresentation";
import { isCasePriority, isCaseStatus } from "../types/case";
import type {
  CaseEvent,
  CasePriority,
  CaseStatus,
} from "../types/case";

export const CASE_STATUS_LABELS: Record<CaseStatus, string> = {
  open: "Open",
  investigating: "Investigating",
  pending_review: "Pending review",
  resolved: "Resolved",
  closed: "Closed",
};

export const CASE_STATUS_TONES: Record<CaseStatus, BadgeTone> = {
  open: "info",
  investigating: "info",
  pending_review: "warning",
  resolved: "success",
  closed: "neutral",
};

export const CASE_PRIORITY_LABELS: Record<CasePriority, string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
  critical: "Critical",
};

export const CASE_PRIORITY_TONES: Record<CasePriority, BadgeTone> = {
  low: "neutral",
  normal: "info",
  high: "warning",
  critical: "danger",
};

const CASE_EVENT_TYPE_LABELS: Record<string, string> = {
  case_created: "Case created",
  report_added: "Report added",
  case_assigned: "Case assigned",
  case_unassigned: "Case unassigned",
  status_changed: "Status changed",
  priority_changed: "Priority changed",
};

export interface CaseEventDetail {
  label: string;
  value: string;
}

export function getCaseStatusPresentation(status: CaseStatus): {
  label: string;
  tone: BadgeTone;
} {
  return {
    label: CASE_STATUS_LABELS[status],
    tone: CASE_STATUS_TONES[status],
  };
}

export function getCasePriorityPresentation(priority: CasePriority): {
  label: string;
  tone: BadgeTone;
} {
  return {
    label: CASE_PRIORITY_LABELS[priority],
    tone: CASE_PRIORITY_TONES[priority],
  };
}

export function formatCaseTimestamp(value: string): string {
  return formatSafeTimestamp(value);
}

export function deriveAssociatedReportIds(
  events: readonly CaseEvent[],
): number[] {
  const reportIds: number[] = [];
  const seen = new Set<number>();

  for (const event of events) {
    if (event.event_type !== "report_added") {
      continue;
    }
    if (!isRecord(event.details)) {
      continue;
    }
    const reportId = event.details.report_id;
    if (!isValidEntityId(reportId) || seen.has(reportId)) {
      continue;
    }
    seen.add(reportId);
    reportIds.push(reportId);
  }

  return reportIds;
}

export function getCaseEventTypeLabel(eventType: string): string {
  const known = CASE_EVENT_TYPE_LABELS[eventType];
  if (known) {
    return known;
  }
  const humanized = eventType
    .trim()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
  if (!humanized) {
    return "Unknown event";
  }
  return `${humanized.charAt(0).toUpperCase()}${humanized.slice(1)}`;
}

function formatModeratorDetail(value: unknown): string {
  if (value === null) {
    return "Unassigned";
  }
  if (isValidEntityId(value)) {
    return String(value);
  }
  return "Unavailable";
}

function formatStatusDetail(value: unknown): string {
  return isCaseStatus(value) ? CASE_STATUS_LABELS[value] : "Unavailable";
}

function formatPriorityDetail(value: unknown): string {
  return isCasePriority(value) ? CASE_PRIORITY_LABELS[value] : "Unavailable";
}

function formatTitleDetail(value: unknown): string {
  if (typeof value === "string" && value.trim() !== "") {
    return value;
  }
  return "Unavailable";
}

function formatReportIdDetail(value: unknown): string {
  return isValidEntityId(value) ? String(value) : "Unavailable";
}

export function describeCaseEvent(
  event: Pick<CaseEvent, "event_type" | "details">,
): CaseEventDetail[] {
  const details = isRecord(event.details) ? event.details : {};

  switch (event.event_type) {
    case "case_created":
      return [
        { label: "Title", value: formatTitleDetail(details.title) },
        { label: "Status", value: formatStatusDetail(details.status) },
        { label: "Priority", value: formatPriorityDetail(details.priority) },
      ];
    case "report_added":
      return [
        {
          label: "Report ID",
          value: formatReportIdDetail(details.report_id),
        },
      ];
    case "case_assigned":
    case "case_unassigned":
      return [
        {
          label: "Previous assigned moderator ID",
          value: formatModeratorDetail(
            details.previous_assigned_moderator_id,
          ),
        },
        {
          label: "Assigned moderator ID",
          value: formatModeratorDetail(details.assigned_moderator_id),
        },
      ];
    case "status_changed":
      return [
        {
          label: "Previous status",
          value: formatStatusDetail(details.previous_status),
        },
        {
          label: "New status",
          value: formatStatusDetail(details.new_status),
        },
      ];
    case "priority_changed":
      return [
        {
          label: "Previous priority",
          value: formatPriorityDetail(details.previous_priority),
        },
        {
          label: "New priority",
          value: formatPriorityDetail(details.new_priority),
        },
      ];
    default:
      return [];
  }
}
