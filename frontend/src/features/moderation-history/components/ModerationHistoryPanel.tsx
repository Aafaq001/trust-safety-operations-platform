import { ApiError, ApiNetworkError } from "../../../lib/api/apiError";
import { useModerationHistory } from "../hooks/useModerationHistory";
import { ModerationActionTable } from "./ModerationActionTable";

function getHistoryErrorMessage(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return "Unable to reach the server while loading moderation history. Check your connection and try again.";
  }
  return "Moderation history is unavailable right now. Please try again.";
}

export function ModerationHistoryPanel({ userId }: { userId: number }) {
  const historyQuery = useModerationHistory(userId);
  const { data: actions, error, isError, isFetching, isPending, refetch } =
    historyQuery;

  if (isPending) {
    return (
      <section
        className="record-section moderation-history"
        aria-labelledby="moderation-history-title"
      >
        <h2 id="moderation-history-title">
          Moderation history for user {userId}
        </h2>
        <p className="record-section__state" role="status" aria-live="polite">
          Loading moderation history...
        </p>
      </section>
    );
  }

  if (isError) {
    if (error instanceof ApiError && error.status === 404) {
      return (
        <section
          className="record-section moderation-history"
          aria-labelledby="moderation-history-title"
        >
          <h2 id="moderation-history-title">
            Moderation history for user {userId}
          </h2>
          <div className="record-section__error" role="alert">
            <h3 className="moderation-history__error-title">User not found</h3>
            <p>
              No user exists with ID {userId}. Choose another user or check the
              address.
            </p>
          </div>
        </section>
      );
    }

    return (
      <section
        className="record-section moderation-history"
        aria-labelledby="moderation-history-title"
      >
        <h2 id="moderation-history-title">
          Moderation history for user {userId}
        </h2>
        <div className="record-section__error" role="alert">
          <p>{getHistoryErrorMessage(error)}</p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              void refetch();
            }}
            disabled={isFetching}
          >
            {isFetching ? "Retrying..." : "Retry moderation history"}
          </button>
        </div>
      </section>
    );
  }

  if (!actions || actions.length === 0) {
    return (
      <section
        className="record-section moderation-history"
        aria-labelledby="moderation-history-title"
      >
        <h2 id="moderation-history-title">
          Moderation history for user {userId}
        </h2>
        <p className="record-section__empty">
          No moderation actions have been recorded for user {userId}.
        </p>
      </section>
    );
  }

  return (
    <section
      className="record-section moderation-history"
      aria-labelledby="moderation-history-title"
    >
      <h2 id="moderation-history-title">
        Moderation history for user {userId}
      </h2>
      <p className="record-section__description">
        Recorded moderation actions for this user, newest first.
      </p>
      <ModerationActionTable actions={actions} />
    </section>
  );
}
