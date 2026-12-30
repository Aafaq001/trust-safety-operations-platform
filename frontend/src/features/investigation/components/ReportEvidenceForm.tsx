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

interface EvidenceFieldErrors {
  evidenceType?: string;
  reference?: string;
  description?: string;
}

export function ReportEvidenceForm({ reportId }: { reportId: number }) {
  const [evidenceType, setEvidenceType] = useState<EvidenceType | "">("");
  const [reference, setReference] = useState("");
  const [description, setDescription] = useState("");
  const [fieldErrors, setFieldErrors] = useState<EvidenceFieldErrors>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const createEvidence = useCreateReportEvidence();

  function clearFieldError(field: keyof EvidenceFieldErrors) {
    setFieldErrors((current) => {
      if (!current[field]) {
        return current;
      }
      return { ...current, [field]: undefined };
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (createEvidence.isPending) {
      return;
    }

    setFieldErrors({});
    setErrorMessage(null);
    setSuccessMessage(null);

    const validationErrors: EvidenceFieldErrors = {};
    if (!evidenceType) {
      validationErrors.evidenceType = "Select an evidence type.";
    }
    if (reference.trim() === "") {
      validationErrors.reference = "Enter an evidence reference.";
    }
    if (description.trim() === "") {
      validationErrors.description = "Enter an evidence description.";
    }

    if (
      !evidenceType ||
      reference.trim() === "" ||
      description.trim() === ""
    ) {
      setFieldErrors(validationErrors);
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
      {createEvidence.isPending ? (
        <p
          id="report-evidence-pending"
          className="record-section__state"
          role="status"
          aria-live="polite"
        >
          Adding evidence...
        </p>
      ) : null}

      <div className="form-field">
        <label htmlFor="report-evidence-type">Evidence type</label>
        <select
          id="report-evidence-type"
          name="evidence_type"
          required
          value={evidenceType}
          onChange={(event) => {
            setEvidenceType(event.target.value as EvidenceType | "");
            clearFieldError("evidenceType");
          }}
          aria-invalid={fieldErrors.evidenceType ? true : undefined}
          aria-describedby={
            fieldErrors.evidenceType ? "report-evidence-type-error" : undefined
          }
        >
          <option value="">Select evidence type</option>
          {EVIDENCE_TYPE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {fieldErrors.evidenceType ? (
          <p
            id="report-evidence-type-error"
            className="form-field__error"
            role="alert"
          >
            {fieldErrors.evidenceType}
          </p>
        ) : null}
      </div>

      <div className="form-field">
        <label htmlFor="report-evidence-reference">Reference</label>
        <input
          id="report-evidence-reference"
          name="reference"
          type="text"
          required
          value={reference}
          onChange={(event) => {
            setReference(event.target.value);
            clearFieldError("reference");
          }}
          aria-invalid={fieldErrors.reference ? true : undefined}
          aria-describedby={
            fieldErrors.reference ? "report-evidence-reference-error" : undefined
          }
        />
        {fieldErrors.reference ? (
          <p
            id="report-evidence-reference-error"
            className="form-field__error"
            role="alert"
          >
            {fieldErrors.reference}
          </p>
        ) : null}
      </div>

      <div className="form-field">
        <label htmlFor="report-evidence-description">Description</label>
        <textarea
          id="report-evidence-description"
          name="description"
          rows={3}
          required
          value={description}
          onChange={(event) => {
            setDescription(event.target.value);
            clearFieldError("description");
          }}
          aria-invalid={fieldErrors.description ? true : undefined}
          aria-describedby={
            fieldErrors.description
              ? "report-evidence-description-error"
              : undefined
          }
        />
        {fieldErrors.description ? (
          <p
            id="report-evidence-description-error"
            className="form-field__error"
            role="alert"
          >
            {fieldErrors.description}
          </p>
        ) : null}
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
