import { useParams } from "react-router-dom";
import { PageHeader } from "../components/layout/PageHeader";
import { EmptyState } from "../components/ui/EmptyState";

export function CaseDetailsPage() {
  const { caseId } = useParams<{ caseId: string }>();

  return (
    <>
      <PageHeader
        title="Case Details"
        description="Inspect a single case and its associated reports."
      />
      <EmptyState
        title="Case details pending implementation"
        description={`This page is awaiting its feature implementation. No backend case data is loaded for route parameter "${caseId ?? "unknown"}".`}
      />
    </>
  );
}
