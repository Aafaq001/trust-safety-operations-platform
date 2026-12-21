import { PageHeader } from "../components/layout/PageHeader";
import { EmptyState } from "../components/ui/EmptyState";

export function InvestigationWorkspacePage() {
  return (
    <>
      <PageHeader
        title="Investigation Workspace"
        description="Capture investigation notes, evidence, and linked reports."
      />
      <EmptyState
        title="Investigation workspace pending implementation"
        description="This page is awaiting its feature implementation. Investigation notes, evidence handling, and case association controls will be added in a later frontend milestone."
      />
    </>
  );
}
