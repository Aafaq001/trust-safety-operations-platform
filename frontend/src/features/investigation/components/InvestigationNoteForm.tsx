import { useState } from "react";
import type { FormEvent } from "react";
import { useCreateInvestigationNote } from "../hooks/useCreateInvestigationNote";
import { getInvestigationWriteErrorMessage } from "../utils/investigationWriteErrors";

const NOTE_ERROR_MESSAGES = {
  forbidden: "You are not permitted to add notes to this report.",
  conflict:
    "The note conflicts with the current state of the report. Refresh the workspace and try again.",
  validation:
    "The note could not be validated. Check the entered information and try again.",
  fallback: "The note could not be added. Please try again.",
};

export function InvestigationNoteForm({ reportId }: { reportId: number }) {
  const [content, setContent] = useState("");
  const [contentError, setContentError] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const createNote = useCreateInvestigationNote();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (createNote.isPending) {
      return;
    }

    setContentError(null);
    setErrorMessage(null);
    setSuccessMessage(null);

    if (content.trim() === "") {
      setContentError("Enter note content.");
      return;
    }

    try {
      await createNote.mutateAsync({
        reportId,
        request: { content },
      });
      setContent("");
      setSuccessMessage(`Note added to report ${reportId}.`);
    } catch (error) {
      setErrorMessage(
        getInvestigationWriteErrorMessage(error, NOTE_ERROR_MESSAGES),
      );
    }
  }

  return (
    <form
      className="record-write"
      onSubmit={handleSubmit}
      noValidate
      aria-busy={createNote.isPending}
      aria-label={`Add investigation note to report ${reportId}`}
    >
      <h3>Add investigation note</h3>
      <p className="record-write__target">
        Adding a note to report {reportId}.
      </p>

      {errorMessage ? (
        <p id="investigation-note-error" className="form-error" role="alert">
          {errorMessage}
        </p>
      ) : null}
      {successMessage ? (
        <p
          id="investigation-note-success"
          className="form-success"
          role="status"
          aria-live="polite"
        >
          {successMessage}
        </p>
      ) : null}
      {createNote.isPending ? (
        <p
          id="investigation-note-pending"
          className="record-section__state"
          role="status"
          aria-live="polite"
        >
          Adding note...
        </p>
      ) : null}

      <div className="form-field">
        <label htmlFor="investigation-note-content">Note content</label>
        <textarea
          id="investigation-note-content"
          name="content"
          rows={4}
          required
          value={content}
          onChange={(event) => {
            setContent(event.target.value);
            if (contentError) {
              setContentError(null);
            }
          }}
          aria-invalid={contentError ? true : undefined}
          aria-describedby={
            contentError ? "investigation-note-content-error" : undefined
          }
        />
        {contentError ? (
          <p
            id="investigation-note-content-error"
            className="form-field__error"
            role="alert"
          >
            {contentError}
          </p>
        ) : null}
      </div>

      <button
        type="submit"
        className="button-primary"
        disabled={createNote.isPending}
      >
        {createNote.isPending ? "Adding note..." : "Add note"}
      </button>
    </form>
  );
}
