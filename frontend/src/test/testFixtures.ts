import type {
  CaseEvent,
  CaseReport,
  InvestigationCase,
} from "../features/cases/types/case";
import type {
  InvestigationNote,
  ReportEvidence,
} from "../features/investigation/types/investigation";
import type { ModerationAction } from "../features/moderation-history/types/moderationAction";
import type { Report } from "../features/reports/types/report";
import type { User } from "../features/users/types/user";

export const TEST_REPORT: Report = {
  id: 101,
  reporter_id: 11,
  reported_user_id: 22,
  category: "harassment",
  description: "Repeated abusive messages in a public thread.",
  severity: "high",
  status: "pending",
  assigned_moderator_id: null,
  created_at: "2026-08-10T09:30:00Z",
};

export const TEST_USER: User = {
  id: 11,
  username: "reporter_eleven",
  country: "United Kingdom",
  account_status: "active",
  warnings_count: 1,
  bans_count: 0,
  is_banned: false,
  created_at: "2026-01-15T08:00:00Z",
};

export const TEST_INVESTIGATION_NOTE: InvestigationNote = {
  id: 701,
  report_id: 101,
  moderator_id: 2001,
  content: "Initial review confirms the reported thread.",
  created_at: "2026-08-11T10:00:00Z",
};

export const TEST_REPORT_EVIDENCE: ReportEvidence = {
  id: 801,
  report_id: 101,
  submitted_by_moderator_id: 2001,
  evidence_type: "url",
  reference: "https://example.com/evidence/1",
  description: "Public post containing the reported message.",
  created_at: "2026-08-11T10:30:00Z",
};

export const TEST_CASE: InvestigationCase = {
  id: 456,
  title: "Coordinated harassment review",
  description: "Investigate linked reports involving the same accounts.",
  status: "open",
  priority: "normal",
  assigned_moderator_id: null,
  created_by_moderator_id: 2001,
  created_at: "2026-08-12T09:00:00Z",
  updated_at: "2026-08-12T09:00:00Z",
};

export const TEST_CASE_EVENT: CaseEvent = {
  id: 901,
  case_id: 456,
  moderator_id: 2001,
  event_type: "case_created",
  details: {
    title: "Coordinated harassment review",
    status: "open",
    priority: "normal",
  },
  created_at: "2026-08-12T09:00:00Z",
};

export const TEST_CASE_REPORT: CaseReport = {
  id: 951,
  case_id: 456,
  report_id: 101,
  added_by_moderator_id: 2001,
  added_at: "2026-08-12T09:10:00Z",
};

export function makeReport(overrides: Partial<Report> = {}): Report {
  return { ...TEST_REPORT, ...overrides };
}

export function makeUser(overrides: Partial<User> = {}): User {
  return { ...TEST_USER, ...overrides };
}

export function makeInvestigationNote(
  overrides: Partial<InvestigationNote> = {},
): InvestigationNote {
  return { ...TEST_INVESTIGATION_NOTE, ...overrides };
}

export function makeReportEvidence(
  overrides: Partial<ReportEvidence> = {},
): ReportEvidence {
  return { ...TEST_REPORT_EVIDENCE, ...overrides };
}

export function makeCase(
  overrides: Partial<InvestigationCase> = {},
): InvestigationCase {
  return { ...TEST_CASE, ...overrides };
}

export function makeCaseEvent(
  overrides: Partial<CaseEvent> = {},
): CaseEvent {
  return { ...TEST_CASE_EVENT, ...overrides };
}

export function makeCaseReport(
  overrides: Partial<CaseReport> = {},
): CaseReport {
  return { ...TEST_CASE_REPORT, ...overrides };
}

export const TEST_MODERATION_ACTION: ModerationAction = {
  id: 301,
  user_id: 11,
  moderator_id: 2001,
  report_id: 101,
  action: "warning",
  reason: "Confirmed policy violation after review.",
  created_at: "2026-08-14T12:00:00Z",
};

export function makeModerationAction(
  overrides: Partial<ModerationAction> = {},
): ModerationAction {
  return { ...TEST_MODERATION_ACTION, ...overrides };
}
