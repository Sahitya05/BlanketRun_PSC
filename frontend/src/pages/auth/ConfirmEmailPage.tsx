import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, MailCheck, Snowflake } from 'lucide-react';
import { normalizeApiError } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';

const confirmSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  code: z.string().trim().min(1, 'Confirmation code is required').max(12, 'Code must be at most 12 characters'),
});

type ConfirmFormValues = z.infer<typeof confirmSchema>;

export function ConfirmEmailPage() {
  const { confirmAccount, resendConfirmationCode } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [serverError, setServerError] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<ConfirmFormValues>({
    resolver: zodResolver(confirmSchema),
    defaultValues: {
      email: searchParams.get('email') || '',
      code: '',
    },
  });

  const onSubmit = async (values: ConfirmFormValues) => {
    setServerError(null);
    try {
      const msg = await confirmAccount(values);
      toast.success('Email confirmed', msg);
      navigate('/login');
    } catch (err) {
      const apiErr = normalizeApiError(err);
      setServerError(apiErr.message);
    }
  };

  const handleResend = async () => {
    setServerError(null);
    const email = getValues('email').trim();
    if (!email) {
      setServerError('Enter your email address first to resend a confirmation code.');
      return;
    }
    setResending(true);
    try {
      const msg = await resendConfirmationCode(email);
      toast.info('Code requested', msg);
    } catch (err) {
      setServerError(normalizeApiError(err).message);
    } finally {
      setResending(false);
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
            <MailCheck className="h-5 w-5 text-winter-600" />
            <h1 className="text-xl font-bold">Confirm Your Email</h1>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Enter the verification code sent to your email address (`POST /auth/confirm`).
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
              <label htmlFor="email" className="block text-sm font-medium text-winter-900">
                Email address
              </label>
              <input id="email" type="email" className="input-field mt-1" {...register('email')} />
              {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>}
            </div>

            <div>
              <label htmlFor="code" className="block text-sm font-medium text-winter-900">
                Confirmation code
              </label>
              <input id="code" type="text" className="input-field mt-1" placeholder="123456" {...register('code')} />
              {errors.code && <p className="mt-1 text-xs text-red-600">{errors.code.message}</p>}
            </div>

            <button type="submit" disabled={isSubmitting} className="btn-primary w-full py-2.5">
              {isSubmitting ? 'Confirming...' : 'Confirm email'}
            </button>
          </form>

          <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4 text-xs">
            <Link to="/login" className="font-semibold text-winter-700 hover:underline">
              Return to Sign in
            </Link>
            <button
              type="button"
              disabled={resending}
              onClick={handleResend}
              className="font-medium text-winter-700 hover:underline disabled:opacity-60"
            >
              {resending ? 'Sending...' : 'Resend code'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
