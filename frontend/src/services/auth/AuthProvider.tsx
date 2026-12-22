import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { authApi } from "../../features/auth/api/authApi";
import { AuthContext } from "../../features/auth/hooks/useAuth";
import type {
  AuthContextValue,
  AuthNotice,
  AuthStatus,
} from "../../features/auth/types/auth";
import { ApiError } from "../../lib/api/apiError";
import {
  advanceAuthGeneration,
  getAuthGeneration,
  subscribeToUnauthorized,
} from "../../lib/api/authEvents";
import { clearToken, readToken, setToken } from "./authStorage";

const LOGIN_PATH = "/api/v1/auth/token";
const MODERATORS_PATH = "/api/v1/moderators";
const STORAGE_ERROR_MESSAGE =
  "Your browser could not store the session. Check browser storage settings and try again.";
const SESSION_VERIFICATION_FAILED_MESSAGE =
  "Your session could not be verified. Please sign in again.";
const ACCESS_DENIED_MESSAGE =
  "Access denied. Your moderator account is inactive.";

interface AuthState {
  status: AuthStatus;
  notice: AuthNotice;
}

interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [state, setState] = useState<AuthState>({
    status: "initializing",
    notice: null,
  });
  const mountedRef = useRef(false);
  const attemptRef = useRef(0);
  const queryClient = useQueryClient();

  const verifyStoredSession = useCallback(async (showInitializing: boolean) => {
    const attemptId = attemptRef.current + 1;
    attemptRef.current = attemptId;
    await Promise.resolve();

    if (!mountedRef.current || attemptId !== attemptRef.current) {
      return;
    }

    if (showInitializing) {
      setState({ status: "initializing", notice: null });
    }

    const tokenResult = readToken();
    if (!mountedRef.current || attemptId !== attemptRef.current) {
      return;
    }

    if (tokenResult.status === "unavailable") {
      setState({ status: "storage_unavailable", notice: null });
      return;
    }

    if (!tokenResult.token) {
      setState({ status: "unauthenticated", notice: null });
      return;
    }

    try {
      await authApi.verifySession();
    } catch (error) {
      if (!mountedRef.current || attemptId !== attemptRef.current) {
        return;
      }
      if (error instanceof ApiError && error.status === 401) {
        clearToken();
        advanceAuthGeneration();
        queryClient.clear();
        setState({ status: "unauthenticated", notice: "session_expired" });
        return;
      }
      if (error instanceof ApiError && error.status === 403) {
        clearToken();
        advanceAuthGeneration();
        queryClient.clear();
        setState({ status: "access_denied", notice: null });
        return;
      }
      if (error instanceof ApiError && error.status === 0) {
        setState({ status: "storage_unavailable", notice: null });
        return;
      }
      setState({ status: "verification_unavailable", notice: null });
      return;
    }

    if (!mountedRef.current || attemptId !== attemptRef.current) {
      return;
    }
    setState({ status: "authenticated", notice: null });
  }, [queryClient]);

  useEffect(() => {
    mountedRef.current = true;
    queueMicrotask(() => {
      void verifyStoredSession(false);
    });

    return () => {
      mountedRef.current = false;
      attemptRef.current += 1;
    };
  }, [verifyStoredSession]);

  useEffect(() => {
    return subscribeToUnauthorized((generation) => {
      if (generation !== getAuthGeneration()) {
        return;
      }

      clearToken();
      advanceAuthGeneration();
      queryClient.clear();
      setState((previous) => {
        if (
          previous.status === "authenticated" ||
          previous.status === "initializing"
        ) {
          return { status: "unauthenticated", notice: "session_expired" };
        }
        return previous;
      });
    });
  }, [queryClient]);

  const login = useCallback(
    async (rawUsername: string, rawPassword: string): Promise<void> => {
      const username = rawUsername.trim();
      const password = rawPassword;

      if (!username || password.length === 0) {
        throw new ApiError({
          status: 400,
          message: "Enter both your username and password.",
          path: LOGIN_PATH,
        });
      }

      const attemptId = attemptRef.current + 1;
      attemptRef.current = attemptId;
      queryClient.clear();
      setState({ status: "unauthenticated", notice: null });

      const tokenResponse = await authApi.login({ username, password });

      if (!mountedRef.current || attemptId !== attemptRef.current) {
        return;
      }

      if (!setToken(tokenResponse.access_token)) {
        advanceAuthGeneration();
        if (mountedRef.current && attemptId === attemptRef.current) {
          setState({ status: "storage_unavailable", notice: null });
        }
        throw new ApiError({
          status: 0,
          message: STORAGE_ERROR_MESSAGE,
          path: "/login",
        });
      }

      advanceAuthGeneration();

      try {
        await authApi.verifySession();
      } catch (error) {
        if (!mountedRef.current || attemptId !== attemptRef.current) {
          return;
        }
        if (error instanceof ApiError && error.status === 401) {
          clearToken();
          advanceAuthGeneration();
          queryClient.clear();
          if (mountedRef.current && attemptId === attemptRef.current) {
            setState({ status: "unauthenticated", notice: null });
          }
          throw new ApiError({
            status: 401,
            message: SESSION_VERIFICATION_FAILED_MESSAGE,
            path: MODERATORS_PATH,
          });
        }
        if (error instanceof ApiError && error.status === 403) {
          clearToken();
          advanceAuthGeneration();
          queryClient.clear();
          if (mountedRef.current && attemptId === attemptRef.current) {
            setState({ status: "access_denied", notice: null });
          }
          throw new ApiError({
            status: 403,
            message: ACCESS_DENIED_MESSAGE,
            path: MODERATORS_PATH,
          });
        }
        if (error instanceof ApiError && error.status === 0) {
          if (mountedRef.current && attemptId === attemptRef.current) {
            setState({ status: "storage_unavailable", notice: null });
          }
          throw error;
        }
        if (mountedRef.current && attemptId === attemptRef.current) {
          setState({ status: "verification_unavailable", notice: null });
        }
        throw error;
      }

      if (!mountedRef.current || attemptId !== attemptRef.current) {
        return;
      }
      setState({ status: "authenticated", notice: null });
    },
    [queryClient],
  );

  const logout = useCallback((): void => {
    attemptRef.current += 1;
    clearToken();
    advanceAuthGeneration();
    queryClient.clear();
    setState({ status: "unauthenticated", notice: null });
  }, [queryClient]);

  const retrySessionVerification = useCallback(async (): Promise<void> => {
    await verifyStoredSession(true);
  }, [verifyStoredSession]);

  const contextValue = useMemo<AuthContextValue>(
    () => ({
      isAuthenticated: state.status === "authenticated",
      isInitializing: state.status === "initializing",
      status: state.status,
      notice: state.notice,
      login,
      logout,
      retrySessionVerification,
    }),
    [
      state.status,
      state.notice,
      login,
      logout,
      retrySessionVerification,
    ],
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
}
