import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { ROLE_HOME, type UserRole } from "../lib/types";

export function ProtectedOutlet() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <p className="p-8">Loading…</p>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

export function GuestOutlet() {
  const { user, loading } = useAuth();
  if (loading) return <p className="p-8">Loading…</p>;
  if (user) {
    if (!user.onboarding_complete) return <Navigate to="/onboarding" replace />;
    return <Navigate to={ROLE_HOME[user.role]} replace />;
  }
  return <Outlet />;
}

export function RoleOutlet({ roles }: { roles: UserRole[] }) {
  const { user, loading } = useAuth();
  if (loading) return <p className="p-8">Loading…</p>;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.onboarding_complete) {
    return <Navigate to="/onboarding" replace />;
  }
  if (!roles.includes(user.role) && user.role !== "platform_admin") {
    return <Navigate to={ROLE_HOME[user.role]} replace />;
  }
  return <Outlet />;
}
