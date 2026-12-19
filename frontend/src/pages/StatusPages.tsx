import { Link } from 'react-router-dom';
import { FileQuestion, ShieldOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function UnauthorizedPage() {
  const { user } = useAuth();
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-4 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-red-50 text-red-600">
        <ShieldOff className="h-8 w-8" />
      </div>
      <h1 className="mt-5 text-2xl font-bold text-winter-900">Access Restricted (403)</h1>
      <p className="mt-2 max-w-md text-sm text-slate-600">
        Your current role ({user?.role ?? 'Guest'}) does not have permission to view this page.
      </p>
      <div className="mt-6 flex gap-3">
        <Link to={user ? '/dashboard' : '/'} className="btn-primary">
          {user ? 'Return to Dashboard' : 'Back to Home'}
        </Link>
      </div>
    </div>
  );
}

export function NotFoundPage() {
  const { user } = useAuth();
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-4 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-winter-50 text-winter-600">
        <FileQuestion className="h-8 w-8" />
      </div>
      <h1 className="mt-5 text-2xl font-bold text-winter-900">Page Not Found (404)</h1>
      <p className="mt-2 max-w-md text-sm text-slate-600">
        The page or record you requested could not be found or is outside your access scope.
      </p>
      <div className="mt-6 flex gap-3">
        <Link to={user ? '/dashboard' : '/'} className="btn-primary">
          {user ? 'Go to Dashboard' : 'Back to Home'}
        </Link>
      </div>
    </div>
  );
}
