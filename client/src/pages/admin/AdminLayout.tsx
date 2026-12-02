import { NavLink, Outlet } from 'react-router-dom';
import { PageHeader } from '@/components/layout/PageHeader';
import { usePageTitle } from '@/hooks/usePageTitle';
import { cn } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { useAdminStats } from '@/features/admin/queries';

const TABS = [
  { to: '/admin', label: 'Overview', end: true, adminOnly: false },
  { to: '/admin/users', label: 'Users', adminOnly: false },
  { to: '/admin/posts', label: 'Posts', adminOnly: false },
  { to: '/admin/reports', label: 'Reports', adminOnly: false, badge: true },
  { to: '/admin/audit', label: 'Audit log', adminOnly: true },
];

export default function AdminLayout() {
  usePageTitle('Admin');
  const role = useAuth((s) => s.user?.role);
  const stats = useAdminStats();
  const open = stats.data?.moderation.openReports ?? 0;

  return (
    <>
      <PageHeader title="Admin" subtitle={role === 'admin' ? 'Administrator' : 'Moderator'} />
      <nav aria-label="Admin sections" className="sticky top-14 z-10 flex gap-1 overflow-x-auto border-b bg-background/90 px-3 backdrop-blur-md">
        {TABS.filter((t) => !t.adminOnly || role === 'admin').map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.end}
            className={({ isActive }) => cn(
              'relative flex h-11 shrink-0 items-center gap-2 px-3 text-sm font-medium transition-colors outline-none hover:text-foreground focus-visible:text-foreground',
              isActive ? 'text-foreground after:absolute after:inset-x-3 after:bottom-0 after:h-[3px] after:rounded-full after:bg-primary' : 'text-muted-foreground',
            )}
          >
            {t.label}
            {t.badge && open > 0 && <span className="tnum rounded-full bg-destructive px-1.5 text-[11px] font-bold text-destructive-foreground"><span className="sr-only">Open: </span>{open}</span>}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </>
  );
}
