
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import { GuestOutlet, ProtectedOutlet, RoleOutlet } from "./components/Guards";
import { AuthProvider } from "./context/AuthContext";
import { ToastProvider } from "./context/ToastContext";

import { ConfirmEmailPage } from "./pages/auth/ConfirmEmailPage";
import { About } from "./pages/About";
import { ForgotPassword } from "./pages/ForgotPassword";
import { HowItWorks } from "./pages/HowItWorks";
import { Landing } from "./pages/Landing";
import { Login } from "./pages/Login";
import { Onboarding } from "./pages/Onboarding";
import { Register } from "./pages/Register";
import { ResetPassword } from "./pages/ResetPassword";

import {
  CentreDashboard,
  CentreDeliveries,
  CentreDonationNew,
  CentreDonations,
  CentreLayout,
  CentreProfile,
  CentreReservations,
  CentreSettings,
} from "./pages/dashboards/Centre";

import {
  NgoDashboard,
  NgoDeliveries,
  NgoDonations,
  NgoLayout,
  NgoProfile,
  NgoReports,
  NgoRequests,
  NgoSettings,
} from "./pages/dashboards/Ngo";

import {
  ShelterDashboard,
  ShelterDeliveries,
  ShelterLayout,
  ShelterMatches,
  ShelterProfile,
  ShelterRequestNew,
  ShelterRequests,
  ShelterSettings,
} from "./pages/dashboards/Shelter";

import {
  VolunteerDashboard,
  VolunteerHistory,
  VolunteerLayout,
  VolunteerOpportunities,
  VolunteerProfile,
  VolunteerSettings,
  VolunteerTasks,
} from "./pages/dashboards/Volunteer";

const queryClient = new QueryClient();

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ToastProvider>
          <BrowserRouter>
            <Routes>
              {/* Public routes */}
              <Route element={<GuestOutlet />}>
                <Route path="/login" element={<Login />} />
                <Route path="/register" element={<Register />} />
              </Route>

              <Route path="/" element={<Landing />} />
              <Route path="/about" element={<About />} />
              <Route path="/how-it-works" element={<HowItWorks />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/reset-password" element={<ResetPassword />} />

              {/* Email confirmation */}
              <Route path="/confirm-email" element={<ConfirmEmailPage />} />

              {/* Protected routes */}
              <Route element={<ProtectedOutlet />}>
                <Route path="/onboarding" element={<Onboarding />} />

                {/* NGO Admin */}
                <Route element={<RoleOutlet roles={["ngo_admin"]} />}>
                  <Route element={<NgoLayout />}>
                    <Route path="/ngo/dashboard" element={<NgoDashboard />} />
                    <Route path="/ngo/profile" element={<NgoProfile />} />
                    <Route path="/ngo/donations" element={<NgoDonations />} />
                    <Route path="/ngo/requests" element={<NgoRequests />} />
                    <Route path="/ngo/deliveries" element={<NgoDeliveries />} />
                    <Route path="/ngo/reports" element={<NgoReports />} />
                    <Route path="/ngo/settings" element={<NgoSettings />} />
                  </Route>
                </Route>

                {/* Centre Manager */}
                <Route element={<RoleOutlet roles={["centre_manager"]} />}>
                  <Route element={<CentreLayout />}>
                    <Route path="/centre/dashboard" element={<CentreDashboard />} />
                    <Route path="/centre/profile" element={<CentreProfile />} />
                    <Route path="/centre/donations" element={<CentreDonations />} />
                    <Route path="/centre/donations/new" element={<CentreDonationNew />} />
                    <Route path="/centre/reservations" element={<CentreReservations />} />
                    <Route path="/centre/deliveries" element={<CentreDeliveries />} />
                    <Route path="/centre/settings" element={<CentreSettings />} />
                  </Route>
                </Route>

                {/* Shelter Manager */}
                <Route element={<RoleOutlet roles={["shelter_manager"]} />}>
                  <Route element={<ShelterLayout />}>
                    <Route path="/shelter/dashboard" element={<ShelterDashboard />} />
                    <Route path="/shelter/profile" element={<ShelterProfile />} />
                    <Route path="/shelter/requests" element={<ShelterRequests />} />
                    <Route path="/shelter/requests/new" element={<ShelterRequestNew />} />
                    <Route path="/shelter/matches" element={<ShelterMatches />} />
                    <Route path="/shelter/deliveries" element={<ShelterDeliveries />} />
                    <Route path="/shelter/settings" element={<ShelterSettings />} />
                  </Route>
                </Route>

                {/* Volunteer */}
                <Route element={<RoleOutlet roles={["volunteer"]} />}>
                  <Route element={<VolunteerLayout />}>
                    <Route path="/volunteer/dashboard" element={<VolunteerDashboard />} />
                    <Route path="/volunteer/profile" element={<VolunteerProfile />} />
                    <Route path="/volunteer/opportunities" element={<VolunteerOpportunities />} />
                    <Route path="/volunteer/tasks" element={<VolunteerTasks />} />
                    <Route path="/volunteer/history" element={<VolunteerHistory />} />
                    <Route path="/volunteer/settings" element={<VolunteerSettings />} />
                  </Route>
                </Route>
              </Route>

              {/* Fallback */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
