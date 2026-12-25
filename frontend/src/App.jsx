import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ProtectedRoute } from './components/routing/ProtectedRoute';
import { PageLoader } from './components/ui/Primitives';
import { getRoleHomePath } from './lib/format';

import { LoginPage } from './pages/LoginPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { UnauthorizedPage } from './pages/UnauthorizedPage';
import { PrivacyPolicyPage } from './pages/PrivacyPolicyPage';
import { TermsPage } from './pages/TermsPage';
import { AccountSecurityPage } from './pages/AccountSecurityPage';
import { StudentDashboardPage } from './pages/dashboards/StudentDashboardPage';

// Lazy-loaded role bundles (keeps initial bundle fast & splits html5-qrcode separately)
const ApplyOutpassPage = lazy(() => import('./pages/student/ApplyOutpassPage').then((m) => ({ default: m.ApplyOutpassPage })));
const MyApplicationsPage = lazy(() => import('./pages/student/MyApplicationsPage').then((m) => ({ default: m.MyApplicationsPage })));
const OutpassDetailPage = lazy(() => import('./pages/student/OutpassDetailPage').then((m) => ({ default: m.OutpassDetailPage })));
const ActivePassPage = lazy(() => import('./pages/student/ActivePassPage').then((m) => ({ default: m.ActivePassPage })));
const NotificationsPage = lazy(() => import('./pages/student/NotificationsPage').then((m) => ({ default: m.NotificationsPage })));
const StudentProfilePage = lazy(() => import('./pages/student/StudentProfilePage').then((m) => ({ default: m.StudentProfilePage })));

const WardenDashboardPage = lazy(() => import('./pages/dashboards/WardenDashboardPage').then((m) => ({ default: m.WardenDashboardPage })));
const WardenRequestsPage = lazy(() => import('./pages/warden/WardenRequestsPage').then((m) => ({ default: m.WardenRequestsPage })));
const WardenRequestDetailPage = lazy(() => import('./pages/warden/WardenRequestDetailPage').then((m) => ({ default: m.WardenRequestDetailPage })));
const WardenReportsPage = lazy(() => import('./pages/warden/WardenReportsPage').then((m) => ({ default: m.WardenReportsPage })));
const StaffProfilePage = lazy(() => import('./pages/StaffProfilePage').then((m) => ({ default: m.StaffProfilePage })));

const SecurityDashboardPage = lazy(() => import('./pages/dashboards/SecurityDashboardPage').then((m) => ({ default: m.SecurityDashboardPage })));
const SecurityScannerPage = lazy(() => import('./pages/security/SecurityScannerPage').then((m) => ({ default: m.SecurityScannerPage })));
const SecurityMovementsPage = lazy(() => import('./pages/security/SecurityMovementsPage').then((m) => ({ default: m.SecurityMovementsPage })));

const AdminDashboardPage = lazy(() => import('./pages/dashboards/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })));
const AdminUsersPage = lazy(() => import('./pages/dashboards/AdminUsersPage').then((m) => ({ default: m.AdminUsersPage })));
const AdminHostelsPage = lazy(() => import('./pages/admin/AdminHostelsPage').then((m) => ({ default: m.AdminHostelsPage })));
const AdminStaffPage = lazy(() => import('./pages/admin/AdminStaffPage').then((m) => ({ default: m.AdminStaffPage })));
const AdminSettingsPage = lazy(() => import('./pages/admin/AdminSettingsPage').then((m) => ({ default: m.AdminSettingsPage })));
const AdminReportsPage = lazy(() => import('./pages/admin/AdminReportsPage').then((m) => ({ default: m.AdminReportsPage })));

function HomeRedirect() {
  const { user, initializing, isAuthenticated } = useAuth();
  if (initializing) return <PageLoader label="Loading CampusPass..." />;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return <Navigate to={getRoleHomePath(user.role)} replace />;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={<PageLoader label="Loading module..." />}>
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
            <Route path="/security/scan" element={<ProtectedRoute allowedRoles={['SECURITY']}><SecurityScannerPage /></ProtectedRoute>} />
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
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
