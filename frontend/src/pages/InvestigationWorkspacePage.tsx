import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { PageHeader } from "../components/layout/PageHeader";
import { ReportSelector } from "../features/investigation/components/ReportSelector";
import { SelectedReportPanel } from "../features/investigation/components/SelectedReportPanel";
import { parseEntityId } from "../lib/api/identifiers";

export function InvestigationWorkspacePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawReportId = searchParams.get("report_id");
  const selectedReportId = parseEntityId(rawReportId ?? undefined);

  useEffect(() => {
    if (rawReportId !== null && selectedReportId === null) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("report_id");
      setSearchParams(nextParams, { replace: true });
    }
  }, [rawReportId, selectedReportId, searchParams, setSearchParams]);

  function handleSelect(reportId: number | null): void {
    const nextParams = new URLSearchParams(searchParams);
    if (reportId === null) {
      nextParams.delete("report_id");
    } else {
      nextParams.set("report_id", String(reportId));
    }
    setSearchParams(nextParams);
  }

  return (
    <>
      <PageHeader
        title="Investigation Workspace"
        description="Inspect a report's investigation notes and evidence."
      />
      <div className="workspace-layout">
        <ReportSelector
          selectedReportId={selectedReportId}
          onSelect={handleSelect}
        />
        {selectedReportId === null ? (
          <section
            className="empty-state"
            aria-label="No report selected"
          >
            <h2>No report selected</h2>
            <p>
              Select a report above to inspect its investigation notes and
              evidence.
            </p>
          </section>
        ) : (
          <SelectedReportPanel reportId={selectedReportId} />
        )}
      </div>
    </>
  );
}
