import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ProtectedRoute } from './components/routing/ProtectedRoute';
import { AppShell } from './components/layout/AppShell';
import { DashboardSkeleton, PageLoader } from './components/ui/Primitives';
import { getRoleHomePath } from './lib/format';

import { LoginPage } from './pages/LoginPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { UnauthorizedPage } from './pages/UnauthorizedPage';
import { PrivacyPolicyPage } from './pages/PrivacyPolicyPage';
import { TermsPage } from './pages/TermsPage';
import { AccountSecurityPage } from './pages/AccountSecurityPage';

import { StudentDashboardPage } from './pages/dashboards/StudentDashboardPage';
import { ApplyOutpassPage } from './pages/student/ApplyOutpassPage';
import { MyApplicationsPage } from './pages/student/MyApplicationsPage';
import { OutpassDetailPage } from './pages/student/OutpassDetailPage';
import { ActivePassPage } from './pages/student/ActivePassPage';
import { NotificationsPage } from './pages/student/NotificationsPage';
import { StudentProfilePage } from './pages/student/StudentProfilePage';

import { WardenDashboardPage } from './pages/dashboards/WardenDashboardPage';
import { WardenRequestsPage } from './pages/warden/WardenRequestsPage';
import { WardenRequestDetailPage } from './pages/warden/WardenRequestDetailPage';
import { WardenReportsPage } from './pages/warden/WardenReportsPage';
import { StaffProfilePage } from './pages/StaffProfilePage';

import { SecurityDashboardPage } from './pages/dashboards/SecurityDashboardPage';
import { SecurityMovementsPage } from './pages/security/SecurityMovementsPage';

import { AdminDashboardPage } from './pages/dashboards/AdminDashboardPage';
import { AdminUsersPage } from './pages/dashboards/AdminUsersPage';
import { AdminHostelsPage } from './pages/admin/AdminHostelsPage';
import { AdminStaffPage } from './pages/admin/AdminStaffPage';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage';
import { AdminReportsPage } from './pages/admin/AdminReportsPage';

// Keep only the heavy QR scanner chunk lazy-loaded (html5-qrcode ~347 KB)
const SecurityScannerPage = lazy(() =>
  import('./pages/security/SecurityScannerPage').then((m) => ({ default: m.SecurityScannerPage }))
);

function ScannerFallback() {
  return (
    <AppShell title="QR Scanner">
      <DashboardSkeleton cards={2} />
    </AppShell>
  );
}

function HomeRedirect() {
  const { user, initializing, isAuthenticated } = useAuth();
  if (initializing) return <PageLoader label="CampusPass" />;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return <Navigate to={getRoleHomePath(user.role)} replace />;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<HomeRedirect />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/privacy" element={<PrivacyPolicyPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/unauthorized" element={<UnauthorizedPage />} />

          <Route path="/account/security" element={<ProtectedRoute><AccountSecurityPage /></ProtectedRoute>} />

          {/* Student */}
          <Route path="/student" element={<ProtectedRoute allowedRoles={['STUDENT']}><StudentDashboardPage /></ProtectedRoute>} />
          <Route path="/student/apply" element={<ProtectedRoute allowedRoles={['STUDENT']}><ApplyOutpassPage /></ProtectedRoute>} />
          <Route path="/student/applications" element={<ProtectedRoute allowedRoles={['STUDENT']}><MyApplicationsPage mode="all" /></ProtectedRoute>} />
          <Route path="/student/applications/:id" element={<ProtectedRoute allowedRoles={['STUDENT']}><OutpassDetailPage /></ProtectedRoute>} />
          <Route path="/student/active-pass" element={<ProtectedRoute allowedRoles={['STUDENT']}><ActivePassPage /></ProtectedRoute>} />
          <Route path="/student/history" element={<ProtectedRoute allowedRoles={['STUDENT']}><MyApplicationsPage mode="history" /></ProtectedRoute>} />
          <Route path="/student/notifications" element={<ProtectedRoute allowedRoles={['STUDENT']}><NotificationsPage /></ProtectedRoute>} />
          <Route path="/student/profile" element={<ProtectedRoute allowedRoles={['STUDENT']}><StudentProfilePage /></ProtectedRoute>} />

          {/* Warden */}
          <Route path="/warden" element={<ProtectedRoute allowedRoles={['WARDEN']}><WardenDashboardPage /></ProtectedRoute>} />
          <Route path="/warden/pending" element={<ProtectedRoute allowedRoles={['WARDEN']}><WardenRequestsPage scope="pending" /></ProtectedRoute>} />
          <Route path="/warden/approved" element={<ProtectedRoute allowedRoles={['WARDEN']}><WardenRequestsPage scope="approved" /></ProtectedRoute>} />
          <Route path="/warden/rejected" element={<ProtectedRoute allowedRoles={['WARDEN']}><WardenRequestsPage scope="rejected" /></ProtectedRoute>} />
          <Route path="/warden/active" element={<ProtectedRoute allowedRoles={['WARDEN']}><WardenRequestsPage scope="active" /></ProtectedRoute>} />
          <Route path="/warden/outside" element={<ProtectedRoute allowedRoles={['WARDEN']}><WardenRequestsPage scope="outside" /></ProtectedRoute>} />
          <Route path="/warden/overdue" element={<ProtectedRoute allowedRoles={['WARDEN']}><WardenRequestsPage scope="overdue" /></ProtectedRoute>} />
          <Route path="/warden/emergency" element={<ProtectedRoute allowedRoles={['WARDEN']}><WardenRequestsPage scope="emergency" /></ProtectedRoute>} />
          <Route path="/warden/requests/:id" element={<ProtectedRoute allowedRoles={['WARDEN']}><WardenRequestDetailPage /></ProtectedRoute>} />
          <Route path="/warden/reports" element={<ProtectedRoute allowedRoles={['WARDEN']}><WardenReportsPage /></ProtectedRoute>} />
          <Route path="/warden/notifications" element={<ProtectedRoute allowedRoles={['WARDEN']}><NotificationsPage /></ProtectedRoute>} />
          <Route path="/warden/profile" element={<ProtectedRoute allowedRoles={['WARDEN']}><StaffProfilePage /></ProtectedRoute>} />

          {/* Security */}
          <Route path="/security" element={<ProtectedRoute allowedRoles={['SECURITY']}><SecurityDashboardPage /></ProtectedRoute>} />
          <Route
            path="/security/scan"
            element={
              <ProtectedRoute allowedRoles={['SECURITY']}>
                <Suspense fallback={<ScannerFallback />}>
                  <SecurityScannerPage />
                </Suspense>
              </ProtectedRoute>
            }
          />
          <Route path="/security/movements" element={<ProtectedRoute allowedRoles={['SECURITY']}><SecurityMovementsPage /></ProtectedRoute>} />
          <Route path="/security/profile" element={<ProtectedRoute allowedRoles={['SECURITY']}><StaffProfilePage /></ProtectedRoute>} />

          {/* Admin */}
          <Route path="/admin" element={<ProtectedRoute allowedRoles={['ADMIN']}><AdminDashboardPage /></ProtectedRoute>} />
          <Route path="/admin/users" element={<ProtectedRoute allowedRoles={['ADMIN']}><AdminUsersPage /></ProtectedRoute>} />
          <Route path="/admin/hostels" element={<ProtectedRoute allowedRoles={['ADMIN']}><AdminHostelsPage /></ProtectedRoute>} />
          <Route path="/admin/staff" element={<ProtectedRoute allowedRoles={['ADMIN']}><AdminStaffPage /></ProtectedRoute>} />
          <Route path="/admin/reports" element={<ProtectedRoute allowedRoles={['ADMIN']}><AdminReportsPage /></ProtectedRoute>} />
          <Route path="/admin/settings" element={<ProtectedRoute allowedRoles={['ADMIN']}><AdminSettingsPage /></ProtectedRoute>} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
