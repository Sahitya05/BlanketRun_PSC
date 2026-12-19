import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Clock, Eye, Search, X, XCircle } from 'lucide-react';
import { adminApi, reservationsApi } from '../../api/endpoints';
import { normalizeApiError } from '../../api/client';
import { SeedBadge, StatusBadge } from '../../components/ui/Badges';
import { ConfirmDialog, EmptyState, ErrorBanner, PaginationControls, SkeletonRows } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatDateTime } from '../../lib/format';
import type { Reservation, ReservationStatus } from '../../types/api';

export function ReservationsPage() {
  const { user } = useAuth();
  const toast = useToast();

  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [statusFilter, setStatusFilter] = useState<ReservationStatus | ''>('');
  const [search, setSearch] = useState('');
  const [cursorStack, setCursorStack] = useState<(string | null)[]>([null]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selected, setSelected] = useState<Reservation | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Reservation | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const [confirmExpire, setConfirmExpire] = useState(false);
  const [expiring, setExpiring] = useState(false);

  const currentCursor = cursorStack[cursorStack.length - 1];

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await reservationsApi.listReservations({
        limit: 25,
        cursor: currentCursor,
        status: statusFilter || undefined,
      });
      setReservations(res.items);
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

  const inspectReservation = async (id: string) => {
    try {
      const detail = await reservationsApi.getReservation(id);
      setSelected(detail);
    } catch (err) {
      toast.error('Could not load reservation', normalizeApiError(err).message);
    }
  };

  const confirmCancel = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await reservationsApi.cancelReservation(cancelTarget.id, cancelReason || 'cancelled by user');
      toast.info('Reservation cancelled', `Stock from ${cancelTarget.id} has been returned to inventory.`);
      setCancelTarget(null);
      setCancelReason('');
      await load();
    } catch (err) {
      toast.error('Cancel failed', normalizeApiError(err).message);
    } finally {
      setCancelling(false);
    }
  };

  const runExpireSweep = async () => {
    setExpiring(true);
    try {
      const res = await adminApi.expireReservations();
      toast.success(
        'Expiry sweep complete',
        res.expired.length > 0 ? `Expired ${res.expired.length} reservation(s).` : 'No overdue active reservations.',
      );
      setConfirmExpire(false);
      await load();
    } catch (err) {
      toast.error('Expiry sweep failed', normalizeApiError(err).message);
    } finally {
      setExpiring(false);
    }
  };

  const filtered = reservations.filter((r) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      r.id.toLowerCase().includes(q) ||
      r.delivery_id.toLowerCase().includes(q) ||
      r.donation_id.toLowerCase().includes(q) ||
      r.request_id.toLowerCase().includes(q)
    );
  });

  const canCancelRole = user?.role === 'VOLUNTEER' || user?.role === 'NGO_ADMIN';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-winter-900">Reservations</h1>
          <p className="mt-1 text-sm text-slate-600">
            Atomic stock holds linked 1-to-1 with deliveries. Active holds expire automatically if uncollected.
          </p>
        </div>

        <div className="flex gap-2">
          {user?.role === 'NGO_ADMIN' && (
            <button type="button" onClick={() => setConfirmExpire(true)} className="btn-secondary">
              <Clock className="h-4 w-4" />
              Expire Due Holds
            </button>
          )}
          {user?.role === 'VOLUNTEER' && (
            <Link to="/opportunities" className="btn-accent">
              Browse Opportunities
            </Link>
          )}
        </div>
      </div>

      <div className="card grid gap-3 p-4 sm:grid-cols-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search reservation, delivery, donation..."
            className="input-field pl-9"
            aria-label="Search reservations"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as ReservationStatus | '');
            setCursorStack([null]);
          }}
          className="input-field"
          aria-label="Filter by status"
        >
          <option value="">All Statuses</option>
          <option value="active">Active</option>
          <option value="collected">Collected</option>
          <option value="fulfilled">Fulfilled</option>
          <option value="cancelled">Cancelled</option>
          <option value="expired">Expired</option>
        </select>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && <SkeletonRows rows={5} />}

      {!loading && !error && filtered.length === 0 && (
        <EmptyState
          icon={<Activity className="h-6 w-6" />}
          title="No reservations found"
          description="No reservations match your filter or visibility scope."
        />
      )}

      {!loading && !error && filtered.length > 0 && (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Reservation</th>
                  <th className="px-4 py-3">Qty</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Expires At</th>
                  <th className="px-4 py-3">Delivery</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-winter-900">{r.id}</span>
                        <SeedBadge isSeed={r.is_seed} />
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Donation {r.donation_id} → Request {r.request_id}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 font-semibold text-winter-900">{r.qty}</td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">{formatDateTime(r.expires_at)}</td>
                    <td className="px-4 py-3.5">
                      <Link
                        to={`/deliveries/${r.delivery_id}`}
                        className="font-mono text-xs font-semibold text-winter-700 hover:underline"
                      >
                        {r.delivery_id}
                      </Link>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => inspectReservation(r.id)}
                          className="btn-secondary py-1 px-2.5 text-xs"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Details
                        </button>
                        {canCancelRole && r.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => {
                              setCancelTarget(r);
                              setCancelReason('');
                            }}
                            className="btn-danger py-1 px-2.5 text-xs"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Cancel
                          </button>
                        )}
                      </div>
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

      {/* Detail Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-winter-950/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-elevated">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-winter-900">Reservation Details</h2>
              <button type="button" onClick={() => setSelected(null)} className="rounded p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <dl className="mt-4 space-y-2.5 text-xs">
              <div className="flex justify-between">
                <dt className="text-slate-500">ID</dt>
                <dd className="font-mono font-semibold text-winter-900">{selected.id}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Status</dt>
                <dd><StatusBadge status={selected.status} /></dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Quantity</dt>
                <dd className="font-semibold">{selected.qty}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Volunteer</dt>
                <dd className="font-mono">{selected.volunteer_id}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Expires</dt>
                <dd>{formatDateTime(selected.expires_at)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Created</dt>
                <dd>{formatDateTime(selected.created_at)}</dd>
              </div>
              {selected.cancel_reason && (
                <div>
                  <dt className="text-slate-500">Cancel Reason</dt>
                  <dd className="mt-0.5 rounded bg-slate-50 p-2 text-slate-700">{selected.cancel_reason}</dd>
                </div>
              )}
            </dl>
            <div className="mt-5 flex justify-end gap-2">
              <Link to={`/deliveries/${selected.delivery_id}`} className="btn-primary text-xs">
                Open Delivery
              </Link>
              <button type="button" onClick={() => setSelected(null)} className="btn-secondary text-xs">
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={cancelTarget !== null}
        title="Cancel Reservation?"
        message="Cancelling releases all reserved units back to the donation and re-opens the shelter request."
        confirmLabel="Cancel Reservation"
        loading={cancelling}
        onConfirm={confirmCancel}
        onCancel={() => setCancelTarget(null)}
      >
        <label htmlFor="cancel-reason" className="block text-xs font-medium text-winter-900">
          Reason (optional)
        </label>
        <input
          id="cancel-reason"
          type="text"
          maxLength={200}
          value={cancelReason}
          onChange={(e) => setCancelReason(e.target.value)}
          placeholder="Volunteer unavailable"
          className="input-field mt-1"
        />
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmExpire}
        title="Expire Overdue Reservations?"
        message="Releases stock held by uncollected reservations past their expiry timestamp."
        confirmLabel="Expire Due Holds"
        variant="primary"
        loading={expiring}
        onConfirm={runExpireSweep}
        onCancel={() => setConfirmExpire(false)}
      />
    </div>
  );
}
