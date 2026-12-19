import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { authApi, donationsApi, placesApi, requestsApi } from '../api/endpoints';
import { tokenStorage } from '../api/client';
import { ProtectedRoute } from '../components/auth/ProtectedRoute';
import { MatchScoreCard } from '../components/matching/MatchScoreCard';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { AddDonationPage } from '../pages/donations/AddDonationPage';
import { CreateRequestPage } from '../pages/requests/CreateRequestPage';
import type { Opportunity, User } from '../types/api';

vi.mock('../api/endpoints', async () => {
  const actual = await vi.importActual<typeof import('../api/endpoints')>('../api/endpoints');
  return {
    ...actual,
    authApi: {
      ...actual.authApi,
      getMe: vi.fn(),
    },
    placesApi: {
      ...actual.placesApi,
      listCentres: vi.fn(),
      listShelters: vi.fn(),
    },
    donationsApi: {
      ...actual.donationsApi,
      createDonation: vi.fn(),
    },
    requestsApi: {
      ...actual.requestsApi,
      createRequest: vi.fn(),
    },
  };
});

const SAMPLE_OPPORTUNITY: Opportunity = {
  donation_id: 'don_1',
  request_id: 'req_1',
  centre_id: 'ctr_1',
  shelter_id: 'shl_1',
  category: 'blankets',
  suggested_qty: 12,
  distance_km: 4.5,
  score: 84.25,
  factors: [
    {
      name: 'Urgency',
      raw: 'critical',
      normalized: 1.0,
      weight: 0.4,
      points: 40.0,
      explanation: 'critical request',
    },
    {
      name: 'Distance',
      raw: '4.5 km',
      normalized: 0.955,
      weight: 0.25,
      points: 23.88,
      explanation: '4.5 km apart; scores 0 at 100 km or more',
    },
    {
      name: 'Availability',
      raw: '12 in stock / 15 needed',
      normalized: 0.8,
      weight: 0.25,
      points: 20.0,
      explanation: 'stock can cover 12 of 15 items needed',
    },
    {
      name: 'Request age',
      raw: '0.3 days',
      normalized: 0.037,
      weight: 0.1,
      points: 0.37,
      explanation: 'waiting 0.3 days; maxes out at 7 days',
    },
  ],
  item: { category: 'blankets', size: null, condition: 'new' },
  centre: { id: 'ctr_1', name: 'North Depot', address: '1 Main St', city: 'Vellore', lat: 12.97, lng: 79.13 },
  shelter: { id: 'shl_1', name: 'Night Shelter', address: '2 Oak Rd', city: 'Vellore', lat: 12.95, lng: 79.14 },
};

const CENTRE_MANAGER: User = {
  id: 'u_centre0',
  name: 'Centre Mgr',
  email: 'cm@example.org',
  role: 'CENTRE_MANAGER',
  centre_id: 'ctr_1',
  active: true,
  created_at: '2026-12-17T00:00:00Z',
};

const SHELTER_MANAGER: User = {
  id: 'u_shelter0',
  name: 'Shelter Mgr',
  email: 'sm@example.org',
  role: 'SHELTER_MANAGER',
  shelter_id: 'shl_1',
  active: true,
  created_at: '2026-12-17T00:00:00Z',
};

describe('Components & Form Validation', () => {
  it('renders backend matching score, factors, and explanations accurately', () => {
    render(<MatchScoreCard opportunity={SAMPLE_OPPORTUNITY} />);

    expect(screen.getByText(/score 84\.3 \/ 100/i)).toBeInTheDocument();
    expect(screen.getByText('North Depot')).toBeInTheDocument();
    expect(screen.getByText('Night Shelter')).toBeInTheDocument();
    expect(screen.getByText('Urgency')).toBeInTheDocument();
    expect(screen.getByText('+40.0 pts')).toBeInTheDocument();
    expect(screen.getByText(/critical request/i)).toBeInTheDocument();
    expect(screen.getByText(/stock can cover 12 of 15 items needed/i)).toBeInTheDocument();
  });

  it('validates and submits AddDonationPage for a Centre Manager', async () => {
    const user = userEvent.setup();
    tokenStorage.setTokens('cm-token');
    vi.mocked(authApi.getMe).mockResolvedValue(CENTRE_MANAGER);
    vi.mocked(placesApi.listCentres).mockResolvedValue({
      items: [SAMPLE_OPPORTUNITY.centre],
      limit: 100,
      next_cursor: null,
    });
    vi.mocked(donationsApi.createDonation).mockResolvedValueOnce({
      id: 'don_new',
      centre_id: 'ctr_1',
      category: 'blankets',
      condition: 'new',
      distributable: true,
      qty_total: 25,
      qty_available: 25,
      qty_reserved: 0,
      qty_delivered: 0,
      qty_discarded: 0,
      created_by: 'u_centre0',
      created_at: '2026-12-17T00:00:00Z',
      updated_at: '2026-12-17T00:00:00Z',
    });

    render(
      <MemoryRouter initialEntries={['/donations/new']}>
        <ToastProvider>
          <AuthProvider>
            <Routes>
              <Route element={<ProtectedRoute allowedRoles={['CENTRE_MANAGER']} />}>
                <Route path="/donations/new" element={<AddDonationPage />} />
                <Route path="/donations/:id" element={<div>Donation Created View</div>} />
              </Route>
            </Routes>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    const qtyInput = await screen.findByLabelText(/quantity/i);
    await user.clear(qtyInput);
    await user.type(qtyInput, '0');
    await user.click(screen.getByRole('button', { name: /register donation/i }));

    expect(await screen.findByText(/quantity must be at least 1/i)).toBeInTheDocument();
    expect(donationsApi.createDonation).not.toHaveBeenCalled();

    await user.clear(qtyInput);
    await user.type(qtyInput, '25');
    await user.click(screen.getByRole('button', { name: /register donation/i }));

    expect(await screen.findByText('Donation Created View')).toBeInTheDocument();
    expect(donationsApi.createDonation).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'blankets',
        quantity: 25,
        condition: 'new',
      }),
    );
  });

  it('validates and submits CreateRequestPage for a Shelter Manager', async () => {
    const user = userEvent.setup();
    tokenStorage.setTokens('sm-token');
    vi.mocked(authApi.getMe).mockResolvedValue(SHELTER_MANAGER);
    vi.mocked(placesApi.listShelters).mockResolvedValue({
      items: [SAMPLE_OPPORTUNITY.shelter],
      limit: 100,
      next_cursor: null,
    });
    vi.mocked(requestsApi.createRequest).mockResolvedValueOnce({
      id: 'req_new',
      shelter_id: 'shl_1',
      category: 'blankets',
      urgency: 'critical',
      qty_needed: 30,
      qty_open: 30,
      qty_reserved: 0,
      qty_delivered: 0,
      status: 'open',
      created_by: 'u_shelter0',
      created_at: '2026-12-17T00:00:00Z',
      updated_at: '2026-12-17T00:00:00Z',
    });

    render(
      <MemoryRouter initialEntries={['/requests/new']}>
        <ToastProvider>
          <AuthProvider>
            <Routes>
              <Route element={<ProtectedRoute allowedRoles={['SHELTER_MANAGER']} />}>
                <Route path="/requests/new" element={<CreateRequestPage />} />
                <Route path="/requests" element={<div>Requests List View</div>} />
              </Route>
            </Routes>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    const qtyInput = await screen.findByLabelText(/quantity needed/i);
    await user.clear(qtyInput);
    await user.type(qtyInput, '30');
    await user.selectOptions(screen.getByLabelText(/urgency/i), 'critical');
    await user.click(screen.getByRole('button', { name: /create request/i }));

    await waitFor(() => {
      expect(requestsApi.createRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          category: 'blankets',
          quantity: 30,
          urgency: 'critical',
        }),
      );
    });
    expect(await screen.findByText('Requests List View')).toBeInTheDocument();
  });
});
