import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { authApi } from '../api/endpoints';
import { ApiError, tokenStorage } from '../api/client';
import { ProtectedRoute } from '../components/auth/ProtectedRoute';
import { AppShell } from '../components/layout/AppShell';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { ConfirmEmailPage } from '../pages/auth/ConfirmEmailPage';
import { ForgotPasswordPage } from '../pages/auth/ForgotPasswordPage';
import { LoginPage } from '../pages/auth/LoginPage';
import { RegisterPage } from '../pages/auth/RegisterPage';
import type { User } from '../types/api';

vi.mock('../api/endpoints', async () => {
  const actual = await vi.importActual<typeof import('../api/endpoints')>('../api/endpoints');
  return {
    ...actual,
    authApi: {
      ...actual.authApi,
      demoUsers: vi.fn(),
      login: vi.fn(),
      register: vi.fn(),
      confirm: vi.fn(),
      resendConfirmation: vi.fn(),
      forgotPassword: vi.fn(),
      resetPassword: vi.fn(),
      logout: vi.fn(),
      getMe: vi.fn(),
    },
    notificationsApi: {
      ...actual.notificationsApi,
      list: vi.fn().mockResolvedValue({ items: [], limit: 8, next_cursor: null, unread_count: 0 }),
    },
  };
});

function renderRoutes(initialEntries: string[]) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <ToastProvider>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/confirm-email" element={<ConfirmEmailPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route element={<ProtectedRoute />}>
              <Route element={<AppShell />}>
                <Route path="/dashboard" element={<div>Cognito Dashboard</div>} />
              </Route>
            </Route>
          </Routes>
        </AuthProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

const COGNITO_VOLUNTEER: User = {
  id: 'sub-cognito-1',
  name: 'Kavya Nair',
  email: 'kavya@example.org',
  role: 'VOLUNTEER',
  active: true,
  created_at: '2026-12-17T00:00:00Z',
  is_seed: false,
};

describe('Phase 6 Cognito Authentication Flows', () => {
  it('hides demo login panel when backend returns 404 for /auth/demo-users and signs in via Cognito', async () => {
    const user = userEvent.setup();
    vi.mocked(authApi.demoUsers).mockRejectedValueOnce(new ApiError('Not found', 404, 'not_found'));
    vi.mocked(authApi.login).mockResolvedValueOnce({
      access_token: 'cognito-access-jwt',
      refresh_token: 'cognito-refresh-tok',
      expires_in: 3600,
      token_type: 'Bearer',
    });
    vi.mocked(authApi.getMe).mockResolvedValueOnce(COGNITO_VOLUNTEER);

    renderRoutes(['/login']);

    await waitFor(() => {
      expect(screen.queryByText(/local demo sign-in/i)).not.toBeInTheDocument();
    });

    await user.type(screen.getByLabelText(/email address/i), 'kavya@example.org');
    await user.type(screen.getByLabelText(/password/i), 'WinterPass123!');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    expect(await screen.findByText('Cognito Dashboard')).toBeInTheDocument();
    expect(authApi.login).toHaveBeenCalledWith({
      email: 'kavya@example.org',
      password: 'WinterPass123!',
    });
    expect(authApi.getMe).toHaveBeenCalled();
    expect(tokenStorage.getAccessToken()).toBe('cognito-access-jwt');
    expect(tokenStorage.getRefreshToken()).toBe('cognito-refresh-tok');
    // Authoritative role from backend prevents client escalation
    expect(screen.queryByRole('link', { name: /user management/i })).not.toBeInTheDocument();
  });

  it('submits registration, navigates to email confirmation, and supports resending codes', async () => {
    const user = userEvent.setup();
    vi.mocked(authApi.register).mockResolvedValueOnce({
      message: 'If this address can be registered, a confirmation code has been sent to it.',
    });
    vi.mocked(authApi.resendConfirmation).mockResolvedValueOnce({
      message: 'If this account can be confirmed, a new confirmation code has been sent.',
    });
    vi.mocked(authApi.confirm).mockResolvedValueOnce({
      message: 'Email confirmed. You can now sign in.',
    });
    vi.mocked(authApi.demoUsers).mockRejectedValue(new ApiError('Not found', 404, 'not_found'));

    renderRoutes(['/register']);

    await user.type(screen.getByLabelText(/full name/i), 'Kavya Nair');
    await user.type(screen.getByLabelText(/email address/i), 'kavya@example.org');
    await user.type(screen.getByLabelText(/password/i), 'WinterPass123!');
    await user.click(screen.getByRole('button', { name: /register/i }));

    expect(await screen.findByRole('heading', { name: /confirm your email/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/email address/i)).toHaveValue('kavya@example.org');

    await user.click(screen.getByRole('button', { name: /resend code/i }));
    await waitFor(() => {
      expect(authApi.resendConfirmation).toHaveBeenCalledWith('kavya@example.org');
    });

    await user.type(screen.getByLabelText(/confirmation code/i), '123456');
    await user.click(screen.getByRole('button', { name: /confirm email/i }));

    expect(await screen.findByRole('heading', { name: /sign in with email/i })).toBeInTheDocument();
    expect(authApi.confirm).toHaveBeenCalledWith({ email: 'kavya@example.org', code: '123456' });
  });

  it('completes two-step Cognito forgot-password and reset-password flow', async () => {
    const user = userEvent.setup();
    vi.mocked(authApi.forgotPassword).mockResolvedValueOnce({
      message: 'If an account exists for this email, a password reset code has been sent.',
    });
    vi.mocked(authApi.resetPassword).mockResolvedValueOnce({
      message: 'Password has been reset. You can now sign in.',
    });
    vi.mocked(authApi.demoUsers).mockRejectedValue(new ApiError('Not found', 404, 'not_found'));

    renderRoutes(['/forgot-password']);

    await user.type(screen.getByLabelText(/email address/i), 'kavya@example.org');
    await user.click(screen.getByRole('button', { name: /send reset code/i }));

    expect(await screen.findByRole('heading', { name: /enter reset code/i })).toBeInTheDocument();
    await user.type(screen.getByLabelText(/reset code/i), '987654');
    await user.type(screen.getByLabelText(/new password/i), 'NewWinterPass123!');
    await user.click(screen.getByRole('button', { name: /confirm password reset/i }));

    expect(await screen.findByRole('heading', { name: /sign in with email/i })).toBeInTheDocument();
    expect(authApi.resetPassword).toHaveBeenCalledWith({
      email: 'kavya@example.org',
      code: '987654',
      new_password: 'NewWinterPass123!',
    });
  });

  it('calls POST /auth/logout and clears stored tokens on sign out', async () => {
    const user = userEvent.setup();
    tokenStorage.setTokens('access-xyz', 'refresh-xyz');
    vi.mocked(authApi.getMe).mockResolvedValueOnce(COGNITO_VOLUNTEER);
    vi.mocked(authApi.logout).mockResolvedValueOnce({ message: 'Signed out' });
    vi.mocked(authApi.demoUsers).mockRejectedValue(new ApiError('Not found', 404, 'not_found'));

    renderRoutes(['/dashboard']);

    expect(await screen.findByText('Cognito Dashboard')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /sign out/i }));

    expect(await screen.findByRole('heading', { name: /sign in with email/i })).toBeInTheDocument();
    expect(authApi.logout).toHaveBeenCalled();
    expect(tokenStorage.getAccessToken()).toBeNull();
    expect(tokenStorage.getRefreshToken()).toBeNull();
  });
});
