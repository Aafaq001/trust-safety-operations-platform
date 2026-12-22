import { getSafeTimestampMillis } from "../../../lib/format/timestamp";
import {
  CASE_PRIORITIES,
  CASE_STATUSES,
  type CasePriority,
  type CaseStatus,
  type InvestigationCase,
} from "../../cases/types/case";
import {
  REPORT_STATUSES,
  type Report,
  type ReportStatus,
} from "../../reports/types/report";

export interface ReportSummaryMetrics {
  totalReports: number;
  pendingReports: number;
  underReviewReports: number;
  resolvedReports: number;
  dismissedReports: number;
}

export interface CaseSummaryMetrics {
  openCases: number;
  activeInvestigations: number;
  criticalPriorityCases: number;
}

export function countReportsByStatus(
  reports: readonly Report[],
): Record<ReportStatus, number> {
  const counts: Record<ReportStatus, number> = {
    pending: 0,
    under_review: 0,
    resolved: 0,
    dismissed: 0,
  };
  for (const status of REPORT_STATUSES) {
    counts[status] = 0;
  }
  for (const report of reports) {
    counts[report.status] += 1;
  }
  return counts;
}

export function getReportSummaryMetrics(
  reports: readonly Report[],
): ReportSummaryMetrics {
  const byStatus = countReportsByStatus(reports);
  return {
    totalReports: reports.length,
    pendingReports: byStatus.pending,
    underReviewReports: byStatus.under_review,
    resolvedReports: byStatus.resolved,
    dismissedReports: byStatus.dismissed,
  };
}

export function countCasesByStatus(
  cases: readonly InvestigationCase[],
): Record<CaseStatus, number> {
  const counts: Record<CaseStatus, number> = {
    open: 0,
    investigating: 0,
    pending_review: 0,
    resolved: 0,
    closed: 0,
  };
  for (const status of CASE_STATUSES) {
    counts[status] = 0;
  }
  for (const caseItem of cases) {
    counts[caseItem.status] += 1;
  }
  return counts;
}

export function countCasesByPriority(
  cases: readonly InvestigationCase[],
): Record<CasePriority, number> {
  const counts: Record<CasePriority, number> = {
    low: 0,
    normal: 0,
    high: 0,
    critical: 0,
  };
  for (const priority of CASE_PRIORITIES) {
    counts[priority] = 0;
  }
  for (const caseItem of cases) {
    counts[caseItem.priority] += 1;
  }
  return counts;
}

export function getCaseSummaryMetrics(
  cases: readonly InvestigationCase[],
): CaseSummaryMetrics {
  const byStatus = countCasesByStatus(cases);
  const byPriority = countCasesByPriority(cases);
  return {
    openCases: byStatus.open,
    activeInvestigations: byStatus.investigating,
    criticalPriorityCases: byPriority.critical,
  };
}

function getRecentRecords<T extends { id: number; created_at: string }>(
  records: readonly T[],
  limit: number,
): T[] {
  if (limit <= 0) {
    return [];
  }
  return [...records]
    .sort((first, second) => {
      const firstTime = getSafeTimestampMillis(first.created_at);
      const secondTime = getSafeTimestampMillis(second.created_at);
      if (firstTime !== secondTime) {
        return secondTime - firstTime;
      }
      return second.id - first.id;
    })
    .slice(0, limit);
}

export function getRecentReports(
  reports: readonly Report[],
  limit = 5,
): Report[] {
  return getRecentRecords(reports, limit);
}

export function getRecentCases(
  cases: readonly InvestigationCase[],
  limit = 5,
): InvestigationCase[] {
  return getRecentRecords(cases, limit);
}
