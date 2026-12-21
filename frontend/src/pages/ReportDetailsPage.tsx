import { useParams } from "react-router-dom";
import { PageHeader } from "../components/layout/PageHeader";
import { EmptyState } from "../components/ui/EmptyState";

export function ReportDetailsPage() {
  const { reportId } = useParams<{ reportId: string }>();

  return (
    <>
      <PageHeader
        title="Report Details"
        description="Inspect an individual report and its workflow state."
      />
      <EmptyState
        title="Report details pending implementation"
        description={`This page is awaiting its feature implementation. No backend report data is loaded for route parameter "${reportId ?? "unknown"}".`}
      />
    </>
  );
}
