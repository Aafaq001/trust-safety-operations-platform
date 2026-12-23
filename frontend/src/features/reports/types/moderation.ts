import type { ModerationAction } from "../../moderation-history/types/moderationAction";
import type { Report } from "./report";

export const MODERATION_DECISIONS = [
  "warning",
  "suspension",
  "ban",
  "dismissal",
] as const;

export type ModerationDecision = (typeof MODERATION_DECISIONS)[number];

export interface ModerationRequest {
  decision: ModerationDecision;
  reason: string;
}

export interface ModerationWorkflowResponse {
  report: Report;
  action: ModerationAction;
}

export function isModerationDecision(
  value: unknown,
): value is ModerationDecision {
  return (
    typeof value === "string" &&
    (MODERATION_DECISIONS as readonly string[]).includes(value)
  );
}
