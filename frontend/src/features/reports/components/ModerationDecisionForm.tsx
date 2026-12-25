import { useState } from "react";
import type { FormEvent } from "react";
import { useModerateReport } from "../hooks/useModerateReport";
import { MODERATION_DECISIONS } from "../types/moderation";
import type {
  ModerationDecision,
  ModerationWorkflowResponse,
} from "../types/moderation";
import type { ReportStatus } from "../types/report";
import { getModerationWriteErrorMessage } from "../utils/moderationWriteErrors";
import { REPORT_STATUS_LABELS } from "../utils/reportPresentation";

const MODERATION_DECISION_LABELS: Record<ModerationDecision, string> = {
  warning: "Warning",
  suspension: "Suspension",
  ban: "Ban",
  dismissal: "Dismissal",
};

function getResultingReportStatus(
  decision: ModerationDecision,
): ReportStatus {
  return decision === "dismissal" ? "dismissed" : "resolved";
}

function getReturnedDecisionLabel(action: string): string {
  switch (action) {
    case "warning":
    case "suspension":
    case "ban":
    case "dismissal":
      return MODERATION_DECISION_LABELS[action];
    default:
      return "Moderation";
  }
}

function getSuccessMessage(
  result: ModerationWorkflowResponse,
): string {
  const actionLabel = getReturnedDecisionLabel(result.action.action);
  const statusLabel = REPORT_STATUS_LABELS[result.report.status];
  return `Moderation decision recorded: ${actionLabel} action (ID ${result.action.id}) for report ${result.report.id}. Report status is now ${statusLabel}. This decision was added to moderation history and does not directly change the user's account status.`;
}

export function ModerationDecisionForm({ reportId }: { reportId: number }) {
  const [selectedDecision, setSelectedDecision] = useState<
    ModerationDecision | ""
  >("");
  const [reason, setReason] = useState("");
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isConfirmationOpen, setIsConfirmationOpen] = useState(false);
  const moderateReport = useModerateReport();

  const isInteractionDisabled =
    moderateReport.isPending || isConfirmationOpen;
  const confirmationDecision =
    selectedDecision === "" ? null : selectedDecision;
  const resultingStatus = confirmationDecision
    ? getResultingReportStatus(confirmationDecision)
    : null;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (moderateReport.isPending || isConfirmationOpen) {
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);

    const nextDecisionError =
      selectedDecision === "" ? "Select a moderation decision." : null;
    const nextReasonError =
      reason.trim() === "" ? "Enter a moderation reason." : null;
    setDecisionError(nextDecisionError);
    setReasonError(nextReasonError);

    if (nextDecisionError || nextReasonError) {
      return;
    }

    setIsConfirmationOpen(true);
  }

  function handleDecisionChange(nextDecision: ModerationDecision | "") {
    setSelectedDecision(nextDecision);
    if (decisionError) {
      setDecisionError(null);
    }
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  function handleReasonChange(nextReason: string) {
    setReason(nextReason);
    if (reasonError) {
      setReasonError(null);
    }
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  function handleCancelConfirmation() {
    if (moderateReport.isPending) {
      return;
    }
    setIsConfirmationOpen(false);
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  async function handleConfirmDecision() {
    if (moderateReport.isPending) {
      return;
    }
    if (selectedDecision === "" || reason.trim() === "") {
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const result = await moderateReport.mutateAsync({
        reportId,
        request: { decision: selectedDecision, reason },
      });
      setIsConfirmationOpen(false);
      setSelectedDecision("");
      setReason("");
      setDecisionError(null);
      setReasonError(null);
      setSuccessMessage(getSuccessMessage(result));
    } catch (error) {
      setIsConfirmationOpen(false);
      setErrorMessage(getModerationWriteErrorMessage(error));
    }
  }

  return (
    <section
      className="record-section moderation-decision-section"
      aria-labelledby="moderation-decision-heading"
    >
      <h2 id="moderation-decision-heading">Record moderation decision</h2>
      <p className="record-section__description">
        Record a moderation action for this report. The server assigns an
        eligible report to you as part of this workflow, adds the action to
        moderation history, and updates the report status. A moderation
        decision does not directly change the user's account status.
      </p>

      <form
        className="record-write"
        onSubmit={handleSubmit}
        noValidate
        aria-busy={moderateReport.isPending}
        aria-label={`Record moderation decision for report ${reportId}`}
      >
        <p className="record-write__target">
          Report ID: {reportId}
        </p>

        {errorMessage ? (
          <p id="moderation-submit-error" className="form-error" role="alert">
            {errorMessage}
          </p>
        ) : null}
        {successMessage ? (
          <p
            id="moderation-success"
            className="form-success"
            role="status"
            aria-live="polite"
          >
            {successMessage}
          </p>
        ) : null}
        {moderateReport.isPending ? (
          <p
            id="moderation-pending"
            className="record-section__state"
            role="status"
            aria-live="polite"
          >
            Recording moderation decision...
          </p>
        ) : null}

        <div className="form-field">
          <label htmlFor="moderation-decision-select">Decision</label>
          <select
            id="moderation-decision-select"
            name="decision"
            required
            value={selectedDecision}
            disabled={isInteractionDisabled}
            onChange={(event) => {
              handleDecisionChange(
                event.target.value as ModerationDecision | "",
              );
            }}
            aria-invalid={decisionError ? true : undefined}
            aria-describedby={
              decisionError ? "moderation-decision-error" : undefined
            }
          >
            <option value="">Select a decision</option>
            {MODERATION_DECISIONS.map((decision) => (
              <option key={decision} value={decision}>
                {MODERATION_DECISION_LABELS[decision]}
              </option>
            ))}
          </select>
          {decisionError ? (
            <p
              id="moderation-decision-error"
              className="form-field__error"
              role="alert"
            >
              {decisionError}
            </p>
          ) : null}
        </div>

        <div className="form-field">
          <label htmlFor="moderation-reason">Reason</label>
          <textarea
            id="moderation-reason"
            name="reason"
            required
            rows={4}
            value={reason}
            disabled={isInteractionDisabled}
            onChange={(event) => {
              handleReasonChange(event.target.value);
            }}
            aria-invalid={reasonError ? true : undefined}
            aria-describedby={
              reasonError ? "moderation-reason-error" : undefined
            }
          />
          {reasonError ? (
            <p
              id="moderation-reason-error"
              className="form-field__error"
              role="alert"
            >
              {reasonError}
            </p>
          ) : null}
        </div>

        {isConfirmationOpen && confirmationDecision && resultingStatus ? (
          <section
            className="case-confirmation moderation-confirmation"
            aria-labelledby="moderation-confirmation-title"
          >
            <h3 id="moderation-confirmation-title">
              Confirm moderation decision for report {reportId}
            </h3>
            <p>
              You are about to record a{" "}
              {MODERATION_DECISION_LABELS[confirmationDecision]} moderation
              action for report {reportId}. The report will be marked{" "}
              {REPORT_STATUS_LABELS[resultingStatus]} and the action will be
              added to the reported user's moderation history. This operation
              does not directly change the user's account status.
            </p>
            <dl className="detail-grid moderation-confirmation__details">
              <div>
                <dt>Report ID</dt>
                <dd>{reportId}</dd>
              </div>
              <div>
                <dt>Decision</dt>
                <dd>{MODERATION_DECISION_LABELS[confirmationDecision]}</dd>
              </div>
              <div>
                <dt>Resulting report status</dt>
                <dd>{REPORT_STATUS_LABELS[resultingStatus]}</dd>
              </div>
              <div>
                <dt>Reason</dt>
                <dd className="moderation-confirmation__reason">{reason}</dd>
              </div>
            </dl>
            <div className="case-confirmation__actions">
              <button
                type="button"
                className="button-primary"
                onClick={() => {
                  void handleConfirmDecision();
                }}
                disabled={moderateReport.isPending}
              >
                {moderateReport.isPending
                  ? "Recording decision..."
                  : "Confirm decision"}
              </button>
              <button
                type="button"
                className="button-secondary"
                onClick={handleCancelConfirmation}
                disabled={moderateReport.isPending}
              >
                Cancel
              </button>
            </div>
          </section>
        ) : (
          <button
            type="submit"
            className="button-primary"
            disabled={moderateReport.isPending}
          >
            {moderateReport.isPending
              ? "Recording decision..."
              : "Review moderation decision"}
          </button>
        )}
      </form>
    </section>
  );
}
