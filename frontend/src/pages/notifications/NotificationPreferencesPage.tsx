import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, BellRing, Lock, Mail, MessageSquare, Save } from 'lucide-react';
import { notificationsApi } from '../../api/endpoints';
import { normalizeApiError } from '../../api/client';
import { ErrorBanner, PageLoader } from '../../components/ui/States';
import { useToast } from '../../context/ToastContext';
import { formatStatus } from '../../lib/format';
import type { NotificationPreferences } from '../../types/api';

const MANDATORY_EVENT = 'account_confirmed';

export function NotificationPreferencesPage() {
  const toast = useToast();
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await notificationsApi.getPreferences();
      setPrefs(data);
      setPhone(data.phone || '');
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prefs) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await notificationsApi.updatePreferences({
        in_app: prefs.in_app,
        email: prefs.email,
        sms: prefs.sms,
        phone: phone.trim() ? phone.trim() : null,
        events: prefs.events,
      });
      setPrefs(updated);
      setPhone(updated.phone || '');
      toast.success('Preferences saved', 'Your notification settings were updated.');
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <PageLoader label="Loading notification preferences..." />;
  if (!prefs) return <ErrorBanner message={error || 'Unable to load preferences'} onRetry={load} />;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link
        to="/notifications"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-winter-700 hover:underline"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Notifications
      </Link>

      <div>
        <h1 className="text-2xl font-bold text-winter-900">Notification Preferences</h1>
        <p className="mt-1 text-sm text-slate-600">
          Choose which channels and events you receive. Mandatory security/account alerts cannot be disabled.
        </p>
      </div>

      {error && <ErrorBanner message={error} />}

      <form onSubmit={handleSave} className="space-y-6">
        <div className="card space-y-4 p-6">
          <h2 className="text-base font-bold text-winter-900">Delivery Channels</h2>

          <label className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 p-4">
            <div className="flex items-center gap-3">
              <BellRing className="h-5 w-5 text-winter-600" />
              <div>
                <p className="text-sm font-semibold text-winter-900">In-App Notifications</p>
                <p className="text-xs text-slate-500">Show alerts in the top notification bell and inbox.</p>
              </div>
            </div>
            <input
              type="checkbox"
              checked={prefs.in_app}
              onChange={(e) => setPrefs({ ...prefs, in_app: e.target.checked })}
              aria-label="Enable in-app notifications"
              className="h-4 w-4 rounded border-slate-300 text-winter-600 focus:ring-winter-500"
            />
          </label>

          <label className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 p-4">
            <div className="flex items-center gap-3">
              <Mail className="h-5 w-5 text-winter-600" />
              <div>
                <p className="text-sm font-semibold text-winter-900">Email Notifications</p>
                <p className="text-xs text-slate-500">Delivered via Amazon SES in production (local outbox in dev).</p>
              </div>
            </div>
            <input
              type="checkbox"
              checked={prefs.email}
              onChange={(e) => setPrefs({ ...prefs, email: e.target.checked })}
              aria-label="Enable email notifications"
              className="h-4 w-4 rounded border-slate-300 text-winter-600 focus:ring-winter-500"
            />
          </label>

          <div className="rounded-xl border border-slate-200 p-4">
            <label className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <MessageSquare className="h-5 w-5 text-warm-500" />
                <div>
                  <p className="text-sm font-semibold text-winter-900">SMS Alerts</p>
                  <p className="text-xs text-slate-500">Delivered via Amazon SNS when a valid phone number is saved.</p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={prefs.sms}
                onChange={(e) => setPrefs({ ...prefs, sms: e.target.checked })}
                aria-label="Enable SMS notifications"
                className="h-4 w-4 rounded border-slate-300 text-winter-600 focus:ring-winter-500"
              />
            </label>
            <div className="mt-3">
              <label htmlFor="pref-phone" className="block text-xs font-medium text-winter-900">
                Mobile Phone Number (E.164 recommended, e.g. +919876543210)
              </label>
              <input
                id="pref-phone"
                type="tel"
                maxLength={30}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="input-field mt-1"
              />
            </div>
          </div>
        </div>

        <div className="card space-y-3 p-6">
          <h2 className="text-base font-bold text-winter-900">Event Subscriptions</h2>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {Object.entries(prefs.events).map(([ev, enabled]) => {
              const isMandatory = ev === MANDATORY_EVENT;
              return (
                <label
                  key={ev}
                  className={`flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-sm ${
                    isMandatory ? 'border-slate-200 bg-slate-50' : 'border-slate-200 bg-white'
                  }`}
                >
                  <span className="flex items-center gap-1.5 text-xs font-medium text-winter-900">
                    {isMandatory && <Lock className="h-3.5 w-3.5 text-slate-400" />}
                    {formatStatus(ev)}
                  </span>
                  <input
                    type="checkbox"
                    checked={isMandatory ? true : enabled}
                    disabled={isMandatory}
                    onChange={(e) =>
                      setPrefs({
                        ...prefs,
                        events: { ...prefs.events, [ev]: e.target.checked },
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-winter-600 focus:ring-winter-500 disabled:opacity-60"
                  />
                </label>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="btn-primary">
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
        </div>
      </form>
    </div>
  );
}
