import { useState } from "react";
import type { FormEvent } from "react";
import { ApiNetworkError } from "../../../lib/api/apiError";
import { parseEntityId } from "../../../lib/api/identifiers";
import type { Moderator } from "../../auth/types/auth";
import { useModerators } from "../../moderators/hooks/useModerators";
import { useAssignCase } from "../hooks/useAssignCase";
import { useUnassignCase } from "../hooks/useUnassignCase";
import type { InvestigationCase } from "../types/case";
import { getCaseWriteErrorMessage } from "../utils/caseWriteErrors";

const ASSIGNMENT_ERROR_MESSAGES = {
  forbidden:
    "You are not permitted to assign this case to the selected moderator.",
  conflict:
    "The requested assignment conflicts with the case's current state. Refresh the case and try again.",
  validation:
    "The selected assignment target could not be validated. Choose a moderator and try again.",
  fallback: "The case could not be assigned. Please try again.",
  notFound:
    "The case or selected moderator could not be found. Refresh and try again.",
};

const UNASSIGNMENT_ERROR_MESSAGES = {
  forbidden: "You are not permitted to unassign this case.",
  conflict:
    "The case could not be unassigned because of a conflict. Refresh the case and try again.",
  validation:
    "The unassignment request could not be validated. Refresh the case and try again.",
  fallback: "The case could not be unassigned. Please try again.",
  notFound: "The case could not be found. Refresh and try again.",
};

function getModeratorsErrorMessage(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return "Unable to reach the server while loading moderators. Check your connection and try again.";
  }
  return "Moderators could not be loaded. Please try again.";
}

function formatModeratorLabel(moderator: Moderator): string {
  return `${moderator.display_name} (${moderator.username}) — ID ${moderator.id}`;
}

export function CaseAssignmentForm({
  caseItem,
}: {
  caseItem: InvestigationCase;
}) {
  const caseId = caseItem.id;
  const moderatorsQuery = useModerators();
  const assignCase = useAssignCase();
  const unassignCase = useUnassignCase();

  const [selectedTargetId, setSelectedTargetId] = useState("");
  const [targetError, setTargetError] = useState<string | null>(null);
  const [assignErrorMessage, setAssignErrorMessage] = useState<string | null>(
    null,
  );
  const [assignSuccessMessage, setAssignSuccessMessage] = useState<
    string | null
  >(null);
  const [unassignErrorMessage, setUnassignErrorMessage] = useState<
    string | null
  >(null);
  const [unassignSuccessMessage, setUnassignSuccessMessage] = useState<
    string | null
  >(null);

  const activeModerators =
    moderatorsQuery.data?.filter((moderator) => moderator.is_active) ?? [];
  const currentAssignee =
    moderatorsQuery.data?.find(
      (moderator) => moderator.id === caseItem.assigned_moderator_id,
    ) ?? null;
  const inactiveCurrentAssignee =
    currentAssignee && !currentAssignee.is_active ? currentAssignee : null;

  async function handleAssignSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (assignCase.isPending) {
      return;
    }

    setTargetError(null);
    setAssignErrorMessage(null);
    setAssignSuccessMessage(null);
    setUnassignErrorMessage(null);
    setUnassignSuccessMessage(null);

    const targetModeratorId = parseEntityId(selectedTargetId);
    if (targetModeratorId === null) {
      setTargetError("Select a moderator to assign.");
      return;
    }

    const targetModerator = activeModerators.find(
      (moderator) => moderator.id === targetModeratorId,
    );
    if (!targetModerator) {
      setTargetError("Select an active moderator to assign.");
      return;
    }

    try {
      await assignCase.mutateAsync({
        caseId,
        request: { target_moderator_id: targetModeratorId },
      });
      setSelectedTargetId("");
      setAssignSuccessMessage(
        `Case ${caseId} assigned to ${targetModerator.display_name} (${targetModerator.username}, ID ${targetModerator.id}).`,
      );
    } catch (error) {
      setAssignErrorMessage(
        getCaseWriteErrorMessage(error, ASSIGNMENT_ERROR_MESSAGES),
      );
    }
  }

  async function handleUnassignSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (unassignCase.isPending) {
      return;
    }

    setUnassignErrorMessage(null);
    setUnassignSuccessMessage(null);
    setAssignErrorMessage(null);
    setAssignSuccessMessage(null);

    try {
      await unassignCase.mutateAsync({ caseId });
      setUnassignSuccessMessage(`Case ${caseId} was unassigned.`);
    } catch (error) {
      setUnassignErrorMessage(
        getCaseWriteErrorMessage(error, UNASSIGNMENT_ERROR_MESSAGES),
      );
    }
  }

  return (
    <>
      <form
        className="record-write"
        onSubmit={handleAssignSubmit}
        noValidate
        aria-busy={assignCase.isPending}
        aria-label={`Assign case ${caseId}`}
      >
        <h3>Assign moderator</h3>
        <p className="record-write__target">
          Assigning a moderator to case {caseId}.
        </p>

        {assignErrorMessage ? (
          <p id="case-assignment-error" className="form-error" role="alert">
            {assignErrorMessage}
          </p>
        ) : null}
        {assignSuccessMessage ? (
          <p
            id="case-assignment-success"
            className="form-success"
            role="status"
            aria-live="polite"
          >
            {assignSuccessMessage}
          </p>
        ) : null}
        {assignCase.isPending ? (
          <p
            id="case-assignment-pending"
            className="record-section__state"
            role="status"
            aria-live="polite"
          >
            Assigning case...
          </p>
        ) : null}

        {moderatorsQuery.isPending ? (
          <p className="record-write__target" role="status">
            Loading moderators...
          </p>
        ) : moderatorsQuery.isError ? (
          <div className="record-section__error" role="alert">
            <p>{getModeratorsErrorMessage(moderatorsQuery.error)}</p>
            <button
              type="button"
              className="button-secondary"
              onClick={() => {
                void moderatorsQuery.refetch();
              }}
              disabled={moderatorsQuery.isFetching}
            >
              {moderatorsQuery.isFetching
                ? "Retrying moderators..."
                : "Retry moderators"}
            </button>
          </div>
        ) : activeModerators.length === 0 ? (
          <>
            {inactiveCurrentAssignee ? (
              <p className="record-write__target">
                Current assignee{" "}
                {formatModeratorLabel(inactiveCurrentAssignee)} is inactive and
                is not available as a new assignment target.
              </p>
            ) : null}
            <p className="record-section__empty">
              No active moderators are available for assignment.
            </p>
          </>
        ) : (
          <>
            {inactiveCurrentAssignee ? (
              <p className="record-write__target">
                Current assignee{" "}
                {formatModeratorLabel(inactiveCurrentAssignee)} is inactive and
                is not available as a new assignment target.
              </p>
            ) : null}
            <div className="form-field">
              <label htmlFor="case-assignment-target">Assignment target</label>
              <select
                id="case-assignment-target"
                name="target_moderator_id"
                required
                value={selectedTargetId}
                disabled={assignCase.isPending}
                onChange={(event) => {
                  setSelectedTargetId(event.target.value);
                  if (targetError) {
                    setTargetError(null);
                  }
                }}
                aria-invalid={targetError ? true : undefined}
                aria-describedby={
                  targetError ? "case-assignment-target-error" : undefined
                }
              >
                <option value="">Select an active moderator</option>
                {activeModerators.map((moderator) => (
                  <option key={moderator.id} value={String(moderator.id)}>
                    {formatModeratorLabel(moderator)}
                    {moderator.id === caseItem.assigned_moderator_id
                      ? " (current)"
                      : ""}
                  </option>
                ))}
              </select>
              {targetError ? (
                <p
                  id="case-assignment-target-error"
                  className="form-field__error"
                  role="alert"
                >
                  {targetError}
                </p>
              ) : null}
            </div>
            <button
              type="submit"
              className="button-primary"
              disabled={assignCase.isPending}
            >
              {assignCase.isPending ? "Assigning case..." : "Assign case"}
            </button>
          </>
        )}
      </form>

      <form
        className="record-write"
        onSubmit={handleUnassignSubmit}
        noValidate
        aria-busy={unassignCase.isPending}
        aria-label={`Unassign case ${caseId}`}
      >
        <h3>Unassign case</h3>
        <p className="record-write__target">
          Removing the currently assigned moderator from case {caseId}.
        </p>

        {unassignErrorMessage ? (
          <p id="case-unassignment-error" className="form-error" role="alert">
            {unassignErrorMessage}
          </p>
        ) : null}
        {unassignSuccessMessage ? (
          <p
            id="case-unassignment-success"
            className="form-success"
            role="status"
            aria-live="polite"
          >
            {unassignSuccessMessage}
          </p>
        ) : null}
        {unassignCase.isPending ? (
          <p
            id="case-unassignment-pending"
            className="record-section__state"
            role="status"
            aria-live="polite"
          >
            Unassigning case...
          </p>
        ) : null}

        <button
          type="submit"
          className="button-primary"
          disabled={unassignCase.isPending}
        >
          {unassignCase.isPending ? "Unassigning case..." : "Unassign case"}
        </button>
      </form>
    </>
  );
}
