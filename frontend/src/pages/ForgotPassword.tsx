import { useState } from "react";
import { api } from "../lib/api";
import { Footer, PublicNav } from "../components/PublicNav";

export function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [done, setDone] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    await api.post("/auth/forgot-password", { email });
    setDone(true);
  }

  return (
    <div>
      <PublicNav />
      <div className="mx-auto max-w-md px-4 py-16">
        <h1 className="font-serif text-4xl">Reset password</h1>
        {done ? (
          <p className="mt-6 text-navy/70">If an account exists for that email, a reset link has been sent (or logged in the server console in local development).</p>
        ) : (
          <form onSubmit={onSubmit} className="mt-8 space-y-4">
            <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" />
            <button className="btn-primary w-full" type="submit">
              Send reset link
            </button>
          </form>
        )}
      </div>
      <Footer />
    </div>
  );
}
