import { MapPin, Package, ShieldCheck } from 'lucide-react';
import { formatCategory, formatStatus } from '../../lib/format';
import type { Opportunity } from '../../types/api';

interface MatchScoreCardProps {
  opportunity: Opportunity;
  action?: React.ReactNode;
}

export function MatchScoreCard({ opportunity, action }: MatchScoreCardProps) {
  return (
    <div className="card p-5 transition hover:shadow-elevated">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-winter-100 px-3 py-1 text-xs font-bold text-winter-800">
              Score {opportunity.score.toFixed(1)} / 100
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-warm-50 px-2.5 py-1 text-xs font-semibold text-warm-700">
              <Package className="h-3.5 w-3.5" />
              {opportunity.suggested_qty} {formatCategory(opportunity.category)}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
              <MapPin className="h-3.5 w-3.5" />
              {opportunity.distance_km.toFixed(1)} km
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              {formatStatus(opportunity.item.condition)}
              {opportunity.item.size ? ` (${opportunity.item.size})` : ''}
            </span>
          </div>

          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Pickup Centre</p>
              <p className="font-semibold text-winter-900">{opportunity.centre.name}</p>
              <p className="text-xs text-slate-500">
                {opportunity.centre.address}, {opportunity.centre.city}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Destination Shelter</p>
              <p className="font-semibold text-winter-900">{opportunity.shelter.name}</p>
              <p className="text-xs text-slate-500">
                {opportunity.shelter.address}, {opportunity.shelter.city}
              </p>
            </div>
          </div>
        </div>

        {action && <div className="shrink-0">{action}</div>}
      </div>

      <div className="mt-4 border-t border-slate-100 pt-4">
        <p className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Deterministic Score Breakdown
        </p>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {opportunity.factors.map((factor) => {
            const pct = Math.min(100, Math.max(0, Math.round(factor.normalized * 100)));
            return (
              <div key={factor.name} className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-winter-900">{factor.name}</span>
                  <span className="font-bold text-winter-700">+{factor.points.toFixed(1)} pts</span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-winter-500"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <p className="mt-1.5 text-[11px] font-medium text-slate-700">{factor.raw}</p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Weight {(factor.weight * 100).toFixed(0)}% · {factor.explanation}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
