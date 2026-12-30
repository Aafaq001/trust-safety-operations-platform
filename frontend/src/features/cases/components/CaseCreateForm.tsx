import { useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useCreateCase } from "../hooks/useCreateCase";
import { CASE_PRIORITIES } from "../types/case";
import type { CasePriority, InvestigationCaseCreate } from "../types/case";
import { CASE_PRIORITY_LABELS } from "../utils/casePresentation";
import { getCaseWriteErrorMessage } from "../utils/caseWriteErrors";

const CASE_CREATE_ERROR_MESSAGES = {
  forbidden: "You are not permitted to create investigation cases.",
  conflict:
    "The case could not be created because of a conflict. Refresh the case list and try again.",
  validation:
    "The case details could not be validated. Check the entered information and try again.",
  fallback: "The case could not be created. Please try again.",
};

export function CaseCreateForm() {
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<CasePriority>("normal");
  const [description, setDescription] = useState("");
  const [titleError, setTitleError] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const createCase = useCreateCase();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (createCase.isPending) {
      return;
    }

    setTitleError(null);
    setErrorMessage(null);

    if (title.trim() === "") {
      setTitleError("Enter a case title.");
      return;
    }

    const request: InvestigationCaseCreate = {
      title,
      priority,
      ...(description.trim() !== "" ? { description } : {}),
    };

    try {
      const createdCase = await createCase.mutateAsync(request);
      navigate(`/cases/${createdCase.id}`);
    } catch (error) {
      setErrorMessage(
        getCaseWriteErrorMessage(error, CASE_CREATE_ERROR_MESSAGES),
      );
    }
  }

  return (
    <section
      className="record-section case-create-section"
      aria-labelledby="case-create-heading"
    >
      <h2 id="case-create-heading">Create case</h2>
      <p className="record-section__description">
        Start a new investigation case. The new case opens after the server
        confirms creation.
      </p>

      <form
        className="record-write"
        onSubmit={handleSubmit}
        noValidate
        aria-busy={createCase.isPending}
        aria-label="Create investigation case"
      >
        {createCase.isPending ? (
          <p
            id="case-create-pending"
            className="record-section__state"
            role="status"
            aria-live="polite"
          >
            Creating case...
          </p>
        ) : null}
        {errorMessage ? (
          <p id="case-create-error" className="form-error" role="alert">
            {errorMessage}
          </p>
        ) : null}

        <div className="form-field">
          <label htmlFor="case-create-title">Title</label>
          <input
            id="case-create-title"
            name="title"
            type="text"
            required
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
              if (titleError) {
                setTitleError(null);
              }
            }}
            aria-invalid={titleError ? true : undefined}
            aria-describedby={
              titleError ? "case-create-title-error" : undefined
            }
          />
          {titleError ? (
            <p
              id="case-create-title-error"
              className="form-field__error"
              role="alert"
            >
              {titleError}
            </p>
          ) : null}
        </div>

        <div className="form-field">
          <label htmlFor="case-create-priority">Priority</label>
          <select
            id="case-create-priority"
            name="priority"
            required
            value={priority}
            onChange={(event) => {
              setPriority(event.target.value as CasePriority);
            }}
          >
            {CASE_PRIORITIES.map((option) => (
              <option key={option} value={option}>
                {CASE_PRIORITY_LABELS[option]}
              </option>
            ))}
          </select>
        </div>

        <div className="form-field">
          <label htmlFor="case-create-description">Description (optional)</label>
          <textarea
            id="case-create-description"
            name="description"
            rows={3}
            value={description}
            onChange={(event) => {
              setDescription(event.target.value);
            }}
          />
        </div>

        <button
          type="submit"
          className="button-primary"
          disabled={createCase.isPending}
        >
          {createCase.isPending ? "Creating case..." : "Create case"}
        </button>
      </form>
    </section>
  );
}
