import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { donationsApi, placesApi } from '../../api/endpoints';
import { normalizeApiError } from '../../api/client';
import { SeedBadge, StatusBadge } from '../../components/ui/Badges';
import { EmptyState, ErrorBanner, PaginationControls, SkeletonRows } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { formatCategory } from '../../lib/format';
import type { Category, Condition, Donation, Place } from '../../types/api';

export function DonationsListPage() {
  const { user } = useAuth();
  const [donations, setDonations] = useState<Donation[]>([]);
  const [centres, setCentres] = useState<Record<string, Place>>({});
  const [centreFilter, setCentreFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<Category | ''>('');
  const [conditionFilter, setConditionFilter] = useState<Condition | ''>('');
  const [search, setSearch] = useState('');
  const [cursorStack, setCursorStack] = useState<(string | null)[]>([null]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const currentCursor = cursorStack[cursorStack.length - 1];

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [donRes, ctrRes] = await Promise.all([
        donationsApi.listDonations({
          limit: 25,
          cursor: currentCursor,
          centre_id: user?.role === 'NGO_ADMIN' && centreFilter ? centreFilter : undefined,
        }),
        placesApi.listCentres({ limit: 100 }),
      ]);
      setDonations(donRes.items);
      setNextCursor(donRes.next_cursor);
      const map: Record<string, Place> = {};
      for (const c of ctrRes.items) map[c.id] = c;
      setCentres(map);
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [currentCursor, centreFilter, user?.role]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = donations.filter((d) => {
    if (categoryFilter && d.category !== categoryFilter) return false;
    if (conditionFilter && d.condition !== conditionFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const centreName = centres[d.centre_id]?.name.toLowerCase() ?? '';
      return (
        d.id.toLowerCase().includes(q) ||
        formatCategory(d.category).toLowerCase().includes(q) ||
        (d.description ?? '').toLowerCase().includes(q) ||
        centreName.includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-winter-900">Donation Inventory</h1>
          <p className="mt-1 text-sm text-slate-600">
            Track registered winter stock, inspection status, and reservations.
          </p>
        </div>
        <Link to="/donations/new" className="btn-primary">
          <Plus className="h-4 w-4" />
          Register Donation
        </Link>
      </div>

      <div className="card p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search id, description, centre..."
              className="input-field pl-9"
              aria-label="Search donations"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as Category | '')}
            className="input-field"
            aria-label="Filter by category"
          >
            <option value="">All Categories</option>
            <option value="blankets">Blankets</option>
            <option value="winter_jackets">Winter Jackets</option>
            <option value="sweaters">Sweaters</option>
            <option value="socks">Socks</option>
            <option value="winter_accessories">Winter Accessories</option>
            <option value="other_winter_essentials">Other Winter Essentials</option>
          </select>

          <select
            value={conditionFilter}
            onChange={(e) => setConditionFilter(e.target.value as Condition | '')}
            className="input-field"
            aria-label="Filter by condition"
          >
            <option value="">All Conditions</option>
            <option value="new">New</option>
            <option value="good">Good</option>
            <option value="needs_inspection">Needs Inspection</option>
          </select>

          {user?.role === 'NGO_ADMIN' && (
            <select
              value={centreFilter}
              onChange={(e) => {
                setCentreFilter(e.target.value);
                setCursorStack([null]);
              }}
              className="input-field"
              aria-label="Filter by collection centre"
            >
              <option value="">All Centres</option>
              {Object.values(centres).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && <SkeletonRows rows={5} />}

      {!loading && !error && filtered.length === 0 && (
        <EmptyState
          title="No donations found"
          description="No inventory records match the current filters."
          action={
            <Link to="/donations/new" className="btn-primary">
              Register New Donation
            </Link>
          }
        />
      )}

      {!loading && !error && filtered.length > 0 && (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Item &amp; Centre</th>
                  <th className="px-4 py-3">Condition</th>
                  <th className="px-4 py-3">Available</th>
                  <th className="px-4 py-3">Reserved</th>
                  <th className="px-4 py-3">Delivered</th>
                  <th className="px-4 py-3">Total</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filtered.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-winter-900">{formatCategory(d.category)}</span>
                        {d.size && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{d.size}</span>}
                        <SeedBadge isSeed={d.is_seed} />
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {centres[d.centre_id]?.name ?? d.centre_id}
                        {d.description ? ` · ${d.description}` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={d.condition} />
                    </td>
                    <td className="px-4 py-3.5 font-semibold text-emerald-700">{d.qty_available}</td>
                    <td className="px-4 py-3.5 text-warm-700">{d.qty_reserved}</td>
                    <td className="px-4 py-3.5 text-winter-700">{d.qty_delivered}</td>
                    <td className="px-4 py-3.5 font-medium text-slate-700">{d.qty_total}</td>
                    <td className="px-4 py-3.5 text-right">
                      <Link to={`/donations/${d.id}`} className="btn-secondary py-1.5 px-3 text-xs">
                        Inspect / Manage
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationControls
            count={filtered.length}
            hasPrev={cursorStack.length > 1}
            hasNext={Boolean(nextCursor)}
            onPrev={() => setCursorStack((s) => (s.length > 1 ? s.slice(0, -1) : s))}
            onNext={() => nextCursor && setCursorStack((s) => [...s, nextCursor])}
          />
        </div>
      )}
    </div>
  );
}
