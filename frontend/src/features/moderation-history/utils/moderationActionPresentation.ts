import { getSafeTimestampMillis } from "../../../lib/format/timestamp";
import type { BadgeTone } from "../../reports/utils/reportPresentation";
import {
  isModerationActionType,
  type ModerationAction,
  type ModerationActionType,
} from "../types/moderationAction";

const MODERATION_ACTION_PRESENTATION: Record<
  ModerationActionType,
  { label: string; tone: BadgeTone }
> = {
  warning: { label: "Warning", tone: "warning" },
  suspension: { label: "Suspension", tone: "danger" },
  ban: { label: "Ban", tone: "danger" },
  reinstatement: { label: "Reinstatement", tone: "success" },
  dismissal: { label: "Dismissal", tone: "neutral" },
};

export function getModerationActionPresentation(action: string): {
  label: string;
  tone: BadgeTone;
} {
  const trimmed = action.trim();
  if (isModerationActionType(trimmed)) {
    return MODERATION_ACTION_PRESENTATION[trimmed];
  }
  if (trimmed === "") {
    return { label: "Unknown action", tone: "neutral" };
  }
  const humanized = trimmed.replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  return {
    label: `${humanized.charAt(0).toUpperCase()}${humanized.slice(1)}`,
    tone: "neutral",
  };
}

export function sortModerationActionsNewestFirst(
  actions: readonly ModerationAction[],
): ModerationAction[] {
  return [...actions].sort((first, second) => {
    const firstTime = getSafeTimestampMillis(first.created_at);
    const secondTime = getSafeTimestampMillis(second.created_at);
    if (firstTime !== secondTime) {
      return secondTime - firstTime;
    }
    return second.id - first.id;
  });
}
