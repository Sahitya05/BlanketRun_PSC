import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { Footer, PublicNav } from "../components/PublicNav";

export function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    try {
      await api.post("/auth/reset-password", {
        token: params.get("token"),
        password,
        confirm_password: confirm,
      });
      navigate("/login");
    } catch {
      setError("This reset link is invalid or expired.");
    }
  }

  return (
    <div>
      <PublicNav />
      <div className="mx-auto max-w-md px-4 py-16">
        <h1 className="font-serif text-4xl">Choose a new password</h1>
        <form onSubmit={onSubmit} className="mt-8 space-y-4">
          <input className="input" type="password" placeholder="New password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <input className="input" type="password" placeholder="Confirm password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          {error ? <p className="text-sm text-ember">{error}</p> : null}
          <button className="btn-primary w-full" type="submit">
            Update password
          </button>
        </form>
      </div>
      <Footer />
    </div>
  );
}
