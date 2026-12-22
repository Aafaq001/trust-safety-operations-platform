import { describe, expect, it } from "vitest";
import {
  countCasesByPriority,
  countCasesByStatus,
  countReportsByStatus,
  getCaseSummaryMetrics,
  getRecentCases,
  getRecentReports,
  getReportSummaryMetrics,
} from "../features/dashboard/utils/dashboardMetrics";
import { makeCase, makeReport } from "./testFixtures";

describe("dashboardMetrics", () => {
  it("counts reports across every status and derives report summary metrics", () => {
    const reports = [
      makeReport({ id: 1, status: "pending" }),
      makeReport({ id: 2, status: "pending" }),
      makeReport({ id: 3, status: "under_review" }),
      makeReport({ id: 4, status: "resolved" }),
      makeReport({ id: 5, status: "dismissed" }),
      makeReport({ id: 6, status: "pending" }),
    ];

    expect(countReportsByStatus(reports)).toEqual({
      pending: 3,
      under_review: 1,
      resolved: 1,
      dismissed: 1,
    });
    expect(getReportSummaryMetrics(reports)).toEqual({
      totalReports: 6,
      pendingReports: 3,
      underReviewReports: 1,
      resolvedReports: 1,
      dismissedReports: 1,
    });
  });

  it("returns zero report counts only when the successful report list is empty", () => {
    expect(countReportsByStatus([])).toEqual({
      pending: 0,
      under_review: 0,
      resolved: 0,
      dismissed: 0,
    });
    expect(getReportSummaryMetrics([])).toEqual({
      totalReports: 0,
      pendingReports: 0,
      underReviewReports: 0,
      resolvedReports: 0,
      dismissedReports: 0,
    });
  });

  it("counts cases across every status and priority", () => {
    const cases = [
      makeCase({ id: 1, status: "open", priority: "low" }),
      makeCase({ id: 2, status: "open", priority: "high" }),
      makeCase({ id: 3, status: "investigating", priority: "critical" }),
      makeCase({ id: 4, status: "pending_review", priority: "normal" }),
      makeCase({ id: 5, status: "resolved", priority: "low" }),
      makeCase({ id: 6, status: "closed", priority: "critical" }),
    ];

    expect(countCasesByStatus(cases)).toEqual({
      open: 2,
      investigating: 1,
      pending_review: 1,
      resolved: 1,
      closed: 1,
    });
    expect(countCasesByPriority(cases)).toEqual({
      low: 2,
      normal: 1,
      high: 1,
      critical: 2,
    });
    expect(getCaseSummaryMetrics(cases)).toEqual({
      openCases: 2,
      activeInvestigations: 1,
      criticalPriorityCases: 2,
    });
  });

  it("does not equate resolved cases with resolved reports", () => {
    const resolvedCase = makeCase({ status: "resolved", priority: "low" });

    expect(getCaseSummaryMetrics([resolvedCase])).toEqual({
      openCases: 0,
      activeInvestigations: 0,
      criticalPriorityCases: 0,
    });
    expect(getReportSummaryMetrics([])).toEqual({
      totalReports: 0,
      pendingReports: 0,
      underReviewReports: 0,
      resolvedReports: 0,
      dismissedReports: 0,
    });
  });

  it("sorts recent reports newest first on a copied array with deterministic ties", () => {
    const original = [
      makeReport({ id: 1, created_at: "2026-08-10T09:00:00Z" }),
      makeReport({ id: 2, created_at: "2026-08-12T09:00:00Z" }),
      makeReport({ id: 3, created_at: "2026-08-12T09:00:00Z" }),
      makeReport({ id: 4, created_at: "not-a-timestamp" }),
      makeReport({ id: 5, created_at: "2026-08-14T09:00:00Z" }),
      makeReport({ id: 6, created_at: "2026-08-11T09:00:00Z" }),
      makeReport({ id: 7, created_at: "2026-08-13T09:00:00Z" }),
    ];

    const recent = getRecentReports(original);

    expect(recent.map((report) => report.id)).toEqual([5, 7, 3, 2, 6]);
    expect(original.map((report) => report.id)).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);
    expect(recent).not.toBe(original);
  });

  it("places reports with invalid timestamps after valid records and respects a custom limit", () => {
    const original = [
      makeReport({ id: 10, created_at: "" }),
      makeReport({ id: 11, created_at: "2026-08-10T09:00:00Z" }),
      makeReport({ id: 12, created_at: "invalid-date" }),
    ];

    const recent = getRecentReports(original, 4);

    expect(recent.map((report) => report.id)).toEqual([11, 12, 10]);
    expect(getRecentReports(original, 2).map((report) => report.id)).toEqual([
      11, 12,
    ]);
    expect(getRecentReports(original, 0)).toEqual([]);
  });

  it("sorts recent cases newest first on a copied array with deterministic ties", () => {
    const original = [
      makeCase({ id: 1, created_at: "2026-08-10T09:00:00Z" }),
      makeCase({ id: 2, created_at: "2026-08-12T09:00:00Z" }),
      makeCase({ id: 3, created_at: "2026-08-12T09:00:00Z" }),
      makeCase({ id: 4, created_at: "bad-timestamp" }),
      makeCase({ id: 5, created_at: "2026-08-15T09:00:00Z" }),
    ];

    const recent = getRecentCases(original);

    expect(recent.map((caseItem) => caseItem.id)).toEqual([5, 3, 2, 1, 4]);
    expect(original.map((caseItem) => caseItem.id)).toEqual([1, 2, 3, 4, 5]);
    expect(recent).not.toBe(original);
  });
});
