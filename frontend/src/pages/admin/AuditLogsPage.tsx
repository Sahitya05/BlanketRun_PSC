import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Search, ShieldAlert } from 'lucide-react';
import { adminApi } from '../../api/endpoints';
import { normalizeApiError } from '../../api/client';
import { EmptyState, ErrorBanner, PaginationControls, SkeletonRows } from '../../components/ui/States';
import { formatDateTime } from '../../lib/format';
import type { AuditLog } from '../../types/api';

export function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [entityType, setEntityType] = useState('');
  const [entityId, setEntityId] = useState('');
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
      const res = await adminApi.listAuditLogs({
        limit: 50,
        cursor: currentCursor,
        entity_type: entityType || undefined,
        entity_id: entityId.trim() || undefined,
      });
      setLogs(res.items);
      setNextCursor(res.next_cursor);
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [currentCursor, entityType, entityId]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = logs.filter((l) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      l.action.toLowerCase().includes(q) ||
      l.actor_id.toLowerCase().includes(q) ||
      l.entity_id.toLowerCase().includes(q) ||
      l.entity_type.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-winter-900">Audit Logs</h1>
          <p className="mt-1 text-sm text-slate-600">
            Immutable atomic audit entries committed alongside every state transition.
          </p>
        </div>
        <button type="button" onClick={load} className="btn-secondary">
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </div>

      <div className="card grid gap-3 p-4 sm:grid-cols-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search action, actor, entity..."
            className="input-field pl-9"
            aria-label="Search audit logs"
          />
        </div>
        <select
          value={entityType}
          onChange={(e) => {
            setEntityType(e.target.value);
            setCursorStack([null]);
          }}
          className="input-field"
          aria-label="Filter by entity type"
        >
          <option value="">All Entity Types</option>
          <option value="donation">Donation</option>
          <option value="request">Shelter Request</option>
          <option value="reservation">Reservation</option>
          <option value="delivery">Delivery</option>
          <option value="centre">Centre</option>
          <option value="shelter">Shelter</option>
          <option value="user">User</option>
        </select>
        <input
          type="text"
          value={entityId}
          onChange={(e) => {
            setEntityId(e.target.value);
            setCursorStack([null]);
          }}
          placeholder="Exact entity ID (optional)"
          className="input-field"
          aria-label="Filter by exact entity ID"
        />
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && <SkeletonRows rows={6} />}

      {!loading && !error && filtered.length === 0 && (
        <EmptyState
          icon={<ShieldAlert className="h-6 w-6" />}
          title="No audit logs found"
          description="No audit entries match the current filters."
        />
      )}

      {!loading && !error && filtered.length > 0 && (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Entity</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filtered.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatDateTime(log.created_at)}</td>
                    <td className="px-4 py-3">
                      <span className="font-semibold text-winter-900">{log.entity_type}</span>
                      <span className="ml-1.5 font-mono text-slate-500">{log.entity_id}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-winter-50 px-2.5 py-0.5 font-semibold text-winter-800">
                        {log.action}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600">{log.actor_id}</td>
                    <td className="max-w-xs truncate px-4 py-3 font-mono text-[11px] text-slate-500" title={JSON.stringify(log.details)}>
                      {Object.keys(log.details || {}).length > 0 ? JSON.stringify(log.details) : '—'}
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
