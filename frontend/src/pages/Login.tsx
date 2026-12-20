
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Footer, PublicNav } from "../components/PublicNav";
import { useAuth } from "../context/AuthContext";
import { ROLE_HOME } from "../lib/types";
import type { Role } from "../types/api";

const ROLE_MAP: Record<Role, keyof typeof ROLE_HOME> = {
  NGO_ADMIN: "ngo_admin",
  CENTRE_MANAGER: "centre_manager",
  SHELTER_MANAGER: "shelter_manager",
  VOLUNTEER: "volunteer",
};

export function Login() {
  const { loginWithPassword } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);

    try {
      const user = await loginWithPassword(email.trim(), password);
      const role = ROLE_MAP[user.role];

      navigate(ROLE_HOME[role], { replace: true });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Unable to log in.";

      setError(message || "Invalid email or password.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <PublicNav />

      <div className="mx-auto max-w-md px-4 py-16">
        <h1 className="font-serif text-4xl">Welcome back</h1>

        <form onSubmit={onSubmit} className="mt-8 space-y-4">
          <input
            className="input"
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />

          <input
            className="input"
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />

          {error ? (
            <p className="text-sm text-ember">{error}</p>
          ) : null}

          <button
            className="btn-primary w-full"
            type="submit"
            disabled={loading}
          >
            {loading ? "Logging in..." : "Login"}
          </button>
        </form>

        <p className="mt-4 text-sm">
          <Link to="/forgot-password">Forgot password?</Link>
        </p>

        <p className="mt-2 text-sm">
          New here? <Link to="/register">Register</Link>
        </p>
      </div>

      <Footer />
    </div>
  );
}
