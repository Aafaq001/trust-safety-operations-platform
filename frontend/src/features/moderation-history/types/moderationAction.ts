export const MODERATION_ACTION_TYPES = [
  "warning",
  "suspension",
  "ban",
  "reinstatement",
  "dismissal",
] as const;

export type ModerationActionType = (typeof MODERATION_ACTION_TYPES)[number];

export interface ModerationAction {
  id: number;
  user_id: number;
  moderator_id: number;
  report_id: number | null;
  action: string;
  reason: string;
  created_at: string;
}

export function isModerationActionType(
  value: unknown,
): value is ModerationActionType {
  return (
    typeof value === "string" &&
    (MODERATION_ACTION_TYPES as readonly string[]).includes(value)
  );
}
