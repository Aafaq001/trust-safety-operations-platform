import type { ReportStatus } from "../../features/reports/types/report";

const reportsAll = ["reports"] as const;
const reportLists = [...reportsAll, "list"] as const;
const reportDetails = [...reportsAll, "detail"] as const;

const usersAll = ["users"] as const;
const userDetails = [...usersAll, "detail"] as const;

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
};
