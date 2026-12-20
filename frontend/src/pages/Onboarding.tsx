import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { ROLE_HOME, ROLE_LABEL } from "../lib/types";
import type { Role } from "../types/api";

const ROLE_MAP: Record<Role, keyof typeof ROLE_HOME> = {
  NGO_ADMIN: "ngo_admin",
  CENTRE_MANAGER: "centre_manager",
  SHELTER_MANAGER: "shelter_manager",
  VOLUNTEER: "volunteer",
};

export function Onboarding() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();

  if (loading) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12">
        Loading your account...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12">
        Please sign in to continue.
      </div>
    );
  }

  const role = ROLE_MAP[user.role];
  const roleLabel = ROLE_LABEL[role];
  const dashboard = ROLE_HOME[role];

  function continueToDashboard() {
    navigate(dashboard, { replace: true });
  }

  return (
    <div className="mx-auto max-w-xl px-4 py-12">
      <h1 className="font-serif text-4xl text-navy">
        Welcome to BlanketRun!
      </h1>

      <p className="mt-3 text-navy/70">
        Your account is ready. Review your details before continuing.
      </p>

      <div className="card mt-8 space-y-5 p-6">
        <div>
          <p className="text-sm text-navy/60">Name</p>
          <p className="mt-1 font-medium text-navy">{user.name}</p>
        </div>

        <div>
          <p className="text-sm text-navy/60">Email</p>
          <p className="mt-1 font-medium text-navy">{user.email}</p>
        </div>

        <div>
          <p className="text-sm text-navy/60">Account role</p>
          <p className="mt-1 font-medium text-navy">{roleLabel}</p>
        </div>

        <div className="rounded-xl bg-sky/30 p-4 text-sm text-navy">
          Your account details are managed securely. You can continue to
          your dashboard now. Additional organisation setup can be
          completed through the supported management features.
        </div>

        <button
          type="button"
          onClick={continueToDashboard}
          className="btn-primary w-full"
        >
          Continue to dashboard
        </button>
      </div>
    </div>
  );
}