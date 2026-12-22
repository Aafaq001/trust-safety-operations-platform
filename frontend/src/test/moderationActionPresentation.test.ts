import { describe, expect, it } from "vitest";
import {
  getModerationActionPresentation,
  sortModerationActionsNewestFirst,
} from "../features/moderation-history/utils/moderationActionPresentation";
import { makeModerationAction } from "./testFixtures";

describe("moderationActionPresentation", () => {
  it.each([
    ["warning", "Warning", "warning"],
    ["suspension", "Suspension", "danger"],
    ["ban", "Ban", "danger"],
    ["reinstatement", "Reinstatement", "success"],
    ["dismissal", "Dismissal", "neutral"],
  ] as const)(
    "presents known action %s as %s with tone %s",
    (action, label, tone) => {
      expect(getModerationActionPresentation(action)).toEqual({ label, tone });
    },
  );

  it("humanizes unknown non-empty actions with neutral styling", () => {
    expect(getModerationActionPresentation("custom_historical_action")).toEqual({
      label: "Custom historical action",
      tone: "neutral",
    });
    expect(getModerationActionPresentation("policy-review")).toEqual({
      label: "Policy review",
      tone: "neutral",
    });
    expect(getModerationActionPresentation("  temporary  hold  ")).toEqual({
      label: "Temporary hold",
      tone: "neutral",
    });
  });

  it("falls back safely for blank actions", () => {
    expect(getModerationActionPresentation("")).toEqual({
      label: "Unknown action",
      tone: "neutral",
    });
    expect(getModerationActionPresentation("   ")).toEqual({
      label: "Unknown action",
      tone: "neutral",
    });
  });

  it("sorts a copied array newest first with an ID tie-breaker", () => {
    const oldest = makeModerationAction({
      id: 301,
      created_at: "2026-08-12T09:00:00Z",
    });
    const tiedLowerId = makeModerationAction({
      id: 302,
      created_at: "2026-08-14T12:00:00Z",
    });
    const tiedHigherId = makeModerationAction({
      id: 303,
      created_at: "2026-08-14T12:00:00Z",
    });
    const newest = makeModerationAction({
      id: 304,
      created_at: "2026-08-15T12:00:00Z",
    });
    const original = [oldest, tiedLowerId, newest, tiedHigherId];

    const sorted = sortModerationActionsNewestFirst(original);

    expect(sorted.map((action) => action.id)).toEqual([304, 303, 302, 301]);
    expect(original.map((action) => action.id)).toEqual([301, 302, 304, 303]);
    expect(sorted).not.toBe(original);
  });

  it("sorts invalid timestamps after valid timestamps with deterministic ties", () => {
    const invalidLowerId = makeModerationAction({
      id: 401,
      created_at: "not-a-timestamp",
    });
    const invalidHigherId = makeModerationAction({
      id: 402,
      created_at: "",
    });
    const valid = makeModerationAction({
      id: 403,
      created_at: "2026-08-14T12:00:00Z",
    });
    const original = [invalidLowerId, valid, invalidHigherId];

    const sorted = sortModerationActionsNewestFirst(original);

    expect(sorted.map((action) => action.id)).toEqual([403, 402, 401]);
    expect(original.map((action) => action.id)).toEqual([401, 403, 402]);
  });
});
