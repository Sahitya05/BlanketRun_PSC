import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Footer, PublicNav } from "../components/PublicNav";
import { useAuth } from "../lib/auth";
import { ROLE_HOME } from "../lib/types";

export function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    try {
      const user = await login(email, password);
      navigate(user.onboarding_complete ? ROLE_HOME[user.role] : "/onboarding");
    } catch {
      setError("Invalid email or password.");
    }
  }

  return (
    <div>
      <PublicNav />
      <div className="mx-auto max-w-md px-4 py-16">
        <h1 className="font-serif text-4xl">Welcome back</h1>
        <form onSubmit={onSubmit} className="mt-8 space-y-4">
          <input className="input" type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <input
            className="input"
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {error ? <p className="text-sm text-ember">{error}</p> : null}
          <button className="btn-primary w-full" type="submit">
            Login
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
