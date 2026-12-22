import { useAuth } from "../hooks/useAuth";

export function SessionChecking() {
  return (
    <main className="auth-page">
      <section className="auth-card" role="status" aria-live="polite">
        <h1>Checking your session</h1>
        <p>Verifying your session with the server...</p>
      </section>
    </main>
  );
}

export function SessionUnavailable() {
  const { retrySessionVerification, logout } = useAuth();

  return (
    <main className="auth-page">
      <section
        className="auth-card"
        aria-labelledby="session-unavailable-title"
      >
        <h1 id="session-unavailable-title">
          Unable to verify your session
        </h1>
        <p>
          We could not reach the server to verify your saved session. Check
          that the backend is running and try again. Your session has not been
          cleared.
        </p>
        <div className="auth-actions">
          <button
            type="button"
            className="button-primary"
            onClick={() => {
              void retrySessionVerification();
            }}
          >
            Retry verification
          </button>
          <button
            type="button"
            className="button-secondary"
            onClick={logout}
          >
            Sign out
          </button>
        </div>
      </section>
    </main>
  );
}

export function SessionStorageUnavailable() {
  const { retrySessionVerification } = useAuth();

  return (
    <main className="auth-page">
      <section
        className="auth-card"
        aria-labelledby="storage-unavailable-title"
      >
        <h1 id="storage-unavailable-title">Browser storage unavailable</h1>
        <p>
          This browser tab could not access session storage, so your session
          cannot be restored. Enable site storage for this page, then retry.
        </p>
        <div className="auth-actions">
          <button
            type="button"
            className="button-primary"
            onClick={() => {
              void retrySessionVerification();
            }}
          >
            Retry
          </button>
        </div>
      </section>
    </main>
  );
}
