export type Role = 'NGO_ADMIN' | 'CENTRE_MANAGER' | 'SHELTER_MANAGER' | 'VOLUNTEER';

export type Category =
  | 'blankets'
  | 'winter_jackets'
  | 'sweaters'
  | 'socks'
  | 'winter_accessories'
  | 'other_winter_essentials';

export type Condition = 'new' | 'good' | 'needs_inspection';
export type InspectionOutcome = 'new' | 'good' | 'reject';
export type Urgency = 'critical' | 'high' | 'medium' | 'low';
export type RequestStatus = 'pending_approval' | 'open' | 'fulfilled' | 'cancelled' | 'rejected';
export type ReservationStatus = 'active' | 'collected' | 'fulfilled' | 'cancelled' | 'expired';
export type DeliveryStatus =
  | 'available'
  | 'reserved'
  | 'pickup_confirmed'
  | 'in_transit'
  | 'delivered'
  | 'cancelled'
  | 'expired';
export type ReceiptStatus = 'pending' | 'confirmed' | 'discrepancy';
export type AnalyticsSource = 'all' | 'real' | 'seed';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  centre_id?: string | null;
  shelter_id?: string | null;
  active: boolean;
  created_at: string;
  is_seed?: boolean;
}

export interface DemoUserSummary {
  id: string;
  name: string;
  role: Role;
}

export interface DemoUsersResponse {
  warning: string;
  users: DemoUserSummary[];
}

export interface LoginResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  token_type: string;
}

export interface DemoLoginResponse extends LoginResponse {
  user: User;
}

export interface Place {
  id: string;
  name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  contact_name?: string;
  contact_phone?: string;
  capacity?: number | null;
  created_at?: string;
  is_seed?: boolean;
}

export interface Donation {
  id: string;
  centre_id: string;
  category: Category;
  description?: string | null;
  size?: string | null;
  condition: Condition;
  distributable: boolean;
  qty_total: number;
  qty_available: number;
  qty_reserved: number;
  qty_delivered: number;
  qty_discarded: number;
  image_keys?: string[];
  created_by: string;
  created_at: string;
  updated_at: string;
  is_seed?: boolean;
}

export interface ShelterRequest {
  id: string;
  shelter_id: string;
  category: Category;
  size?: string | null;
  urgency: Urgency;
  qty_needed: number;
  qty_open: number;
  qty_reserved: number;
  qty_delivered: number;
  status: RequestStatus;
  notes?: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  is_seed?: boolean;
}

export interface MatchFactor {
  name: string;
  raw: string;
  normalized: number;
  weight: number;
  points: number;
  explanation: string;
}

export interface Opportunity {
  donation_id: string;
  request_id: string;
  centre_id: string;
  shelter_id: string;
  category: Category;
  suggested_qty: number;
  distance_km: number;
  score: number;
  factors: MatchFactor[];
  item: {
    category: Category;
    size?: string | null;
    condition: Condition;
  };
  centre: Place;
  shelter: Place;
}

export interface Reservation {
  id: string;
  donation_id: string;
  request_id: string;
  delivery_id: string;
  centre_id: string;
  shelter_id: string;
  volunteer_id: string;
  qty: number;
  status: ReservationStatus;
  expires_at: string;
  cancel_reason?: string | null;
  created_at: string;
  updated_at: string;
  is_seed?: boolean;
}

export interface Delivery {
  id: string;
  reservation_id: string;
  donation_id: string;
  request_id: string;
  centre_id: string;
  shelter_id: string;
  volunteer_id: string;
  category: Category;
  qty: number;
  status: DeliveryStatus;
  distance_km: number;
  receipt_status: ReceiptStatus;
  received_qty?: number | null;
  receipt_note?: string | null;
  pickup_confirmed_at?: string | null;
  in_transit_at?: string | null;
  delivered_at?: string | null;
  receipt_at?: string | null;
  created_at: string;
  updated_at: string;
  is_seed?: boolean;
}

export interface DeliveryDetail extends Delivery {
  centre: Place | null;
  shelter: Place | null;
}

export interface ClaimReservationResponse {
  replayed: boolean;
  reservation: Reservation;
  delivery: Delivery;
}

export interface AuditLog {
  id: string;
  entity_key: string;
  entity_type: string;
  entity_id: string;
  action: string;
  actor_id: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface AnalyticsSummary {
  generated_at: string;
  data_source: {
    filter: AnalyticsSource;
    seed_records: number;
    real_records: number;
  };
  inventory: {
    total_donated: number;
    available: number;
    awaiting_inspection: number;
    reserved: number;
    delivered: number;
    discarded: number;
  };
  volunteers: {
    registered: number;
    active_last_30_days: number;
  };
  shelters: {
    registered: number;
    served: number;
  };
  requests: {
    pending: number;
    open: number;
    unfulfilled_demand: number;
    urgent: Array<{
      id: string;
      shelter: string | null;
      category: Category;
      urgency: Urgency;
      qty_open: number;
    }>;
  };
  deliveries: {
    by_status: Record<string, number>;
    completion_rate: number | null;
    receipt_discrepancies: number;
  };
  by_category: Record<
    string,
    {
      donated?: number;
      available?: number;
      reserved?: number;
      delivered?: number;
    }
  >;
  monthly: Array<{
    month: string;
    donated: number;
    delivered: number;
  }>;
}

export interface PaginatedResponse<T> {
  items: T[];
  limit: number;
  next_cursor: string | null;
}

export interface BackendErrorPayload {
  error?: {
    code?: string;
    message?: string;
    details?: Record<string, unknown>;
  };
  request_id?: string;
}

export type NotificationEventType =
  | 'new_shelter_request'
  | 'new_donation'
  | 'matching_donation_found'
  | 'reservation_claimed'
  | 'reservation_cancelled'
  | 'reservation_expired'
  | 'pickup_confirmed'
  | 'delivery_in_transit'
  | 'delivery_completed'
  | 'receipt_confirmed'
  | 'delivery_discrepancy'
  | 'account_confirmed';

export interface NotificationChannelState {
  status: 'pending' | 'sent' | 'skipped' | 'failed';
  attempts?: number;
  message_id?: string;
  error?: string;
}

export interface NotificationRecord {
  id: string;
  user_id: string;
  event_type: NotificationEventType | string;
  title: string;
  message: string;
  entity_type: string;
  entity_id: string;
  read: boolean;
  read_at?: string | null;
  delivery_status: 'pending' | 'sent' | 'skipped' | 'failed';
  channels: Record<string, NotificationChannelState>;
  metadata: Record<string, unknown>;
  created_at: string;
  is_seed?: boolean;
}

export interface NotificationsListResponse extends PaginatedResponse<NotificationRecord> {
  unread_count: number;
}

export interface NotificationPreferences {
  in_app: boolean;
  email: boolean;
  sms: boolean;
  phone?: string | null;
  events: Record<string, boolean>;
}

export interface PresignUploadResponse {
  image_id: string;
  key: string;
  status: 'pending' | 'verified' | 'rejected';
  upload_url: string;
  method: 'PUT';
  headers: Record<string, string>;
  expires_in: number;
}

export interface ImageRecord {
  id: string;
  key: string;
  centre_id: string;
  donation_id?: string | null;
  filename: string;
  content_type: string;
  size_bytes: number;
  verified_size_bytes?: number | null;
  width?: number | null;
  height?: number | null;
  status: 'pending' | 'verified' | 'rejected';
  url?: string;
  expires_in?: number;
  created_at: string;
}
