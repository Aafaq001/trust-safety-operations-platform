import { getModerationActionPresentation } from "../utils/moderationActionPresentation";

export function ModerationActionBadge({ action }: { action: string }) {
  const { label, tone } = getModerationActionPresentation(action);
  return (
    <span
      className={`badge badge--${tone}`}
      data-action={action}
    >
      {label}
    </span>
  );
}
