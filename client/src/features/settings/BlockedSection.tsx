import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { UserAvatar } from "@/components/common/UserAvatar";
import { VerifiedBadge } from "@/components/common/VerifiedBadge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, getErrorMessage } from "@/lib/api";
import type { UserCard } from "@/lib/types";
import { SettingsSection } from "./SettingsSection";

const BLOCKED_KEY = ["blocked"] as const;

/** Everyone you've blocked, with a one-tap unblock, so you never have to hunt for their profile. */
export function BlockedSection() {
  const queryClient = useQueryClient();
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: BLOCKED_KEY,
    queryFn: async () =>
      (await api.get<{ users: UserCard[] }>("/users/me/blocked")).data.users,
  });

  const unblock = useMutation({
    mutationFn: async (user: UserCard) => {
      await api.delete(`/users/${user.id}/block`);
      return user;
    },
    onSuccess: (user) => {
      queryClient.setQueryData<UserCard[]>(BLOCKED_KEY, (list) =>
        list?.filter((u) => u.id !== user.id),
      );
      toast.success(`Unblocked @${user.username}`);
      void queryClient.invalidateQueries({ queryKey: ["profile"] });
      void queryClient.invalidateQueries({ queryKey: ["posts"] });
      void queryClient.invalidateQueries({ queryKey: ["suggestions"] });
    },
    onError: (err) =>
      toast.error(getErrorMessage(err, "Couldn't unblock that account.")),
  });

  return (
    <SettingsSection
      title="Blocked accounts"
      description="Blocked people can't see your posts or message you, and you won't see theirs. Unblocking doesn't restore a follow."
    >
      {isPending && (
        <div
          aria-busy="true"
          aria-label="Loading blocked accounts"
          className="grid gap-2"
        >
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-12 rounded-lg" />
          ))}
        </div>
      )}
      {isError && (
        <div className="flex items-center justify-between gap-3 text-sm">
          <p className="text-destructive">
            {getErrorMessage(error, "Couldn't load your blocked accounts.")}
          </p>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      )}
      {data && data.length === 0 && (
        <p className="py-2 text-sm text-muted-foreground">
          You haven't blocked anyone.
        </p>
      )}
      {data && data.length > 0 && (
        <ul className="divide-y rounded-xl border">
          {data.map((u) => {
            const busy = unblock.isPending && unblock.variables?.id === u.id;
            return (
              <li key={u.id} className="flex items-center gap-3 px-3 py-2.5">
                <UserAvatar name={u.name} src={u.avatarUrl} size="md" />
                <Link
                  to={`/${u.username}`}
                  className="min-w-0 flex-1 leading-tight outline-offset-4"
                >
                  <span className="flex items-center gap-1 font-semibold">
                    <span className="truncate">{u.name}</span>
                    {u.isVerified && <VerifiedBadge />}
                  </span>
                  <span className="block truncate text-[13px] text-muted-foreground">
                    @{u.username}
                  </span>
                </Link>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => unblock.mutate(u)}
                  aria-label={`Unblock @${u.username}`}
                >
                  {busy && <Loader2 className="animate-spin" />} Unblock
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </SettingsSection>
  );
}
