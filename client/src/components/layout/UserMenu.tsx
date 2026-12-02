import { LogOut, Monitor, Moon, Settings, Sun, UserRound } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { UserAvatar } from '@/components/common/UserAvatar';
import { VerifiedBadge } from '@/components/common/VerifiedBadge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { ThemePreference } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { useTheme } from '@/stores/theme';

interface UserMenuProps {
  /** `card` = avatar + name + handle (wide left rail); `avatar` = avatar only. */
  variant: 'card' | 'avatar';
  className?: string;
  side?: 'top' | 'bottom' | 'right';
}

export function UserMenu({ variant, className, side = 'top' }: UserMenuProps) {
  const user = useAuth((s) => s.user);
  const logout = useAuth((s) => s.logout);
  const theme = useTheme((s) => s.theme);
  const setTheme = useTheme((s) => s.setTheme);
  const navigate = useNavigate();
  if (!user) return null;

  const signOut = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          aria-label={`Account menu for ${user.name}`}
          className={cn(
            'flex items-center gap-3 rounded-full text-left outline-offset-2 transition-colors',
            variant === 'card' ? 'w-full p-2.5 hover:bg-accent' : 'p-0.5',
            className,
          )}
        >
          <UserAvatar name={user.name} src={user.avatar?.url} size={variant === 'card' ? 'md' : 'sm'} />
          {variant === 'card' && (
            <span className="min-w-0 flex-1 leading-tight">
              <span className="flex items-center gap-1 text-[15px] font-semibold">
                <span className="truncate">{user.name}</span>
                {user.isVerified && <VerifiedBadge />}
              </span>
              <span className="block truncate text-[13px] text-muted-foreground">@{user.username}</span>
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side={side} align={variant === 'card' ? 'start' : 'start'} className="w-64">
        <DropdownMenuItem onSelect={() => navigate(`/${user.username}`)}>
          <UserRound /> View profile
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate('/settings')}>
          <Settings /> Settings
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={theme} onValueChange={(v) => setTheme(v as ThemePreference)}>
          <DropdownMenuRadioItem value="light"><Sun /> Light</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark"><Moon /> Dark</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system"><Monitor /> System</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem destructive onSelect={() => void signOut()}>
          <LogOut /> Log out @{user.username}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
