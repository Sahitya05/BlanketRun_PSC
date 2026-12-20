
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, Snowflake, UserPlus } from 'lucide-react';
import { normalizeApiError } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';

const registerSchema = z.object({
  name: z.string().trim().min(1, 'Full name is required').max(80, 'Name must be at most 80 characters'),
  email: z.string().trim().email('Enter a valid email address').max(254),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be at most 128 characters'),
});

type RegisterFormValues = z.infer<typeof registerSchema>;

export function RegisterPage() {
  const { registerAccount } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
  });

  const onSubmit = async (values: RegisterFormValues) => {
    setServerError(null);

    try {
      await registerAccount(values);

      toast.success(
        'Account created successfully',
        'You are now signed in to BlanketRun.',
      );

      navigate('/onboarding', { replace: true });
    } catch (err) {
      const apiErr = normalizeApiError(err);

      setServerError(
        apiErr.status === 404
          ? 'Self-registration requires Cognito mode on the backend. In local demo mode, use Demo Sign-In on the login page.'
          : apiErr.message,
      );
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-gradient-to-br from-winter-50 via-white to-slate-100 px-4 py-12">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-8 text-center">
          <Link to="/" className="inline-flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-winter-700 text-white">
              <Snowflake className="h-5 w-5" />
            </div>
            <span className="text-2xl font-bold text-winter-900">BlanketRun</span>
          </Link>
        </div>

        <div className="card p-6 sm:p-8">
          <div className="flex items-center gap-2 text-winter-900">
            <UserPlus className="h-5 w-5 text-warm-500" />
            <h1 className="text-xl font-bold">Create Volunteer Account</h1>
          </div>

          <p className="mt-1 text-xs text-slate-500">
            New accounts start as Volunteers. An NGO Admin assigns manager roles in User Management.
          </p>

          {serverError && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{serverError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4" noValidate>
            <div>
              <label htmlFor="name" className="block text-sm font-medium text-winter-900">
                Full name
              </label>
              <input
                id="name"
                type="text"
                className="input-field mt-1"
                placeholder="Aarav Sharma"
                {...register('name')}
              />
              {errors.name && (
                <p className="mt-1 text-xs text-red-600">{errors.name.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="email" className="block text-sm font-medium text-winter-900">
                Email address
              </label>
              <input
                id="email"
                type="email"
                className="input-field mt-1"
                placeholder="aarav@example.org"
                {...register('email')}
              />
              {errors.email && (
                <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-winter-900">
                Password
              </label>
              <input
                id="password"
                type="password"
                className="input-field mt-1"
                placeholder="8 to 128 characters"
                {...register('password')}
              />
              {errors.password && (
                <p className="mt-1 text-xs text-red-600">{errors.password.message}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="btn-accent w-full py-2.5"
            >
              {isSubmitting ? 'Creating account...' : 'Register'}
            </button>
          </form>

          <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-600">
            <Link to="/login" className="font-semibold text-winter-700 hover:underline">
              Back to Sign in
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
