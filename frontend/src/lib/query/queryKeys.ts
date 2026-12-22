import type { ReportStatus } from "../../features/reports/types/report";

const reportsAll = ["reports"] as const;
const reportLists = [...reportsAll, "list"] as const;
const reportDetails = [...reportsAll, "detail"] as const;

const usersAll = ["users"] as const;
const userDetails = [...usersAll, "detail"] as const;

const investigationAll = ["investigation"] as const;

const casesAll = ["cases"] as const;
const caseLists = [...casesAll, "list"] as const;
const caseDetails = [...casesAll, "detail"] as const;

export const queryKeys = {
  reports: {
    all: reportsAll,
    lists: () => reportLists,
    list: (status?: ReportStatus) =>
      [...reportLists, { status }] as const,
    details: () => reportDetails,
    detail: (reportId: number) =>
      [...reportDetails, reportId] as const,
  },

  users: {
    all: usersAll,
    details: () => userDetails,
    detail: (userId: number) =>
      [...userDetails, userId] as const,
  },

  investigation: {
    all: investigationAll,
    notes: (reportId: number) =>
      [...investigationAll, "notes", reportId] as const,
    evidence: (reportId: number) =>
      [...investigationAll, "evidence", reportId] as const,
  },

  cases: {
    all: casesAll,
    lists: () => caseLists,
    list: () => caseLists,
    details: () => caseDetails,
    detail: (caseId: number) =>
      [...caseDetails, caseId] as const,
    events: (caseId: number) =>
      [...casesAll, "events", caseId] as const,
  },
};
