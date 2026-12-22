import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import {
  SessionChecking,
  SessionStorageUnavailable,
  SessionUnavailable,
} from "./SessionStates";

export function ProtectedRoute() {
  const { status } = useAuth();
  const location = useLocation();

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
    return <Outlet />;
  }

  return (
    <Navigate
      to="/login"
      replace
      state={{
        from: `${location.pathname}${location.search}${location.hash}`,
      }}
    />
  );
}
