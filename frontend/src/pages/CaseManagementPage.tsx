import { PageHeader } from "../components/layout/PageHeader";
import { EmptyState } from "../components/ui/EmptyState";

export function CaseManagementPage() {
  return (
    <>
      <PageHeader
        title="Case Management"
        description="Track investigation cases, assignments, and status."
      />
      <EmptyState
        title="Case management pending implementation"
        description="This page is awaiting its feature implementation. Case lists, assignment controls, priority, and status updates will be added once the case workflow is implemented."
      />
    </>
  );
}
