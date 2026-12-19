import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { User as UserIcon } from 'lucide-react';
import { authApi } from '../api/endpoints';
import { normalizeApiError } from '../api/client';
import { RoleBadge, SeedBadge } from '../components/ui/Badges';
import { ErrorBanner } from '../components/ui/States';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatDateTime } from '../lib/format';

const profileSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80, 'Name must be at most 80 characters'),
});

type ProfileFormValues = z.infer<typeof profileSchema>;

export function ProfilePage() {
  const { user, refreshProfile } = useAuth();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    values: { name: user?.name || '' },
  });

  if (!user) return null;

  const onSubmit = async (values: ProfileFormValues) => {
    setError(null);
    try {
      await authApi.updateMe(values.name);
      await refreshProfile();
      toast.success('Profile updated', 'Your display name has been saved.');
    } catch (err) {
      setError(normalizeApiError(err).message);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-winter-900">Your Profile</h1>
        <p className="mt-1 text-sm text-slate-600">
          Account details and role scope loaded directly from the BlanketRun backend (`GET /me`).
        </p>
      </div>

      {error && <ErrorBanner message={error} />}

      <div className="card p-6">
        <div className="flex items-start gap-4 border-b border-slate-100 pb-5">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-winter-100 text-winter-700">
            <UserIcon className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-winter-900">{user.name}</h2>
              <RoleBadge role={user.role} />
              <SeedBadge isSeed={user.is_seed} />
            </div>
            <p className="text-sm text-slate-600">{user.email}</p>
          </div>
        </div>

        <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">User ID</dt>
            <dd className="mt-0.5 font-mono text-xs text-winter-900">{user.id}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Account Status</dt>
            <dd className="mt-0.5 font-medium text-emerald-700">{user.active ? 'Active' : 'Disabled'}</dd>
          </div>
          {user.centre_id && (
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Assigned Centre</dt>
              <dd className="mt-0.5 font-mono text-xs text-winter-900">{user.centre_id}</dd>
            </div>
          )}
          {user.shelter_id && (
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Assigned Shelter</dt>
              <dd className="mt-0.5 font-mono text-xs text-winter-900">{user.shelter_id}</dd>
            </div>
          )}
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Member Since</dt>
            <dd className="mt-0.5 text-slate-700">{formatDateTime(user.created_at)}</dd>
          </div>
        </dl>

        <form onSubmit={handleSubmit(onSubmit)} className="mt-6 border-t border-slate-100 pt-5" noValidate>
          <label htmlFor="profile-name" className="block text-sm font-medium text-winter-900">
            Update Display Name
          </label>
          <div className="mt-1.5 flex flex-col gap-3 sm:flex-row">
            <div className="flex-1">
              <input id="profile-name" type="text" className="input-field" {...register('name')} />
              {errors.name && <p className="mt-1 text-xs text-red-600">{errors.name.message}</p>}
            </div>
            <button type="submit" disabled={isSubmitting} className="btn-primary shrink-0">
              {isSubmitting ? 'Saving...' : 'Save Name'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
