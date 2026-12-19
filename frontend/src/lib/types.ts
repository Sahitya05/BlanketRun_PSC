export type UserRole = "ngo_admin" | "centre_manager" | "shelter_manager" | "volunteer" | "platform_admin";

export type User = {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  role: UserRole;
  email_verified: boolean;
  onboarding_complete: boolean;
  created_at: string;
};

export type AnalyticsOverview = {
  total_donations: number;
  available_items: number;
  reserved_items: number;
  open_requests: number;
  fulfilled_requests: number;
  active_deliveries: number;
  completed_deliveries: number;
  active_reservations: number;
  unread_notifications: number;
  assigned_tasks?: number;
  role: UserRole;
};

export const ROLE_HOME: Record<UserRole, string> = {
  ngo_admin: "/ngo/dashboard",
  centre_manager: "/centre/dashboard",
  shelter_manager: "/shelter/dashboard",
  volunteer: "/volunteer/dashboard",
  platform_admin: "/ngo/dashboard",
};

export const ROLE_LABEL: Record<UserRole, string> = {
  ngo_admin: "NGO Administrator",
  centre_manager: "Donation Centre Manager",
  shelter_manager: "Shelter Manager",
  volunteer: "Volunteer",
  platform_admin: "Platform Administrator",
};
