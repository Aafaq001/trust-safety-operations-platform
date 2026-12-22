import { useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ApiContractError, ApiError, ApiNetworkError } from "../../../lib/api/apiError";
import { useAuth } from "../hooks/useAuth";

interface LoginFormProps {
  redirectTo: string;
}

function getLoginErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return "Invalid username or password.";
    }
    return error.message;
  }
  if (error instanceof ApiNetworkError || error instanceof ApiContractError) {
    return error.message;
  }
  return "Unable to sign in. Please try again.";
}

export function LoginForm({ redirectTo }: LoginFormProps) {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    const trimmedUsername = username.trim();
    if (!trimmedUsername && !password) {
      setErrorMessage("Enter your username and password.");
      return;
    }
    if (!trimmedUsername) {
      setErrorMessage("Enter your username.");
      return;
    }
    if (!password) {
      setErrorMessage("Enter your password.");
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      await login(trimmedUsername, password);
      setPassword("");
      navigate(redirectTo, { replace: true });
    } catch (error) {
      setErrorMessage(getLoginErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form
      className="auth-form"
      onSubmit={handleSubmit}
      noValidate
      aria-busy={isSubmitting}
    >
      {errorMessage ? (
        <p id="login-error" className="form-error" role="alert">
          {errorMessage}
        </p>
      ) : null}
      <div className="form-field">
        <label htmlFor="login-username">Username</label>
        <input
          id="login-username"
          name="username"
          type="text"
          autoComplete="username"
          required
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          aria-invalid={errorMessage ? true : undefined}
          aria-describedby={errorMessage ? "login-error" : undefined}
        />
      </div>
      <div className="form-field">
        <label htmlFor="login-password">Password</label>
        <input
          id="login-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          aria-invalid={errorMessage ? true : undefined}
          aria-describedby={errorMessage ? "login-error" : undefined}
        />
      </div>
      <button type="submit" className="button-primary" disabled={isSubmitting}>
        {isSubmitting ? "Signing in..." : "Sign in"}
      </button>
    </form>
  );
}
