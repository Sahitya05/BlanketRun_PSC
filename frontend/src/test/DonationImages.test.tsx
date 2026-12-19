import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { authApi, donationsApi, matchingApi, placesApi, uploadsApi } from '../api/endpoints';
import { tokenStorage } from '../api/client';
import { ProtectedRoute } from '../components/auth/ProtectedRoute';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { AddDonationPage } from '../pages/donations/AddDonationPage';
import { DonationDetailPage } from '../pages/donations/DonationDetailPage';
import type { Donation, ImageRecord, User } from '../types/api';

vi.mock('../api/endpoints', async () => {
  const actual = await vi.importActual<typeof import('../api/endpoints')>('../api/endpoints');
  return {
    ...actual,
    authApi: { ...actual.authApi, getMe: vi.fn() },
    placesApi: { ...actual.placesApi, listCentres: vi.fn(), getCentre: vi.fn() },
    donationsApi: { ...actual.donationsApi, createDonation: vi.fn(), getDonation: vi.fn() },
    matchingApi: { ...actual.matchingApi, matchDonation: vi.fn() },
    uploadsApi: {
      presign: vi.fn(),
      uploadToPresignedUrl: vi.fn(),
      verify: vi.fn(),
      listDonationImages: vi.fn(),
      attachDonationImages: vi.fn(),
      deleteDonationImage: vi.fn(),
    },
  };
});

const CM_USER: User = {
  id: 'u_centre0',
  name: 'Centre Mgr',
  email: 'cm@example.org',
  role: 'CENTRE_MANAGER',
  centre_id: 'ctr_1',
  active: true,
  created_at: '2026-12-17T00:00:00Z',
};

const DONATION: Donation = {
  id: 'don_1',
  centre_id: 'ctr_1',
  category: 'blankets',
  condition: 'new',
  distributable: true,
  qty_total: 10,
  qty_available: 10,
  qty_reserved: 0,
  qty_delivered: 0,
  qty_discarded: 0,
  image_keys: ['donations/ctr_1/img_1.png'],
  created_by: 'u_centre0',
  created_at: '2026-12-17T00:00:00Z',
  updated_at: '2026-12-17T00:00:00Z',
};

const VERIFIED_IMAGE: ImageRecord = {
  id: 'img_1',
  key: 'donations/ctr_1/img_1.png',
  centre_id: 'ctr_1',
  donation_id: 'don_1',
  filename: 'blankets.png',
  content_type: 'image/png',
  size_bytes: 1200,
  verified_size_bytes: 1200,
  width: 640,
  height: 480,
  status: 'verified',
  url: 'http://127.0.0.1:3001/uploads/local/img_1?op=get&sig=abc',
  expires_in: 300,
  created_at: '2026-12-17T00:00:00Z',
};

describe('Phase 8 Donation Image Uploads & Gallery', () => {
  it('rejects unsupported file types client-side and uploads valid PNG through presign -> PUT -> verify', async () => {
    const user = userEvent.setup({ applyAccept: false });
    tokenStorage.setTokens('cm-token');
    vi.mocked(authApi.getMe).mockResolvedValue(CM_USER);
    vi.mocked(placesApi.listCentres).mockResolvedValue({
      items: [{ id: 'ctr_1', name: 'North Depot', address: '1 Rd', city: 'Vellore', lat: 12.9, lng: 79.1 }],
      limit: 100,
      next_cursor: null,
    });
    vi.mocked(uploadsApi.presign).mockResolvedValueOnce({
      image_id: 'img_1',
      key: 'donations/ctr_1/img_1.png',
      status: 'pending',
      upload_url: 'http://127.0.0.1:3001/uploads/local/img_1?op=put&sig=xyz',
      method: 'PUT',
      headers: { 'Content-Type': 'image/png' },
      expires_in: 300,
    });
    vi.mocked(uploadsApi.uploadToPresignedUrl).mockResolvedValueOnce(undefined);
    vi.mocked(uploadsApi.verify).mockResolvedValueOnce(VERIFIED_IMAGE);
    vi.mocked(donationsApi.createDonation).mockResolvedValueOnce(DONATION);

    render(
      <MemoryRouter initialEntries={['/donations/new']}>
        <ToastProvider>
          <AuthProvider>
            <Routes>
              <Route element={<ProtectedRoute allowedRoles={['CENTRE_MANAGER']} />}>
                <Route path="/donations/new" element={<AddDonationPage />} />
                <Route path="/donations/:id" element={<div>Donation Detail</div>} />
              </Route>
            </Routes>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    const fileInput = await screen.findByLabelText(/donation photos/i, { selector: 'input' });

    // Invalid file type rejected without calling presign
    const badFile = new File(['<svg/>'], 'bad.svg', { type: 'image/svg+xml' });
    await user.upload(fileInput, badFile);
    expect(await screen.findByText(/only jpeg, png, and webp images are allowed/i)).toBeInTheDocument();
    expect(uploadsApi.presign).not.toHaveBeenCalled();

    // Valid PNG goes through presign -> PUT -> verify and attaches key on donation submit
    const goodFile = new File([new Uint8Array([137, 80, 78, 71])], 'blankets.png', { type: 'image/png' });
    await user.upload(fileInput, goodFile);

    expect(await screen.findByText('blankets.png')).toBeInTheDocument();
    expect(uploadsApi.uploadToPresignedUrl).toHaveBeenCalled();
    expect(uploadsApi.verify).toHaveBeenCalledWith('img_1');

    await user.click(screen.getByRole('button', { name: /register donation/i }));
    await waitFor(() => {
      expect(donationsApi.createDonation).toHaveBeenCalledWith(
        expect.objectContaining({
          image_keys: ['donations/ctr_1/img_1.png'],
        }),
      );
    });
  });

  it('displays verified donation gallery on DonationDetailPage and deletes photo with confirmation', async () => {
    const user = userEvent.setup();
    tokenStorage.setTokens('cm-token');
    vi.mocked(authApi.getMe).mockResolvedValue(CM_USER);
    vi.mocked(donationsApi.getDonation).mockResolvedValue(DONATION);
    vi.mocked(matchingApi.matchDonation).mockResolvedValue({ items: [], limit: 10, next_cursor: null });
    vi.mocked(placesApi.getCentre).mockResolvedValue({
      id: 'ctr_1',
      name: 'North Depot',
      address: '1 Rd',
      city: 'Vellore',
      lat: 12.9,
      lng: 79.1,
    });
    vi.mocked(uploadsApi.listDonationImages)
      .mockResolvedValueOnce({ items: [VERIFIED_IMAGE] })
      .mockResolvedValueOnce({ items: [] });
    vi.mocked(uploadsApi.deleteDonationImage).mockResolvedValueOnce({ deleted: 'img_1', image_keys: [] });

    render(
      <MemoryRouter initialEntries={['/donations/don_1']}>
        <ToastProvider>
          <AuthProvider>
            <Routes>
              <Route element={<ProtectedRoute allowedRoles={['CENTRE_MANAGER']} />}>
                <Route path="/donations/:id" element={<DonationDetailPage />} />
              </Route>
            </Routes>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByAltText('blankets.png')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /delete blankets\.png/i }));
    await user.click(await screen.findByRole('button', { name: /delete photo/i }));

    await waitFor(() => {
      expect(uploadsApi.deleteDonationImage).toHaveBeenCalledWith('don_1', 'img_1');
    });
  });
});
