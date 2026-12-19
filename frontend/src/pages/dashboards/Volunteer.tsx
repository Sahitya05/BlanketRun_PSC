import { DashboardLayout } from "../../components/DashboardLayout";
import { Overview, Placeholder, ProfileSettings } from "./Shared";

export function VolunteerLayout() {
  return (
    <DashboardLayout
      title="Volunteer"
      items={[
        { to: "/volunteer/dashboard", label: "Overview" },
        { to: "/volunteer/profile", label: "Profile" },
        { to: "/volunteer/opportunities", label: "Opportunities" },
        { to: "/volunteer/tasks", label: "Assigned tasks" },
        { to: "/volunteer/history", label: "History" },
        { to: "/volunteer/settings", label: "Settings" },
      ]}
    />
  );
}

export function VolunteerDashboard() {
  return (
    <Overview
      title="Volunteer overview"
      emptyTitle="No delivery tasks assigned."
      emptyBody="Open opportunities will appear when centres and shelters create real reservations."
      stats={[
        { key: "assigned_tasks", label: "Assigned tasks" },
        { key: "active_deliveries", label: "Active deliveries" },
        { key: "completed_deliveries", label: "Completed" },
        { key: "unread_notifications", label: "Unread alerts" },
      ]}
    />
  );
}

export function VolunteerOpportunities() {
  return <Placeholder title="Delivery opportunities" body="No delivery tasks assigned." />;
}
export function VolunteerTasks() {
  return <Placeholder title="Assigned tasks" body="No delivery tasks assigned." />;
}
export function VolunteerHistory() {
  return <Placeholder title="Delivery history" body="No completed deliveries yet." />;
}
export function VolunteerProfile() {
  return <ProfileSettings />;
}
export function VolunteerSettings() {
  return <ProfileSettings />;
}
