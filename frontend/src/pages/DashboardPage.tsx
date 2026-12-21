import { PageHeader } from "../components/layout/PageHeader";
import { EmptyState } from "../components/ui/EmptyState";

export function DashboardPage() {
  return (
    <>
      <PageHeader
        title="Operations Dashboard"
        description="Entry point for Trust & Safety operations."
      />
      <EmptyState
        title="Dashboard pending implementation"
        description="This page is awaiting its feature implementation. Operational summaries and navigation to active work will be added in a later frontend milestone."
      />
    </>
  );
}
