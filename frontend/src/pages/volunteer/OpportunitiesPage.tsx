import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Compass, RefreshCw, Search, ShieldCheck, X } from 'lucide-react';
import { matchingApi, reservationsApi } from '../../api/endpoints';
import { normalizeApiError } from '../../api/client';
import { MatchScoreCard } from '../../components/matching/MatchScoreCard';
import { EmptyState, ErrorBanner, PaginationControls, SkeletonRows } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatCategory, generateIdempotencyKey } from '../../lib/format';
import type { Category, Opportunity } from '../../types/api';

export function OpportunitiesPage() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<Category | ''>('');
  const [cursorStack, setCursorStack] = useState<(string | null)[]>([null]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Claim modal state
  const [claimTarget, setClaimTarget] = useState<Opportunity | null>(null);
  const [claimQty, setClaimQty] = useState<number>(1);
  const [idempotencyKey, setIdempotencyKey] = useState<string>('');
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);

  const currentCursor = cursorStack[cursorStack.length - 1];

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await matchingApi.listOpportunities({ limit: 25, cursor: currentCursor });
      setOpportunities(res.items);
      setNextCursor(res.next_cursor);
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [currentCursor]);

  useEffect(() => {
    load();
  }, [load]);

  const openClaimModal = (opp: Opportunity) => {
    setClaimTarget(opp);
    setClaimQty(opp.suggested_qty);
    setIdempotencyKey(generateIdempotencyKey('claim'));
    setClaimError(null);
  };

  const handleClaimQtyChange = (nextQty: number) => {
    setClaimQty(nextQty);
    // Changing payload requires a fresh Idempotency-Key so the backend never returns 409 idempotency_key_reused.
    setIdempotencyKey(generateIdempotencyKey('claim'));
  };

  const submitClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!claimTarget || claiming) return;

    if (!Number.isInteger(claimQty) || claimQty < 1 || claimQty > claimTarget.suggested_qty) {
      setClaimError(`Quantity must be a whole number between 1 and ${claimTarget.suggested_qty}.`);
      return;
    }

    setClaiming(true);
    setClaimError(null);
    try {
      const result = await reservationsApi.claimReservation(
        {
          donation_id: claimTarget.donation_id,
          request_id: claimTarget.request_id,
          qty: claimQty,
        },
        idempotencyKey,
      );
      toast.success(
        result.replayed ? 'Existing reservation confirmed' : 'Pickup claimed!',
        `Reserved ${result.reservation.qty} ${formatCategory(claimTarget.category)}. Delivery ${result.delivery.id} created.`,
      );
      setClaimTarget(null);
      await load();
      navigate(`/deliveries/${result.delivery.id}`);
    } catch (err) {
      const apiErr = normalizeApiError(err);
      if (apiErr.status === 409) {
        setClaimError(`Conflict: ${apiErr.message}. Refreshing available opportunities is recommended.`);
      } else if (apiErr.status === 404) {
        setClaimError('This donation or request is no longer available.');
      } else if (apiErr.status === 422) {
        setClaimError(`Validation error: ${apiErr.message}`);
      } else {
        setClaimError(apiErr.message);
      }
    } finally {
      setClaiming(false);
    }
  };

  const filtered = opportunities.filter((opp) => {
    if (categoryFilter && opp.category !== categoryFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        opp.centre.name.toLowerCase().includes(q) ||
        opp.centre.city.toLowerCase().includes(q) ||
        opp.shelter.name.toLowerCase().includes(q) ||
        opp.shelter.city.toLowerCase().includes(q) ||
        formatCategory(opp.category).toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-winter-900">Pickup Opportunities</h1>
          <p className="mt-1 text-sm text-slate-600">
            Ranked by the backend deterministic matching score. Claims are atomic and protected by `Idempotency-Key`.
          </p>
        </div>
        <button type="button" onClick={load} className="btn-secondary">
          <RefreshCw className="h-4 w-4" />
          Refresh List
        </button>
      </div>

      <div className="card grid gap-3 p-4 sm:grid-cols-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search centre, shelter, city..."
            className="input-field pl-9"
            aria-label="Search opportunities"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as Category | '')}
          className="input-field"
          aria-label="Filter opportunities by category"
        >
          <option value="">All Categories</option>
          <option value="blankets">Blankets</option>
          <option value="winter_jackets">Winter Jackets</option>
          <option value="sweaters">Sweaters</option>
          <option value="socks">Socks</option>
          <option value="winter_accessories">Winter Accessories</option>
          <option value="other_winter_essentials">Other Winter Essentials</option>
        </select>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && <SkeletonRows rows={4} />}

      {!loading && !error && filtered.length === 0 && (
        <EmptyState
          icon={<Compass className="h-6 w-6" />}
          title="No pickup opportunities available"
          description="Either all open shelter demand has been reserved or no matching distributable stock is currently available."
        />
      )}

      {!loading && !error && filtered.length > 0 && (
        <div className="space-y-4">
          {filtered.map((opp) => (
            <MatchScoreCard
              key={`${opp.donation_id}-${opp.request_id}`}
              opportunity={opp}
              action={
                user?.role === 'VOLUNTEER' ? (
                  <button
                    type="button"
                    onClick={() => openClaimModal(opp)}
                    className="btn-accent"
                  >
                    Claim Pickup
                  </button>
                ) : (
                  <Link to={`/matching?requestId=${opp.request_id}`} className="btn-secondary text-xs">
                    Inspect Match
                  </Link>
                )
              }
            />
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

      {/* Atomic Reservation Claim Modal */}
      {claimTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-winter-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="claim-modal-title">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-elevated">
            <div className="flex items-center justify-between">
              <h2 id="claim-modal-title" className="text-lg font-bold text-winter-900">
                Confirm Pickup Claim
              </h2>
              <button
                type="button"
                disabled={claiming}
                onClick={() => setClaimTarget(null)}
                aria-label="Close claim dialog"
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 rounded-xl bg-winter-50/70 p-3.5 text-xs text-winter-900">
              <p className="font-semibold">
                {claimTarget.centre.name} → {claimTarget.shelter.name}
              </p>
              <p className="mt-1 text-slate-600">
                {formatCategory(claimTarget.category)} · Distance {claimTarget.distance_km.toFixed(1)} km · Score{' '}
                {claimTarget.score.toFixed(1)}
              </p>
            </div>

            {claimError && (
              <div className="mt-3">
                <ErrorBanner message={claimError} />
              </div>
            )}

            <form onSubmit={submitClaim} className="mt-4 space-y-4">
              <div>
                <label htmlFor="claim-qty" className="block text-sm font-medium text-winter-900">
                  Quantity to Claim (max {claimTarget.suggested_qty})
                </label>
                <input
                  id="claim-qty"
                  type="number"
                  min={1}
                  max={claimTarget.suggested_qty}
                  value={claimQty}
                  onChange={(e) => handleClaimQtyChange(Number(e.target.value))}
                  disabled={claiming}
                  className="input-field mt-1"
                  required
                />
              </div>

              <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                <span className="truncate">Idempotency-Key: {idempotencyKey}</span>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={claiming}
                  onClick={() => setClaimTarget(null)}
                  className="btn-secondary"
                >
                  Cancel
                </button>
                <button type="submit" disabled={claiming} className="btn-accent">
                  {claiming ? 'Claiming...' : 'Confirm Claim'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
