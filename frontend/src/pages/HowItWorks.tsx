import { Footer, PublicNav } from "../components/PublicNav";

export function HowItWorks() {
  return (
    <div>
      <PublicNav />
      <div className="mx-auto max-w-3xl px-4 py-16">
        <h1 className="font-serif text-4xl">How it works</h1>
        <ol className="mt-8 space-y-6">
          {[
            "Register and select NGO Administrator, Donation Centre Manager, Shelter Manager, or Volunteer.",
            "Complete role-specific onboarding so your organisation or volunteer profile exists in the database.",
            "Centres add donations. Shelters add requests. Matches are scored, not auto-reserved.",
            "Reservations decrement inventory safely. Volunteers accept a single open delivery task.",
            "Shelters confirm receipt. Analytics count only stored records.",
          ].map((item, index) => (
            <li key={item} className="card">
              <span className="text-ember">{index + 1}.</span> {item}
            </li>
          ))}
        </ol>
      </div>
      <Footer />
    </div>
  );
}
