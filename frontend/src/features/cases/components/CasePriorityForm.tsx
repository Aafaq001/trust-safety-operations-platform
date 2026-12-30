import { useState } from "react";
import type { FormEvent } from "react";
import { useUpdateCasePriority } from "../hooks/useUpdateCasePriority";
import { CASE_PRIORITIES } from "../types/case";
import type { CasePriority, InvestigationCase } from "../types/case";
import { CASE_PRIORITY_LABELS } from "../utils/casePresentation";
import { getCaseWriteErrorMessage } from "../utils/caseWriteErrors";
import { CasePriorityBadge } from "./CasePriorityBadge";

const PRIORITY_UPDATE_ERROR_MESSAGES = {
  forbidden: "You are not permitted to update this case's priority.",
  conflict:
    "The requested priority change conflicts with the case's current state. Refresh the case and try again.",
  validation:
    "The selected priority could not be validated. Choose a priority and try again.",
  fallback: "The case priority could not be updated. Please try again.",
  notFound: "The case could not be found. Refresh and try again.",
};

export function CasePriorityForm({
  caseItem,
}: {
  caseItem: InvestigationCase;
}) {
  const caseId = caseItem.id;
  const [selectedPriority, setSelectedPriority] = useState<CasePriority>(
    caseItem.priority,
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const updatePriority = useUpdateCasePriority();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (updatePriority.isPending) {
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const updatedCase = await updatePriority.mutateAsync({
        caseId,
        request: { priority: selectedPriority },
      });
      setSelectedPriority(updatedCase.priority);
      setSuccessMessage(
        `Case ${caseId} priority updated to ${CASE_PRIORITY_LABELS[updatedCase.priority]}.`,
      );
    } catch (error) {
      setErrorMessage(
        getCaseWriteErrorMessage(error, PRIORITY_UPDATE_ERROR_MESSAGES),
      );
    }
  }

  return (
    <form
      className="record-write"
      onSubmit={handleSubmit}
      noValidate
      aria-busy={updatePriority.isPending}
      aria-label={`Update priority for case ${caseId}`}
    >
      <h3>Update priority</h3>
      <p className="record-write__target">
        Current priority:{" "}
        <CasePriorityBadge priority={caseItem.priority} />
      </p>

      {errorMessage ? (
        <p id="case-priority-error" className="form-error" role="alert">
          {errorMessage}
        </p>
      ) : null}
      {successMessage ? (
        <p
          id="case-priority-success"
          className="form-success"
          role="status"
          aria-live="polite"
        >
          {successMessage}
        </p>
      ) : null}
      {updatePriority.isPending ? (
        <p
          id="case-priority-pending"
          className="record-section__state"
          role="status"
          aria-live="polite"
        >
          Updating priority...
        </p>
      ) : null}

      <div className="form-field">
        <label htmlFor="case-priority-select">New priority</label>
        <select
          id="case-priority-select"
          name="priority"
          required
          value={selectedPriority}
          disabled={updatePriority.isPending}
          onChange={(event) => {
            setSelectedPriority(event.target.value as CasePriority);
            setErrorMessage(null);
            setSuccessMessage(null);
          }}
        >
          {CASE_PRIORITIES.map((priority) => (
            <option key={priority} value={priority}>
              {CASE_PRIORITY_LABELS[priority]}
            </option>
          ))}
        </select>
      </div>

      <button
        type="submit"
        className="button-primary"
        disabled={updatePriority.isPending}
      >
        {updatePriority.isPending ? "Updating priority..." : "Update priority"}
      </button>
    </form>
  );
}
