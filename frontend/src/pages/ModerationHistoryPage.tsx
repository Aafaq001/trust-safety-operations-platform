import { PageHeader } from "../components/layout/PageHeader";
import { EmptyState } from "../components/ui/EmptyState";

export function ModerationHistoryPage() {
  return (
    <>
      <PageHeader
        title="Moderation History"
        description="Review moderation decisions and recorded action history."
      />
      <EmptyState
        title="Moderation history pending implementation"
        description="This page is awaiting its feature implementation. Moderation decisions, reasons, and action history will be displayed once the moderation workflow is implemented."
      />
    </>
  );
}
