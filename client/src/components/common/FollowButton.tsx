import { useFollowMutation } from '@/features/social/queries';
import { Button } from '@/components/ui/button';
import type { UserCard } from '@/lib/types';

/** Reads its state from the card, so the optimistic cache update re-renders it instantly. */
export function FollowButton({ user }: { user: UserCard }) {
  const { mutate, isPending } = useFollowMutation();
  const active = user.isFollowing || user.isRequested;

  return (
    <Button
      size="sm"
      variant={active ? 'outline' : 'ink'}
      disabled={isPending}
      aria-pressed={active}
      aria-label={`${active ? (user.isRequested ? 'Cancel follow request for' : 'Unfollow') : 'Follow'} ${user.name}`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        mutate({ user });
      }}
      className="min-w-[88px]"
    >
      {user.isRequested ? 'Requested' : user.isFollowing ? 'Following' : 'Follow'}
    </Button>
  );
}
