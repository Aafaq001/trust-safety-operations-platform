import { describe, expect, it } from "vitest";
import {
  CASE_PRIORITY_LABELS,
  CASE_PRIORITY_TONES,
  CASE_STATUS_LABELS,
  CASE_STATUS_TONES,
  deriveAssociatedReportIds,
  describeCaseEvent,
  formatCaseTimestamp,
  getCaseEventTypeLabel,
  getCasePriorityPresentation,
  getCaseStatusPresentation,
} from "../features/cases/utils/casePresentation";
import { makeCaseEvent } from "./testFixtures";

describe("casePresentation", () => {
  it("maps every case status to its label and tone", () => {
    expect(Object.keys(CASE_STATUS_LABELS)).toEqual([
      "open",
      "investigating",
      "pending_review",
      "resolved",
      "closed",
    ]);
    expect(getCaseStatusPresentation("open")).toEqual({
      label: "Open",
      tone: CASE_STATUS_TONES.open,
    });
    expect(getCaseStatusPresentation("pending_review")).toEqual({
      label: "Pending review",
      tone: "warning",
    });
    expect(getCaseStatusPresentation("closed")).toEqual({
      label: "Closed",
      tone: "neutral",
    });
  });

  it("maps every case priority to its label and tone", () => {
    expect(Object.keys(CASE_PRIORITY_LABELS)).toEqual([
      "low",
      "normal",
      "high",
      "critical",
    ]);
    expect(getCasePriorityPresentation("low")).toEqual({
      label: "Low",
      tone: "neutral",
    });
    expect(getCasePriorityPresentation("critical")).toEqual({
      label: "Critical",
      tone: CASE_PRIORITY_TONES.critical,
    });
  });

  it("derives unique valid report associations in chronological order from report_added events only", () => {
    const events = [
      makeCaseEvent({
        id: 1,
        event_type: "case_created",
        details: { report_id: 999 },
      }),
      makeCaseEvent({
        id: 2,
        event_type: "report_added",
        details: { report_id: 10 },
      }),
      makeCaseEvent({
        id: 3,
        event_type: "status_changed",
        details: { previous_status: "open", new_status: "investigating" },
      }),
      makeCaseEvent({
        id: 4,
        event_type: "report_added",
        details: { report_id: 20 },
      }),
      makeCaseEvent({
        id: 5,
        event_type: "report_added",
        details: { report_id: 10 },
      }),
      makeCaseEvent({
        id: 6,
        event_type: "report_added",
        details: { report_id: "20" },
      }),
      makeCaseEvent({
        id: 7,
        event_type: "report_added",
        details: { report_id: 0 },
      }),
      makeCaseEvent({
        id: 8,
        event_type: "report_added",
        details: { report_id: -5 },
      }),
      makeCaseEvent({
        id: 9,
        event_type: "report_added",
        details: { report_id: 1.5 },
      }),
      makeCaseEvent({
        id: 10,
        event_type: "report_added",
        details: { report_id: Number.MAX_SAFE_INTEGER + 1 },
      }),
      makeCaseEvent({
        id: 11,
        event_type: "report_added",
        details: {},
      }),
      makeCaseEvent({
        id: 12,
        event_type: "report_added",
        details: null as unknown as Record<string, unknown>,
      }),
      makeCaseEvent({
        id: 13,
        event_type: "report_added",
        details: [30] as unknown as Record<string, unknown>,
      }),
      makeCaseEvent({
        id: 14,
        event_type: "report_added",
        details: { report_id: 30 },
      }),
      makeCaseEvent({
        id: 15,
        event_type: "report_added",
        details: { report_id: 20 },
      }),
    ];

    expect(deriveAssociatedReportIds(events)).toEqual([10, 20, 30]);
  });

  it("returns no associations when there are no valid report_added events", () => {
    expect(deriveAssociatedReportIds([])).toEqual([]);
    expect(
      deriveAssociatedReportIds([
        makeCaseEvent({ event_type: "report_added", details: { report_id: "x" } }),
        makeCaseEvent({ event_type: "case_created", details: { report_id: 5 } }),
      ]),
    ).toEqual([]);
  });

  it("describes each of the six event types using the backend detail fields", () => {
    expect(
      describeCaseEvent(
        makeCaseEvent({
          event_type: "case_created",
          details: {
            title: "Coordinated review",
            status: "pending_review",
            priority: "critical",
          },
        }),
      ),
    ).toEqual([
      { label: "Title", value: "Coordinated review" },
      { label: "Status", value: "Pending review" },
      { label: "Priority", value: "Critical" },
    ]);

    expect(
      describeCaseEvent(
        makeCaseEvent({
          event_type: "report_added",
          details: { report_id: 101 },
        }),
      ),
    ).toEqual([{ label: "Report ID", value: "101" }]);

    expect(
      describeCaseEvent(
        makeCaseEvent({
          event_type: "case_assigned",
          details: {
            previous_assigned_moderator_id: 7,
            assigned_moderator_id: 9,
          },
        }),
      ),
    ).toEqual([
      { label: "Previous assigned moderator ID", value: "7" },
      { label: "Assigned moderator ID", value: "9" },
    ]);

    expect(
      describeCaseEvent(
        makeCaseEvent({
          event_type: "case_unassigned",
          details: {
            previous_assigned_moderator_id: 9,
            assigned_moderator_id: null,
          },
        }),
      ),
    ).toEqual([
      { label: "Previous assigned moderator ID", value: "9" },
      { label: "Assigned moderator ID", value: "Unassigned" },
    ]);

    expect(
      describeCaseEvent(
        makeCaseEvent({
          event_type: "status_changed",
          details: { previous_status: "open", new_status: "investigating" },
        }),
      ),
    ).toEqual([
      { label: "Previous status", value: "Open" },
      { label: "New status", value: "Investigating" },
    ]);

    expect(
      describeCaseEvent(
        makeCaseEvent({
          event_type: "priority_changed",
          details: { previous_priority: "normal", new_priority: "high" },
        }),
      ),
    ).toEqual([
      { label: "Previous priority", value: "Normal" },
      { label: "New priority", value: "High" },
    ]);
  });

  it("does not use the removed new_assigned_moderator_id field", () => {
    expect(
      describeCaseEvent(
        makeCaseEvent({
          event_type: "case_assigned",
          details: {
            previous_assigned_moderator_id: 7,
            new_assigned_moderator_id: 99,
          },
        }),
      ),
    ).toEqual([
      { label: "Previous assigned moderator ID", value: "7" },
      { label: "Assigned moderator ID", value: "Unavailable" },
    ]);
  });

  it("returns safe unavailable values for malformed details on known events", () => {
    expect(
      describeCaseEvent(
        makeCaseEvent({
          event_type: "case_created",
          details: { title: "  ", status: "bogus", priority: 7 },
        }),
      ),
    ).toEqual([
      { label: "Title", value: "Unavailable" },
      { label: "Status", value: "Unavailable" },
      { label: "Priority", value: "Unavailable" },
    ]);

    expect(
      describeCaseEvent(
        makeCaseEvent({
          event_type: "report_added",
          details: { report_id: "12" },
        }),
      ),
    ).toEqual([{ label: "Report ID", value: "Unavailable" }]);

    expect(
      describeCaseEvent(
        makeCaseEvent({
          event_type: "case_unassigned",
          details: {
            previous_assigned_moderator_id: "9",
            assigned_moderator_id: "none",
          },
        }),
      ),
    ).toEqual([
      { label: "Previous assigned moderator ID", value: "Unavailable" },
      { label: "Assigned moderator ID", value: "Unavailable" },
    ]);

    expect(
      describeCaseEvent(
        makeCaseEvent({
          event_type: "status_changed",
          details: { previous_status: "open", new_status: "invalid_status" },
        }),
      ),
    ).toEqual([
      { label: "Previous status", value: "Open" },
      { label: "New status", value: "Unavailable" },
    ]);

    expect(
      describeCaseEvent(
        makeCaseEvent({
          event_type: "priority_changed",
          details: { previous_priority: null, new_priority: "urgent" },
        }),
      ),
    ).toEqual([
      { label: "Previous priority", value: "Unavailable" },
      { label: "New priority", value: "Unavailable" },
    ]);

    expect(
      describeCaseEvent(
        makeCaseEvent({
          event_type: "case_created",
          details: null as unknown as Record<string, unknown>,
        }),
      ),
    ).toEqual([
      { label: "Title", value: "Unavailable" },
      { label: "Status", value: "Unavailable" },
      { label: "Priority", value: "Unavailable" },
    ]);
  });

  it("returns no details for unknown event types", () => {
    expect(
      describeCaseEvent(
        makeCaseEvent({
          event_type: "custom_audit_event",
          details: { secret: "should-not-render" },
        }),
      ),
    ).toEqual([]);
  });

  it("labels known and unknown event types safely", () => {
    expect(getCaseEventTypeLabel("case_created")).toBe("Case created");
    expect(getCaseEventTypeLabel("report_added")).toBe("Report added");
    expect(getCaseEventTypeLabel("case_assigned")).toBe("Case assigned");
    expect(getCaseEventTypeLabel("case_unassigned")).toBe("Case unassigned");
    expect(getCaseEventTypeLabel("status_changed")).toBe("Status changed");
    expect(getCaseEventTypeLabel("priority_changed")).toBe("Priority changed");
    expect(getCaseEventTypeLabel("custom_audit-event")).toBe("Custom audit event");
    expect(getCaseEventTypeLabel("   ")).toBe("Unknown event");
  });

  it("formats timestamps defensively", () => {
    expect(formatCaseTimestamp("not-a-timestamp")).toBe("Timestamp unavailable");
    expect(formatCaseTimestamp("")).toBe("Timestamp unavailable");
    expect(formatCaseTimestamp("2026-08-12T09:00:00Z")).not.toBe(
      "2026-08-12T09:00:00Z",
    );
    expect(formatCaseTimestamp("2026-08-12T09:00:00Z")).not.toBe(
      "Timestamp unavailable",
    );
  });
});
