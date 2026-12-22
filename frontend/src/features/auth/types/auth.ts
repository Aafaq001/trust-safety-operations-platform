export type AuthStatus =
  | "initializing"
  | "authenticated"
  | "unauthenticated"
  | "verification_unavailable"
  | "storage_unavailable"
  | "access_denied";

export type AuthNotice = "session_expired" | null;

export interface LoginCredentials {
  username: string;
  password: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: "bearer";
}

export interface Moderator {
  id: number;
  username: string;
  display_name: string;
  email: string;
  role: string;
  is_active: boolean;
  created_at: string;
}

export interface AuthContextValue {
  isAuthenticated: boolean;
  isInitializing: boolean;
  status: AuthStatus;
  notice: AuthNotice;
  login(username: string, password: string): Promise<void>;
  logout(): void;
  retrySessionVerification(): Promise<void>;
}
