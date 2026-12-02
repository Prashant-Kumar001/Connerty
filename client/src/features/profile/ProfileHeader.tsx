import { Ban, CalendarDays, EllipsisVertical, Flag, Link2, Lock, MapPin, MessageCircle, Globe } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { FollowButton } from '@/components/common/FollowButton';
import { UserAvatar } from '@/components/common/UserAvatar';
import { VerifiedBadge } from '@/components/common/VerifiedBadge';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useMessageUser } from '@/features/chat/queries';
import { ReportDialog } from '@/features/posts/ReportDialog';
import type { ProfileResponse, UserCard } from '@/lib/types';
import { formatCount } from '@/lib/utils';
import { EditProfileDialog } from './EditProfileDialog';
import { useBlockMutation } from './queries';

const joined = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

export function toCard(profile: ProfileResponse): UserCard {
  const { user, relation } = profile;
  return {
    id: user.id, name: user.name, username: user.username, avatarUrl: user.avatar?.url ?? null, isVerified: user.isVerified,
    isPrivate: user.isPrivate, bio: user.bio, followersCount: user.followersCount, followingCount: user.followingCount,
    isFollowing: relation.isFollowing, isRequested: relation.isRequested, isMe: relation.isMe,
  };
}

function Stat({ to, value, label }: { to: string; value: number; label: string }) {
  return (
    <Link to={to} className="rounded-sm hover:underline">
      <span className="tnum font-semibold">{formatCount(value)}</span> <span className="text-muted-foreground">{label}</span>
    </Link>
  );
}

/** Cover, avatar, identity, counts and the primary actions for a profile. */
export function ProfileHeader({ profile }: { profile: ProfileResponse }) {
  const { user, relation } = profile;
  const [editOpen, setEditOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const block = useBlockMutation(user.username);
  const messenger = useMessageUser();

  const copyLink = async () => {
    try { await navigator.clipboard.writeText(`${window.location.origin}/${user.username}`); toast.success('Link copied'); }
    catch { toast.error("Couldn't copy the link."); }
  };

  return (
    <header>
      <div className="h-32 bg-gradient-to-br from-primary/35 via-muted to-muted sm:h-44">
        {user.cover?.url && <img src={user.cover.url} alt="" className="size-full object-cover" />}
      </div>

      <div className="px-4 pb-3">
        <div className="flex items-start justify-between">
          <div className="-mt-12 rounded-full border-4 border-background bg-background sm:-mt-14">
            <UserAvatar name={user.name} src={user.avatar?.url} size="xl" className="[&>span]:size-24 sm:[&>span]:size-28 [&>span]:text-3xl" />
          </div>

          <div className="flex items-center gap-2 pt-3">
            {relation.isMe ? (
              <Button variant="outline" onClick={() => setEditOpen(true)}>Edit profile</Button>
            ) : relation.isBlocked ? (
              <Button variant="outline" disabled={block.isPending} onClick={() => block.mutate({ id: user.id, block: false })}>Unblock</Button>
            ) : (
              <>
                <Button variant="outline" size="icon" aria-label={`Message ${user.name}`} disabled={messenger.isPending} onClick={() => messenger.start(user.id)}>
                  <MessageCircle className="size-[18px]" />
                </Button>
                <FollowButton user={toCard(profile)} />
              </>
            )}
            {!relation.isMe && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" aria-label="More actions"><EllipsisVertical className="size-[18px]" /></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-48">
                  <DropdownMenuItem onSelect={() => void copyLink()}><Link2 /> Copy link</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {!relation.isBlocked && <DropdownMenuItem destructive onSelect={() => setBlockOpen(true)}><Ban /> Block @{user.username}</DropdownMenuItem>}
                  <DropdownMenuItem destructive onSelect={() => setReportOpen(true)}><Flag /> Report account</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>

        <div className="mt-2">
          <h2 className="flex items-center gap-1.5 text-xl leading-tight font-bold">
            <span className="break-words">{user.name}</span>
            {user.isVerified && <VerifiedBadge />}
            {user.isPrivate && <Lock className="size-4 text-muted-foreground" aria-label="Private account" />}
          </h2>
          <p className="text-[15px] text-muted-foreground">
            @{user.username}
            {relation.isFollowedBy && !relation.isMe && <span className="ml-2 rounded-sm bg-muted px-1.5 py-0.5 text-xs">Follows you</span>}
          </p>
        </div>

        {user.bio && <p className="mt-3 text-[15px] leading-relaxed break-words whitespace-pre-wrap">{user.bio}</p>}

        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[14px] text-muted-foreground">
          {user.location && <li className="flex items-center gap-1.5"><MapPin className="size-4" /> {user.location}</li>}
          {user.website && (
            <li className="flex min-w-0 items-center gap-1.5">
              <Globe className="size-4 shrink-0" />
              <a href={user.website} target="_blank" rel="noopener noreferrer nofollow" className="truncate text-link hover:underline">{user.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a>
            </li>
          )}
          <li className="flex items-center gap-1.5"><CalendarDays className="size-4" /> Joined {joined(user.createdAt)}</li>
        </ul>

        <div className="mt-3 flex gap-5 text-[15px]">
          <Stat to={`/${user.username}/following`} value={user.followingCount} label="Following" />
          <Stat to={`/${user.username}/followers`} value={user.followersCount} label={user.followersCount === 1 ? 'Follower' : 'Followers'} />
        </div>
      </div>

      {relation.isMe && <EditProfileDialog open={editOpen} onOpenChange={setEditOpen} />}
      <ConfirmDialog
        open={blockOpen}
        onOpenChange={setBlockOpen}
        title={`Block @${user.username}?`}
        description="They won't be able to see your posts, follow you or message you, and you won't see theirs. They aren't told."
        confirmLabel="Block"
        destructive
        loading={block.isPending}
        onConfirm={() => block.mutate({ id: user.id, block: true }, { onSettled: () => setBlockOpen(false) })}
      />
      <ReportDialog open={reportOpen} onOpenChange={setReportOpen} targetType="user" target={user.id} noun="account" />
    </header>
  );
}
