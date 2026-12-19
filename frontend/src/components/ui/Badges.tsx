import { formatRole, formatStatus } from '../../lib/format';
import type { Role } from '../../types/api';

const STATUS_STYLES: Record<string, string> = {
  open: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  active: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  reserved: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  collected: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
  pickup_confirmed: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
  in_transit: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  pending_approval: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  pending: 'bg-slate-100 text-slate-700 ring-slate-500/20',
  needs_inspection: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  new: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  good: 'bg-winter-50 text-winter-700 ring-winter-600/20',
  fulfilled: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  delivered: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  confirmed: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  discrepancy: 'bg-orange-50 text-orange-800 ring-orange-600/20',
  cancelled: 'bg-slate-100 text-slate-600 ring-slate-500/20',
  expired: 'bg-slate-100 text-slate-600 ring-slate-500/20',
  rejected: 'bg-red-50 text-red-700 ring-red-600/20',
};

const URGENCY_STYLES: Record<string, string> = {
  critical: 'bg-red-50 text-red-700 ring-red-600/20',
  high: 'bg-warm-50 text-warm-700 ring-warm-600/20',
  medium: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  low: 'bg-slate-100 text-slate-600 ring-slate-500/20',
};

const ROLE_STYLES: Record<Role, string> = {
  NGO_ADMIN: 'bg-winter-900 text-white ring-winter-900/20',
  CENTRE_MANAGER: 'bg-winter-100 text-winter-800 ring-winter-600/20',
  SHELTER_MANAGER: 'bg-warm-100 text-warm-700 ring-warm-600/20',
  VOLUNTEER: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
};

export function StatusBadge({ status }: { status: string }) {
  const cls = STATUS_STYLES[status] ?? 'bg-slate-100 text-slate-700 ring-slate-500/20';
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${cls}`}>
      {formatStatus(status)}
    </span>
  );
}

export function UrgencyBadge({ urgency }: { urgency: string }) {
  const cls = URGENCY_STYLES[urgency] ?? 'bg-slate-100 text-slate-700 ring-slate-500/20';
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${cls}`}>
      {formatStatus(urgency)}
    </span>
  );
}

export function RoleBadge({ role }: { role: Role }) {
  const cls = ROLE_STYLES[role] ?? 'bg-slate-100 text-slate-700 ring-slate-500/20';
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${cls}`}>
      {formatRole(role)}
    </span>
  );
}

export function SeedBadge({ isSeed }: { isSeed?: boolean }) {
  if (!isSeed) return null;
  return (
    <span className="inline-flex items-center rounded-full bg-purple-50 px-2 py-0.5 text-[11px] font-medium text-purple-700 ring-1 ring-inset ring-purple-600/20">
      Demo Seed
    </span>
  );
}
