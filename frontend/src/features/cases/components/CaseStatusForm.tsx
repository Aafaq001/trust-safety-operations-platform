import { useState } from "react";
import type { FormEvent } from "react";
import { useUpdateCaseStatus } from "../hooks/useUpdateCaseStatus";
import { CASE_STATUSES } from "../types/case";
import type { CaseStatus, InvestigationCase } from "../types/case";
import { CASE_STATUS_LABELS } from "../utils/casePresentation";
import { getCaseWriteErrorMessage } from "../utils/caseWriteErrors";
import { CaseStatusBadge } from "./CaseStatusBadge";

const STATUS_UPDATE_ERROR_MESSAGES = {
  forbidden: "You are not permitted to update this case's status.",
  conflict:
    "The requested status change conflicts with the case's current state. Refresh the case and try again.",
  validation:
    "The selected status could not be validated. Choose a status and try again.",
  fallback: "The case status could not be updated. Please try again.",
  notFound: "The case could not be found. Refresh and try again.",
};

function requiresCloseConfirmation(
  status: CaseStatus,
  currentStatus: CaseStatus,
): boolean {
  return status === "closed" && currentStatus !== "closed";
}

export function CaseStatusForm({ caseItem }: { caseItem: InvestigationCase }) {
  const caseId = caseItem.id;
  const [selectedStatus, setSelectedStatus] = useState<CaseStatus>(
    caseItem.status,
  );
  const [isCloseConfirmationOpen, setIsCloseConfirmationOpen] =
    useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const updateStatus = useUpdateCaseStatus();

  async function submitStatus(status: CaseStatus) {
    if (updateStatus.isPending) {
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const updatedCase = await updateStatus.mutateAsync({
        caseId,
        request: { status },
      });
      setIsCloseConfirmationOpen(false);
      setSelectedStatus(updatedCase.status);
      setSuccessMessage(
        `Case ${caseId} status updated to ${CASE_STATUS_LABELS[updatedCase.status]}.`,
      );
    } catch (error) {
      setErrorMessage(
        getCaseWriteErrorMessage(error, STATUS_UPDATE_ERROR_MESSAGES),
      );
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (updateStatus.isPending) {
      return;
    }

    if (requiresCloseConfirmation(selectedStatus, caseItem.status)) {
      setIsCloseConfirmationOpen(true);
      return;
    }

    await submitStatus(selectedStatus);
  }

  function handleStatusChange(nextStatus: CaseStatus) {
    setSelectedStatus(nextStatus);
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsCloseConfirmationOpen(
      requiresCloseConfirmation(nextStatus, caseItem.status),
    );
  }

  function handleCancelClose() {
    setIsCloseConfirmationOpen(false);
    setSelectedStatus(caseItem.status);
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  async function handleConfirmClose() {
    await submitStatus("closed");
  }

  return (
    <form
      className="record-write"
      onSubmit={handleSubmit}
      noValidate
      aria-busy={updateStatus.isPending}
      aria-label={`Update status for case ${caseId}`}
    >
      <h3>Update status</h3>
      <p className="record-write__target">
        Current status: <CaseStatusBadge status={caseItem.status} />
      </p>

      {errorMessage ? (
        <p id="case-status-error" className="form-error" role="alert">
          {errorMessage}
        </p>
      ) : null}
      {successMessage ? (
        <p
          id="case-status-success"
          className="form-success"
          role="status"
          aria-live="polite"
        >
          {successMessage}
        </p>
      ) : null}
      {updateStatus.isPending ? (
        <p
          id="case-status-pending"
          className="record-section__state"
          role="status"
          aria-live="polite"
        >
          {isCloseConfirmationOpen
            ? "Closing case..."
            : "Updating status..."}
        </p>
      ) : null}

      <div className="form-field">
        <label htmlFor="case-status-select">New status</label>
        <select
          id="case-status-select"
          name="status"
          required
          value={selectedStatus}
          disabled={updateStatus.isPending}
          onChange={(event) => {
            handleStatusChange(event.target.value as CaseStatus);
          }}
        >
          {CASE_STATUSES.map((status) => (
            <option key={status} value={status}>
              {CASE_STATUS_LABELS[status]}
            </option>
          ))}
        </select>
      </div>

      {isCloseConfirmationOpen ? (
        <section
          className="case-confirmation"
          aria-labelledby="case-close-confirmation-title"
        >
          <h3 id="case-close-confirmation-title">
            Confirm closing case {caseId}
          </h3>
          <p>
            You are about to close case {caseId}. The status changes only after
            the server confirms the request.
          </p>
          <div className="case-confirmation__actions">
            <button
              type="button"
              className="button-primary"
              onClick={() => {
                void handleConfirmClose();
              }}
              disabled={updateStatus.isPending}
            >
              {updateStatus.isPending ? "Closing case..." : "Confirm close"}
            </button>
            <button
              type="button"
              className="button-secondary"
              onClick={handleCancelClose}
              disabled={updateStatus.isPending}
            >
              Cancel
            </button>
          </div>
        </section>
      ) : (
        <button
          type="submit"
          className="button-primary"
          disabled={updateStatus.isPending}
        >
          {updateStatus.isPending ? "Updating status..." : "Update status"}
        </button>
      )}
    </form>
  );
}
