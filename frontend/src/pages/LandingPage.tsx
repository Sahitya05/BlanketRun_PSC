import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  HeartHandshake,
  Package,
  ShieldCheck,
  Snowflake,
  Truck,
} from 'lucide-react';
import { authApi } from '../api/endpoints';
import { useAuth } from '../context/AuthContext';

export function LandingPage() {
  const { user } = useAuth();
  const [apiOnline, setApiOnline] = useState<'checking' | 'online' | 'offline'>('checking');

  useEffect(() => {
    let mounted = true;
    authApi
      .health()
      .then(() => {
        if (mounted) setApiOnline('online');
      })
      .catch(() => {
        if (mounted) setApiOnline('offline');
      });
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-gradient-to-b from-winter-50 via-white to-slate-50">
      <header className="border-b border-winter-100 bg-white/80 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-winter-700 text-white">
              <Snowflake className="h-5 w-5" />
            </div>
            <div>
              <span className="block text-lg font-bold text-winter-900">BlanketRun</span>
              <span className="block text-[11px] font-medium text-slate-500">
                Smart Winter Donation &amp; Delivery Network
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`hidden items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium sm:inline-flex ${
                apiOnline === 'online'
                  ? 'bg-emerald-50 text-emerald-700'
                  : apiOnline === 'offline'
                    ? 'bg-amber-50 text-amber-800'
                    : 'bg-slate-100 text-slate-600'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  apiOnline === 'online'
                    ? 'bg-emerald-500'
                    : apiOnline === 'offline'
                      ? 'bg-amber-500'
                      : 'bg-slate-400'
                }`}
              />
              {apiOnline === 'online'
                ? 'API Connected'
                : apiOnline === 'offline'
                  ? 'API Offline'
                  : 'Checking API...'}
            </span>

            {user ? (
              <Link to="/dashboard" className="btn-primary">
                Open Dashboard
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link to="/login" className="btn-secondary">
                  Sign in
                </Link>
                <Link to="/register" className="btn-accent">
                  Register
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid items-center gap-12 lg:grid-cols-2">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-warm-50 px-3 py-1 text-xs font-semibold text-warm-700 ring-1 ring-inset ring-warm-200">
              AWS Winter Hacks — Bharat Builds Tour
            </span>
            <h1 className="mt-4 text-4xl font-extrabold tracking-tight text-winter-900 sm:text-5xl">
              Get winter warmth to shelters faster, with zero double-claims.
            </h1>
            <p className="mt-5 text-lg leading-relaxed text-slate-600">
              BlanketRun connects NGO administrators, donation-centre managers, shelter managers, and
              volunteers on one transparent coordination platform—combining deterministic matching
              with atomic, concurrency-safe pickup reservations.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              {user ? (
                <Link to="/dashboard" className="btn-primary px-6 py-3 text-base">
                  Go to Your Dashboard
                  <ArrowRight className="h-4 w-4" />
                </Link>
              ) : (
                <>
                  <Link to="/login" className="btn-primary px-6 py-3 text-base">
                    Sign in to BlanketRun
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  <Link to="/register" className="btn-secondary px-6 py-3 text-base">
                    Join as a Volunteer
                  </Link>
                </>
              )}
            </div>
          </div>

          <div className="card p-6 sm:p-8">
            <h2 className="text-sm font-bold uppercase tracking-wider text-winter-700">
              End-to-End Relief Workflow
            </h2>
            <div className="mt-5 space-y-4">
              {[
                {
                  icon: Package,
                  title: '1. Centre Stock & Inspection',
                  desc: 'Centres register blankets and winter gear with strict stock conservation invariants.',
                },
                {
                  icon: HeartHandshake,
                  title: '2. Transparent Deterministic Matching',
                  desc: 'Urgency (40%), Haversine distance (25%), availability (25%), and request age (10%) scored clearly.',
                },
                {
                  icon: ShieldCheck,
                  title: '3. Atomic Idempotent Reservations',
                  desc: 'Volunteers claim pickups using Idempotency-Key protection so stock is never oversold.',
                },
                {
                  icon: Truck,
                  title: '4. Delivery & Shelter Receipt Confirmation',
                  desc: 'Track pickup, transit, drop-off, and shelter receipt quantities including discrepancy notes.',
                },
              ].map((step) => {
                const Icon = step.icon;
                return (
                  <div key={step.title} className="flex items-start gap-3.5 rounded-xl bg-winter-50/60 p-3.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-winter-600 text-white">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-winter-900">{step.title}</h3>
                      <p className="mt-0.5 text-xs text-slate-600">{step.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <section className="mt-16 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { role: 'NGO Admin', desc: 'Oversee inventory, approve requests, manage users, review analytics & audit trails.' },
            { role: 'Centre Manager', desc: 'Register donations, inspect held stock, adjust inventory, and track pickups.' },
            { role: 'Shelter Manager', desc: 'Submit urgent blanket requests, inspect matches, and confirm delivery receipts.' },
            { role: 'Volunteer', desc: 'Browse top-scored pickup opportunities, claim atomically, and update delivery stages.' },
          ].map((item) => (
            <div key={item.role} className="card p-5">
              <div className="flex items-center gap-2 text-winter-700">
                <CheckCircle2 className="h-4 w-4 text-warm-500" />
                <h3 className="text-sm font-bold text-winter-900">{item.role}</h3>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">{item.desc}</p>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
