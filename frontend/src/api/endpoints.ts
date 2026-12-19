import axios from 'axios';
import { apiClient } from './client';
import type {
  AnalyticsSource,
  AnalyticsSummary,
  AuditLog,
  Category,
  ClaimReservationResponse,
  Condition,
  Delivery,
  DeliveryDetail,
  DeliveryStatus,
  DemoLoginResponse,
  DemoUsersResponse,
  Donation,
  ImageRecord,
  InspectionOutcome,
  LoginResponse,
  NotificationPreferences,
  NotificationRecord,
  NotificationsListResponse,
  Opportunity,
  PaginatedResponse,
  Place,
  PresignUploadResponse,
  RequestStatus,
  Reservation,
  ReservationStatus,
  Role,
  ShelterRequest,
  Urgency,
  User,
} from '../types/api';

export interface PaginationParams {
  limit?: number;
  cursor?: string | null;
}

function cleanParams(params?: object) {
  if (!params) return undefined;
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(params)) {
    if (typeof v === 'string' || typeof v === 'number') {
      if (v !== '') {
        out[k] = v;
      }
    }
  }
  return out;
}

export const authApi = {
  async health(): Promise<{ status: string }> {
    const { data } = await apiClient.get<{ status: string }>('/health');
    return data;
  },
  async register(payload: { email: string; password: string; name: string }): Promise<{ message: string }> {
    const { data } = await apiClient.post<{ message: string }>('/auth/register', payload);
    return data;
  },
  async confirm(payload: { email: string; code: string }): Promise<{ message: string }> {
    const { data } = await apiClient.post<{ message: string }>('/auth/confirm', payload);
    return data;
  },
  async resendConfirmation(email: string): Promise<{ message: string }> {
    const { data } = await apiClient.post<{ message: string }>('/auth/resend-confirmation', { email });
    return data;
  },
  async forgotPassword(email: string): Promise<{ message: string }> {
    const { data } = await apiClient.post<{ message: string }>('/auth/forgot-password', { email });
    return data;
  },
  async resetPassword(payload: {
    email: string;
    code: string;
    new_password: string;
  }): Promise<{ message: string }> {
    const { data } = await apiClient.post<{ message: string }>('/auth/reset-password', payload);
    return data;
  },
  async login(payload: { email: string; password: string }): Promise<LoginResponse> {
    const { data } = await apiClient.post<LoginResponse>('/auth/login', payload);
    return data;
  },
  async refresh(refresh_token: string): Promise<LoginResponse> {
    const { data } = await apiClient.post<LoginResponse>('/auth/refresh', { refresh_token });
    return data;
  },
  async logout(): Promise<{ message: string }> {
    const { data } = await apiClient.post<{ message: string }>('/auth/logout', {});
    return data;
  },
  async demoUsers(): Promise<DemoUsersResponse> {
    const { data } = await apiClient.get<DemoUsersResponse>('/auth/demo-users');
    return data;
  },
  async demoLogin(user_id: string): Promise<DemoLoginResponse> {
    const { data } = await apiClient.post<DemoLoginResponse>('/auth/demo-login', { user_id });
    return data;
  },
  async getMe(): Promise<User> {
    const { data } = await apiClient.get<User>('/me');
    return data;
  },
  async updateMe(name: string): Promise<User> {
    const { data } = await apiClient.put<User>('/me', { name });
    return data;
  },
};

export const usersApi = {
  async listUsers(params?: PaginationParams & { role?: Role }): Promise<PaginatedResponse<User>> {
    const { data } = await apiClient.get<PaginatedResponse<User>>('/users', {
      params: cleanParams(params),
    });
    return data;
  },
  async createUser(payload: {
    id: string;
    name: string;
    email: string;
    role: Role;
    centre_id?: string | null;
    shelter_id?: string | null;
  }): Promise<User> {
    const body: Record<string, unknown> = {
      id: payload.id,
      name: payload.name,
      email: payload.email,
      role: payload.role,
    };
    if (payload.centre_id) body.centre_id = payload.centre_id;
    if (payload.shelter_id) body.shelter_id = payload.shelter_id;
    const { data } = await apiClient.post<User>('/users', body);
    return data;
  },
  async setUserRole(
    id: string,
    payload: { role: Role; centre_id?: string | null; shelter_id?: string | null },
  ): Promise<User> {
    const { data } = await apiClient.put<User>(`/users/${id}/role`, {
      role: payload.role,
      centre_id: payload.centre_id || null,
      shelter_id: payload.shelter_id || null,
    });
    return data;
  },
  async setUserActive(id: string, active: boolean): Promise<User> {
    const { data } = await apiClient.put<User>(`/users/${id}/active`, { active });
    return data;
  },
};

export interface PlacePayload {
  name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  contact_name: string;
  contact_phone: string;
  capacity?: number | null;
}

export const placesApi = {
  async listCentres(params?: PaginationParams): Promise<PaginatedResponse<Place>> {
    const { data } = await apiClient.get<PaginatedResponse<Place>>('/centres', {
      params: cleanParams(params),
    });
    return data;
  },
  async getCentre(id: string): Promise<Place> {
    const { data } = await apiClient.get<Place>(`/centres/${id}`);
    return data;
  },
  async createCentre(payload: PlacePayload): Promise<Place> {
    const { data } = await apiClient.post<Place>('/centres', payload);
    return data;
  },
  async listShelters(params?: PaginationParams): Promise<PaginatedResponse<Place>> {
    const { data } = await apiClient.get<PaginatedResponse<Place>>('/shelters', {
      params: cleanParams(params),
    });
    return data;
  },
  async getShelter(id: string): Promise<Place> {
    const { data } = await apiClient.get<Place>(`/shelters/${id}`);
    return data;
  },
  async createShelter(payload: PlacePayload): Promise<Place> {
    const { data } = await apiClient.post<Place>('/shelters', payload);
    return data;
  },
  async updateShelter(id: string, payload: Partial<PlacePayload>): Promise<Place> {
    const { data } = await apiClient.put<Place>(`/shelters/${id}`, payload);
    return data;
  },
};

export const donationsApi = {
  async listDonations(
    params?: PaginationParams & { centre_id?: string },
  ): Promise<PaginatedResponse<Donation>> {
    const { data } = await apiClient.get<PaginatedResponse<Donation>>('/donations', {
      params: cleanParams(params),
    });
    return data;
  },
  async getDonation(id: string): Promise<Donation> {
    const { data } = await apiClient.get<Donation>(`/donations/${id}`);
    return data;
  },
  async createDonation(payload: {
    centre_id?: string;
    category: Category;
    quantity: number;
    condition: Condition;
    size?: string | null;
    description?: string | null;
    image_keys?: string[];
  }): Promise<Donation> {
    const body: Record<string, unknown> = {
      category: payload.category,
      quantity: payload.quantity,
      condition: payload.condition,
    };
    if (payload.centre_id) body.centre_id = payload.centre_id;
    if (payload.size) body.size = payload.size;
    if (payload.description) body.description = payload.description;
    if (payload.image_keys && payload.image_keys.length > 0) body.image_keys = payload.image_keys;
    const { data } = await apiClient.post<Donation>('/donations', body);
    return data;
  },
  async adjustStock(id: string, payload: { delta: number; reason: string }): Promise<Donation> {
    const { data } = await apiClient.post<Donation>(`/donations/${id}/stock`, payload);
    return data;
  },
  async inspectDonation(id: string, outcome: InspectionOutcome): Promise<Donation> {
    const { data } = await apiClient.post<Donation>(`/donations/${id}/inspection`, { outcome });
    return data;
  },
};

export const requestsApi = {
  async listRequests(
    params?: PaginationParams & { shelter_id?: string; status?: RequestStatus },
  ): Promise<PaginatedResponse<ShelterRequest>> {
    const { data } = await apiClient.get<PaginatedResponse<ShelterRequest>>('/requests', {
      params: cleanParams(params),
    });
    return data;
  },
  async getRequest(id: string): Promise<ShelterRequest> {
    const { data } = await apiClient.get<ShelterRequest>(`/requests/${id}`);
    return data;
  },
  async createRequest(payload: {
    shelter_id?: string;
    category: Category;
    quantity: number;
    urgency: Urgency;
    size?: string | null;
    notes?: string | null;
  }): Promise<ShelterRequest> {
    const body: Record<string, unknown> = {
      category: payload.category,
      quantity: payload.quantity,
      urgency: payload.urgency,
    };
    if (payload.shelter_id) body.shelter_id = payload.shelter_id;
    if (payload.size) body.size = payload.size;
    if (payload.notes) body.notes = payload.notes;
    const { data } = await apiClient.post<ShelterRequest>('/requests', body);
    return data;
  },
  async updateRequest(
    id: string,
    payload: { urgency?: Urgency; notes?: string | null; quantity?: number },
  ): Promise<ShelterRequest> {
    const { data } = await apiClient.put<ShelterRequest>(`/requests/${id}`, payload);
    return data;
  },
  async cancelRequest(id: string): Promise<ShelterRequest> {
    const { data } = await apiClient.post<ShelterRequest>(`/requests/${id}/cancel`, {});
    return data;
  },
  async approveRequest(id: string): Promise<ShelterRequest> {
    const { data } = await apiClient.post<ShelterRequest>(`/requests/${id}/approve`, {});
    return data;
  },
  async rejectRequest(id: string): Promise<ShelterRequest> {
    const { data } = await apiClient.post<ShelterRequest>(`/requests/${id}/reject`, {});
    return data;
  },
};

export const matchingApi = {
  async matchRequest(id: string, params?: PaginationParams): Promise<PaginatedResponse<Opportunity>> {
    const { data } = await apiClient.get<PaginatedResponse<Opportunity>>(`/matching/requests/${id}`, {
      params: cleanParams(params),
    });
    return data;
  },
  async matchDonation(id: string, params?: PaginationParams): Promise<PaginatedResponse<Opportunity>> {
    const { data } = await apiClient.get<PaginatedResponse<Opportunity>>(`/matching/donations/${id}`, {
      params: cleanParams(params),
    });
    return data;
  },
  async listOpportunities(params?: PaginationParams): Promise<PaginatedResponse<Opportunity>> {
    const { data } = await apiClient.get<PaginatedResponse<Opportunity>>('/opportunities', {
      params: cleanParams(params),
    });
    return data;
  },
};

export const reservationsApi = {
  async claimReservation(
    payload: { donation_id: string; request_id: string; qty: number },
    idempotencyKey: string,
  ): Promise<ClaimReservationResponse> {
    const { data } = await apiClient.post<ClaimReservationResponse>('/reservations', payload, {
      headers: {
        'Idempotency-Key': idempotencyKey,
      },
    });
    return data;
  },
  async listReservations(
    params?: PaginationParams & { status?: ReservationStatus },
  ): Promise<PaginatedResponse<Reservation>> {
    const { data } = await apiClient.get<PaginatedResponse<Reservation>>('/reservations', {
      params: cleanParams(params),
    });
    return data;
  },
  async getReservation(id: string): Promise<Reservation> {
    const { data } = await apiClient.get<Reservation>(`/reservations/${id}`);
    return data;
  },
  async cancelReservation(id: string, reason?: string): Promise<Reservation> {
    const body = reason?.trim() ? { reason: reason.trim() } : {};
    const { data } = await apiClient.post<Reservation>(`/reservations/${id}/cancel`, body);
    return data;
  },
};

export const deliveriesApi = {
  async listDeliveries(
    params?: PaginationParams & { status?: DeliveryStatus },
  ): Promise<PaginatedResponse<Delivery>> {
    const { data } = await apiClient.get<PaginatedResponse<Delivery>>('/deliveries', {
      params: cleanParams(params),
    });
    return data;
  },
  async getDelivery(id: string): Promise<DeliveryDetail> {
    const { data } = await apiClient.get<DeliveryDetail>(`/deliveries/${id}`);
    return data;
  },
  async confirmPickup(id: string): Promise<Delivery> {
    const { data } = await apiClient.post<Delivery>(`/deliveries/${id}/pickup`, {});
    return data;
  },
  async startTransit(id: string): Promise<Delivery> {
    const { data } = await apiClient.post<Delivery>(`/deliveries/${id}/transit`, {});
    return data;
  },
  async confirmDelivery(id: string): Promise<Delivery> {
    const { data } = await apiClient.post<Delivery>(`/deliveries/${id}/deliver`, {});
    return data;
  },
  async confirmReceipt(
    id: string,
    payload: { received_qty: number; note?: string | null },
  ): Promise<Delivery> {
    const body: Record<string, unknown> = { received_qty: payload.received_qty };
    if (payload.note?.trim()) body.note = payload.note.trim();
    const { data } = await apiClient.post<Delivery>(`/deliveries/${id}/receipt`, body);
    return data;
  },
};

export const adminApi = {
  async getAnalytics(source: AnalyticsSource = 'all'): Promise<AnalyticsSummary> {
    const { data } = await apiClient.get<AnalyticsSummary>('/admin/analytics', {
      params: { source },
    });
    return data;
  },
  async listAuditLogs(
    params?: PaginationParams & { entity_type?: string; entity_id?: string },
  ): Promise<PaginatedResponse<AuditLog>> {
    const { data } = await apiClient.get<PaginatedResponse<AuditLog>>('/admin/audit-logs', {
      params: cleanParams(params),
    });
    return data;
  },
  async expireReservations(): Promise<{ expired: string[] }> {
    const { data } = await apiClient.post<{ expired: string[] }>('/admin/expire-reservations', {});
    return data;
  },
};

export const notificationsApi = {
  async list(
    params?: PaginationParams & { unread_only?: boolean },
  ): Promise<NotificationsListResponse> {
    const query: Record<string, string | number> = {};
    if (params?.limit !== undefined) query.limit = params.limit;
    if (params?.cursor) query.cursor = params.cursor;
    if (params?.unread_only !== undefined) query.unread_only = params.unread_only ? 'true' : 'false';
    const { data } = await apiClient.get<NotificationsListResponse>('/notifications', { params: query });
    return data;
  },
  async get(id: string): Promise<NotificationRecord> {
    const { data } = await apiClient.get<NotificationRecord>(`/notifications/${id}`);
    return data;
  },
  async markRead(id: string): Promise<NotificationRecord> {
    const { data } = await apiClient.post<NotificationRecord>(`/notifications/${id}/read`, {});
    return data;
  },
  async markAllRead(): Promise<{ updated: number }> {
    const { data } = await apiClient.post<{ updated: number }>('/notifications/read-all', {});
    return data;
  },
  async getPreferences(): Promise<NotificationPreferences> {
    const { data } = await apiClient.get<NotificationPreferences>('/notifications/preferences');
    return data;
  },
  async updatePreferences(payload: {
    in_app?: boolean;
    email?: boolean;
    sms?: boolean;
    phone?: string | null;
    events?: Record<string, boolean>;
  }): Promise<NotificationPreferences> {
    const { data } = await apiClient.put<NotificationPreferences>('/notifications/preferences', payload);
    return data;
  },
};

export const uploadsApi = {
  async presign(payload: {
    centre_id?: string;
    filename: string;
    content_type: string;
    size_bytes: number;
  }): Promise<PresignUploadResponse> {
    const body: Record<string, unknown> = {
      filename: payload.filename,
      content_type: payload.content_type,
      size_bytes: payload.size_bytes,
    };
    if (payload.centre_id) body.centre_id = payload.centre_id;
    const { data } = await apiClient.post<PresignUploadResponse>('/uploads/presign', body);
    return data;
  },
  async uploadToPresignedUrl(
    uploadUrl: string,
    headers: Record<string, string>,
    file: File,
  ): Promise<void> {
    // Use bare axios so Authorization header is never leaked to S3 presigned URLs.
    await axios.put(uploadUrl, file, {
      headers,
      timeout: 30000,
    });
  },
  async verify(imageId: string): Promise<ImageRecord> {
    const { data } = await apiClient.post<ImageRecord>(`/uploads/${imageId}/verify`, {});
    return data;
  },
  async listDonationImages(donationId: string): Promise<{ items: ImageRecord[] }> {
    const { data } = await apiClient.get<{ items: ImageRecord[] }>(`/donations/${donationId}/images`);
    return data;
  },
  async attachDonationImages(donationId: string, imageKeys: string[]): Promise<Donation> {
    const { data } = await apiClient.post<Donation>(`/donations/${donationId}/images`, {
      image_keys: imageKeys,
    });
    return data;
  },
  async deleteDonationImage(donationId: string, imageId: string): Promise<{ deleted: string; image_keys: string[] }> {
    const { data } = await apiClient.delete<{ deleted: string; image_keys: string[] }>(
      `/donations/${donationId}/images/${imageId}`,
    );
    return data;
  },
};
