export interface User {
  id: number;
  username: string;
  country: string;
  account_status: string;
  warnings_count: number;
  bans_count: number;
  is_banned: boolean;
  created_at: string;
}
