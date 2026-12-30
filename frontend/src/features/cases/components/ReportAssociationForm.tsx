import { useState } from "react";
import type { FormEvent } from "react";
import { parseEntityId } from "../../../lib/api/identifiers";
import { useAddReportToCase } from "../hooks/useAddReportToCase";
import { getCaseWriteErrorMessage } from "../utils/caseWriteErrors";

const REPORT_ASSOCIATION_ERROR_MESSAGES = {
  forbidden: "You are not permitted to associate reports with this case.",
  conflict:
    "This report is already associated with the case or conflicts with its current state. Refresh the activity and try again.",
  validation:
    "The report association could not be validated. Check the entered report ID and try again.",
  fallback: "The report could not be associated with this case. Please try again.",
};

export function ReportAssociationForm({ caseId }: { caseId: number }) {
  const [reportIdInput, setReportIdInput] = useState("");
  const [reportIdError, setReportIdError] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const addReport = useAddReportToCase();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (addReport.isPending) {
      return;
    }

    setReportIdError(null);
    setErrorMessage(null);
    setSuccessMessage(null);

    const parsedReportId = parseEntityId(reportIdInput);
    if (parsedReportId === null) {
      setReportIdError(
        reportIdInput.trim() === ""
          ? "Enter a report ID."
          : "Enter a positive whole-number report ID.",
      );
      return;
    }

    try {
      await addReport.mutateAsync({
        caseId,
        request: { report_id: parsedReportId },
      });
      setReportIdInput("");
      setSuccessMessage(
        `Report ${parsedReportId} associated with case ${caseId}.`,
      );
    } catch (error) {
      setErrorMessage(
        getCaseWriteErrorMessage(error, REPORT_ASSOCIATION_ERROR_MESSAGES),
      );
    }
  }

  return (
    <section
      className="record-section"
      aria-labelledby="report-association-heading"
    >
      <h2 id="report-association-heading">Associate report</h2>
      <p className="record-section__description">
        Link an existing report to this case by its report ID. The association
        appears in the case activity after the server confirms it.
      </p>

      <form
        className="record-write"
        onSubmit={handleSubmit}
        noValidate
        aria-busy={addReport.isPending}
        aria-label={`Associate report with case ${caseId}`}
      >
        <p className="record-write__target">
          Associating a report with case {caseId}.
        </p>

        {errorMessage ? (
          <p id="report-association-error" className="form-error" role="alert">
            {errorMessage}
          </p>
        ) : null}
        {successMessage ? (
          <p
            id="report-association-success"
            className="form-success"
            role="status"
            aria-live="polite"
          >
            {successMessage}
          </p>
        ) : null}
        {addReport.isPending ? (
          <p
            id="report-association-pending"
            className="record-section__state"
            role="status"
            aria-live="polite"
          >
            Associating report...
          </p>
        ) : null}

        <div className="form-field">
          <label htmlFor="report-association-report-id">Report ID</label>
          <input
            id="report-association-report-id"
            name="report_id"
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            required
            value={reportIdInput}
            onChange={(event) => {
              setReportIdInput(event.target.value);
              if (reportIdError) {
                setReportIdError(null);
              }
            }}
            aria-invalid={reportIdError ? true : undefined}
            aria-describedby={
              reportIdError ? "report-association-report-id-error" : undefined
            }
          />
          {reportIdError ? (
            <p
              id="report-association-report-id-error"
              className="form-field__error"
              role="alert"
            >
              {reportIdError}
            </p>
          ) : null}
        </div>

        <button
          type="submit"
          className="button-primary"
          disabled={addReport.isPending}
        >
          {addReport.isPending ? "Associating report..." : "Associate report"}
        </button>
      </form>
    </section>
  );
}
