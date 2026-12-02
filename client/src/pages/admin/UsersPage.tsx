import { SearchX, Users } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@/components/common/EmptyState';
import { UserAvatar } from '@/components/common/UserAvatar';
import { VerifiedBadge } from '@/components/common/VerifiedBadge';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAdminUsers } from '@/features/admin/queries';
import { AccountStatusBadge, fullDate, Pagination, RoleBadge, SearchField, useQueryState } from '@/features/admin/shared';
import { UserDialog } from '@/features/admin/UserDialog';
import { getErrorMessage } from '@/lib/api';

export default function UsersPage() {
  const [f, set] = useQueryState({ search: '', role: '', status: '' });
  const [selected, setSelected] = useState<string | null>(null);
  const { data, isPending, isError, error, refetch, isPlaceholderData } = useAdminUsers(f);
  const filtered = f.search || f.role || f.status;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <SearchField value={f.search} onChange={(search) => set({ search })} placeholder="Search name, username or email" />
        <Select aria-label="Filter by role" value={f.role} onChange={(e) => set({ role: e.target.value })}>
          <option value="">All roles</option><option value="user">Users</option><option value="moderator">Moderators</option><option value="admin">Admins</option>
        </Select>
        <Select aria-label="Filter by status" value={f.status} onChange={(e) => set({ status: e.target.value })}>
          <option value="">Any status</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="banned">Banned</option><option value="deactivated">Deactivated</option>
        </Select>
      </div>

      {isError && <EmptyState title="Couldn't load users" description={getErrorMessage(error)} action={<Button variant="outline" onClick={() => void refetch()}>Try again</Button>} />}

      {isPending && <div className="grid gap-2 p-3" aria-busy="true" aria-label="Loading users">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-12 rounded-lg" />)}</div>}

      {data && data.items.length === 0 && (
        <EmptyState icon={filtered ? SearchX : Users} title={filtered ? 'No users match' : 'No users yet'} description={filtered ? 'Try a different search or clear the filters.' : undefined} action={filtered ? <Button variant="outline" onClick={() => set({ search: '', role: '', status: '' })}>Clear filters</Button> : undefined} />
      )}

      {data && data.items.length > 0 && (
        <>
          <div className={isPlaceholderData ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>User</TableHead><TableHead>Role</TableHead><TableHead>Status</TableHead>
                  <TableHead className="max-md:hidden">Joined</TableHead><TableHead className="text-right max-sm:hidden">Posts</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((u) => (
                  <TableRow key={u.id} className="cursor-pointer hover:bg-accent/50">
                    <TableCell>
                      <button type="button" onClick={() => setSelected(u.id)} className="flex min-w-0 items-center gap-3 rounded-lg text-left outline-offset-4" aria-label={`Open ${u.name}`}>
                        <UserAvatar name={u.name} src={u.avatarUrl} size="sm" />
                        <span className="min-w-0 leading-tight">
                          <span className="flex items-center gap-1 font-semibold"><span className="max-w-40 truncate">{u.name}</span>{u.isVerified && <VerifiedBadge />}</span>
                          <span className="block max-w-48 truncate text-[13px] text-muted-foreground">{u.email}</span>
                        </span>
                      </button>
                    </TableCell>
                    <TableCell><RoleBadge role={u.role} /></TableCell>
                    <TableCell><AccountStatusBadge status={u.status} /></TableCell>
                    <TableCell className="text-muted-foreground max-md:hidden">{fullDate(u.createdAt).split(',').slice(0, 2).join(',')}</TableCell>
                    <TableCell className="tnum text-right max-sm:hidden">{u.postsCount.toLocaleString()}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pagination meta={data.meta} onPage={(page) => set({ page })} fetching={isPlaceholderData} />
        </>
      )}

      <UserDialog userId={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
