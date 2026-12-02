import { useId, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import type { DailyPoint } from './types';

const day = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(`${iso}T12:00:00`).toLocaleDateString('en', opts);

interface TipProps { active?: boolean; payload?: { payload: DailyPoint }[]; unit: string }

/** Value leads, label follows. */
function Tip({ active, payload, unit }: TipProps) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-popover-foreground shadow-md">
      <p className="tnum text-base leading-tight font-semibold">{point.count.toLocaleString()} <span className="text-[13px] font-normal text-muted-foreground">{unit}</span></p>
      <p className="mt-0.5 text-xs text-muted-foreground">{day(point.date, { weekday: 'short', month: 'short', day: 'numeric' })}</p>
    </div>
  );
}

/**
 * One measure per chart, so the title names the series and no legend is needed.
 * Columns use the validated reference palette's first slot (stepped for dark mode).
 */
export function DailyChart({ title, unit, data }: { title: string; unit: string; data: DailyPoint[] }) {
  const [table, setTable] = useState(false);
  const headingId = useId();
  const total = data.reduce((sum, d) => sum + d.count, 0);
  const peak = data.reduce((m, d) => Math.max(m, d.count), 0);

  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        'rounded-2xl border p-4',
        '[--viz-series:#257de0] [--viz-grid:oklch(0.9_0_0)] dark:[--viz-series:#338ced] dark:[--viz-grid:oklch(0.3_0.01_270)]',
      )}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 id={headingId} className="font-semibold">{title}</h2>
          <p className="tnum text-[13px] text-muted-foreground">{total.toLocaleString()} in the last {data.length} days</p>
        </div>
        <Button variant="ghost" size="sm" aria-pressed={table} onClick={() => setTable((t) => !t)}>{table ? 'Show chart' : 'Show table'}</Button>
      </div>

      {table ? (
        <div className="max-h-56 overflow-y-auto">
          <Table>
            <TableHeader><TableRow><TableHead>Date</TableHead><TableHead className="text-right">{unit}</TableHead></TableRow></TableHeader>
            <TableBody>
              {data.map((d) => (
                <TableRow key={d.date}><TableCell>{day(d.date, { weekday: 'short', month: 'short', day: 'numeric' })}</TableCell><TableCell className="tnum text-right">{d.count.toLocaleString()}</TableCell></TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <div role="img" aria-label={`${title}: ${total} total, peak ${peak} in a day.`} className="h-56 text-xs text-muted-foreground">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: -18 }} barCategoryGap="22%">
              <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
              <XAxis dataKey="date" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={24} tickFormatter={(v: string) => day(v, { month: 'short', day: 'numeric' })} stroke="currentColor" fontSize={12} tickMargin={8} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} stroke="currentColor" fontSize={12} width={44} />
              <Tooltip cursor={{ fill: 'var(--viz-grid)', opacity: 0.5 }} content={<Tip unit={unit} />} />
              <Bar dataKey="count" fill="var(--viz-series)" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
