import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, KeyRound, Snowflake } from 'lucide-react';
import { normalizeApiError } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';

const forgotSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
});

const resetSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  code: z.string().trim().min(1, 'Reset code is required').max(12, 'Code must be at most 12 characters'),
  new_password: z
    .string()
    .min(8, 'New password must be at least 8 characters')
    .max(128, 'New password must be at most 128 characters'),
});

type ForgotValues = z.infer<typeof forgotSchema>;
type ResetValues = z.infer<typeof resetSchema>;

export function ForgotPasswordPage() {
  const { requestPasswordReset, confirmPasswordReset } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [step, setStep] = useState<'request' | 'confirm'>('request');
  const [submittedEmail, setSubmittedEmail] = useState('');
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const forgotForm = useForm<ForgotValues>({
    resolver: zodResolver(forgotSchema),
  });

  const resetForm = useForm<ResetValues>({
    resolver: zodResolver(resetSchema),
    values: {
      email: submittedEmail,
      code: '',
      new_password: '',
    },
  });

  const onRequestReset = async (values: ForgotValues) => {
    setServerError(null);
    try {
      const msg = await requestPasswordReset(values.email);
      setSubmittedEmail(values.email);
      setInfoMsg(msg);
      setStep('confirm');
    } catch (err) {
      const apiErr = normalizeApiError(err);
      setServerError(
        apiErr.status === 404
          ? 'Password reset requires Cognito mode on the backend.'
          : apiErr.message,
      );
    }
  };

  const onConfirmReset = async (values: ResetValues) => {
    setServerError(null);
    try {
      const msg = await confirmPasswordReset(values);
      toast.success('Password reset complete', msg);
      navigate('/login');
    } catch (err) {
      setServerError(normalizeApiError(err).message);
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
            <KeyRound className="h-5 w-5 text-winter-600" />
            <h1 className="text-xl font-bold">
              {step === 'request' ? 'Reset Your Password' : 'Enter Reset Code'}
            </h1>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {step === 'request'
              ? 'Request a password recovery code via Amazon Cognito (`POST /auth/forgot-password`).'
              : 'Enter the verification code sent to your email and choose a new password (`POST /auth/reset-password`).'}
          </p>

          {infoMsg && (
            <div className="mt-4 rounded-xl border border-winter-200 bg-winter-50 p-3 text-xs text-winter-900">
              {infoMsg}
            </div>
          )}

          {serverError && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{serverError}</span>
            </div>
          )}

          {step === 'request' ? (
            <form onSubmit={forgotForm.handleSubmit(onRequestReset)} className="mt-6 space-y-4" noValidate>
              <div>
                <label htmlFor="forgot-email" className="block text-sm font-medium text-winter-900">
                  Email address
                </label>
                <input
                  id="forgot-email"
                  type="email"
                  className="input-field mt-1"
                  placeholder="volunteer@example.org"
                  {...forgotForm.register('email')}
                />
                {forgotForm.formState.errors.email && (
                  <p className="mt-1 text-xs text-red-600">{forgotForm.formState.errors.email.message}</p>
                )}
              </div>

              <button
                type="submit"
                disabled={forgotForm.formState.isSubmitting}
                className="btn-primary w-full py-2.5"
              >
                {forgotForm.formState.isSubmitting ? 'Sending code...' : 'Send Reset Code'}
              </button>
            </form>
          ) : (
            <form onSubmit={resetForm.handleSubmit(onConfirmReset)} className="mt-6 space-y-4" noValidate>
              <div>
                <label htmlFor="reset-email" className="block text-sm font-medium text-winter-900">
                  Email address
                </label>
                <input id="reset-email" type="email" className="input-field mt-1" {...resetForm.register('email')} />
                {resetForm.formState.errors.email && (
                  <p className="mt-1 text-xs text-red-600">{resetForm.formState.errors.email.message}</p>
                )}
              </div>

              <div>
                <label htmlFor="reset-code" className="block text-sm font-medium text-winter-900">
                  Reset code
                </label>
                <input id="reset-code" type="text" className="input-field mt-1" {...resetForm.register('code')} />
                {resetForm.formState.errors.code && (
                  <p className="mt-1 text-xs text-red-600">{resetForm.formState.errors.code.message}</p>
                )}
              </div>

              <div>
                <label htmlFor="reset-password" className="block text-sm font-medium text-winter-900">
                  New password
                </label>
                <input
                  id="reset-password"
                  type="password"
                  className="input-field mt-1"
                  placeholder="8 to 128 characters"
                  {...resetForm.register('new_password')}
                />
                {resetForm.formState.errors.new_password && (
                  <p className="mt-1 text-xs text-red-600">{resetForm.formState.errors.new_password.message}</p>
                )}
              </div>

              <button
                type="submit"
                disabled={resetForm.formState.isSubmitting}
                className="btn-primary w-full py-2.5"
              >
                {resetForm.formState.isSubmitting ? 'Resetting password...' : 'Confirm Password Reset'}
              </button>
            </form>
          )}

          <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4 text-xs">
            <Link to="/login" className="font-semibold text-winter-700 hover:underline">
              Back to Sign in
            </Link>
            {step === 'request' ? (
              <button
                type="button"
                onClick={() => setStep('confirm')}
                className="font-medium text-slate-500 hover:text-winter-700 hover:underline"
              >
                Already have a code?
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStep('request')}
                className="font-medium text-slate-500 hover:text-winter-700 hover:underline"
              >
                Request another code
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
