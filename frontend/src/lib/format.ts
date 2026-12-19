import type { Category, Role } from '../types/api';

export const CATEGORY_LABELS: Record<Category, string> = {
  blankets: 'Blankets',
  winter_jackets: 'Winter Jackets',
  sweaters: 'Sweaters',
  socks: 'Socks',
  winter_accessories: 'Winter Accessories',
  other_winter_essentials: 'Other Winter Essentials',
};

export const ROLE_LABELS: Record<Role, string> = {
  NGO_ADMIN: 'NGO Admin',
  CENTRE_MANAGER: 'Centre Manager',
  SHELTER_MANAGER: 'Shelter Manager',
  VOLUNTEER: 'Volunteer',
};

export function formatCategory(category: string): string {
  return CATEGORY_LABELS[category as Category] ?? category.replace(/_/g, ' ');
}

export function formatRole(role: string): string {
  return ROLE_LABELS[role as Role] ?? role;
}

export function formatStatus(status: string): string {
  return status.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function formatPercent(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined) return '—';
  return `${(ratio * 100).toFixed(1)}%`;
}

export function generateIdempotencyKey(prefix = 'claim'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
