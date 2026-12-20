
import { Bell, LogOut } from "lucide-react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { Logo } from "./Logo";
import { useAuth } from "../context/AuthContext";
import { ROLE_LABEL } from "../lib/types";
import type { Role } from "../types/api";

const ROLE_MAP: Record<Role, keyof typeof ROLE_LABEL> = {
  NGO_ADMIN: "ngo_admin",
  CENTRE_MANAGER: "centre_manager",
  SHELTER_MANAGER: "shelter_manager",
  VOLUNTEER: "volunteer",
};

type Item = { to: string; label: string };

export function DashboardLayout({
  title,
  items,
}: {
  title: string;
  items: Item[];
}) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <div className="min-h-screen bg-ivory">
      <aside className="fixed inset-y-0 left-0 hidden w-64 border-r border-sand bg-white p-5 md:block">
        <Link to="/" className="flex items-center gap-2">
          <Logo className="h-9 w-9" />
          <span className="font-serif text-lg">BlanketRun</span>
        </Link>

        <p className="mt-6 text-xs uppercase tracking-wide text-navy/50">
          {title}
        </p>

        <nav className="mt-3 space-y-1">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `block rounded-xl px-3 py-2 text-sm ${
                  isActive
                    ? "bg-sky text-navy"
                    : "text-navy/70 hover:bg-cream"
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="md:pl-64">
        <header className="flex items-center justify-between border-b border-sand bg-white px-4 py-3">
          <div>
            <p className="font-medium">{user?.name}</p>
            <p className="text-xs text-navy/60">
              {user ? ROLE_LABEL[ROLE_MAP[user.role]] : ""}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <Bell className="h-5 w-5 text-navy/50" />

            <button
              type="button"
              className="inline-flex items-center gap-1 text-sm text-navy/70"
              onClick={handleLogout}
            >
              <LogOut className="h-4 w-4" />
              Logout
            </button>
          </div>
        </header>

        <nav className="flex gap-2 overflow-x-auto border-b border-sand bg-cream/50 px-3 py-2 md:hidden">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `whitespace-nowrap rounded-full px-3 py-1 text-sm ${
                  isActive ? "bg-navy text-white" : "bg-white"
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <main className="mx-auto max-w-5xl p-4 md:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
