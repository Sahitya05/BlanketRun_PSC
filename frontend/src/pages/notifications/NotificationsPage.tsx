import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Check, CheckCheck, Eye, Settings, X } from 'lucide-react';
import { notificationsApi } from '../../api/endpoints';
import { normalizeApiError } from '../../api/client';
import { SeedBadge, StatusBadge } from '../../components/ui/Badges';
import { EmptyState, ErrorBanner, PaginationControls, SkeletonRows } from '../../components/ui/States';
import { useToast } from '../../context/ToastContext';
import { formatDateTime, formatStatus } from '../../lib/format';
import type { NotificationRecord } from '../../types/api';

export function NotificationsPage() {
  const toast = useToast();
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [cursorStack, setCursorStack] = useState<(string | null)[]>([null]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<NotificationRecord | null>(null);

  const currentCursor = cursorStack[cursorStack.length - 1];

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await notificationsApi.list({
        limit: 25,
        cursor: currentCursor,
        unread_only: unreadOnly,
      });
      setItems(res.items);
      setUnreadCount(res.unread_count);
      setNextCursor(res.next_cursor);
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [currentCursor, unreadOnly]);

  useEffect(() => {
    load();
  }, [load]);

  const handleMarkRead = async (id: string) => {
    try {
      await notificationsApi.markRead(id);
      await load();
    } catch (err) {
      toast.error('Failed to mark read', normalizeApiError(err).message);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      const res = await notificationsApi.markAllRead();
      toast.success('All caught up', `Marked ${res.updated} notification(s) as read.`);
      await load();
    } catch (err) {
      toast.error('Action failed', normalizeApiError(err).message);
    }
  };

  const handleInspect = async (id: string) => {
    try {
      const rec = await notificationsApi.get(id);
      setSelected(rec);
    } catch (err) {
      toast.error('Could not load details', normalizeApiError(err).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-winter-900">Notifications</h1>
          <p className="mt-1 text-sm text-slate-600">
            Real-time event inbox for your BlanketRun role and scope ({unreadCount} unread).
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {unreadCount > 0 && (
            <button type="button" onClick={handleMarkAllRead} className="btn-secondary">
              <CheckCheck className="h-4 w-4" />
              Mark All Read
            </button>
          )}
          <Link to="/notifications/preferences" className="btn-primary">
            <Settings className="h-4 w-4" />
            Preferences
          </Link>
        </div>
      </div>

      <div className="card flex items-center justify-between p-4">
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
          <button
            type="button"
            onClick={() => {
              setUnreadOnly(false);
              setCursorStack([null]);
            }}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
              !unreadOnly ? 'bg-winter-600 text-white' : 'text-slate-600 hover:bg-white'
            }`}
          >
            All Notifications
          </button>
          <button
            type="button"
            onClick={() => {
              setUnreadOnly(true);
              setCursorStack([null]);
            }}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
              unreadOnly ? 'bg-winter-600 text-white' : 'text-slate-600 hover:bg-white'
            }`}
          >
            Unread ({unreadCount})
          </button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && <SkeletonRows rows={5} />}

      {!loading && !error && items.length === 0 && (
        <EmptyState
          icon={<Bell className="h-6 w-6" />}
          title={unreadOnly ? 'No unread notifications' : 'No notifications yet'}
          description={
            unreadOnly
              ? 'You have read all your notifications.'
              : 'Notifications will appear here when donations, requests, reservations, or deliveries update.'
          }
        />
      )}

      {!loading && !error && items.length > 0 && (
        <div className="space-y-3">
          {items.map((n) => (
            <div
              key={n.id}
              className={`card p-4 transition ${
                n.read ? 'bg-white' : 'border-winter-200 bg-winter-50/50'
              }`}
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {!n.read && (
                      <span className="h-2 w-2 rounded-full bg-warm-500" aria-label="Unread" />
                    )}
                    <h2 className="text-sm font-bold text-winter-900">{n.title}</h2>
                    <StatusBadge status={n.delivery_status} />
                    <SeedBadge isSeed={n.is_seed} />
                  </div>
                  <p className="text-sm text-slate-700">{n.message}</p>
                  <p className="text-xs text-slate-500">
                    {formatStatus(n.event_type)} · {formatDateTime(n.created_at)}
                    {n.read_at ? ` · Read ${formatDateTime(n.read_at)}` : ''}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleInspect(n.id)}
                    className="btn-secondary py-1.5 px-2.5 text-xs"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Details
                  </button>
                  {!n.read && (
                    <button
                      type="button"
                      onClick={() => handleMarkRead(n.id)}
                      className="btn-primary py-1.5 px-2.5 text-xs"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Mark Read
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}

          <div className="card">
            <PaginationControls
              count={items.length}
              hasPrev={cursorStack.length > 1}
              hasNext={Boolean(nextCursor)}
              onPrev={() => setCursorStack((s) => (s.length > 1 ? s.slice(0, -1) : s))}
              onNext={() => nextCursor && setCursorStack((s) => [...s, nextCursor])}
            />
          </div>
        </div>
      )}

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-winter-950/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-elevated">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-winter-900">Notification Details</h2>
              <button type="button" onClick={() => setSelected(null)} className="rounded p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              <div>
                <p className="font-semibold text-winter-900">{selected.title}</p>
                <p className="mt-1 text-slate-700">{selected.message}</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="font-semibold text-slate-700">Channel Delivery Status</p>
                <div className="mt-2 space-y-1">
                  {Object.entries(selected.channels).map(([ch, st]) => (
                    <div key={ch} className="flex items-center justify-between">
                      <span className="capitalize text-slate-600">{ch.replace('_', ' ')}</span>
                      <StatusBadge status={st.status} />
                    </div>
                  ))}
                </div>
              </div>
              <p className="font-mono text-[11px] text-slate-400">
                {selected.entity_type} · {selected.entity_id}
              </p>
            </div>
            <div className="mt-5 flex justify-end">
              <button type="button" onClick={() => setSelected(null)} className="btn-secondary text-xs">
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
