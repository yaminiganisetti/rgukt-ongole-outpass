import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Shield,
  Users,
  LogOut,
  Menu,
  X,
  PlusCircle,
  FileText,
  QrCode,
  History,
  Bell,
  UserCircle,
  Clock,
  CheckCircle2,
  XCircle,
  MapPin,
  AlertTriangle,
  Siren,
  BarChart3,
  Building2,
  Settings,
  UserCog,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatRoleLabel, getRoleHomePath } from '../../lib/format';
import { BrandLogo } from '../ui/Primitives';

function getNavItems(role) {
  const home = getRoleHomePath(role);

  if (role === 'STUDENT') {
    return [
      { label: 'Dashboard', shortLabel: 'Home', to: '/student', icon: LayoutDashboard, end: true, mobile: true },
      { label: 'Apply Outpass', shortLabel: 'Apply', to: '/student/apply', icon: PlusCircle, mobile: true },
      { label: 'My Applications', shortLabel: 'Apps', to: '/student/applications', icon: FileText, mobile: true },
      { label: 'Active Pass', shortLabel: 'Pass', to: '/student/active-pass', icon: QrCode, mobile: true },
      { label: 'Outpass History', shortLabel: 'History', to: '/student/history', icon: History, mobile: false },
      { label: 'Notifications', shortLabel: 'Alerts', to: '/student/notifications', icon: Bell, mobile: true },
      { label: 'My Profile', shortLabel: 'Profile', to: '/student/profile', icon: UserCircle, mobile: false },
      { label: 'Account Security', shortLabel: 'Security', to: '/account/security', icon: Shield, mobile: false },
    ];
  }

  if (role === 'WARDEN') {
    return [
      { label: 'Dashboard', shortLabel: 'Home', to: '/warden', icon: LayoutDashboard, end: true, mobile: true },
      { label: 'Pending', shortLabel: 'Pending', to: '/warden/pending', icon: Clock, mobile: true },
      { label: 'Approved', shortLabel: 'Approved', to: '/warden/approved', icon: CheckCircle2, mobile: false },
      { label: 'Rejected', shortLabel: 'Rejected', to: '/warden/rejected', icon: XCircle, mobile: false },
      { label: 'Active', shortLabel: 'Active', to: '/warden/active', icon: QrCode, mobile: false },
      { label: 'Outside', shortLabel: 'Outside', to: '/warden/outside', icon: MapPin, mobile: true },
      { label: 'Overdue', shortLabel: 'Overdue', to: '/warden/overdue', icon: AlertTriangle, mobile: true },
      { label: 'Emergency', shortLabel: 'Urgent', to: '/warden/emergency', icon: Siren, mobile: true },
      { label: 'Reports', shortLabel: 'Reports', to: '/warden/reports', icon: BarChart3, mobile: false },
      { label: 'Notifications', shortLabel: 'Alerts', to: '/warden/notifications', icon: Bell, mobile: false },
      { label: 'Profile', shortLabel: 'Profile', to: '/warden/profile', icon: UserCircle, mobile: false },
      { label: 'Security', shortLabel: 'Security', to: '/account/security', icon: Shield, mobile: false },
    ];
  }

  if (role === 'SECURITY') {
    return [
      { label: 'Dashboard', shortLabel: 'Home', to: '/security', icon: LayoutDashboard, end: true, mobile: true },
      { label: 'Scanner', shortLabel: 'Scan', to: '/security/scan', icon: QrCode, mobile: true },
      { label: 'Movements', shortLabel: 'History', to: '/security/movements', icon: History, mobile: true },
      { label: 'Profile', shortLabel: 'Profile', to: '/security/profile', icon: UserCircle, mobile: true },
      { label: 'Security', shortLabel: 'Security', to: '/account/security', icon: Shield, mobile: true },
    ];
  }

  if (role === 'ADMIN') {
    return [
      { label: 'Dashboard', shortLabel: 'Home', to: '/admin', icon: LayoutDashboard, end: true, mobile: true },
      { label: 'User Accounts', shortLabel: 'Users', to: '/admin/users', icon: Users, mobile: true },
      { label: 'Hostels & Gates', shortLabel: 'Hostels', to: '/admin/hostels', icon: Building2, mobile: true },
      { label: 'Staff Assignments', shortLabel: 'Staff', to: '/admin/staff', icon: UserCog, mobile: false },
      { label: 'Reports & Occupancy', shortLabel: 'Reports', to: '/admin/reports', icon: BarChart3, mobile: true },
      { label: 'Policy & Settings', shortLabel: 'Settings', to: '/admin/settings', icon: Settings, mobile: false },
      { label: 'Account Security', shortLabel: 'Security', to: '/account/security', icon: Shield, mobile: false },
    ];
  }

  return [
    { label: 'Dashboard', shortLabel: 'Home', to: home, icon: LayoutDashboard, end: true, mobile: true },
    { label: 'Account Security', shortLabel: 'Security', to: '/account/security', icon: Shield, mobile: true },
  ];
}

export function AppShell({ title, subtitle, actions, children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const navItems = getNavItems(user?.role);
  const mobileNavItems = navItems.filter((item) => item.mobile).slice(0, 5);

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="min-h-screen bg-surface-bg flex">
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-gradient-to-b from-brand-800 via-brand-700 to-brand-900 text-white border-r border-brand-900 shadow-lg">
        <div className="h-16 px-5 flex items-center border-b border-white/15">
          <BrandLogo inverted />
        </div>
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary navigation">
          {navItems.map(({ label, to, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-white text-brand-800 shadow-sm font-semibold'
                    : 'text-white/90 hover:bg-white/15 hover:text-white'
                }`
              }
            >
              <Icon className="h-[18px] w-[18px] shrink-0" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="p-4 border-t border-white/10">
          <div className="mb-3 px-2">
            <p className="text-sm font-semibold text-white truncate">{user?.fullName}</p>
            <p className="text-xs text-brand-200 truncate">{user?.email}</p>
            <span className="mt-1.5 inline-block rounded bg-white/10 px-2 py-0.5 text-[11px] font-medium text-brand-100">
              {formatRoleLabel(user?.role)}
            </span>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 rounded-lg bg-white/10 px-3 py-2 text-sm font-medium text-white hover:bg-white/20 transition-colors"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-72 max-w-[85vw] bg-gradient-to-b from-brand-800 via-brand-700 to-brand-900 text-white flex flex-col">
            <div className="h-16 px-4 flex items-center justify-between border-b border-white/15">
              <BrandLogo inverted />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-white/90 hover:bg-white/15"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {navItems.map(({ label, to, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                      isActive ? 'bg-white text-brand-800 font-semibold shadow-sm' : 'text-white/90 hover:bg-white/15'
                    }`
                  }
                >
                  <Icon className="h-[18px] w-[18px]" />
                  <span>{label}</span>
                </NavLink>
              ))}
            </nav>
            <div className="p-4 border-t border-white/10">
              <div className="mb-3 px-2">
                <p className="text-sm font-semibold text-white truncate">{user?.fullName}</p>
                <p className="text-xs text-brand-200 truncate">{user?.email}</p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 rounded-lg bg-white/10 px-3 py-2 text-sm font-medium text-white hover:bg-white/20"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      <div className="flex-1 flex flex-col lg:pl-64 min-w-0">
        <header className="sticky top-0 z-20 safe-top bg-brand-700 text-white shadow-sm lg:shadow-none lg:bg-white lg:text-slate-900 lg:border-t-[3px] lg:border-t-brand-700 lg:border-b lg:border-surface-border">
          <div className="h-14 px-4 sm:px-6 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 -ml-2 rounded-lg text-white hover:bg-white/15 active:bg-white/25 transition-colors"
                aria-label="Open navigation menu"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-semibold text-white lg:text-slate-900 truncate leading-tight">
                  {title}
                </h1>
                {subtitle && (
                  <p className="hidden sm:block text-xs text-brand-100 lg:text-surface-muted truncate">{subtitle}</p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {actions}
              <button
                type="button"
                onClick={handleLogout}
                className="lg:hidden p-2 -mr-1 rounded-lg text-white/90 hover:bg-white/15 active:bg-white/25 transition-colors"
                aria-label="Sign out"
              >
                <LogOut className="h-5 w-5" />
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 py-5 pb-24 lg:pb-8 max-w-7xl w-full mx-auto">
          {children}
        </main>

        <footer className="hidden lg:flex items-center justify-between px-6 py-3 border-t border-surface-border bg-white text-[11px] text-surface-muted">
          <span>RGUKT Ongole - CampusPass</span>
          <div className="flex items-center gap-4">
            <Link to="/privacy" className="hover:text-brand-700 hover:underline">
              Privacy Policy
            </Link>
            <Link to="/terms" className="hover:text-brand-700 hover:underline">
              Terms and Conditions
            </Link>
          </div>
        </footer>

        <nav
          aria-label="Mobile navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-20 bg-white border-t border-surface-border shadow-[0_-2px_10px_rgba(0,0,0,0.05)] safe-bottom"
        >
          <div className="flex items-stretch justify-around">
            {mobileNavItems.map(({ shortLabel, label, to, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `relative flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 min-h-[58px] px-1 text-[11px] font-medium transition-colors active:bg-brand-50 ${
                    isActive ? 'text-brand-700 font-semibold' : 'text-slate-500'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <span
                        className="absolute top-0 inset-x-3 h-[3px] rounded-b-sm bg-brand-700"
                        aria-hidden="true"
                      />
                    )}
                    <Icon className="h-5 w-5" strokeWidth={isActive ? 2.25 : 1.9} />
                    <span className="truncate max-w-full">{shortLabel || label.split(' ')[0]}</span>
                  </>
                )}
              </NavLink>
            ))}
          </div>
        </nav>
      </div>
    </div>
  );
}
