import { useState } from "react";
import type { FormEvent } from "react";
import { useCreateReportEvidence } from "../hooks/useCreateReportEvidence";
import type { EvidenceType } from "../types/investigation";
import { EVIDENCE_TYPE_OPTIONS } from "../utils/evidencePresentation";
import { getInvestigationWriteErrorMessage } from "../utils/investigationWriteErrors";

const EVIDENCE_ERROR_MESSAGES = {
  forbidden: "You are not permitted to add evidence to this report.",
  conflict:
    "The evidence reference conflicts with the current state of the report. Refresh the workspace and try again.",
  validation:
    "The evidence reference could not be validated. Check the entered information and try again.",
  fallback: "The evidence reference could not be added. Please try again.",
};

export function ReportEvidenceForm({ reportId }: { reportId: number }) {
  const [evidenceType, setEvidenceType] = useState<EvidenceType | "">("");
  const [reference, setReference] = useState("");
  const [description, setDescription] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const createEvidence = useCreateReportEvidence();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (createEvidence.isPending) {
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);

    if (!evidenceType) {
      setErrorMessage("Select an evidence type.");
      return;
    }
    if (reference.trim() === "") {
      setErrorMessage("Enter an evidence reference.");
      return;
    }
    if (description.trim() === "") {
      setErrorMessage("Enter an evidence description.");
      return;
    }

    try {
      await createEvidence.mutateAsync({
        reportId,
        request: {
          evidence_type: evidenceType,
          reference,
          description,
        },
      });
      setEvidenceType("");
      setReference("");
      setDescription("");
      setSuccessMessage(`Evidence added to report ${reportId}.`);
    } catch (error) {
      setErrorMessage(
        getInvestigationWriteErrorMessage(error, EVIDENCE_ERROR_MESSAGES),
      );
    }
  }

  return (
    <form
      className="record-write"
      onSubmit={handleSubmit}
      noValidate
      aria-busy={createEvidence.isPending}
      aria-label={`Add evidence to report ${reportId}`}
    >
      <h3>Add evidence reference</h3>
      <p className="record-write__target">
        Adding an evidence reference to report {reportId}.
      </p>

      {errorMessage ? (
        <p id="report-evidence-error" className="form-error" role="alert">
          {errorMessage}
        </p>
      ) : null}
      {successMessage ? (
        <p
          id="report-evidence-success"
          className="form-success"
          role="status"
          aria-live="polite"
        >
          {successMessage}
        </p>
      ) : null}

      <div className="form-field">
        <label htmlFor="report-evidence-type">Evidence type</label>
        <select
          id="report-evidence-type"
          name="evidence_type"
          required
          value={evidenceType}
          onChange={(event) =>
            setEvidenceType(event.target.value as EvidenceType | "")
          }
          aria-invalid={errorMessage ? true : undefined}
          aria-describedby={errorMessage ? "report-evidence-error" : undefined}
        >
          <option value="">Select evidence type</option>
          {EVIDENCE_TYPE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      <div className="form-field">
        <label htmlFor="report-evidence-reference">Reference</label>
        <input
          id="report-evidence-reference"
          name="reference"
          type="text"
          required
          value={reference}
          onChange={(event) => setReference(event.target.value)}
          aria-invalid={errorMessage ? true : undefined}
          aria-describedby={errorMessage ? "report-evidence-error" : undefined}
        />
      </div>

      <div className="form-field">
        <label htmlFor="report-evidence-description">Description</label>
        <textarea
          id="report-evidence-description"
          name="description"
          rows={3}
          required
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          aria-invalid={errorMessage ? true : undefined}
          aria-describedby={errorMessage ? "report-evidence-error" : undefined}
        />
      </div>

      <button
        type="submit"
        className="button-primary"
        disabled={createEvidence.isPending}
      >
        {createEvidence.isPending ? "Adding evidence..." : "Add evidence"}
      </button>
    </form>
  );
}
