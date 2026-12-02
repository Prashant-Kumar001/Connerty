import { useMutation } from '@tanstack/react-query';
import { MailWarning, WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { api, getErrorMessage } from '@/lib/api';
import { useAuth } from '@/stores/auth';
import { useRealtime } from '@/stores/realtime';

/** Shown until the user confirms their email, since unverified accounts can't post or message in production. */
export function VerifyEmailBanner() {
  const user = useAuth((s) => s.user);
  const resend = useMutation({
    mutationFn: () => api.post('/auth/resend-verification'),
    onSuccess: () => toast.success('Verification link sent', { description: 'Check your inbox. The link works for 24 hours.' }),
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't send the link.")),
  });

  if (!user || user.emailVerified) return null;

  return (
    <div role="status" className="flex items-center gap-3 border-b bg-primary/15 px-4 py-2.5 text-sm">
      <MailWarning className="size-4 shrink-0" />
      <p className="min-w-0 flex-1">
        Verify <span className="font-semibold">{user.email}</span> to post, comment and message.
      </p>
      <Button size="sm" variant="ink" onClick={() => resend.mutate()} disabled={resend.isPending || resend.isSuccess}>
        {resend.isSuccess ? 'Sent' : 'Resend link'}
      </Button>
    </div>
  );
}

/** Appears only when the live connection drops, and clears itself when it returns. */
export function ConnectionBanner() {
  const connection = useRealtime((s) => s.connection);
  if (connection !== 'disconnected') return null;

  return (
    <div role="status" className="flex items-center justify-center gap-2 border-b bg-muted px-4 py-1.5 text-[13px] text-muted-foreground">
      <WifiOff className="size-3.5" />
      Reconnecting. Messages and alerts may be delayed.
    </div>
  );
}
