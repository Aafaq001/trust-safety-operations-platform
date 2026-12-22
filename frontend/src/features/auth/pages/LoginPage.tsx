import { Navigate, useLocation } from "react-router-dom";
import { LoginForm } from "../components/LoginForm";
import {
  SessionChecking,
  SessionStorageUnavailable,
  SessionUnavailable,
} from "../components/SessionStates";
import { useAuth } from "../hooks/useAuth";
import { getSafeRedirectPath } from "../utils/safeRedirect";

interface LoginLocationState {
  from?: unknown;
}

export function LoginPage() {
  const { status, notice } = useAuth();
  const location = useLocation();
  const state = location.state as LoginLocationState | null;
  const redirectTo = getSafeRedirectPath(state?.from);

  if (status === "initializing") {
    return <SessionChecking />;
  }
  if (status === "verification_unavailable") {
    return <SessionUnavailable />;
  }
  if (status === "storage_unavailable") {
    return <SessionStorageUnavailable />;
  }
  if (status === "authenticated") {
    return <Navigate to={redirectTo} replace />;
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="login-title">
        <div className="auth-card__header">
          <span className="app-brand__mark" aria-hidden="true">
            TS
          </span>
          <p className="auth-card__eyebrow">Trust &amp; Safety Operations</p>
        </div>
        <h1 id="login-title">Sign in</h1>
        <p className="auth-card__description">
          Use your moderator credentials to access the operations dashboard.
        </p>
        {status === "access_denied" ? (
          <p className="auth-alert auth-alert--error" role="alert">
            Access denied. Your moderator account is inactive.
          </p>
        ) : notice === "session_expired" ? (
          <p className="auth-alert" role="status">
            Your session has expired. Sign in again.
          </p>
        ) : null}
        <LoginForm redirectTo={redirectTo} />
      </section>
    </main>
  );
}
