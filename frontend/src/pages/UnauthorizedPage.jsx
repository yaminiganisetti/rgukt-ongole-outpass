import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getRoleHomePath } from '../lib/format';
import { BrandLogo } from '../components/ui/Primitives';

export function UnauthorizedPage() {
  const { user, isAuthenticated } = useAuth();
  const home = isAuthenticated ? getRoleHomePath(user?.role) : '/login';

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-surface-bg">
      <div className="mb-8">
        <BrandLogo />
      </div>
      <div className="card-panel border-t-[4px] border-t-brand-700 p-8 max-w-md w-full text-center shadow-elevated">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-700">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h1 className="text-xl font-bold text-slate-900">Access restricted</h1>
        <p className="mt-2 text-sm text-surface-muted">
          Your account role does not have permission to view this module. Access policies are
          enforced by the CampusPass API.
        </p>
        <Link to={home} className="btn-primary mt-6 w-full">
          Return to dashboard
        </Link>
      </div>
    </div>
  );
}
