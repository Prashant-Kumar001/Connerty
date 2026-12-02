import { Feather } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { Logo } from '@/components/common/Logo';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { useComposer } from '@/stores/composer';
import { useRealtime } from '@/stores/realtime';
import { CountBadge } from './CountBadge';
import { buildNav } from './nav';
import { UserMenu } from './UserMenu';

/**
 * Desktop navigation. Full labels from xl; icons only on lg (labels move into
 * tooltips). Below lg this component is hidden and BottomNav takes over.
 */
export function LeftNav() {
  const user = useAuth((s) => s.user);
  // Separate selectors: returning a fresh object from one selector would re-render forever (zustand v5).
  const unreadNotifications = useRealtime((s) => s.unreadNotifications);
  const unreadMessages = useRealtime((s) => s.unreadMessages);
  const counts = { notifications: unreadNotifications, messages: unreadMessages };
  const openComposer = useComposer((s) => s.setOpen);
  if (!user) return null;

  const items = buildNav(`/${user.username}`).filter((item) => !item.roles || item.roles.includes(user.role));

  return (
    <header className="sticky top-0 hidden h-dvh w-[76px] shrink-0 flex-col justify-between px-2.5 py-3 lg:flex xl:w-[256px] xl:px-3">
      <div className="flex flex-col gap-1">
        <NavLink to="/" aria-label="Connectly home" className="mb-2 flex h-12 items-center justify-center rounded-full px-3 hover:bg-accent xl:justify-start">
          <Logo wordmark={false} className="xl:hidden" markClassName="h-6" />
          <Logo className="hidden xl:inline-flex" markClassName="h-6" />
        </NavLink>

        <nav aria-label="Main" className="flex flex-col gap-0.5">
          {items.map((item) => {
            const count = item.badge ? counts[item.badge] : 0;
            const link = (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end ?? false}
                aria-label={count > 0 ? `${item.label}, ${count} unread` : item.label}
                className={({ isActive }) =>
                  cn(
                    'group relative flex h-12 items-center justify-center gap-4 rounded-full px-3 text-[17px] transition-colors hover:bg-accent xl:justify-start xl:px-4',
                    isActive ? 'font-semibold text-foreground' : 'text-foreground/80',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <span className="relative flex">
                      <item.icon className="size-[24px]" strokeWidth={isActive ? 2.6 : 1.9} />
                      {count > 0 && <CountBadge count={count} className="absolute -top-2 -right-2.5 xl:hidden" />}
                    </span>
                    <span className="hidden xl:inline">{item.label}</span>
                    {count > 0 && <CountBadge count={count} className="ml-auto hidden xl:inline-flex" />}
                    {isActive && <span className="absolute top-1/2 left-0 hidden h-5 w-1 -translate-y-1/2 rounded-r-full bg-primary xl:block" />}
                  </>
                )}
              </NavLink>
            );
            return (
              <Tooltip key={item.to}>
                <TooltipTrigger asChild>{link}</TooltipTrigger>
                <TooltipContent side="right" className="xl:hidden">{item.label}</TooltipContent>
              </Tooltip>
            );
          })}
        </nav>

        <Button size="lg" onClick={() => openComposer(true)} className="mt-4 h-[52px] w-full text-base max-xl:mx-auto max-xl:size-[52px] max-xl:p-0" aria-label="New post">
          <Feather className="size-5 xl:hidden" />
          <span className="hidden xl:inline">Post</span>
        </Button>
      </div>

      <div className="pb-1">
        <UserMenu variant="card" className="max-xl:justify-center max-xl:p-1.5 [&>span:last-child]:max-xl:hidden" />
      </div>
    </header>
  );
}
