import { ApiNetworkError } from "../../../lib/api/apiError";
import { formatSafeTimestamp } from "../../../lib/format/timestamp";
import { useInvestigationNotes } from "../hooks/useInvestigationNotes";
import { InvestigationNoteForm } from "./InvestigationNoteForm";

function getNotesErrorMessage(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return "Unable to reach the server while loading investigation notes. Check your connection and try again.";
  }
  return "Investigation notes could not be loaded. Please try again.";
}

export function InvestigationNotesSection({ reportId }: { reportId: number }) {
  const notesQuery = useInvestigationNotes(reportId);
  const { data: notes, error, isError, isFetching, isPending, refetch } =
    notesQuery;

  return (
    <section
      className="record-section"
      aria-labelledby="investigation-notes-title"
    >
      <h2 id="investigation-notes-title">Investigation notes</h2>
      <p className="record-section__description">
        Moderator notes for this report, ordered oldest first.
      </p>

      <InvestigationNoteForm key={reportId} reportId={reportId} />

      {isPending ? (
        <p className="record-section__state" role="status">
          Loading investigation notes...
        </p>
      ) : isError ? (
        <div className="record-section__error" role="alert">
          <p>{getNotesErrorMessage(error)}</p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              void refetch();
            }}
            disabled={isFetching}
          >
            {isFetching ? "Retrying notes..." : "Retry notes"}
          </button>
        </div>
      ) : notes.length === 0 ? (
        <p className="record-section__empty">
          No investigation notes have been added to this report.
        </p>
      ) : (
        <ol className="record-list">
          {notes.map((note) => (
            <li key={note.id}>
              <article
                className="record-card"
                aria-label={`Investigation note ${note.id}`}
              >
                <dl className="detail-grid">
                  <div>
                    <dt>Note ID</dt>
                    <dd>{note.id}</dd>
                  </div>
                  <div>
                    <dt>Author moderator ID</dt>
                    <dd>{note.moderator_id}</dd>
                  </div>
                  <div>
                    <dt>Created</dt>
                    <dd>
                      <time dateTime={note.created_at}>
                        {formatSafeTimestamp(note.created_at)}
                      </time>
                    </dd>
                  </div>
                </dl>
                <div className="record-card__content">
                  <h3>Content</h3>
                  <p>{note.content}</p>
                </div>
              </article>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
