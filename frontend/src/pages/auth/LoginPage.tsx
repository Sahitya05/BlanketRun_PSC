import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, KeyRound, Snowflake, Sparkles } from 'lucide-react';
import { env } from '../../config/env';
import { authApi } from '../../api/endpoints';
import { normalizeApiError } from '../../api/client';
import { RoleBadge } from '../../components/ui/Badges';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import type { DemoUserSummary } from '../../types/api';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required').max(128, 'Password is too long'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const { user, sessionExpired, clearSessionExpired, loginWithPassword, loginWithDemo } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname || '/dashboard';

  const [demoUsers, setDemoUsers] = useState<DemoUserSummary[]>([]);
  const [demoWarning, setDemoWarning] = useState<string | null>(null);
  const [demoLoading, setDemoLoading] = useState(true);
  const [demoSubmittingId, setDemoSubmittingId] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
  });

  useEffect(() => {
    if (user) {
      navigate(from, { replace: true });
    }
  }, [user, from, navigate]);

  useEffect(() => {
    if (!env.demoModeAllowed) {
      setDemoUsers([]);
      setDemoLoading(false);
      return;
    }
    let mounted = true;
    authApi
      .demoUsers()
      .then((res) => {
        if (!mounted) return;
        setDemoUsers(res.users);
        setDemoWarning(res.warning);
      })
      .catch(() => {
        // Production / Cognito mode returns 404 for /auth/demo-users; hide demo panel cleanly.
        if (!mounted) return;
        setDemoUsers([]);
      })
      .finally(() => {
        if (mounted) setDemoLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    clearSessionExpired();
    try {
      const profile = await loginWithPassword(values.email, values.password);
      toast.success(`Welcome back, ${profile.name}`);
      navigate(from, { replace: true });
    } catch (err) {
      const apiErr = normalizeApiError(err);
      setServerError(
        apiErr.status === 404
          ? 'Email/password login is only enabled when Cognito is configured. Use a demo account on local dev.'
          : apiErr.message,
      );
    }
  };

  const handleDemoLogin = async (userId: string) => {
    setServerError(null);
    clearSessionExpired();
    setDemoSubmittingId(userId);
    try {
      const profile = await loginWithDemo(userId);
      toast.success(`Signed in as ${profile.name}`, `Role verified by backend: ${profile.role}`);
      navigate(from, { replace: true });
    } catch (err) {
      const apiErr = normalizeApiError(err);
      setServerError(apiErr.message);
    } finally {
      setDemoSubmittingId(null);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-gradient-to-br from-winter-50 via-white to-slate-100 px-4 py-12">
      <div className="mx-auto w-full max-w-4xl">
        <div className="mb-8 text-center">
          <Link to="/" className="inline-flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-winter-700 text-white">
              <Snowflake className="h-5 w-5" />
            </div>
            <span className="text-2xl font-bold text-winter-900">BlanketRun</span>
          </Link>
          <p className="mt-2 text-sm text-slate-600">
            Sign in to coordinate winter donations, shelter requests, and deliveries.
          </p>
        </div>

        {sessionExpired && (
          <div
            role="alert"
            className="mb-6 flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
          >
            <AlertCircle className="h-5 w-5 shrink-0 text-amber-600" />
            <span>Your session has expired. Please sign in again to continue.</span>
          </div>
        )}

        {serverError && (
          <div
            role="alert"
            className="mb-6 flex items-center gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"
          >
            <AlertCircle className="h-5 w-5 shrink-0 text-red-600" />
            <span>{serverError}</span>
          </div>
        )}

        <div className={`grid gap-6 ${demoUsers.length > 0 ? 'lg:grid-cols-2' : 'mx-auto max-w-md'}`}>
          {/* Standard Cognito Login Form */}
          <div className="card p-6 sm:p-8">
            <div className="flex items-center gap-2 text-winter-900">
              <KeyRound className="h-5 w-5 text-winter-600" />
              <h1 className="text-xl font-bold">Sign in with Email</h1>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Authenticates via the backend Cognito endpoint (`POST /auth/login`) and loads your role from `GET /me`.
            </p>

            <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4" noValidate>
              <div>
                <label htmlFor="email" className="block text-sm font-medium text-winter-900">
                  Email address
                </label>
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  className="input-field mt-1"
                  placeholder="volunteer@example.org"
                  {...register('email')}
                />
                {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>}
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="password" className="block text-sm font-medium text-winter-900">
                    Password
                  </label>
                  <Link to="/forgot-password" className="text-xs font-medium text-winter-700 hover:underline">
                    Forgot password?
                  </Link>
                </div>
                <input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  className="input-field mt-1"
                  placeholder="Enter your password"
                  {...register('password')}
                />
                {errors.password && <p className="mt-1 text-xs text-red-600">{errors.password.message}</p>}
              </div>

              <button type="submit" disabled={isSubmitting} className="btn-primary w-full py-2.5">
                {isSubmitting ? 'Signing in...' : 'Sign in'}
              </button>
            </form>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 text-xs text-slate-600">
              <span>
                New volunteer?{' '}
                <Link to="/register" className="font-semibold text-winter-700 hover:underline">
                  Create an account
                </Link>
              </span>
              <Link to="/confirm-email" className="font-medium text-slate-500 hover:text-winter-700 hover:underline">
                Confirm email code
              </Link>
            </div>
          </div>

          {/* Development Demo Mode Quick-Login (only shown when backend DEMO_MODE=true) */}
          {!demoLoading && demoUsers.length > 0 && (
            <div className="card border-warm-200 bg-gradient-to-b from-warm-50/50 to-white p-6 sm:p-8">
              <div className="flex items-center gap-2 text-winter-900">
                <Sparkles className="h-5 w-5 text-warm-500" />
                <h2 className="text-xl font-bold">Local Demo Sign-In</h2>
              </div>
              <p className="mt-1 text-xs text-amber-800">{demoWarning}</p>

              <div className="mt-4 max-h-80 space-y-2 overflow-y-auto pr-1">
                {demoUsers.map((du) => (
                  <button
                    key={du.id}
                    type="button"
                    disabled={demoSubmittingId !== null}
                    onClick={() => handleDemoLogin(du.id)}
                    className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-left transition hover:border-winter-400 hover:bg-winter-50/50 disabled:opacity-60"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-winter-900">{du.name}</p>
                      <p className="text-xs text-slate-500">{du.id}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <RoleBadge role={du.role} />
                      <span className="text-xs font-semibold text-winter-700">
                        {demoSubmittingId === du.id ? 'Signing in...' : 'Sign in'}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
