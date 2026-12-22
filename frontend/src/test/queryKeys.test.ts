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

  it("builds distinct user detail keys", () => {
    expect(queryKeys.users.all).toEqual(["users"]);
    expect(queryKeys.users.details()).toEqual(["users", "detail"]);
    expect(queryKeys.users.detail(5)).toEqual(["users", "detail", 5]);
    expect(queryKeys.users.detail(5)).not.toEqual(queryKeys.users.detail(6));
    expect(queryKeys.users.detail(5)).not.toEqual(queryKeys.reports.detail(5));
  });
});
