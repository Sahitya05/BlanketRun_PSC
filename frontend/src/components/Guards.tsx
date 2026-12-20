
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { ROLE_HOME, type UserRole } from "../lib/types";
import type { Role } from "../types/api";

const ROLE_MAP: Record<Role, UserRole> = {
  NGO_ADMIN: "ngo_admin",
  CENTRE_MANAGER: "centre_manager",
  SHELTER_MANAGER: "shelter_manager",
  VOLUNTEER: "volunteer",
};

export function ProtectedOutlet() {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <p className="p-8">Loading...</p>;
  }

  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location.pathname }}
      />
    );
  }

  return <Outlet />;
}

export function GuestOutlet() {
  const { user, loading } = useAuth();

  if (loading) {
    return <p className="p-8">Loading...</p>;
  }

  if (user) {
    const role = ROLE_MAP[user.role];
    return <Navigate to={ROLE_HOME[role]} replace />;
  }

  return <Outlet />;
}

export function RoleOutlet({ roles }: { roles: UserRole[] }) {
  const { user, loading } = useAuth();

  if (loading) {
    return <p className="p-8">Loading...</p>;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const userRole = ROLE_MAP[user.role];

  if (!roles.includes(userRole)) {
    return <Navigate to={ROLE_HOME[userRole]} replace />;
  }

  return <Outlet />;
}