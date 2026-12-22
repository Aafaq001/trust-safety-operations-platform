import { describe, expect, it } from "vitest";
import { queryKeys } from "../lib/query/queryKeys";

describe("queryKeys", () => {
  it("builds stable report list and detail keys", () => {
    expect(queryKeys.reports.all).toEqual(["reports"]);
    expect(queryKeys.reports.lists()).toEqual(["reports", "list"]);
    expect(queryKeys.reports.list()).toEqual([
      "reports",
      "list",
      { status: undefined },
    ]);
    expect(queryKeys.reports.list("pending")).toEqual([
      "reports",
      "list",
      { status: "pending" },
    ]);
    expect(queryKeys.reports.details()).toEqual(["reports", "detail"]);
    expect(queryKeys.reports.detail(12)).toEqual(["reports", "detail", 12]);
    expect(queryKeys.reports.list("pending")).toEqual(
      queryKeys.reports.list("pending"),
    );
  });

  it("keeps status-specific report lists and report details distinct", () => {
    const pending = queryKeys.reports.list("pending");
    const resolved = queryKeys.reports.list("resolved");
    const all = queryKeys.reports.list();
    const detail = queryKeys.reports.detail(12);

    expect(pending).not.toEqual(resolved);
    expect(pending).not.toEqual(all);
    expect(queryKeys.reports.detail(12)).not.toEqual(
      queryKeys.reports.detail(13),
    );
    expect(detail).not.toEqual(queryKeys.reports.list("pending"));
  });

  it("builds distinct user list and detail keys", () => {
    expect(queryKeys.users.all).toEqual(["users"]);
    expect(queryKeys.users.list()).toEqual(["users", "list"]);
    expect(queryKeys.users.details()).toEqual(["users", "detail"]);
    expect(queryKeys.users.detail(5)).toEqual(["users", "detail", 5]);
    expect(queryKeys.users.detail(5)).not.toEqual(queryKeys.users.detail(6));
    expect(queryKeys.users.detail(5)).not.toEqual(queryKeys.reports.detail(5));
    expect(queryKeys.users.list()).not.toEqual(queryKeys.users.detail(5));
  });

  it("builds stable moderator list keys", () => {
    expect(queryKeys.moderators.all).toEqual(["moderators"]);
    expect(queryKeys.moderators.list()).toEqual(["moderators", "list"]);
    expect(queryKeys.moderators.list()).toEqual(queryKeys.moderators.list());
    expect(queryKeys.moderators.list()).not.toEqual(queryKeys.users.list());
  });

  it("builds distinct per-user moderation history keys", () => {
    expect(queryKeys.moderationHistory.all).toEqual(["moderation-history"]);
    expect(queryKeys.moderationHistory.user(1001)).toEqual([
      "moderation-history",
      "user",
      1001,
    ]);
    expect(queryKeys.moderationHistory.user(1001)).toEqual(
      queryKeys.moderationHistory.user(1001),
    );
    expect(queryKeys.moderationHistory.user(1001)).not.toEqual(
      queryKeys.moderationHistory.user(1002),
    );
    expect(queryKeys.moderationHistory.user(1001)).not.toEqual(
      queryKeys.users.detail(1001),
    );
  });

  it("builds distinct investigation note and evidence keys", () => {
    expect(queryKeys.investigation.all).toEqual(["investigation"]);
    expect(queryKeys.investigation.notes(101)).toEqual([
      "investigation",
      "notes",
      101,
    ]);
    expect(queryKeys.investigation.evidence(101)).toEqual([
      "investigation",
      "evidence",
      101,
    ]);
    expect(queryKeys.investigation.notes(101)).not.toEqual(
      queryKeys.investigation.evidence(101),
    );
    expect(queryKeys.investigation.notes(101)).not.toEqual(
      queryKeys.investigation.notes(102),
    );
    expect(queryKeys.investigation.notes(101)).toEqual(
      queryKeys.investigation.notes(101),
    );
  });

  it("builds stable case list, detail and event keys", () => {
    expect(queryKeys.cases.all).toEqual(["cases"]);
    expect(queryKeys.cases.lists()).toEqual(["cases", "list"]);
    expect(queryKeys.cases.list()).toEqual(["cases", "list"]);
    expect(queryKeys.cases.details()).toEqual(["cases", "detail"]);
    expect(queryKeys.cases.detail(456)).toEqual(["cases", "detail", 456]);
    expect(queryKeys.cases.events(456)).toEqual(["cases", "events", 456]);
    expect(queryKeys.cases.detail(456)).not.toEqual(
      queryKeys.cases.detail(457),
    );
    expect(queryKeys.cases.events(456)).not.toEqual(
      queryKeys.cases.events(457),
    );
    expect(queryKeys.cases.events(456)).not.toEqual(
      queryKeys.cases.detail(456),
    );
    expect(queryKeys.cases.list()).not.toEqual(queryKeys.cases.detail(456));
  });
});
