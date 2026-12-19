import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { Footer, PublicNav } from "../components/PublicNav";

export function VerifyEmail() {
  const [params] = useSearchParams();
  const [message, setMessage] = useState("Verifying…");

  useEffect(() => {
    const token = params.get("token");
    if (!token) {
      setMessage("Missing verification token.");
      return;
    }
    api
      .post("/auth/verify-email", { token })
      .then(() => setMessage("Email verified. You can sign in."))
      .catch(() => setMessage("This verification link is invalid or expired."));
  }, [params]);

  return (
    <div>
      <PublicNav />
      <div className="mx-auto max-w-md px-4 py-16">
        <h1 className="font-serif text-4xl">Email verification</h1>
        <p className="mt-6">{message}</p>
      </div>
      <Footer />
    </div>
  );
}
