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

export function makeReport(overrides: Partial<Report> = {}): Report {
  return { ...TEST_REPORT, ...overrides };
}

export function makeUser(overrides: Partial<User> = {}): User {
  return { ...TEST_USER, ...overrides };
}
