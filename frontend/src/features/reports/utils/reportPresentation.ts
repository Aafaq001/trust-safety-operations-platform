import type { ReportStatus } from "../types/report";

export type BadgeTone = "neutral" | "info" | "warning" | "success" | "danger";

export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  pending: "Pending",
  under_review: "Under review",
  resolved: "Resolved",
  dismissed: "Dismissed",
};

export const REPORT_STATUS_TONES: Record<ReportStatus, BadgeTone> = {
  pending: "warning",
  under_review: "info",
  resolved: "success",
  dismissed: "neutral",
};

const SEVERITY_PRESENTATION: Record<string, { label: string; tone: BadgeTone }> = {
  low: { label: "Low", tone: "neutral" },
  medium: { label: "Medium", tone: "info" },
  high: { label: "High", tone: "warning" },
  critical: { label: "Critical", tone: "danger" },
};

export function getSeverityPresentation(severity: string): {
  label: string;
  tone: BadgeTone;
} {
  const normalized = severity.trim().toLowerCase();
  const known = SEVERITY_PRESENTATION[normalized];
  if (known) {
    return known;
  }
  const trimmed = severity.trim();
  return {
    label: trimmed ? trimmed : "Unknown",
    tone: "neutral",
  };
}

const timestampFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

export function formatTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return timestampFormatter.format(date);
}
