import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { authApi } from '../api/endpoints';
import { tokenStorage } from '../api/client';
import { ProtectedRoute } from '../components/auth/ProtectedRoute';
import { AppShell } from '../components/layout/AppShell';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { LoginPage } from '../pages/auth/LoginPage';
import { RegisterPage } from '../pages/auth/RegisterPage';
import { UnauthorizedPage } from '../pages/StatusPages';
import type { User } from '../types/api';

vi.mock('../api/endpoints', async () => {
  const actual = await vi.importActual<typeof import('../api/endpoints')>('../api/endpoints');
  return {
    ...actual,
    authApi: {
      ...actual.authApi,
      health: vi.fn().mockResolvedValue({ status: 'ok' }),
      demoUsers: vi.fn().mockResolvedValue({
        warning: 'Development demo mode.',
        users: [{ id: 'u_vol0', name: 'Demo Volunteer', role: 'VOLUNTEER' }],
      }),
      demoLogin: vi.fn(),
      login: vi.fn(),
      register: vi.fn(),
      confirm: vi.fn(),
      logout: vi.fn().mockResolvedValue({ message: 'Signed out' }),
      getMe: vi.fn(),
      updateMe: vi.fn(),
    },
    notificationsApi: {
      ...actual.notificationsApi,
      list: vi.fn().mockResolvedValue({ items: [], limit: 8, next_cursor: null, unread_count: 0 }),
    },
  };
});

function renderWithProviders(ui: React.ReactNode, initialEntries = ['/']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <ToastProvider>
        <AuthProvider>{ui}</AuthProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

const VOLUNTEER_USER: User = {
  id: 'u_vol0',
  name: 'Riya Volunteer',
  email: 'riya@example.org',
  role: 'VOLUNTEER',
  active: true,
  created_at: '2026-12-17T00:00:00Z',
  is_seed: true,
};

const ADMIN_USER: User = {
  id: 'u_admin',
  name: 'Asha Admin',
  email: 'asha@example.org',
  role: 'NGO_ADMIN',
  active: true,
  created_at: '2026-12-17T00:00:00Z',
};

describe('Authentication & Protected Routing', () => {
  it('redirects unauthenticated users from protected routes to /login', async () => {
    renderWithProviders(
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<ProtectedRoute />}>
          <Route path="/dashboard" element={<div>Secret Dashboard</div>} />
        </Route>
      </Routes>,
      ['/dashboard'],
    );

    expect(await screen.findByRole('heading', { name: /sign in with email/i })).toBeInTheDocument();
    expect(screen.queryByText('Secret Dashboard')).not.toBeInTheDocument();
  });

  it('redirects a volunteer away from admin-only routes to /unauthorized', async () => {
    tokenStorage.setTokens('valid-token');
    vi.mocked(authApi.getMe).mockResolvedValueOnce(VOLUNTEER_USER);

    renderWithProviders(
      <Routes>
        <Route path="/unauthorized" element={<UnauthorizedPage />} />
        <Route element={<ProtectedRoute allowedRoles={['NGO_ADMIN']} />}>
          <Route path="/users" element={<div>Admin User Management</div>} />
        </Route>
      </Routes>,
      ['/users'],
    );

    expect(await screen.findByText(/access restricted \(403\)/i)).toBeInTheDocument();
    expect(screen.queryByText('Admin User Management')).not.toBeInTheDocument();
  });

  it('validates email and password on LoginPage before calling API', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <Routes>
        <Route path="/login" element={<LoginPage />} />
      </Routes>,
      ['/login'],
    );

    await user.click(await screen.findByRole('button', { name: /^sign in$/i }));

    expect(await screen.findByText(/enter a valid email address/i)).toBeInTheDocument();
    expect(screen.getByText(/password is required/i)).toBeInTheDocument();
    expect(authApi.login).not.toHaveBeenCalled();
  });

  it('validates registration fields (name, email, min 8-char password)', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <Routes>
        <Route path="/register" element={<RegisterPage />} />
      </Routes>,
      ['/register'],
    );

    await user.type(screen.getByLabelText(/email address/i), 'bad-email');
    await user.type(screen.getByLabelText(/password/i), 'short');
    await user.click(screen.getByRole('button', { name: /register/i }));

    expect(await screen.findByText(/full name is required/i)).toBeInTheDocument();
    expect(screen.getByText(/enter a valid email address/i)).toBeInTheDocument();
    expect(screen.getByText(/password must be at least 8 characters/i)).toBeInTheDocument();
    expect(authApi.register).not.toHaveBeenCalled();
  });

  it('authenticates via demo login and verifies role from GET /me', async () => {
    const user = userEvent.setup();
    vi.mocked(authApi.demoLogin).mockResolvedValueOnce({
      access_token: 'demo-jwt-123',
      expires_in: 28800,
      token_type: 'Bearer',
      user: VOLUNTEER_USER,
    });
    vi.mocked(authApi.getMe).mockResolvedValueOnce(VOLUNTEER_USER);

    renderWithProviders(
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<ProtectedRoute />}>
          <Route path="/dashboard" element={<div>Volunteer Hub Loaded</div>} />
        </Route>
      </Routes>,
      ['/login'],
    );

    const demoBtn = await screen.findByRole('button', { name: /demo volunteer/i });
    await user.click(demoBtn);

    expect(await screen.findByText('Volunteer Hub Loaded')).toBeInTheDocument();
    expect(authApi.getMe).toHaveBeenCalled();
    expect(tokenStorage.getAccessToken()).toBe('demo-jwt-123');
  });

  it('renders role-specific sidebar navigation for admin vs volunteer and toggles mobile menu', async () => {
    const user = userEvent.setup();
    tokenStorage.setTokens('admin-token');
    vi.mocked(authApi.getMe).mockResolvedValueOnce(ADMIN_USER);

    renderWithProviders(
      <Routes>
        <Route element={<ProtectedRoute />}>
          <Route element={<AppShell />}>
            <Route path="/dashboard" element={<div>Admin Home</div>} />
          </Route>
        </Route>
      </Routes>,
      ['/dashboard'],
    );

    expect(await screen.findByText('Admin Home')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /user management/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /audit logs/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /analytics/i })).toBeInTheDocument();

    // Responsive mobile menu open/close
    const openMenuBtn = screen.getByRole('button', { name: /open navigation menu/i });
    await user.click(openMenuBtn);
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /mobile navigation/i })).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: /close navigation menu/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /mobile navigation/i })).not.toBeInTheDocument();
    });
  });
});
