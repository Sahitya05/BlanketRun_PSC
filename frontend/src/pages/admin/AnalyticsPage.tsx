import { useCallback, useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, Info, RefreshCw } from 'lucide-react';
import { adminApi } from '../../api/endpoints';
import { normalizeApiError } from '../../api/client';
import { UrgencyBadge } from '../../components/ui/Badges';
import { EmptyState, ErrorBanner, SkeletonRows } from '../../components/ui/States';
import { formatCategory, formatDateTime, formatPercent, formatStatus } from '../../lib/format';
import type { AnalyticsSource, AnalyticsSummary } from '../../types/api';

const PIE_COLORS = ['#0e90e8', '#f59e0b', '#f97316', '#10b981', '#ef4444'];

export function AnalyticsPage() {
  const [source, setSource] = useState<AnalyticsSource>('all');
  const [data, setData] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const summary = await adminApi.getAnalytics(source);
      setData(summary);
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [source]);

  useEffect(() => {
    load();
  }, [load]);

  const categoryData = data
    ? Object.entries(data.by_category).map(([key, vals]) => ({
        category: formatCategory(key),
        donated: vals.donated ?? 0,
        available: vals.available ?? 0,
        reserved: vals.reserved ?? 0,
        delivered: vals.delivered ?? 0,
      }))
    : [];

  const stockPieData = data
    ? [
        { name: 'Available', value: data.inventory.available },
        { name: 'Awaiting Inspection', value: data.inventory.awaiting_inspection },
        { name: 'Reserved', value: data.inventory.reserved },
        { name: 'Delivered', value: data.inventory.delivered },
        { name: 'Discarded', value: data.inventory.discarded },
      ].filter((d) => d.value > 0)
    : [];

  const deliveryStatusData = data
    ? Object.entries(data.deliveries.by_status).map(([status, count]) => ({
        status: formatStatus(status),
        count,
      }))
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-winter-900">Platform Analytics</h1>
          <p className="mt-1 text-sm text-slate-600">
            Computed live from backend records (`GET /admin/analytics?source={source}`). Nothing is simulated.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1" role="group" aria-label="Data source filter">
            {(['all', 'real', 'seed'] as AnalyticsSource[]).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setSource(opt)}
                className={`rounded-md px-3 py-1 text-xs font-semibold capitalize transition ${
                  source === opt ? 'bg-winter-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
          <button type="button" onClick={load} className="btn-secondary py-1.5 text-xs">
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {data && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-winter-200 bg-winter-50 px-4 py-3 text-xs text-winter-900">
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 shrink-0 text-winter-700" />
            <span>
              Filter: <strong className="uppercase">{data.data_source.filter}</strong> · Database contains{' '}
              <strong>{data.data_source.real_records}</strong> real records and{' '}
              <strong>{data.data_source.seed_records}</strong> seeded demo records.
              {data.data_source.filter !== 'real' && data.data_source.seed_records > 0 && (
                <span className="ml-1 font-semibold text-purple-700">(Includes seeded demo data)</span>
              )}
            </span>
          </div>
          <span className="text-slate-500">Generated {formatDateTime(data.generated_at)}</span>
        </div>
      )}

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && <SkeletonRows rows={5} />}

      {!loading && data && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="card p-4">
              <p className="text-xs font-semibold uppercase text-slate-500">Volunteers (30d Active / Total)</p>
              <p className="mt-1.5 text-2xl font-bold text-winter-900">
                {data.volunteers.active_last_30_days}{' '}
                <span className="text-sm font-medium text-slate-500">/ {data.volunteers.registered}</span>
              </p>
            </div>
            <div className="card p-4">
              <p className="text-xs font-semibold uppercase text-slate-500">Shelters (Served / Registered)</p>
              <p className="mt-1.5 text-2xl font-bold text-winter-900">
                {data.shelters.served}{' '}
                <span className="text-sm font-medium text-slate-500">/ {data.shelters.registered}</span>
              </p>
            </div>
            <div className="card p-4">
              <p className="text-xs font-semibold uppercase text-slate-500">Delivery Completion Rate</p>
              <p className="mt-1.5 text-2xl font-bold text-emerald-700">
                {formatPercent(data.deliveries.completion_rate)}
              </p>
              <p className="text-xs text-slate-500">
                {data.deliveries.receipt_discrepancies} receipt discrepancies
              </p>
            </div>
            <div className="card p-4">
              <p className="text-xs font-semibold uppercase text-slate-500">Unfulfilled Demand</p>
              <p className="mt-1.5 text-2xl font-bold text-warm-600">{data.requests.unfulfilled_demand}</p>
              <p className="text-xs text-slate-500">
                {data.requests.open} open · {data.requests.pending} pending approval
              </p>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Inventory Distribution by Category */}
            <div className="card p-5">
              <h2 className="text-base font-bold text-winter-900">Inventory Distribution by Category</h2>
              {categoryData.length === 0 ? (
                <EmptyState icon={<BarChart3 className="h-5 w-5" />} title="No category data" description="No donations in selected source." />
              ) : (
                <div className="mt-4 h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={categoryData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="category" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="available" name="Available" fill="#0e90e8" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="reserved" name="Reserved" fill="#f97316" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="delivered" name="Delivered" fill="#10b981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Stock Composition */}
            <div className="card p-5">
              <h2 className="text-base font-bold text-winter-900">Overall Stock Lifecycle Split</h2>
              {stockPieData.length === 0 ? (
                <div className="py-16 text-center text-sm text-slate-500">No inventory stock recorded for this filter.</div>
              ) : (
                <div className="mt-4 h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={stockPieData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        outerRadius={90}
                        label
                      >
                        {stockPieData.map((entry, idx) => (
                          <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Delivery Status Breakdown */}
            <div className="card p-5">
              <h2 className="text-base font-bold text-winter-900">Delivery Status Breakdown</h2>
              {deliveryStatusData.length === 0 ? (
                <div className="py-16 text-center text-sm text-slate-500">No deliveries recorded for this filter.</div>
              ) : (
                <div className="mt-4 h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={deliveryStatusData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="status" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="count" name="Deliveries" fill="#035ba0" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Monthly Trends */}
            <div className="card p-5">
              <h2 className="text-base font-bold text-winter-900">Monthly Donated vs Delivered Units</h2>
              {data.monthly.length === 0 ? (
                <div className="py-16 text-center text-sm text-slate-500">No monthly trend records for this filter.</div>
              ) : (
                <div className="mt-4 h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={data.monthly}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Area
                        type="monotone"
                        dataKey="donated"
                        name="Donated"
                        stroke="#0e90e8"
                        fill="#bae0fd"
                      />
                      <Area
                        type="monotone"
                        dataKey="delivered"
                        name="Delivered"
                        stroke="#10b981"
                        fill="#a7f3d0"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Urgent Requests Table */}
          <div className="card overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-bold text-winter-900">Top Urgent Open Shelter Requests</h2>
            </div>
            {data.requests.urgent.length === 0 ? (
              <p className="p-6 text-center text-sm text-slate-500">No critical or high-urgency open requests.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Request ID</th>
                      <th className="px-4 py-3">Shelter</th>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3">Urgency</th>
                      <th className="px-4 py-3">Units Still Open</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.requests.urgent.map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-3 font-mono text-xs">{r.id}</td>
                        <td className="px-4 py-3 font-medium text-winter-900">{r.shelter ?? '—'}</td>
                        <td className="px-4 py-3">{formatCategory(r.category)}</td>
                        <td className="px-4 py-3"><UrgencyBadge urgency={r.urgency} /></td>
                        <td className="px-4 py-3 font-semibold text-warm-700">{r.qty_open}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
