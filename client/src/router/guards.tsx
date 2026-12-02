import { Loader2 } from 'lucide-react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import type { Role } from '@/lib/types';
import { useAuth } from '@/stores/auth';
import { NotFoundPage } from '@/pages/NotFoundPage';

export function FullScreenLoader() {
  return (
    <div className="flex min-h-dvh items-center justify-center" role="status" aria-label="Loading">
      <Loader2 className="size-7 animate-spin text-muted-foreground" />
    </div>
  );
}

/** Signed-in area. Waits for the session check, then sends visitors to /login and remembers where they were going. */
export function RequireAuth() {
  const status = useAuth((s) => s.status);
  const location = useLocation();
  if (status === 'loading') return <FullScreenLoader />;
  if (status === 'anonymous') return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}

/** Login and sign-up pages: people who are already signed in go to the app instead. */
export function GuestOnly() {
  const status = useAuth((s) => s.status);
  const location = useLocation();
  if (status === 'loading') return <FullScreenLoader />;
  if (status === 'authenticated') {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from && from.startsWith('/') && !from.startsWith('//') ? from : '/'} replace />;
  }
  return <Outlet />;
}

/**
 * Hides pages from the wrong role. The server enforces this too; this only
 * stops people seeing a screen that would fail. It shows "not found" rather
 * than "forbidden" so the admin area's existence isn't advertised.
 */
export function RequireRole({ roles }: { roles: Role[] }) {
  const role = useAuth((s) => s.user?.role);
  if (!role || !roles.includes(role)) return <NotFoundPage />;
  return <Outlet />;
}
