import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ClipboardList,
  Clock,
  Compass,
  Package,
  RefreshCw,
  ShieldCheck,
  Truck,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  adminApi,
  deliveriesApi,
  donationsApi,
  matchingApi,
  placesApi,
  requestsApi,
  reservationsApi,
} from '../api/endpoints';
import { normalizeApiError } from '../api/client';
import { MatchScoreCard } from '../components/matching/MatchScoreCard';
import { SeedBadge, StatusBadge, UrgencyBadge } from '../components/ui/Badges';
import { ConfirmDialog, EmptyState, ErrorBanner, SkeletonRows } from '../components/ui/States';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatCategory, formatDateTime, formatPercent } from '../lib/format';
import type {
  AnalyticsSource,
  AnalyticsSummary,
  Delivery,
  Donation,
  Opportunity,
  Place,
  Reservation,
  ShelterRequest,
} from '../types/api';

function StatCard({
  label,
  value,
  subtext,
  icon: Icon,
  tone = 'winter',
}: {
  label: string;
  value: string | number;
  subtext?: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: 'winter' | 'warm' | 'emerald' | 'slate';
}) {
  const toneClasses = {
    winter: 'bg-winter-50 text-winter-700',
    warm: 'bg-warm-50 text-warm-600',
    emerald: 'bg-emerald-50 text-emerald-700',
    slate: 'bg-slate-100 text-slate-700',
  }[tone];

  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
          <p className="mt-2 text-2xl font-bold text-winter-900">{value}</p>
          {subtext && <p className="mt-1 text-xs text-slate-500">{subtext}</p>}
        </div>
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${toneClasses}`}>
          <Icon className="h-5 w-5" />
        </div>
      </div>
    </div>
  );
}

function AdminDashboard() {
  const toast = useToast();
  const [source, setSource] = useState<AnalyticsSource>('all');
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [pendingRequests, setPendingRequests] = useState<ShelterRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmExpireOpen, setConfirmExpireOpen] = useState(false);
  const [expiring, setExpiring] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [summary, pending] = await Promise.all([
        adminApi.getAnalytics(source),
        requestsApi.listRequests({ status: 'pending_approval', limit: 5 }),
      ]);
      setAnalytics(summary);
      setPendingRequests(pending.items);
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [source]);

  useEffect(() => {
    load();
  }, [load]);

  const handleExpireDue = async () => {
    setExpiring(true);
    try {
      const res = await adminApi.expireReservations();
      toast.success(
        'Reservation expiry sweep complete',
        res.expired.length > 0
          ? `Expired ${res.expired.length} overdue reservation(s).`
          : 'No overdue reservations found.',
      );
      setConfirmExpireOpen(false);
      await load();
    } catch (err) {
      toast.error('Expiry sweep failed', normalizeApiError(err).message);
    } finally {
      setExpiring(false);
    }
  };

  const categoryChartData = analytics
    ? Object.entries(analytics.by_category).map(([cat, vals]) => ({
        category: formatCategory(cat),
        available: vals.available ?? 0,
        reserved: vals.reserved ?? 0,
        delivered: vals.delivered ?? 0,
      }))
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-winter-900">NGO Admin Overview</h1>
          <p className="mt-1 text-sm text-slate-600">
            Live platform metrics computed by the backend from stored records.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
            {(['all', 'real', 'seed'] as AnalyticsSource[]).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setSource(opt)}
                className={`rounded-md px-3 py-1 text-xs font-semibold capitalize transition ${
                  source === opt ? 'bg-winter-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setConfirmExpireOpen(true)}
            className="btn-secondary py-1.5 text-xs"
          >
            <Clock className="h-3.5 w-3.5" />
            Expire Overdue Claims
          </button>
        </div>
      </div>

      {analytics && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-winter-200 bg-winter-50/70 px-4 py-2.5 text-xs text-winter-900">
          <span>
            Showing <strong>{analytics.data_source.filter}</strong> data: {analytics.data_source.real_records} real
            records &middot; {analytics.data_source.seed_records} seeded demo records
          </span>
          <span className="text-slate-500">Generated {formatDateTime(analytics.generated_at)}</span>
        </div>
      )}

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && <SkeletonRows rows={4} />}

      {!loading && analytics && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <StatCard
              label="Total Donated Units"
              value={analytics.inventory.total_donated}
              subtext={`${analytics.inventory.discarded} discarded`}
              icon={Package}
              tone="winter"
            />
            <StatCard
              label="Available Stock"
              value={analytics.inventory.available}
              subtext={`${analytics.inventory.awaiting_inspection} awaiting inspection · ${analytics.inventory.reserved} reserved`}
              icon={ShieldCheck}
              tone="emerald"
            />
            <StatCard
              label="Active Shelters"
              value={analytics.shelters.registered}
              subtext={`${analytics.shelters.served} shelters delivered to`}
              icon={Building2}
              tone="winter"
            />
            <StatCard
              label="Open & Pending Requests"
              value={analytics.requests.open + analytics.requests.pending}
              subtext={`${analytics.requests.pending} pending approval · ${analytics.requests.unfulfilled_demand} units unfulfilled`}
              icon={ClipboardList}
              tone="warm"
            />
            <StatCard
              label="Active Volunteers"
              value={analytics.volunteers.active_last_30_days}
              subtext={`${analytics.volunteers.registered} registered active volunteers`}
              icon={Users}
              tone="winter"
            />
            <StatCard
              label="Completed Deliveries"
              value={analytics.deliveries.by_status.delivered ?? 0}
              subtext={`Completion rate: ${formatPercent(analytics.deliveries.completion_rate)} · ${analytics.deliveries.receipt_discrepancies} discrepancies`}
              icon={Truck}
              tone="emerald"
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <div className="card p-5 lg:col-span-2">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-winter-900">Inventory by Category</h2>
                <Link to="/analytics" className="text-xs font-semibold text-winter-700 hover:underline">
                  Full Analytics →
                </Link>
              </div>
              {categoryChartData.length === 0 ? (
                <p className="py-12 text-center text-sm text-slate-500">No inventory records match this source filter.</p>
              ) : (
                <div className="mt-4 h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={categoryChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="category" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="available" name="Available" fill="#0e90e8" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="reserved" name="Reserved" fill="#f97316" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="delivered" name="Delivered" fill="#10b981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="card p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-winter-900">Urgent Unfulfilled Demand</h2>
                <Link to="/requests" className="text-xs font-semibold text-winter-700 hover:underline">
                  All Requests →
                </Link>
              </div>
              <div className="mt-4 space-y-2.5">
                {analytics.requests.urgent.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">No critical or high-urgency open requests.</p>
                ) : (
                  analytics.requests.urgent.slice(0, 5).map((r) => (
                    <div key={r.id} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-winter-900">
                          {r.shelter ?? 'Shelter'}
                        </span>
                        <UrgencyBadge urgency={r.urgency} />
                      </div>
                      <div className="mt-1 flex items-center justify-between text-xs text-slate-600">
                        <span>{formatCategory(r.category)}</span>
                        <span className="font-semibold text-winter-800">{r.qty_open} needed</span>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {pendingRequests.length > 0 && (
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <p className="text-xs font-semibold text-amber-800">
                    {pendingRequests.length} request(s) awaiting admin approval
                  </p>
                  <Link to="/requests?status=pending_approval" className="mt-1 inline-block text-xs font-semibold text-winter-700 hover:underline">
                    Review approvals →
                  </Link>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirmExpireOpen}
        title="Run Reservation Expiry Sweep?"
        message="This releases stock from active, un-collected reservations whose expiry time has passed (`POST /admin/expire-reservations`)."
        confirmLabel="Run Sweep"
        variant="primary"
        loading={expiring}
        onConfirm={handleExpireDue}
        onCancel={() => setConfirmExpireOpen(false)}
      />
    </div>
  );
}

function CentreManagerDashboard({ centreId }: { centreId?: string | null }) {
  const [centre, setCentre] = useState<Place | null>(null);
  const [donations, setDonations] = useState<Donation[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [requests, setRequests] = useState<ShelterRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [donRes, resRes, reqRes, ctr] = await Promise.all([
        donationsApi.listDonations({ limit: 50 }),
        reservationsApi.listReservations({ limit: 20 }),
        requestsApi.listRequests({ limit: 10 }),
        centreId ? placesApi.getCentre(centreId) : Promise.resolve(null),
      ]);
      setDonations(donRes.items);
      setReservations(resRes.items);
      setRequests(reqRes.items);
      setCentre(ctr);
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [centreId]);

  useEffect(() => {
    load();
  }, [load]);

  const availableUnits = donations
    .filter((d) => d.distributable)
    .reduce((acc, d) => acc + d.qty_available, 0);
  const inspectionUnits = donations
    .filter((d) => !d.distributable)
    .reduce((acc, d) => acc + d.qty_available, 0);
  const activeReservations = reservations.filter((r) => r.status === 'active' || r.status === 'collected');

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-winter-900">
            {centre ? centre.name : 'Collection Centre Dashboard'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {centre ? `${centre.address}, ${centre.city}` : 'Manage centre inventory, inspections, and pickups.'}
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/donations/new" className="btn-primary">
            + Register Donation
          </Link>
          <Link to="/matching" className="btn-secondary">
            Match Stock
          </Link>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && <SkeletonRows rows={4} />}

      {!loading && !error && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Donation Batches" value={donations.length} icon={Package} />
            <StatCard label="Distributable Units" value={availableUnits} icon={CheckCircle2} tone="emerald" />
            <StatCard
              label="Awaiting Inspection"
              value={inspectionUnits}
              icon={AlertTriangle}
              tone="warm"
            />
            <StatCard label="Active Pickups" value={activeReservations.length} icon={Truck} />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="card p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-winter-900">Recent Inventory Batches</h2>
                <Link to="/donations" className="text-xs font-semibold text-winter-700 hover:underline">
                  Manage Inventory →
                </Link>
              </div>
              {donations.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">No donations registered yet.</p>
              ) : (
                <div className="mt-4 space-y-2.5">
                  {donations.slice(0, 5).map((d) => (
                    <Link
                      key={d.id}
                      to={`/donations/${d.id}`}
                      className="flex items-center justify-between rounded-xl border border-slate-100 p-3 transition hover:bg-slate-50"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-winter-900">
                            {formatCategory(d.category)}
                          </span>
                          <StatusBadge status={d.condition} />
                          <SeedBadge isSeed={d.is_seed} />
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {d.qty_available} available · {d.qty_reserved} reserved · {d.qty_delivered} delivered
                        </p>
                      </div>
                      <ArrowRight className="h-4 w-4 text-slate-400" />
                    </Link>
                  ))}
                </div>
              )}
            </div>

            <div className="card p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-winter-900">Open Shelter Demand</h2>
                <Link to="/requests" className="text-xs font-semibold text-winter-700 hover:underline">
                  View All →
                </Link>
              </div>
              {requests.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">No open shelter requests right now.</p>
              ) : (
                <div className="mt-4 space-y-2.5">
                  {requests.slice(0, 5).map((r) => (
                    <div key={r.id} className="flex items-center justify-between rounded-xl border border-slate-100 p-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-winter-900">
                            {formatCategory(r.category)}
                          </span>
                          <UrgencyBadge urgency={r.urgency} />
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {r.qty_open} open of {r.qty_needed} needed
                        </p>
                      </div>
                      <StatusBadge status={r.status} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function ShelterManagerDashboard({ shelterId }: { shelterId?: string | null }) {
  const [shelter, setShelter] = useState<Place | null>(null);
  const [requests, setRequests] = useState<ShelterRequest[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [reqRes, dlvRes, shl] = await Promise.all([
        requestsApi.listRequests({ limit: 50 }),
        deliveriesApi.listDeliveries({ limit: 25 }),
        shelterId ? placesApi.getShelter(shelterId) : Promise.resolve(null),
      ]);
      setRequests(reqRes.items);
      setDeliveries(dlvRes.items);
      setShelter(shl);
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [shelterId]);

  useEffect(() => {
    load();
  }, [load]);

  const openCount = requests.filter((r) => r.status === 'open').length;
  const openUnits = requests.filter((r) => r.status === 'open').reduce((acc, r) => acc + r.qty_open, 0);
  const pendingReceipts = deliveries.filter((d) => d.status === 'delivered' && d.receipt_status === 'pending');
  const inFlight = deliveries.filter((d) => ['reserved', 'pickup_confirmed', 'in_transit'].includes(d.status));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-winter-900">
            {shelter ? shelter.name : 'Shelter Manager Dashboard'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {shelter ? `${shelter.address}, ${shelter.city}` : 'Create blanket requests and confirm incoming receipts.'}
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/requests/new" className="btn-primary">
            + Create Request
          </Link>
          <Link to="/matching" className="btn-secondary">
            View Smart Matches
          </Link>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && <SkeletonRows rows={4} />}

      {!loading && !error && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Open Requests" value={openCount} icon={ClipboardList} />
            <StatCard label="Units Still Needed" value={openUnits} icon={Package} tone="warm" />
            <StatCard label="Incoming Deliveries" value={inFlight.length} icon={Truck} />
            <StatCard
              label="Receipts to Confirm"
              value={pendingReceipts.length}
              icon={CheckCircle2}
              tone={pendingReceipts.length > 0 ? 'warm' : 'emerald'}
            />
          </div>

          {pendingReceipts.length > 0 && (
            <div className="card border-warm-200 bg-warm-50/50 p-5">
              <h2 className="text-base font-bold text-winter-900">Deliveries Awaiting Receipt Confirmation</h2>
              <div className="mt-3 space-y-2.5">
                {pendingReceipts.map((d) => (
                  <Link
                    key={d.id}
                    to={`/deliveries/${d.id}`}
                    className="flex items-center justify-between rounded-xl border border-warm-200 bg-white p-3 transition hover:shadow-card"
                  >
                    <div>
                      <p className="text-sm font-semibold text-winter-900">
                        {d.qty} {formatCategory(d.category)} · Delivered
                      </p>
                      <p className="text-xs text-slate-500">Delivery {d.id}</p>
                    </div>
                    <span className="btn-accent py-1.5 text-xs">Confirm Receipt</span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          <div className="card p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-winter-900">Your Shelter Requests</h2>
              <Link to="/requests" className="text-xs font-semibold text-winter-700 hover:underline">
                Manage All →
              </Link>
            </div>
            {requests.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title="No requests created yet"
                  description="Create a shelter request to get matched with available centre stock."
                  action={
                    <Link to="/requests/new" className="btn-primary">
                      Create First Request
                    </Link>
                  }
                />
              </div>
            ) : (
              <div className="mt-4 space-y-2.5">
                {requests.slice(0, 6).map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 p-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-winter-900">
                          {formatCategory(r.category)}
                        </span>
                        <UrgencyBadge urgency={r.urgency} />
                        <StatusBadge status={r.status} />
                        <SeedBadge isSeed={r.is_seed} />
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {r.qty_delivered} delivered · {r.qty_reserved} reserved · {r.qty_open} open of {r.qty_needed}
                      </p>
                    </div>
                    {r.status === 'open' && (
                      <Link to={`/matching?requestId=${r.id}`} className="btn-secondary py-1.5 text-xs">
                        View Matches
                      </Link>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function VolunteerDashboard() {
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [oppRes, rsvRes, dlvRes] = await Promise.all([
        matchingApi.listOpportunities({ limit: 3 }),
        reservationsApi.listReservations({ limit: 15 }),
        deliveriesApi.listDeliveries({ limit: 15 }),
      ]);
      setOpportunities(oppRes.items);
      setReservations(rsvRes.items);
      setDeliveries(dlvRes.items);
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const activeClaims = reservations.filter((r) => r.status === 'active' || r.status === 'collected');
  const activeDeliveries = deliveries.filter((d) =>
    ['reserved', 'pickup_confirmed', 'in_transit'].includes(d.status),
  );
  const completedDeliveries = deliveries.filter((d) => d.status === 'delivered');

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-winter-900">Volunteer Mission Hub</h1>
          <p className="mt-1 text-sm text-slate-600">
            Browse scored pickup opportunities, claim reservations safely, and update delivery stages.
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/opportunities" className="btn-accent">
            <Compass className="h-4 w-4" />
            Browse Opportunities
          </Link>
          <button type="button" onClick={load} className="btn-secondary">
            <RefreshCw className="h-4 w-4" />
            Refresh
          </button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && <SkeletonRows rows={4} />}

      {!loading && !error && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label="Active Claims" value={activeClaims.length} icon={Activity} tone="warm" />
            <StatCard label="In-Progress Deliveries" value={activeDeliveries.length} icon={Truck} />
            <StatCard label="Completed Deliveries" value={completedDeliveries.length} icon={CheckCircle2} tone="emerald" />
          </div>

          {activeDeliveries.length > 0 && (
            <div className="card p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-winter-900">Active Deliveries</h2>
                <Link to="/deliveries" className="text-xs font-semibold text-winter-700 hover:underline">
                  All Deliveries →
                </Link>
              </div>
              <div className="mt-4 space-y-2.5">
                {activeDeliveries.map((d) => (
                  <Link
                    key={d.id}
                    to={`/deliveries/${d.id}`}
                    className="flex items-center justify-between rounded-xl border border-slate-100 p-3.5 transition hover:bg-slate-50"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-winter-900">
                          {d.qty} {formatCategory(d.category)}
                        </span>
                        <StatusBadge status={d.status} />
                        <SeedBadge isSeed={d.is_seed} />
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {d.distance_km.toFixed(1)} km · Delivery {d.id}
                      </p>
                    </div>
                    <span className="btn-primary py-1.5 text-xs">Update Stage</span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-winter-900">Top Scored Pickup Opportunities</h2>
              <Link to="/opportunities" className="text-xs font-semibold text-winter-700 hover:underline">
                View &amp; Claim All →
              </Link>
            </div>
            {opportunities.length === 0 ? (
              <EmptyState
                title="No open pickup opportunities"
                description="All current shelter needs are reserved or waiting for stock inspection."
              />
            ) : (
              opportunities.map((opp) => (
                <MatchScoreCard
                  key={`${opp.donation_id}-${opp.request_id}`}
                  opportunity={opp}
                  action={
                    <Link to="/opportunities" className="btn-accent text-xs">
                      Claim on Opportunities
                    </Link>
                  }
                />
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  if (!user) return null;

  switch (user.role) {
    case 'NGO_ADMIN':
      return <AdminDashboard />;
    case 'CENTRE_MANAGER':
      return <CentreManagerDashboard centreId={user.centre_id} />;
    case 'SHELTER_MANAGER':
      return <ShelterManagerDashboard shelterId={user.shelter_id} />;
    case 'VOLUNTEER':
      return <VolunteerDashboard />;
    default:
      return null;
  }
}
