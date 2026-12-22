import { createBrowserRouter } from "react-router-dom";
import type { RouteObject } from "react-router-dom";
import { AppShell } from "../components/layout/AppShell";
import { ProtectedRoute } from "../features/auth/components/ProtectedRoute";
import { LoginPage } from "../features/auth/pages/LoginPage";
import { CaseDetailsPage } from "../pages/CaseDetailsPage";
import { CaseManagementPage } from "../pages/CaseManagementPage";
import { DashboardPage } from "../pages/DashboardPage";
import { InvestigationWorkspacePage } from "../pages/InvestigationWorkspacePage";
import { ModerationHistoryPage } from "../pages/ModerationHistoryPage";
import { NotFoundPage } from "../pages/NotFoundPage";
import { ReportDetailsPage } from "../pages/ReportDetailsPage";
import { ReportQueuePage } from "../pages/ReportQueuePage";

export const appRoutes: RouteObject[] = [
  { path: "/login", element: <LoginPage /> },
  {
    element: <ProtectedRoute />,
    children: [
      {
        path: "/",
        element: <AppShell />,
        children: [
          { index: true, element: <DashboardPage /> },
          { path: "reports", element: <ReportQueuePage /> },
          { path: "reports/:reportId", element: <ReportDetailsPage /> },
          { path: "investigations", element: <InvestigationWorkspacePage /> },
          { path: "cases", element: <CaseManagementPage /> },
          { path: "cases/:caseId", element: <CaseDetailsPage /> },
          { path: "moderation", element: <ModerationHistoryPage /> },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(appRoutes);
}
