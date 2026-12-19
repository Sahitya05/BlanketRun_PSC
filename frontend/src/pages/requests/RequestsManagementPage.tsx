import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, Edit3, HeartHandshake, Plus, Search, X, XCircle } from 'lucide-react';
import { placesApi, requestsApi } from '../../api/endpoints';
import { normalizeApiError } from '../../api/client';
import { SeedBadge, StatusBadge, UrgencyBadge } from '../../components/ui/Badges';
import { ConfirmDialog, EmptyState, ErrorBanner, PaginationControls, SkeletonRows } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatCategory, formatDateTime } from '../../lib/format';
import type { Place, RequestStatus, ShelterRequest, Urgency } from '../../types/api';

export function RequestsManagementPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [searchParams] = useSearchParams();

  const [requests, setRequests] = useState<ShelterRequest[]>([]);
  const [shelters, setShelters] = useState<Record<string, Place>>({});
  const [statusFilter, setStatusFilter] = useState<RequestStatus | ''>(
    (searchParams.get('status') as RequestStatus) || '',
  );
  const [urgencyFilter, setUrgencyFilter] = useState<Urgency | ''>('');
  const [search, setSearch] = useState('');
  const [cursorStack, setCursorStack] = useState<(string | null)[]>([null]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editing, setEditing] = useState<ShelterRequest | null>(null);
  const [editQty, setEditQty] = useState<number>(1);
  const [editUrgency, setEditUrgency] = useState<Urgency>('medium');
  const [editNotes, setEditNotes] = useState<string>('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [confirmAction, setConfirmAction] = useState<{
    req: ShelterRequest;
    type: 'approve' | 'reject' | 'cancel';
  } | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  const currentCursor = cursorStack[cursorStack.length - 1];
  const canCreate = user?.role === 'NGO_ADMIN' || user?.role === 'SHELTER_MANAGER';

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [reqRes, shlRes] = await Promise.all([
        requestsApi.listRequests({
          limit: 25,
          cursor: currentCursor,
          status: statusFilter || undefined,
        }),
        placesApi.listShelters({ limit: 100 }),
      ]);
      setRequests(reqRes.items);
      setNextCursor(reqRes.next_cursor);
      const map: Record<string, Place> = {};
      for (const s of shlRes.items) map[s.id] = s;
      setShelters(map);
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [currentCursor, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const openEdit = (r: ShelterRequest) => {
    setEditing(r);
    setEditQty(r.qty_needed);
    setEditUrgency(r.urgency);
    setEditNotes(r.notes ?? '');
  };

  const submitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSavingEdit(true);
    try {
      await requestsApi.updateRequest(editing.id, {
        quantity: editQty,
        urgency: editUrgency,
        notes: editNotes.trim() || null,
      });
      toast.success('Request updated', `Request ${editing.id} saved.`);
      setEditing(null);
      await load();
    } catch (err) {
      toast.error('Update failed', normalizeApiError(err).message);
    } finally {
      setSavingEdit(false);
    }
  };

  const executeConfirmAction = async () => {
    if (!confirmAction) return;
    setActionLoading(true);
    try {
      const { req, type } = confirmAction;
      if (type === 'approve') {
        await requestsApi.approveRequest(req.id);
        toast.success('Request approved', `Request ${req.id} is now open for matching.`);
      } else if (type === 'reject') {
        await requestsApi.rejectRequest(req.id);
        toast.info('Request rejected', `Request ${req.id} was rejected.`);
      } else {
        await requestsApi.cancelRequest(req.id);
        toast.info('Request cancelled', `Request ${req.id} was cancelled.`);
      }
      setConfirmAction(null);
      await load();
    } catch (err) {
      toast.error('Action failed', normalizeApiError(err).message);
    } finally {
      setActionLoading(false);
    }
  };

  const filtered = requests.filter((r) => {
    if (urgencyFilter && r.urgency !== urgencyFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const sName = shelters[r.shelter_id]?.name.toLowerCase() ?? '';
      return (
        r.id.toLowerCase().includes(q) ||
        formatCategory(r.category).toLowerCase().includes(q) ||
        (r.notes ?? '').toLowerCase().includes(q) ||
        sName.includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-winter-900">Shelter Requests</h1>
          <p className="mt-1 text-sm text-slate-600">
            {user?.role === 'VOLUNTEER' || user?.role === 'CENTRE_MANAGER'
              ? 'Live open shelter demand visible across the network.'
              : 'Manage request quantities, urgency, approvals, and matching.'}
          </p>
        </div>
        {canCreate && (
          <Link to="/requests/new" className="btn-primary">
            <Plus className="h-4 w-4" />
            New Shelter Request
          </Link>
        )}
      </div>

      <div className="card grid gap-3 p-4 sm:grid-cols-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search shelter, id, notes..."
            className="input-field pl-9"
            aria-label="Search requests"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as RequestStatus | '');
            setCursorStack([null]);
          }}
          className="input-field"
          aria-label="Filter by status"
        >
          <option value="">All Statuses</option>
          <option value="open">Open</option>
          <option value="pending_approval">Pending Approval</option>
          <option value="fulfilled">Fulfilled</option>
          <option value="cancelled">Cancelled</option>
          <option value="rejected">Rejected</option>
        </select>

        <select
          value={urgencyFilter}
          onChange={(e) => setUrgencyFilter(e.target.value as Urgency | '')}
          className="input-field"
          aria-label="Filter by urgency"
        >
          <option value="">All Urgencies</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && <SkeletonRows rows={5} />}

      {!loading && !error && filtered.length === 0 && (
        <EmptyState
          title="No shelter requests found"
          description="No requests match your current filter settings."
          action={
            canCreate ? (
              <Link to="/requests/new" className="btn-primary">
                Create Request
              </Link>
            ) : undefined
          }
        />
      )}

      {!loading && !error && filtered.length > 0 && (
        <div className="space-y-3">
          {filtered.map((r) => {
            const canManageThis =
              user?.role === 'NGO_ADMIN' ||
              (user?.role === 'SHELTER_MANAGER' && user.shelter_id === r.shelter_id);
            const isLive = r.status === 'open' || r.status === 'pending_approval';
            const canMatch =
              r.status === 'open' && (user?.role === 'NGO_ADMIN' || user?.role === 'SHELTER_MANAGER');

            return (
              <div key={r.id} className="card p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-bold text-winter-900">
                        {formatCategory(r.category)}
                      </span>
                      <UrgencyBadge urgency={r.urgency} />
                      <StatusBadge status={r.status} />
                      <SeedBadge isSeed={r.is_seed} />
                      {r.size && (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                          Size {r.size}
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-medium text-slate-700">
                      {shelters[r.shelter_id]?.name ?? r.shelter_id}
                      {shelters[r.shelter_id]?.city ? ` (${shelters[r.shelter_id].city})` : ''}
                    </p>
                    <p className="text-xs text-slate-500">
                      Open: <strong>{r.qty_open}</strong> · Reserved: <strong>{r.qty_reserved}</strong> · Delivered:{' '}
                      <strong>{r.qty_delivered}</strong> · Needed: <strong>{r.qty_needed}</strong> · Created{' '}
                      {formatDateTime(r.created_at)}
                    </p>
                    {r.notes && <p className="text-xs text-slate-600">Notes: {r.notes}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canMatch && (
                      <Link to={`/matching?requestId=${r.id}`} className="btn-secondary py-1.5 px-3 text-xs">
                        <HeartHandshake className="h-3.5 w-3.5" />
                        Smart Matches
                      </Link>
                    )}

                    {user?.role === 'NGO_ADMIN' && r.status === 'pending_approval' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ req: r, type: 'approve' })}
                          className="btn-primary py-1.5 px-3 text-xs"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ req: r, type: 'reject' })}
                          className="btn-danger py-1.5 px-3 text-xs"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Reject
                        </button>
                      </>
                    )}

                    {canManageThis && isLive && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEdit(r)}
                          className="btn-secondary py-1.5 px-3 text-xs"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ req: r, type: 'cancel' })}
                          className="btn-danger py-1.5 px-3 text-xs"
                        >
                          Cancel Request
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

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

      {/* Edit Request Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-winter-950/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-elevated">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-winter-900">Edit Request {editing.id}</h2>
              <button type="button" onClick={() => setEditing(null)} className="rounded p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={submitEdit} className="mt-4 space-y-4">
              <div>
                <label htmlFor="edit-qty" className="block text-xs font-medium text-winter-900">
                  Total Quantity Needed (min {editing.qty_reserved + editing.qty_delivered})
                </label>
                <input
                  id="edit-qty"
                  type="number"
                  min={Math.max(1, editing.qty_reserved + editing.qty_delivered)}
                  max={100000}
                  value={editQty}
                  onChange={(e) => setEditQty(Number(e.target.value))}
                  className="input-field mt-1"
                  required
                />
              </div>
              <div>
                <label htmlFor="edit-urgency" className="block text-xs font-medium text-winter-900">
                  Urgency
                </label>
                <select
                  id="edit-urgency"
                  value={editUrgency}
                  onChange={(e) => setEditUrgency(e.target.value as Urgency)}
                  className="input-field mt-1"
                >
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </div>
              <div>
                <label htmlFor="edit-notes" className="block text-xs font-medium text-winter-900">
                  Notes
                </label>
                <textarea
                  id="edit-notes"
                  rows={3}
                  maxLength={500}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="input-field mt-1"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEditing(null)} className="btn-secondary">
                  Close
                </button>
                <button type="submit" disabled={savingEdit} className="btn-primary">
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction?.type === 'approve'
            ? 'Approve Shelter Request?'
            : confirmAction?.type === 'reject'
              ? 'Reject Shelter Request?'
              : 'Cancel Shelter Request?'
        }
        message={
          confirmAction?.type === 'approve'
            ? 'Approving opens this request for smart matching and volunteer claims.'
            : confirmAction?.type === 'reject'
              ? 'Rejecting permanently closes this pending request.'
              : 'Cancelling closes this request. Requests with active reservations cannot be cancelled until pickups are cancelled.'
        }
        confirmLabel={
          confirmAction?.type === 'approve'
            ? 'Approve'
            : confirmAction?.type === 'reject'
              ? 'Reject'
              : 'Cancel Request'
        }
        variant={confirmAction?.type === 'approve' ? 'primary' : 'danger'}
        loading={actionLoading}
        onConfirm={executeConfirmAction}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}
