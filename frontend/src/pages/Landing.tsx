import { motion } from "framer-motion";
import { HeartHandshake, MapPin, Package, Truck, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { Footer, PublicNav } from "../components/PublicNav";

const roles = [
  { title: "NGO Administrator", text: "Coordinate centres, shelters, matches, and deliveries for your organisation." },
  { title: "Donation Centre Manager", text: "List winter donations, manage inventory, and track pickups." },
  { title: "Shelter Manager", text: "Request winter essentials, review matches, and confirm receipts." },
  { title: "Volunteer", text: "Accept delivery tasks and move blankets from centres to shelters." },
];

const steps = [
  { title: "Register", text: "Create your own account and choose a role. Nothing is pre-loaded." },
  { title: "Share need or supply", text: "Centres list donations. Shelters post real requests." },
  { title: "Match & reserve", text: "The platform scores real inventory against real need." },
  { title: "Deliver & confirm", text: "Volunteers complete the last mile. Shelters confirm receipt." },
];

export function Landing() {
  return (
    <div className="min-h-screen">
      <PublicNav />
      <section className="relative overflow-hidden bg-gradient-to-b from-sky/80 to-ivory">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-16 md:grid-cols-2 md:py-24">
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
            <p className="text-sm uppercase tracking-[0.2em] text-forest">Winter coordination</p>
            <h1 className="mt-3 font-serif text-5xl leading-tight md:text-6xl">Every Blanket Finds a Home.</h1>
            <p className="mt-5 max-w-lg text-lg text-navy/75">
              BlanketRun connects donation centres, NGOs, shelters, and volunteers so winter essentials reach people who
              need them — with an empty database until you add the first real record.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/register" className="btn-primary">
                Create an account
              </Link>
              <Link to="/how-it-works" className="btn-secondary">
                How it works
              </Link>
            </div>
          </motion.div>
          <div className="card bg-white/80">
            <div className="flex items-start gap-3">
              <HeartHandshake className="mt-1 h-6 w-6 text-ember" />
              <div>
                <p className="font-serif text-2xl">Start from zero</p>
                <p className="mt-2 text-navy/70">
                  Dashboards show empty states and zero statistics until registered people create donations, requests,
                  and deliveries.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16" id="about">
        <h2 className="font-serif text-3xl">About BlanketRun</h2>
        <p className="mt-4 max-w-3xl text-navy/75">
          Winter donations stall when inventory, requests, and drivers live in separate spreadsheets. BlanketRun is a
          working coordination platform: register, choose a role, and operate from a dashboard that only shows your
          organisation’s real data.
        </p>
      </section>

      <section className="bg-cream/80 py-16">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="font-serif text-3xl">How it works</h2>
          <div className="mt-8 grid gap-4 md:grid-cols-4">
            {steps.map((step) => (
              <div key={step.title} className="card">
                <p className="font-medium">{step.title}</p>
                <p className="mt-2 text-sm text-navy/70">{step.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16">
        <h2 className="font-serif text-3xl">Roles on the platform</h2>
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          {roles.map((role) => (
            <div key={role.title} className="card">
              <Users className="h-5 w-5 text-forest" />
              <p className="mt-3 font-medium">{role.title}</p>
              <p className="mt-2 text-sm text-navy/70">{role.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-navy py-16 text-ivory">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="font-serif text-3xl">Donation categories</h2>
          <div className="mt-8 flex flex-wrap gap-3">
            {["Blankets", "Jackets", "Sweaters", "Socks", "Winter accessories", "Other winter essentials"].map(
              (item) => (
                <span key={item} className="rounded-full bg-white/10 px-4 py-2">
                  {item}
                </span>
              ),
            )}
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-6 px-4 py-16 md:grid-cols-3">
        <div className="card">
          <Package className="h-6 w-6 text-ember" />
          <p className="mt-3 font-medium">For centres</p>
          <p className="mt-2 text-sm text-navy/70">Publish real inventory and keep quantities honest.</p>
        </div>
        <div className="card">
          <MapPin className="h-6 w-6 text-forest" />
          <p className="mt-3 font-medium">For shelters</p>
          <p className="mt-2 text-sm text-navy/70">Request what you need, then confirm what arrives.</p>
        </div>
        <div className="card">
          <Truck className="h-6 w-6 text-navy" />
          <p className="mt-3 font-medium">For volunteers</p>
          <p className="mt-2 text-sm text-navy/70">Claim one task at a time and track it to the door.</p>
        </div>
      </section>

      <section className="bg-sky/70 py-16 text-center">
        <h2 className="font-serif text-3xl">Ready to coordinate a real winter run?</h2>
        <p className="mt-3 text-navy/70">Sign up. Choose your role. Your dashboard starts empty — on purpose.</p>
        <Link to="/register" className="btn-primary mt-6">
          Register now
        </Link>
      </section>
      <Footer />
    </div>
  );
}
