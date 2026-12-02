import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { UserAvatar } from './UserAvatar';
import { VerifiedBadge } from './VerifiedBadge';

interface UserRowProps {
  user: { name: string; username: string; avatarUrl: string | null; isVerified: boolean };
  /** Small grey line under the handle (mutual followers, bio...). */
  note?: string | undefined;
  action?: React.ReactNode;
  className?: string;
  onNavigate?: () => void;
}

/** Avatar + name + handle, linking to the profile, with an optional action on the right. */
export function UserRow({ user, note, action, className, onNavigate }: UserRowProps) {
  return (
    <div className={cn('flex items-center gap-3', className)}>
      <Link to={`/${user.username}`} onClick={onNavigate} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg outline-offset-4">
        <UserAvatar name={user.name} src={user.avatarUrl} size="md" />
        <span className="min-w-0 leading-tight">
          <span className="flex items-center gap-1 font-semibold">
            <span className="truncate">{user.name}</span>
            {user.isVerified && <VerifiedBadge />}
          </span>
          <span className="block truncate text-[13px] text-muted-foreground">@{user.username}</span>
          {note && <span className="mt-0.5 block truncate text-xs text-muted-foreground">{note}</span>}
        </span>
      </Link>
      {action}
    </div>
  );
}
