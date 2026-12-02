import { ScrollText } from 'lucide-react';
import { EmptyState } from '@/components/common/EmptyState';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuditLogs } from '@/features/admin/queries';
import { fullDate, Pagination, SearchField, useQueryState } from '@/features/admin/shared';
import { getErrorMessage } from '@/lib/api';

export default function AuditPage() {
  const [f, set] = useQueryState({ action: '' });
  const { data, isPending, isError, error, refetch, isPlaceholderData } = useAuditLogs(f);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <SearchField value={f.action} onChange={(action) => set({ action })} placeholder="Filter by action, e.g. admin.user" />
      </div>

      {isError && <EmptyState title="Couldn't load the audit log" description={getErrorMessage(error)} action={<Button variant="outline" onClick={() => void refetch()}>Try again</Button>} />}
      {isPending && <div className="grid gap-2 p-3" aria-busy="true" aria-label="Loading audit log">{Array.from({ length: 10 }, (_, i) => <Skeleton key={i} className="h-10 rounded-lg" />)}</div>}

      {data && data.items.length === 0 && <EmptyState icon={ScrollText} title="No entries" description={f.action ? 'Nothing starts with that action.' : 'Security and moderation events are recorded here.'} />}

      {data && data.items.length > 0 && (
        <>
          <div className={isPlaceholderData ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
            <Table>
              <TableHeader>
                <TableRow><TableHead>When</TableHead><TableHead>Actor</TableHead><TableHead>Action</TableHead><TableHead className="max-md:hidden">Details</TableHead><TableHead className="max-lg:hidden">IP</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((l) => {
                  const meta = l.metadata && Object.keys(l.metadata).length > 0 ? JSON.stringify(l.metadata) : '';
                  return (
                    <TableRow key={l.id}>
                      <TableCell className="tnum text-[13px] whitespace-nowrap text-muted-foreground">{fullDate(l.createdAt)}</TableCell>
                      <TableCell>{l.actor ? `@${l.actor}` : <span className="text-muted-foreground">system</span>}</TableCell>
                      <TableCell><code className="rounded bg-muted px-1.5 py-0.5 text-xs">{l.action}</code></TableCell>
                      <TableCell className="max-w-64 truncate font-mono text-xs text-muted-foreground max-md:hidden" title={meta}>{l.targetType ? `${l.targetType}${meta ? ' · ' : ''}` : ''}{meta}</TableCell>
                      <TableCell className="tnum text-[13px] text-muted-foreground max-lg:hidden">{l.ip ?? '—'}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <Pagination meta={data.meta} onPage={(page) => set({ page })} fetching={isPlaceholderData} />
        </>
      )}
    </div>
  );
}
