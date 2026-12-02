import { UserRow } from '@/components/common/UserRow';
import { Button } from '@/components/ui/button';
import { useFollowRequests, useRespondToRequest } from './queries';

/** Pending follow requests (private accounts only). Renders nothing when there are none. */
export function FollowRequests() {
  const { data } = useFollowRequests();
  const respond = useRespondToRequest();
  if (!data || data.length === 0) return null;

  return (
    <section aria-labelledby="requests-h" className="border-b bg-primary/[0.06]">
      <h2 id="requests-h" className="px-4 pt-3 pb-1 text-[15px] font-semibold">Follow requests <span className="tnum text-muted-foreground">({data.length})</span></h2>
      {data.map((user) => (
        <div key={user.id} className="px-4 py-2.5">
          <UserRow
            user={user}
            action={
              <div className="flex gap-2">
                <Button size="sm" variant="ink" onClick={() => respond.mutate({ user, accept: true })}>Accept</Button>
                <Button size="sm" variant="outline" onClick={() => respond.mutate({ user, accept: false })}>Decline</Button>
              </div>
            }
          />
        </div>
      ))}
    </section>
  );
}
