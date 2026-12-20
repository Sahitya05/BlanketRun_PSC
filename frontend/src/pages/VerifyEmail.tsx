import { useState } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { api } from "../lib/api";
import { Footer, PublicNav } from "../components/PublicNav";

export function VerifyEmail() {
  const [params] = useSearchParams();
  const navigate = useNavigate();

  const [email, setEmail] = useState(params.get("email") || "");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleVerify(event: React.FormEvent) {
    event.preventDefault();
    setMessage("");
    setLoading(true);

    try {
      const response = await api.post("/auth/confirm", {
        email: email.trim(),
        code: code.trim(),
      });

      setMessage(response.data.message || "Email confirmed successfully.");
      navigate("/login", { replace: true });
    } catch (err: any) {
      setMessage(
        err.response?.data?.message ||
        err.response?.data?.detail ||
        "Invalid or expired confirmation code. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    setMessage("");

    try {
      const response = await api.post("/auth/resend-confirmation", {
        email: email.trim(),
      });
      setMessage(response.data.message || "A new code has been requested.");
    } catch (err: any) {
      setMessage(
        err.response?.data?.message ||
        err.response?.data?.detail ||
        "Could not resend the code."
      );
    }
  }

  return (
    <div>
      <PublicNav />

      <div className="mx-auto max-w-md px-4 py-16">
        <h1 className="font-serif text-4xl">Confirm your email</h1>

        <p className="mt-3 text-sm text-navy/70">
          Enter the confirmation code sent to your email.
        </p>

        <form onSubmit={handleVerify} className="mt-8 space-y-4">
          <input
            className="input w-full"
            type="email"
            placeholder="Email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />

          <input
            className="input w-full"
            type="text"
            placeholder="Confirmation code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
          />

          {message && (
            <p className="text-sm text-ember" role="alert">
              {message}
            </p>
          )}

          <button
            className="btn-primary w-full"
            type="submit"
            disabled={loading}
          >
            {loading ? "Confirming..." : "Confirm email"}
          </button>
        </form>

        <button
          type="button"
          onClick={handleResend}
          className="mt-4 text-sm underline"
        >
          Resend confirmation code
        </button>

        <p className="mt-5 text-sm">
          Already confirmed? <Link to="/login">Login</Link>
        </p>
      </div>

      <Footer />
    </div>
  );
}
