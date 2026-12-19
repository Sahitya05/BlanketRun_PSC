import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, Settings } from 'lucide-react';
import { notificationsApi } from '../../api/endpoints';
import { normalizeApiError } from '../../api/client';
import { formatDateTime } from '../../lib/format';
import type { NotificationRecord } from '../../types/api';

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await notificationsApi.list({ limit: 8 });
      setItems(res.items);
      setUnreadCount(res.unread_count);
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 30000);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleMarkRead = async (id: string) => {
    try {
      await notificationsApi.markRead(id);
      await load();
    } catch {
      // ignore inline error; user can view full page
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await notificationsApi.markAllRead();
      await load();
    } catch {
      // ignore
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) load();
        }}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        aria-expanded={open}
        className="relative rounded-lg border border-slate-200 bg-white p-2 text-winter-900 transition hover:bg-slate-50"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-warm-500 px-1 text-[10px] font-bold text-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="region"
          aria-label="Recent notifications"
          className="absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-elevated sm:w-96"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div>
              <p className="text-sm font-bold text-winter-900">Notifications</p>
              <p className="text-[11px] text-slate-500">{unreadCount} unread</p>
            </div>
            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-winter-700 hover:bg-winter-50"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark all
                </button>
              )}
              <Link
                to="/notifications/preferences"
                onClick={() => setOpen(false)}
                aria-label="Notification preferences"
                className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-winter-900"
              >
                <Settings className="h-4 w-4" />
              </Link>
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
            {loading && items.length === 0 && (
              <p className="p-4 text-center text-xs text-slate-500">Loading notifications...</p>
            )}
            {error && (
              <p className="p-4 text-center text-xs text-red-600">{error}</p>
            )}
            {!loading && !error && items.length === 0 && (
              <p className="p-6 text-center text-xs text-slate-500">
                No notifications yet. Activity updates will appear here.
              </p>
            )}
            {items.map((n) => (
              <div
                key={n.id}
                className={`p-3.5 transition ${n.read ? 'bg-white' : 'bg-winter-50/60'}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-semibold text-winter-900">{n.title}</p>
                  {!n.read && (
                    <button
                      type="button"
                      onClick={() => handleMarkRead(n.id)}
                      className="shrink-0 text-[11px] font-semibold text-winter-700 hover:underline"
                    >
                      Mark read
                    </button>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-600">{n.message}</p>
                <p className="mt-1 text-[10px] text-slate-400">{formatDateTime(n.created_at)}</p>
              </div>
            ))}
          </div>

          <div className="border-t border-slate-100 bg-slate-50 px-4 py-2.5 text-center">
            <Link
              to="/notifications"
              onClick={() => setOpen(false)}
              className="text-xs font-semibold text-winter-700 hover:underline"
            >
              View All Notifications →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
