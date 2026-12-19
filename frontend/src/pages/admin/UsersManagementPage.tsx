import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Plus, Search, Shield, UserCheck, UserX, X } from 'lucide-react';
import { placesApi, usersApi } from '../../api/endpoints';
import { normalizeApiError } from '../../api/client';
import { RoleBadge, SeedBadge } from '../../components/ui/Badges';
import { ConfirmDialog, EmptyState, ErrorBanner, PaginationControls, SkeletonRows } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import type { Place, Role, User } from '../../types/api';

const createUserSchema = z
  .object({
    id: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{3,64}$/, 'Must be 3-64 letters, digits, - or _'),
    name: z.string().trim().min(1, 'Name is required').max(80),
    email: z.string().trim().email('Valid email required').max(120),
    role: z.enum(['NGO_ADMIN', 'CENTRE_MANAGER', 'SHELTER_MANAGER', 'VOLUNTEER']),
    centre_id: z.string().optional(),
    shelter_id: z.string().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.role === 'CENTRE_MANAGER' && !val.centre_id) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['centre_id'], message: 'Centre is required' });
    }
    if (val.role === 'SHELTER_MANAGER' && !val.shelter_id) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['shelter_id'], message: 'Shelter is required' });
    }
  });

type CreateUserForm = z.infer<typeof createUserSchema>;

export function UsersManagementPage() {
  const { user: currentUser } = useAuth();
  const toast = useToast();

  const [users, setUsers] = useState<User[]>([]);
  const [centres, setCentres] = useState<Place[]>([]);
  const [shelters, setShelters] = useState<Place[]>([]);
  const [roleFilter, setRoleFilter] = useState<Role | ''>('');
  const [search, setSearch] = useState('');
  const [cursorStack, setCursorStack] = useState<(string | null)[]>([null]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [roleTarget, setRoleTarget] = useState<User | null>(null);
  const [nextRole, setNextRole] = useState<Role>('VOLUNTEER');
  const [nextCentreId, setNextCentreId] = useState('');
  const [nextShelterId, setNextShelterId] = useState('');
  const [savingRole, setSavingRole] = useState(false);

  const [activeTarget, setActiveTarget] = useState<User | null>(null);
  const [savingActive, setSavingActive] = useState(false);

  const currentCursor = cursorStack[cursorStack.length - 1];

  const {
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateUserForm>({
    resolver: zodResolver(createUserSchema),
    defaultValues: { id: '', name: '', email: '', role: 'VOLUNTEER', centre_id: '', shelter_id: '' },
  });

  const createRole = watch('role');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [uRes, cRes, sRes] = await Promise.all([
        usersApi.listUsers({ limit: 25, cursor: currentCursor, role: roleFilter || undefined }),
        placesApi.listCentres({ limit: 100 }),
        placesApi.listShelters({ limit: 100 }),
      ]);
      setUsers(uRes.items);
      setNextCursor(uRes.next_cursor);
      setCentres(cRes.items);
      setShelters(sRes.items);
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [currentCursor, roleFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const onCreateSubmit = async (values: CreateUserForm) => {
    setCreateError(null);
    try {
      await usersApi.createUser({
        id: values.id,
        name: values.name,
        email: values.email,
        role: values.role,
        centre_id: values.role === 'CENTRE_MANAGER' ? values.centre_id : undefined,
        shelter_id: values.role === 'SHELTER_MANAGER' ? values.shelter_id : undefined,
      });
      toast.success('User created', `${values.name} added as ${values.role}.`);
      setCreateOpen(false);
      reset();
      await load();
    } catch (err) {
      setCreateError(normalizeApiError(err).message);
    }
  };

  const openRoleModal = (u: User) => {
    setRoleTarget(u);
    setNextRole(u.role);
    setNextCentreId(u.centre_id || (centres[0]?.id ?? ''));
    setNextShelterId(u.shelter_id || (shelters[0]?.id ?? ''));
  };

  const saveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleTarget) return;
    setSavingRole(true);
    try {
      await usersApi.setUserRole(roleTarget.id, {
        role: nextRole,
        centre_id: nextRole === 'CENTRE_MANAGER' ? nextCentreId : null,
        shelter_id: nextRole === 'SHELTER_MANAGER' ? nextShelterId : null,
      });
      toast.success('Role updated', `${roleTarget.name} is now ${nextRole}.`);
      setRoleTarget(null);
      await load();
    } catch (err) {
      toast.error('Role update failed', normalizeApiError(err).message);
    } finally {
      setSavingRole(false);
    }
  };

  const toggleActive = async () => {
    if (!activeTarget) return;
    setSavingActive(true);
    try {
      await usersApi.setUserActive(activeTarget.id, !activeTarget.active);
      toast.success(
        activeTarget.active ? 'Account disabled' : 'Account activated',
        `${activeTarget.name} status updated.`,
      );
      setActiveTarget(null);
      await load();
    } catch (err) {
      toast.error('Status update failed', normalizeApiError(err).message);
    } finally {
      setSavingActive(false);
    }
  };

  const filtered = users.filter((u) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      u.name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.id.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-winter-900">User Management</h1>
          <p className="mt-1 text-sm text-slate-600">
            Assign roles, link centre/shelter managers, and activate or disable accounts.
          </p>
        </div>
        <button type="button" onClick={() => setCreateOpen(true)} className="btn-primary">
          <Plus className="h-4 w-4" />
          Add User Profile
        </button>
      </div>

      <div className="card grid gap-3 p-4 sm:grid-cols-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, id..."
            className="input-field pl-9"
            aria-label="Search users"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => {
            setRoleFilter(e.target.value as Role | '');
            setCursorStack([null]);
          }}
          className="input-field"
          aria-label="Filter users by role"
        >
          <option value="">All Roles</option>
          <option value="NGO_ADMIN">NGO Admin</option>
          <option value="CENTRE_MANAGER">Centre Manager</option>
          <option value="SHELTER_MANAGER">Shelter Manager</option>
          <option value="VOLUNTEER">Volunteer</option>
        </select>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && <SkeletonRows rows={5} />}

      {!loading && !error && filtered.length === 0 && (
        <EmptyState title="No users found" description="No users match the selected filters." />
      )}

      {!loading && !error && filtered.length > 0 && (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Scope</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filtered.map((u) => {
                  const isSelf = u.id === currentUser?.id;
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-winter-900">{u.name}</span>
                          <SeedBadge isSeed={u.is_seed} />
                          {isSelf && (
                            <span className="rounded bg-winter-100 px-1.5 py-0.5 text-[10px] font-bold text-winter-800">
                              You
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500">{u.email} · {u.id}</p>
                      </td>
                      <td className="px-4 py-3.5"><RoleBadge role={u.role} /></td>
                      <td className="px-4 py-3.5 font-mono text-xs text-slate-600">
                        {u.centre_id || u.shelter_id || '—'}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            u.active ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {u.active ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        {isSelf ? (
                          <span className="text-xs text-slate-400">Self-edit disabled</span>
                        ) : (
                          <div className="inline-flex gap-2">
                            <button
                              type="button"
                              onClick={() => openRoleModal(u)}
                              className="btn-secondary py-1 px-2.5 text-xs"
                            >
                              <Shield className="h-3.5 w-3.5" />
                              Role
                            </button>
                            <button
                              type="button"
                              onClick={() => setActiveTarget(u)}
                              className={u.active ? 'btn-danger py-1 px-2.5 text-xs' : 'btn-primary py-1 px-2.5 text-xs'}
                            >
                              {u.active ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                              {u.active ? 'Disable' : 'Activate'}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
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

      {/* Create User Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-winter-950/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-elevated">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-winter-900">Add User Profile</h2>
              <button type="button" onClick={() => setCreateOpen(false)} className="rounded p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            {createError && <div className="mt-3"><ErrorBanner message={createError} /></div>}
            <form onSubmit={handleSubmit(onCreateSubmit)} className="mt-4 space-y-3.5" noValidate>
              <div>
                <label htmlFor="u-id" className="block text-xs font-medium text-winter-900">User ID (Cognito sub)</label>
                <input id="u-id" className="input-field mt-1" placeholder="usr_manager01" {...register('id')} />
                {errors.id && <p className="mt-1 text-xs text-red-600">{errors.id.message}</p>}
              </div>
              <div>
                <label htmlFor="u-name" className="block text-xs font-medium text-winter-900">Full Name</label>
                <input id="u-name" className="input-field mt-1" {...register('name')} />
                {errors.name && <p className="mt-1 text-xs text-red-600">{errors.name.message}</p>}
              </div>
              <div>
                <label htmlFor="u-email" className="block text-xs font-medium text-winter-900">Email</label>
                <input id="u-email" type="email" className="input-field mt-1" {...register('email')} />
                {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>}
              </div>
              <div>
                <label htmlFor="u-role" className="block text-xs font-medium text-winter-900">Role</label>
                <select id="u-role" className="input-field mt-1" {...register('role')}>
                  <option value="VOLUNTEER">Volunteer</option>
                  <option value="CENTRE_MANAGER">Centre Manager</option>
                  <option value="SHELTER_MANAGER">Shelter Manager</option>
                  <option value="NGO_ADMIN">NGO Admin</option>
                </select>
              </div>
              {createRole === 'CENTRE_MANAGER' && (
                <div>
                  <label htmlFor="u-centre" className="block text-xs font-medium text-winter-900">Assigned Centre</label>
                  <select id="u-centre" className="input-field mt-1" {...register('centre_id')}>
                    <option value="">Select centre...</option>
                    {centres.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  {errors.centre_id && <p className="mt-1 text-xs text-red-600">{errors.centre_id.message}</p>}
                </div>
              )}
              {createRole === 'SHELTER_MANAGER' && (
                <div>
                  <label htmlFor="u-shelter" className="block text-xs font-medium text-winter-900">Assigned Shelter</label>
                  <select id="u-shelter" className="input-field mt-1" {...register('shelter_id')}>
                    <option value="">Select shelter...</option>
                    {shelters.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  {errors.shelter_id && <p className="mt-1 text-xs text-red-600">{errors.shelter_id.message}</p>}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary">Cancel</button>
                <button type="submit" disabled={isSubmitting} className="btn-primary">
                  {isSubmitting ? 'Creating...' : 'Create User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Update Role Modal */}
      {roleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-winter-950/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-elevated">
            <h2 className="text-lg font-bold text-winter-900">Update Role for {roleTarget.name}</h2>
            <form onSubmit={saveRole} className="mt-4 space-y-4">
              <div>
                <label htmlFor="role-select" className="block text-xs font-medium text-winter-900">Role</label>
                <select
                  id="role-select"
                  value={nextRole}
                  onChange={(e) => setNextRole(e.target.value as Role)}
                  className="input-field mt-1"
                >
                  <option value="VOLUNTEER">Volunteer</option>
                  <option value="CENTRE_MANAGER">Centre Manager</option>
                  <option value="SHELTER_MANAGER">Shelter Manager</option>
                  <option value="NGO_ADMIN">NGO Admin</option>
                </select>
              </div>
              {nextRole === 'CENTRE_MANAGER' && (
                <div>
                  <label htmlFor="role-centre" className="block text-xs font-medium text-winter-900">Collection Centre</label>
                  <select
                    id="role-centre"
                    value={nextCentreId}
                    onChange={(e) => setNextCentreId(e.target.value)}
                    className="input-field mt-1"
                    required
                  >
                    <option value="">Select centre...</option>
                    {centres.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              )}
              {nextRole === 'SHELTER_MANAGER' && (
                <div>
                  <label htmlFor="role-shelter" className="block text-xs font-medium text-winter-900">Shelter</label>
                  <select
                    id="role-shelter"
                    value={nextShelterId}
                    onChange={(e) => setNextShelterId(e.target.value)}
                    className="input-field mt-1"
                    required
                  >
                    <option value="">Select shelter...</option>
                    {shelters.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setRoleTarget(null)} className="btn-secondary">Cancel</button>
                <button type="submit" disabled={savingRole} className="btn-primary">
                  {savingRole ? 'Saving...' : 'Save Role'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={activeTarget !== null}
        title={activeTarget?.active ? 'Disable User Account?' : 'Activate User Account?'}
        message={
          activeTarget?.active
            ? `Disabling ${activeTarget?.name} will immediately block API access (HTTP 403) until re-enabled.`
            : `Re-enabling ${activeTarget?.name} restores API access with their existing role.`
        }
        confirmLabel={activeTarget?.active ? 'Disable Account' : 'Activate Account'}
        variant={activeTarget?.active ? 'danger' : 'primary'}
        loading={savingActive}
        onConfirm={toggleActive}
        onCancel={() => setActiveTarget(null)}
      />
    </div>
  );
}
