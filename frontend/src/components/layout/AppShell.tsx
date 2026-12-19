import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  ClipboardList,
  Compass,
  HeartHandshake,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  ShieldAlert,
  Snowflake,
  Truck,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import type { Role } from '../../types/api';
import { RoleBadge, SeedBadge } from '../ui/Badges';
import { NotificationBell } from '../notifications/NotificationBell';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles?: Role[];
}

const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/opportunities', label: 'Pickup Opportunities', icon: Compass, roles: ['VOLUNTEER', 'NGO_ADMIN'] },
  { to: '/donations', label: 'Donation Inventory', icon: Package, roles: ['NGO_ADMIN', 'CENTRE_MANAGER'] },
  { to: '/requests', label: 'Shelter Requests', icon: ClipboardList },
  {
    to: '/matching',
    label: 'Smart Matching',
    icon: HeartHandshake,
    roles: ['NGO_ADMIN', 'CENTRE_MANAGER', 'SHELTER_MANAGER'],
  },
  { to: '/reservations', label: 'Reservations', icon: Activity },
  { to: '/deliveries', label: 'Deliveries', icon: Truck },
  { to: '/notifications', label: 'Notifications', icon: Bell },
  { to: '/shelters', label: 'Shelters & Centres', icon: Building2 },
  { to: '/analytics', label: 'Analytics', icon: BarChart3, roles: ['NGO_ADMIN'] },
  { to: '/users', label: 'User Management', icon: Users, roles: ['NGO_ADMIN'] },
  { to: '/audit-logs', label: 'Audit Logs', icon: ShieldAlert, roles: ['NGO_ADMIN'] },
  { to: '/profile', label: 'Profile', icon: UserIcon },
];

export function AppShell() {
  const { user, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  if (!user) return null;

  const visibleNav = NAV_ITEMS.filter((item) => !item.roles || item.roles.includes(user.role));

  const handleLogout = async () => {
    setSigningOut(true);
    await logout();
    toast.info('Signed out', 'Your session has been closed.');
    navigate('/login');
  };

  const navContent = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 border-b border-winter-800/40 px-5 py-4">
        <Link to="/dashboard" className="flex items-center gap-2.5" onClick={() => setMobileOpen(false)}>
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-warm-500 text-white shadow-sm">
            <Snowflake className="h-5 w-5" />
          </div>
          <div>
            <span className="block text-base font-bold tracking-tight text-white">BlanketRun</span>
            <span className="block text-[11px] font-medium text-winter-200">Winter Relief Network</span>
          </div>
        </Link>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Primary navigation">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? 'bg-winter-700 text-white shadow-sm'
                    : 'text-winter-100/90 hover:bg-winter-800/70 hover:text-white'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="border-t border-winter-800/50 p-4">
        <div className="rounded-xl bg-winter-950/60 p-3">
          <p className="truncate text-sm font-semibold text-white">{user.name}</p>
          <p className="truncate text-xs text-winter-200">{user.email}</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <RoleBadge role={user.role} />
            <SeedBadge isSeed={user.is_seed} />
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          disabled={signingOut}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-winter-700 px-3 py-2 text-xs font-semibold text-winter-100 transition hover:bg-winter-800 hover:text-white disabled:opacity-60"
        >
          <LogOut className="h-4 w-4" />
          {signingOut ? 'Signing out...' : 'Sign out'}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 lg:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 bg-winter-900 lg:block">{navContent}</aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Mobile navigation">
          <div
            className="fixed inset-0 bg-winter-950/60"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-winter-900 shadow-elevated">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation menu"
              className="absolute right-3 top-4 rounded-lg p-1.5 text-winter-200 hover:bg-winter-800 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
            {navContent}
          </aside>
        </div>
      )}

      {/* Main content area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur-sm sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg border border-slate-200 p-2 text-winter-900 hover:bg-slate-50 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 lg:hidden">
              <Snowflake className="h-5 w-5 text-warm-500" />
              <span className="font-bold text-winter-900">BlanketRun</span>
            </div>
            <div className="hidden items-center gap-2 text-xs text-slate-500 lg:flex">
              <span>Signed in as</span>
              <span className="font-semibold text-winter-900">{user.name}</span>
              <RoleBadge role={user.role} />
              <SeedBadge isSeed={user.is_seed} />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <NotificationBell />
            {user.role === 'VOLUNTEER' && (
              <Link to="/opportunities" className="btn-accent py-1.5 text-xs">
                Browse Pickups
              </Link>
            )}
            {(user.role === 'CENTRE_MANAGER' || user.role === 'NGO_ADMIN') && (
              <Link to="/donations/new" className="btn-primary py-1.5 text-xs">
                + Register Donation
              </Link>
            )}
            {user.role === 'SHELTER_MANAGER' && (
              <Link to="/requests/new" className="btn-primary py-1.5 text-xs">
                + New Request
              </Link>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
