import { Link } from "react-router-dom";
import { Footer, PublicNav } from "../components/PublicNav";

export function About() {
  return (
    <div>
      <PublicNav />
      <div className="mx-auto max-w-3xl px-4 py-16">
        <h1 className="font-serif text-4xl">About BlanketRun</h1>
        <p className="mt-6 text-navy/75">
          BlanketRun is a donation and delivery coordination platform. Donation centres list winter items, shelters
          request what they need, the matching engine ranks real inventory, and volunteers close the loop.
        </p>
        <p className="mt-4 text-navy/75">
          The application never ships with demo users or sample donations. Every account is created on the registration
          page. Every organisation is created during onboarding.
        </p>
        <Link to="/register" className="btn-primary mt-8">
          Create your account
        </Link>
      </div>
      <Footer />
    </div>
  );
}
