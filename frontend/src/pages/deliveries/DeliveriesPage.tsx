import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Search, Truck } from 'lucide-react';
import { deliveriesApi } from '../../api/endpoints';
import { normalizeApiError } from '../../api/client';
import { SeedBadge, StatusBadge } from '../../components/ui/Badges';
import { EmptyState, ErrorBanner, PaginationControls, SkeletonRows } from '../../components/ui/States';
import { formatCategory, formatDateTime } from '../../lib/format';
import type { Delivery, DeliveryStatus } from '../../types/api';

export function DeliveriesPage() {
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [statusFilter, setStatusFilter] = useState<DeliveryStatus | ''>('');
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
      const res = await deliveriesApi.listDeliveries({
        limit: 25,
        cursor: currentCursor,
        status: statusFilter || undefined,
      });
      setDeliveries(res.items);
      setNextCursor(res.next_cursor);
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [currentCursor, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = deliveries.filter((d) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      d.id.toLowerCase().includes(q) ||
      d.reservation_id.toLowerCase().includes(q) ||
      formatCategory(d.category).toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-winter-900">Deliveries</h1>
        <p className="mt-1 text-sm text-slate-600">
          Track pickup, transit, drop-off, and shelter receipt confirmations across your scope.
        </p>
      </div>

      <div className="card grid gap-3 p-4 sm:grid-cols-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search delivery id, category..."
            className="input-field pl-9"
            aria-label="Search deliveries"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as DeliveryStatus | '');
            setCursorStack([null]);
          }}
          className="input-field"
          aria-label="Filter deliveries by status"
        >
          <option value="">All Delivery Statuses</option>
          <option value="reserved">Reserved</option>
          <option value="pickup_confirmed">Pickup Confirmed</option>
          <option value="in_transit">In Transit</option>
          <option value="delivered">Delivered</option>
          <option value="cancelled">Cancelled</option>
          <option value="expired">Expired</option>
        </select>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && <SkeletonRows rows={5} />}

      {!loading && !error && filtered.length === 0 && (
        <EmptyState
          icon={<Truck className="h-6 w-6" />}
          title="No deliveries found"
          description="No deliveries match your current filter."
        />
      )}

      {!loading && !error && filtered.length > 0 && (
        <div className="space-y-3">
          {filtered.map((d) => (
            <Link
              key={d.id}
              to={`/deliveries/${d.id}`}
              className="card flex flex-col justify-between gap-4 p-5 transition hover:shadow-elevated sm:flex-row sm:items-center"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-winter-900">
                    {d.qty} {formatCategory(d.category)}
                  </span>
                  <StatusBadge status={d.status} />
                  <StatusBadge status={d.receipt_status} />
                  <SeedBadge isSeed={d.is_seed} />
                </div>
                <p className="text-xs text-slate-500">
                  ID <span className="font-mono">{d.id}</span> · {d.distance_km.toFixed(1)} km · Updated{' '}
                  {formatDateTime(d.updated_at)}
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-winter-700">
                Track &amp; Update
                <ArrowRight className="h-4 w-4" />
              </span>
            </Link>
          ))}

          <div className="card">
            <PaginationControls
              count={filtered.length}
              hasPrev={cursorStack.length > 1}
              hasNext={Boolean(nextCursor)}
              onPrev={() => setCursorStack((s) => (s.length > 1 ? s.slice(0, -1) : s))}
              onNext={() => nextCursor && setCursorStack((s) => [...s, nextCursor])}
            />
          </div>
        </div>
      )}
    </div>
  );
}
