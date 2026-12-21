import { PageHeader } from "../components/layout/PageHeader";
import { EmptyState } from "../components/ui/EmptyState";

export function ReportQueuePage() {
  return (
    <>
      <PageHeader
        title="Report Queue"
        description="Review incoming reports and track triage work."
      />
      <EmptyState
        title="Report queue pending implementation"
        description="This page is awaiting its feature implementation. Report listing, filtering, and queue actions will be added once the reports workflow is implemented."
      />
    </>
  );
}
