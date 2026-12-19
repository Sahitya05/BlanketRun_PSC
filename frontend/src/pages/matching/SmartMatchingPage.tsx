import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { HeartHandshake, RefreshCw } from 'lucide-react';
import { donationsApi, matchingApi, requestsApi } from '../../api/endpoints';
import { normalizeApiError } from '../../api/client';
import { MatchScoreCard } from '../../components/matching/MatchScoreCard';
import { EmptyState, ErrorBanner, SkeletonRows } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { formatCategory } from '../../lib/format';
import type { Donation, Opportunity, ShelterRequest } from '../../types/api';

export function SmartMatchingPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const canMatchRequest = user?.role === 'NGO_ADMIN' || user?.role === 'SHELTER_MANAGER';
  const canMatchDonation = user?.role === 'NGO_ADMIN' || user?.role === 'CENTRE_MANAGER';

  const initialMode =
    searchParams.get('donationId') && canMatchDonation
      ? 'donation'
      : canMatchRequest
        ? 'request'
        : 'donation';

  const [mode, setMode] = useState<'request' | 'donation'>(initialMode);
  const [requests, setRequests] = useState<ShelterRequest[]>([]);
  const [donations, setDonations] = useState<Donation[]>([]);
  const [selectedRequestId, setSelectedRequestId] = useState(searchParams.get('requestId') || '');
  const [selectedDonationId, setSelectedDonationId] = useState(searchParams.get('donationId') || '');

  const [matches, setMatches] = useState<Opportunity[]>([]);
  const [loadingSelectors, setLoadingSelectors] = useState(true);
  const [loadingMatches, setLoadingMatches] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      setLoadingSelectors(true);
      setError(null);
      try {
        const [reqList, donList] = await Promise.all([
          canMatchRequest ? requestsApi.listRequests({ status: 'open', limit: 100 }) : Promise.resolve(null),
          canMatchDonation ? donationsApi.listDonations({ limit: 100 }) : Promise.resolve(null),
        ]);
        if (!mounted) return;
        if (reqList) {
          setRequests(reqList.items);
          if (!selectedRequestId && reqList.items.length > 0) {
            setSelectedRequestId(reqList.items[0].id);
          }
        }
        if (donList) {
          const distributable = donList.items.filter((d) => d.distributable && d.qty_available > 0);
          setDonations(distributable);
          if (!selectedDonationId && distributable.length > 0) {
            setSelectedDonationId(distributable[0].id);
          }
        }
      } catch (err) {
        if (mounted) setError(normalizeApiError(err).message);
      } finally {
        if (mounted) setLoadingSelectors(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [canMatchRequest, canMatchDonation]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadMatches = useCallback(async () => {
    if (mode === 'request' && !selectedRequestId) {
      setMatches([]);
      return;
    }
    if (mode === 'donation' && !selectedDonationId) {
      setMatches([]);
      return;
    }
    setLoadingMatches(true);
    setError(null);
    try {
      const res =
        mode === 'request'
          ? await matchingApi.matchRequest(selectedRequestId, { limit: 50 })
          : await matchingApi.matchDonation(selectedDonationId, { limit: 50 });
      setMatches(res.items);
    } catch (err) {
      setError(normalizeApiError(err).message);
      setMatches([]);
    } finally {
      setLoadingMatches(false);
    }
  }, [mode, selectedRequestId, selectedDonationId]);

  useEffect(() => {
    if (!loadingSelectors) {
      loadMatches();
    }
  }, [loadingSelectors, loadMatches]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-winter-900">Smart Matching Engine</h1>
          <p className="mt-1 text-sm text-slate-600">
            Deterministic, explainable scoring computed by the backend: Urgency (40%), Distance (25%), Availability (25%), Request Age (10%).
          </p>
        </div>
        <button type="button" onClick={loadMatches} className="btn-secondary">
          <RefreshCw className="h-4 w-4" />
          Re-evaluate Matches
        </button>
      </div>

      <div className="card space-y-4 p-5">
        {canMatchRequest && canMatchDonation && (
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => setMode('request')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
                mode === 'request' ? 'bg-winter-600 text-white' : 'text-slate-600 hover:bg-white'
              }`}
            >
              Match by Shelter Request
            </button>
            <button
              type="button"
              onClick={() => setMode('donation')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
                mode === 'donation' ? 'bg-winter-600 text-white' : 'text-slate-600 hover:bg-white'
              }`}
            >
              Match by Donation Stock
            </button>
          </div>
        )}

        {mode === 'request' && canMatchRequest && (
          <div>
            <label htmlFor="match-request-select" className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Select Open Shelter Request
            </label>
            <select
              id="match-request-select"
              value={selectedRequestId}
              onChange={(e) => {
                setSelectedRequestId(e.target.value);
                setSearchParams({ requestId: e.target.value });
              }}
              className="input-field mt-1.5"
            >
              <option value="">Choose a request...</option>
              {requests.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.id} · {formatCategory(r.category)} ({r.urgency}) · {r.qty_open} open
                </option>
              ))}
            </select>
          </div>
        )}

        {mode === 'donation' && canMatchDonation && (
          <div>
            <label htmlFor="match-donation-select" className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Select Distributable Donation Batch
            </label>
            <select
              id="match-donation-select"
              value={selectedDonationId}
              onChange={(e) => {
                setSelectedDonationId(e.target.value);
                setSearchParams({ donationId: e.target.value });
              }}
              className="input-field mt-1.5"
            >
              <option value="">Choose a donation batch...</option>
              {donations.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.id} · {formatCategory(d.category)} ({d.condition}) · {d.qty_available} available
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {error && <ErrorBanner message={error} onRetry={loadMatches} />}
      {(loadingSelectors || loadingMatches) && <SkeletonRows rows={3} />}

      {!loadingSelectors && !loadingMatches && !error && matches.length === 0 && (
        <EmptyState
          icon={<HeartHandshake className="h-6 w-6" />}
          title="No eligible matches found"
          description="Matching requires distributable stock with available units, an open request with remaining need, matching category, and compatible size."
        />
      )}

      {!loadingSelectors && !loadingMatches && !error && matches.length > 0 && (
        <div className="space-y-4">
          {matches.map((opp) => (
            <MatchScoreCard key={`${opp.donation_id}-${opp.request_id}`} opportunity={opp} />
          ))}
        </div>
      )}
    </div>
  );
}
