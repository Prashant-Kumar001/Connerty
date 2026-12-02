import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Laptop, Loader2, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { api, getErrorMessage } from '@/lib/api';
import type { SessionInfo } from '@/lib/types';
import { timeAgo } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { SettingsSection } from './SettingsSection';

/** "Chrome on Windows" from a raw user-agent string. Good enough for recognising your own devices. */
export function describeDevice(ua: string): { label: string; mobile: boolean } {
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad|iOS/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'unknown device';
  return { label: `${browser} on ${os}`, mobile: /Android|iPhone|iPad|Mobile/.test(ua) };
}

const KEY = ['sessions'] as const;

export function SessionsSection() {
  const queryClient = useQueryClient();
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: KEY,
    queryFn: async () => (await api.get<{ sessions: SessionInfo[] }>('/auth/sessions')).data.sessions,
  });

  const revoke = useMutation({
    mutationFn: (id: string) => api.delete(`/auth/sessions/${id}`),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: KEY }); toast.success('Device signed out'); },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
  const logoutAll = useMutation({
    mutationFn: () => api.post('/auth/logout-all'),
    onSuccess: () => useAuth.getState().clear(),
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const others = data?.filter((s) => !s.current).length ?? 0;

  return (
    <SettingsSection title="Where you're signed in" description="Sign out any device you don't recognise.">
      {isPending && <div className="grid gap-3">{[0, 1].map((i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>}
      {isError && (
        <p className="text-sm text-muted-foreground">
          Couldn't load your devices. <button onClick={() => void refetch()} className="font-medium text-link underline-offset-4 hover:underline">Try again</button>
        </p>
      )}
      {data && (
        <ul className="grid gap-2">
          {data.map((s) => {
            const { label, mobile } = describeDevice(s.userAgent);
            const Icon = mobile ? Smartphone : Laptop;
            return (
              <li key={s.id} className="flex items-center gap-3 rounded-xl border p-3.5">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"><Icon className="size-5" /></span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{label}{s.current && <span className="ml-2 rounded-full bg-online/15 px-2 py-0.5 text-xs font-medium text-online">This device</span>}</p>
                  <p className="truncate text-[13px] text-muted-foreground">{s.ip ?? 'Unknown location'} · active {timeAgo(s.lastUsedAt)}</p>
                </div>
                {!s.current && (
                  <Button variant="outline" size="sm" disabled={revoke.isPending && revoke.variables === s.id} onClick={() => revoke.mutate(s.id)}>
                    Sign out
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="pt-3">
        <Button variant="outline" disabled={logoutAll.isPending} onClick={() => logoutAll.mutate()}>
          {logoutAll.isPending && <Loader2 className="animate-spin" />}
          {others > 0 ? `Sign out everywhere (${others + 1} devices)` : 'Sign out everywhere'}
        </Button>
      </div>
    </SettingsSection>
  );
}
