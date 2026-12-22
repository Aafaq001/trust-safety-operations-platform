import { Link } from "react-router-dom";
import { formatSafeTimestamp } from "../../../lib/format/timestamp";
import type { ModerationAction } from "../types/moderationAction";
import { sortModerationActionsNewestFirst } from "../utils/moderationActionPresentation";
import { ModerationActionBadge } from "./ModerationActionBadge";

interface ModerationActionTableProps {
  actions: readonly ModerationAction[];
}

export function ModerationActionTable({
  actions,
}: ModerationActionTableProps) {
  const sortedActions = sortModerationActionsNewestFirst(actions);

  return (
    <div
      className="report-table-wrapper"
      role="region"
      aria-label="Moderation history table"
      tabIndex={0}
    >
      <table className="report-table moderation-history-table">
        <caption>Moderation actions</caption>
        <thead>
          <tr>
            <th scope="col">Action ID</th>
            <th scope="col">Action</th>
            <th scope="col">Affected user</th>
            <th scope="col">Moderator</th>
            <th scope="col">Report</th>
            <th scope="col">Reason</th>
            <th scope="col">Created</th>
          </tr>
        </thead>
        <tbody>
          {sortedActions.map((action) => (
            <tr key={action.id}>
              <td>{action.id}</td>
              <td>
                <ModerationActionBadge action={action.action} />
              </td>
              <td>{action.user_id}</td>
              <td>{action.moderator_id}</td>
              <td>
                {action.report_id === null ? (
                  "Not linked"
                ) : (
                  <Link
                    className="report-table__link"
                    to={`/reports/${action.report_id}`}
                    aria-label={`View report ${action.report_id}`}
                  >
                    {action.report_id}
                  </Link>
                )}
              </td>
              <td className="moderation-history__reason">{action.reason}</td>
              <td>
                <time dateTime={action.created_at}>
                  {formatSafeTimestamp(action.created_at)}
                </time>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
