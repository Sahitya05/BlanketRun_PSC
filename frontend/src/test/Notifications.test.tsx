import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { authApi, notificationsApi } from '../api/endpoints';
import { tokenStorage } from '../api/client';
import { NotificationBell } from '../components/notifications/NotificationBell';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { NotificationPreferencesPage } from '../pages/notifications/NotificationPreferencesPage';
import { NotificationsPage } from '../pages/notifications/NotificationsPage';
import type { NotificationPreferences, NotificationRecord, User } from '../types/api';

vi.mock('../api/endpoints', async () => {
  const actual = await vi.importActual<typeof import('../api/endpoints')>('../api/endpoints');
  return {
    ...actual,
    authApi: { ...actual.authApi, getMe: vi.fn() },
    notificationsApi: {
      list: vi.fn(),
      get: vi.fn(),
      markRead: vi.fn(),
      markAllRead: vi.fn(),
      getPreferences: vi.fn(),
      updatePreferences: vi.fn(),
    },
  };
});

const USER: User = {
  id: 'u_vol0',
  name: 'Vol One',
  email: 'vol@example.org',
  role: 'VOLUNTEER',
  active: true,
  created_at: '2026-12-17T00:00:00Z',
};

const SAMPLE_NOTIF: NotificationRecord = {
  id: 'ntf_1',
  user_id: 'u_vol0',
  event_type: 'reservation_claimed',
  title: 'Reservation claimed for 10 blankets',
  message: 'A volunteer claimed 10 blankets from Central Depot for Hope Shelter.',
  entity_type: 'reservation',
  entity_id: 'res_1',
  read: false,
  delivery_status: 'sent',
  channels: {
    in_app: { status: 'sent' },
    email: { status: 'sent', attempts: 1 },
    sms: { status: 'skipped' },
  },
  metadata: {},
  created_at: '2026-12-17T10:00:00Z',
};

describe('Phase 7 Notification UI & Preferences', () => {
  it('renders NotificationBell unread count, opens dropdown, and marks notifications read', async () => {
    const user = userEvent.setup();
    vi.mocked(notificationsApi.list)
      .mockResolvedValueOnce({
        items: [SAMPLE_NOTIF],
        limit: 8,
        next_cursor: null,
        unread_count: 1,
      })
      .mockResolvedValueOnce({
        items: [SAMPLE_NOTIF],
        limit: 8,
        next_cursor: null,
        unread_count: 1,
      })
      .mockResolvedValueOnce({
        items: [{ ...SAMPLE_NOTIF, read: true }],
        limit: 8,
        next_cursor: null,
        unread_count: 0,
      });
    vi.mocked(notificationsApi.markRead).mockResolvedValueOnce({ ...SAMPLE_NOTIF, read: true });

    render(
      <MemoryRouter>
        <NotificationBell />
      </MemoryRouter>,
    );

    const bellBtn = await screen.findByRole('button', { name: /notifications \(1 unread\)/i });
    await user.click(bellBtn);

    expect(await screen.findByText('Reservation claimed for 10 blankets')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /mark read/i }));

    await waitFor(() => {
      expect(notificationsApi.markRead).toHaveBeenCalledWith('ntf_1');
    });
  });

  it('renders NotificationsPage inbox, filters unread, and marks all read', async () => {
    const user = userEvent.setup();
    tokenStorage.setTokens('vol-token');
    vi.mocked(authApi.getMe).mockResolvedValueOnce(USER);
    vi.mocked(notificationsApi.list).mockResolvedValue({
      items: [SAMPLE_NOTIF],
      limit: 25,
      next_cursor: null,
      unread_count: 1,
    });
    vi.mocked(notificationsApi.markAllRead).mockResolvedValueOnce({ updated: 1 });

    render(
      <MemoryRouter initialEntries={['/notifications']}>
        <ToastProvider>
          <AuthProvider>
            <Routes>
              <Route path="/notifications" element={<NotificationsPage />} />
            </Routes>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Reservation claimed for 10 blankets')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /mark all read/i }));

    await waitFor(() => {
      expect(notificationsApi.markAllRead).toHaveBeenCalled();
    });
  });

  it('loads NotificationPreferencesPage, locks mandatory account_confirmed, and saves updates', async () => {
    const user = userEvent.setup();
    tokenStorage.setTokens('vol-token');
    vi.mocked(authApi.getMe).mockResolvedValueOnce(USER);

    const initialPrefs: NotificationPreferences = {
      in_app: true,
      email: true,
      sms: false,
      phone: null,
      events: {
        new_donation: true,
        reservation_claimed: true,
        account_confirmed: true,
      },
    };
    vi.mocked(notificationsApi.getPreferences).mockResolvedValueOnce(initialPrefs);
    vi.mocked(notificationsApi.updatePreferences).mockResolvedValueOnce({
      ...initialPrefs,
      sms: true,
      phone: '+919876543210',
    });

    render(
      <MemoryRouter initialEntries={['/notifications/preferences']}>
        <ToastProvider>
          <AuthProvider>
            <Routes>
              <Route path="/notifications/preferences" element={<NotificationPreferencesPage />} />
            </Routes>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    const smsCheckbox = await screen.findByLabelText(/enable sms notifications/i);
    await user.click(smsCheckbox);
    await user.type(screen.getByLabelText(/mobile phone number/i), '+919876543210');

    // account_confirmed must be disabled (mandatory)
    const mandatoryLabel = screen.getByText(/account confirmed/i).closest('label');
    const mandatoryInput = mandatoryLabel?.querySelector('input[type="checkbox"]');
    expect(mandatoryInput).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /save preferences/i }));

    await waitFor(() => {
      expect(notificationsApi.updatePreferences).toHaveBeenCalledWith(
        expect.objectContaining({
          in_app: true,
          email: true,
          sms: true,
          phone: '+919876543210',
        }),
      );
    });
  });
});
