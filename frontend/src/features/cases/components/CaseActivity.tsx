import { Link } from "react-router-dom";
import { ApiNetworkError } from "../../../lib/api/apiError";
import { useCaseEvents } from "../hooks/useCaseEvents";
import type { CaseEvent } from "../types/case";
import {
  deriveAssociatedReportIds,
  describeCaseEvent,
  formatCaseTimestamp,
  getCaseEventTypeLabel,
} from "../utils/casePresentation";

function getEventsErrorMessage(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return "Unable to reach the server while loading case activity. Check your connection and try again.";
  }
  return "Case activity could not be loaded. Please try again.";
}

function CaseEventCard({ event }: { event: CaseEvent }) {
  const eventLabel = getCaseEventTypeLabel(event.event_type);
  const details = describeCaseEvent(event);

  return (
    <article
      className="activity-card"
      aria-label={`Case event ${event.id}: ${eventLabel}`}
      data-event-type={event.event_type}
    >
      <h3>{eventLabel}</h3>
      {details.length > 0 ? (
        <dl className="detail-grid">
          {details.map((detail) => (
            <div key={detail.label}>
              <dt>{detail.label}</dt>
              <dd>{detail.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="activity-card__fallback">
          No detailed information is available for this event.
        </p>
      )}
      <p className="activity-card__meta">
        <span>Event ID {event.id}</span>
        <span aria-hidden="true"> · </span>
        <span>Moderator ID {event.moderator_id}</span>
        <span aria-hidden="true"> · </span>
        <time dateTime={event.created_at}>
          {formatCaseTimestamp(event.created_at)}
        </time>
      </p>
    </article>
  );
}

export function CaseActivity({ caseId }: { caseId: number }) {
  const eventsQuery = useCaseEvents(caseId);
  const { data: events, error, isError, isFetching, isPending, refetch } =
    eventsQuery;
  const associatedReportIds =
    eventsQuery.isSuccess && events ? deriveAssociatedReportIds(events) : [];

  return (
    <div className="case-activity">
      <section
        className="record-section"
        aria-labelledby="case-activity-title"
      >
        <h2 id="case-activity-title">Case activity</h2>
        <p className="record-section__description">
          Chronological record of actions taken on this case.
        </p>

        {isPending ? (
          <p className="record-section__state" role="status">
            Loading case activity...
          </p>
        ) : isError ? (
          <div className="record-section__error" role="alert">
            <p>{getEventsErrorMessage(error)}</p>
            <button
              type="button"
              className="button-secondary"
              onClick={() => {
                void refetch();
              }}
              disabled={isFetching}
            >
              {isFetching ? "Retrying activity..." : "Retry activity"}
            </button>
          </div>
        ) : events.length === 0 ? (
          <p className="record-section__empty">
            No activity has been recorded for this case.
          </p>
        ) : (
          <ol className="activity-list">
            {events.map((event) => (
              <li key={event.id}>
                <CaseEventCard event={event} />
              </li>
            ))}
          </ol>
        )}
      </section>

      {eventsQuery.isSuccess ? (
        <section
          className="record-section"
          aria-labelledby="associated-reports-title"
        >
          <h2 id="associated-reports-title">Associated reports</h2>
          <p className="record-section__description">
            Reports linked to this case through its recorded activity.
          </p>
          {associatedReportIds.length > 0 ? (
            <ul className="associated-report-list">
              {associatedReportIds.map((reportId) => (
                <li key={reportId}>
                  <Link
                    to={`/reports/${reportId}`}
                    aria-label={`View report ${reportId}`}
                  >
                    Report {reportId}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="record-section__empty">
              No reports are associated with this case.
            </p>
          )}
        </section>
      ) : null}
    </div>
  );
}
