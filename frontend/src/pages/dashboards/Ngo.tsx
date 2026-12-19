import { DashboardLayout } from "../../components/DashboardLayout";
import { Overview, Placeholder, ProfileSettings } from "./Shared";

export function NgoLayout() {
  return (
    <DashboardLayout
      title="NGO Administrator"
      items={[
        { to: "/ngo/dashboard", label: "Overview" },
        { to: "/ngo/profile", label: "NGO profile" },
        { to: "/ngo/donations", label: "Donations" },
        { to: "/ngo/requests", label: "Shelter requests" },
        { to: "/ngo/deliveries", label: "Deliveries" },
        { to: "/ngo/reports", label: "Reports" },
        { to: "/ngo/settings", label: "Settings" },
      ]}
    />
  );
}

export function NgoDashboard() {
  return (
    <Overview
      title="Organisation overview"
      emptyTitle="Complete your organisation profile to get started."
      emptyBody="There are no donations, requests, or deliveries yet. Numbers below are counted from the database — they stay at zero until real records exist."
      stats={[
        { key: "total_donations", label: "Donations" },
        { key: "open_requests", label: "Open requests" },
        { key: "active_reservations", label: "Reservations" },
        { key: "active_deliveries", label: "Active deliveries" },
      ]}
    />
  );
}

export function NgoDonations() {
  return <Placeholder title="Donations overview" body="No donations added yet." />;
}
export function NgoRequests() {
  return <Placeholder title="Shelter requests" body="No shelter requests available." />;
}
export function NgoDeliveries() {
  return <Placeholder title="Deliveries" body="No delivery tasks assigned." />;
}
export function NgoReports() {
  return <Placeholder title="Reports" body="Analytics stay at zero until your organisation has records." />;
}
export function NgoProfile() {
  return <ProfileSettings />;
}
export function NgoSettings() {
  return <ProfileSettings />;
}
