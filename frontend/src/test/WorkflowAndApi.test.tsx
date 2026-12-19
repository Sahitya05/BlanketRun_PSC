import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError, AxiosHeaders } from 'axios';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { adminApi, authApi, deliveriesApi, matchingApi, reservationsApi } from '../api/endpoints';
import { ApiError, normalizeApiError, tokenStorage } from '../api/client';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { AnalyticsPage } from '../pages/admin/AnalyticsPage';
import { DeliveryDetailPage } from '../pages/deliveries/DeliveryDetailPage';
import { OpportunitiesPage } from '../pages/volunteer/OpportunitiesPage';
import type { AnalyticsSummary, DeliveryDetail, Opportunity, User } from '../types/api';

vi.mock('../api/endpoints', async () => {
  const actual = await vi.importActual<typeof import('../api/endpoints')>('../api/endpoints');
  return {
    ...actual,
    authApi: { ...actual.authApi, getMe: vi.fn() },
    matchingApi: { ...actual.matchingApi, listOpportunities: vi.fn() },
    reservationsApi: { ...actual.reservationsApi, claimReservation: vi.fn() },
    deliveriesApi: {
      ...actual.deliveriesApi,
      getDelivery: vi.fn(),
      confirmPickup: vi.fn(),
      startTransit: vi.fn(),
      confirmDelivery: vi.fn(),
      confirmReceipt: vi.fn(),
    },
    adminApi: { ...actual.adminApi, getAnalytics: vi.fn() },
  };
});

const VOL_USER: User = {
  id: 'u_vol0',
  name: 'Vol One',
  email: 'vol@example.org',
  role: 'VOLUNTEER',
  active: true,
  created_at: '2026-12-17T00:00:00Z',
};

const SM_USER: User = {
  id: 'u_shelter0',
  name: 'Shelter One',
  email: 'sm@example.org',
  role: 'SHELTER_MANAGER',
  shelter_id: 'shl_1',
  active: true,
  created_at: '2026-12-17T00:00:00Z',
};

const ADMIN_USER: User = {
  id: 'u_admin',
  name: 'Admin One',
  email: 'admin@example.org',
  role: 'NGO_ADMIN',
  active: true,
  created_at: '2026-12-17T00:00:00Z',
};

const OPP: Opportunity = {
  donation_id: 'don_1',
  request_id: 'req_1',
  centre_id: 'ctr_1',
  shelter_id: 'shl_1',
  category: 'blankets',
  suggested_qty: 10,
  distance_km: 3.2,
  score: 91.5,
  factors: [
    { name: 'Urgency', raw: 'critical', normalized: 1, weight: 0.4, points: 40, explanation: 'critical request' },
    { name: 'Distance', raw: '3.2 km', normalized: 0.968, weight: 0.25, points: 24.2, explanation: '3.2 km apart' },
    { name: 'Availability', raw: '10 / 10', normalized: 1, weight: 0.25, points: 25, explanation: 'full cover' },
    { name: 'Request age', raw: '1.6 days', normalized: 0.23, weight: 0.1, points: 2.3, explanation: '1.6 days' },
  ],
  item: { category: 'blankets', condition: 'new' },
  centre: { id: 'ctr_1', name: 'Central Depot', address: '1 Main', city: 'Vellore', lat: 12.97, lng: 79.13 },
  shelter: { id: 'shl_1', name: 'Hope Shelter', address: '2 Oak', city: 'Vellore', lat: 12.95, lng: 79.14 },
};

describe('Reservation, Delivery Workflow, Analytics & Error Normalization', () => {
  it('normalizes backend HTTP 409 error payloads consistently', () => {
    const axiosErr = new AxiosError(
      'Conflict',
      'ERR_BAD_REQUEST',
      undefined,
      undefined,
      {
        status: 409,
        statusText: 'Conflict',
        headers: {},
        config: { headers: new AxiosHeaders() },
        data: {
          error: { code: 'insufficient_stock', message: 'Only 2 items are available; requested 10' },
          request_id: 'req-abc',
        },
      },
    );
    const normalized = normalizeApiError(axiosErr);
    expect(normalized.status).toBe(409);
    expect(normalized.code).toBe('insufficient_stock');
    expect(normalized.message).toBe('Only 2 items are available; requested 10');
    expect(normalized.requestId).toBe('req-abc');
  });

  it('claims an opportunity with an Idempotency-Key and handles 409 conflict safely', async () => {
    const user = userEvent.setup();
    tokenStorage.setTokens('vol-token');
    vi.mocked(authApi.getMe).mockResolvedValueOnce(VOL_USER);
    vi.mocked(matchingApi.listOpportunities).mockResolvedValue({
      items: [OPP],
      limit: 25,
      next_cursor: null,
    });
    vi.mocked(reservationsApi.claimReservation).mockRejectedValueOnce(
      new ApiError('Only 4 items available', 409, 'insufficient_stock'),
    );

    render(
      <MemoryRouter initialEntries={['/opportunities']}>
        <ToastProvider>
          <AuthProvider>
            <Routes>
              <Route path="/opportunities" element={<OpportunitiesPage />} />
              <Route path="/deliveries/:id" element={<div>Delivery Detail View</div>} />
            </Routes>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole('button', { name: /claim pickup/i }));
    expect(screen.getByText(/idempotency-key: claim-/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /confirm claim/i }));
    expect(await screen.findByText(/conflict:/i)).toBeInTheDocument();

    // Now succeed on retry with backend confirmation
    vi.mocked(reservationsApi.claimReservation).mockResolvedValueOnce({
      replayed: false,
      reservation: {
        id: 'res_1',
        donation_id: 'don_1',
        request_id: 'req_1',
        delivery_id: 'dlv_1',
        centre_id: 'ctr_1',
        shelter_id: 'shl_1',
        volunteer_id: 'u_vol0',
        qty: 10,
        status: 'active',
        expires_at: '2026-12-17T12:00:00Z',
        created_at: '2026-12-17T11:00:00Z',
        updated_at: '2026-12-17T11:00:00Z',
      },
      delivery: {
        id: 'dlv_1',
        reservation_id: 'res_1',
        donation_id: 'don_1',
        request_id: 'req_1',
        centre_id: 'ctr_1',
        shelter_id: 'shl_1',
        volunteer_id: 'u_vol0',
        category: 'blankets',
        qty: 10,
        status: 'reserved',
        distance_km: 3.2,
        receipt_status: 'pending',
        created_at: '2026-12-17T11:00:00Z',
        updated_at: '2026-12-17T11:00:00Z',
      },
    });

    await user.click(screen.getByRole('button', { name: /confirm claim/i }));
    expect(await screen.findByText('Delivery Detail View')).toBeInTheDocument();
    expect(reservationsApi.claimReservation).toHaveBeenCalledWith(
      { donation_id: 'don_1', request_id: 'req_1', qty: 10 },
      expect.stringMatching(/^claim-/),
    );
  });

  it('allows shelter manager to confirm receipt and warns on discrepancy quantity', async () => {
    const user = userEvent.setup();
    tokenStorage.setTokens('sm-token');
    vi.mocked(authApi.getMe).mockResolvedValueOnce(SM_USER);

    const deliveredDetail: DeliveryDetail = {
      id: 'dlv_1',
      reservation_id: 'res_1',
      donation_id: 'don_1',
      request_id: 'req_1',
      centre_id: 'ctr_1',
      shelter_id: 'shl_1',
      volunteer_id: 'u_vol0',
      category: 'blankets',
      qty: 10,
      status: 'delivered',
      distance_km: 3.2,
      receipt_status: 'pending',
      created_at: '2026-12-17T10:00:00Z',
      updated_at: '2026-12-17T11:00:00Z',
      centre: OPP.centre,
      shelter: OPP.shelter,
    };

    vi.mocked(deliveriesApi.getDelivery).mockResolvedValue(deliveredDetail);
    vi.mocked(deliveriesApi.confirmReceipt).mockResolvedValueOnce({
      ...deliveredDetail,
      receipt_status: 'discrepancy',
      received_qty: 8,
      receipt_note: '2 missing',
    });

    render(
      <MemoryRouter initialEntries={['/deliveries/dlv_1']}>
        <ToastProvider>
          <AuthProvider>
            <Routes>
              <Route path="/deliveries/:id" element={<DeliveryDetailPage />} />
            </Routes>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    const receivedInput = await screen.findByLabelText(/received quantity/i);
    await user.clear(receivedInput);
    await user.type(receivedInput, '8');

    expect(await screen.findByText(/mark this receipt as a discrepancy/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/receipt note/i), '2 missing');
    await user.click(screen.getByRole('button', { name: /confirm receipt/i }));

    await waitFor(() => {
      expect(deliveriesApi.confirmReceipt).toHaveBeenCalledWith('dlv_1', {
        received_qty: 8,
        note: '2 missing',
      });
    });
  });

  it('passes source filters (all, real, seed) on AnalyticsPage and flags seeded records', async () => {
    const user = userEvent.setup();
    tokenStorage.setTokens('admin-token');
    vi.mocked(authApi.getMe).mockResolvedValueOnce(ADMIN_USER);

    const summary: AnalyticsSummary = {
      generated_at: '2026-12-17T12:00:00Z',
      data_source: { filter: 'all', seed_records: 56, real_records: 2 },
      inventory: {
        total_donated: 100,
        available: 60,
        awaiting_inspection: 10,
        reserved: 15,
        delivered: 15,
        discarded: 0,
      },
      volunteers: { registered: 10, active_last_30_days: 4 },
      shelters: { registered: 5, served: 3 },
      requests: { pending: 1, open: 4, unfulfilled_demand: 40, urgent: [] },
      deliveries: { by_status: { delivered: 3, in_transit: 1 }, completion_rate: 0.75, receipt_discrepancies: 0 },
      by_category: { blankets: { donated: 100, available: 60, reserved: 15, delivered: 15 } },
      monthly: [{ month: '2026-12', donated: 100, delivered: 15 }],
    };

    vi.mocked(adminApi.getAnalytics).mockResolvedValue(summary);

    render(
      <MemoryRouter initialEntries={['/analytics']}>
        <ToastProvider>
          <AuthProvider>
            <Routes>
              <Route path="/analytics" element={<AnalyticsPage />} />
            </Routes>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/includes seeded demo data/i)).toBeInTheDocument();
    expect(adminApi.getAnalytics).toHaveBeenCalledWith('all');

    await user.click(screen.getByRole('button', { name: /^real$/i }));
    await waitFor(() => {
      expect(adminApi.getAnalytics).toHaveBeenCalledWith('real');
    });
  });
});
