import { useMutation } from '@tanstack/react-query';
import { Check, Copy, Loader2, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { PasswordInput } from '@/components/common/Field';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, getErrorMessage } from '@/lib/api';
import { useAuth } from '@/stores/auth';
import { SettingsSection } from './SettingsSection';

interface Setup { secret: string; otpauthUrl: string; qrCode: string }

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        } catch {
          toast.error("Couldn't copy. Select the text and copy it manually.");
        }
      }}
    >
      {copied ? <Check /> : <Copy />} {copied ? 'Copied' : label}
    </Button>
  );
}

/** Step 1: scan. Step 2: confirm with a code. Step 3: save recovery codes (shown once). */
function EnableDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const patchUser = useAuth((s) => s.patchUser);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState<string[] | null>(null);

  const start = useMutation({
    mutationFn: async () => (await api.post<Setup>('/auth/2fa/setup')).data,
    onSuccess: setSetup,
    onError: (err) => { toast.error(getErrorMessage(err)); onOpenChange(false); },
  });
  const confirm = useMutation({
    mutationFn: async () => (await api.post<{ enabled: boolean; recoveryCodes: string[] }>('/auth/2fa/enable', { code })).data,
    onSuccess: (d) => { setRecovery(d.recoveryCodes); patchUser({ twoFactor: { enabled: true } }); },
    onError: (err) => toast.error(getErrorMessage(err, 'That code was not accepted.')),
  });

  const handleOpen = (next: boolean) => {
    // Once codes are shown, closing is only allowed through "I've saved them".
    if (!next && recovery) return;
    onOpenChange(next);
    if (!next) { setSetup(null); setCode(''); }
  };

  // Ask the server for a fresh secret each time the dialog opens.
  // The ref stops React StrictMode's double effect from requesting two secrets (only the latest would be valid).
  const { mutate: startSetup } = start;
  const requested = useRef(false);
  useEffect(() => {
    if (open && !requested.current) {
      requested.current = true;
      startSetup();
    }
    if (!open) requested.current = false;
  }, [open, startSetup]);

  return (
    <Dialog open={open} onOpenChange={handleOpen}>
      <DialogContent showClose={!recovery} onInteractOutside={(e) => recovery && e.preventDefault()} onEscapeKeyDown={(e) => recovery && e.preventDefault()}>
        {recovery ? (
          <>
            <DialogHeader>
              <DialogTitle>Save your recovery codes</DialogTitle>
              <DialogDescription>Each code works once if you lose your authenticator. They won't be shown again.</DialogDescription>
            </DialogHeader>
            <ul className="tnum grid grid-cols-2 gap-2 rounded-xl bg-muted p-4 font-mono text-sm">
              {recovery.map((c) => <li key={c}>{c}</li>)}
            </ul>
            <div className="flex flex-wrap justify-between gap-2">
              <CopyButton text={recovery.join('\n')} label="Copy codes" />
              <Button variant="ink" onClick={() => { setRecovery(null); setSetup(null); setCode(''); onOpenChange(false); }}>I've saved them</Button>
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Set up two-factor authentication</DialogTitle>
              <DialogDescription>Scan the code with an authenticator app, then enter the 6-digit code it shows.</DialogDescription>
            </DialogHeader>
            {!setup ? (
              <div className="flex justify-center py-10"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>
            ) : (
              <form onSubmit={(e) => { e.preventDefault(); confirm.mutate(); }} className="grid gap-4">
                <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
                  <img src={setup.qrCode} alt="QR code for your authenticator app" className="size-40 shrink-0 rounded-xl border bg-white p-2" />
                  <div className="min-w-0 text-sm">
                    <p className="text-muted-foreground">Can't scan? Enter this key instead:</p>
                    <p className="mt-1 font-mono text-[13px] break-all select-all">{setup.secret}</p>
                    <div className="mt-2"><CopyButton text={setup.secret} label="Copy key" /></div>
                  </div>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="totp-enable">6-digit code</Label>
                  <Input id="totp-enable" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" className="tnum tracking-[0.3em]" />
                </div>
                <Button type="submit" variant="ink" disabled={code.length !== 6 || confirm.isPending}>
                  {confirm.isPending && <Loader2 className="animate-spin" />} Turn on
                </Button>
              </form>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DisableDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const patchUser = useAuth((s) => s.patchUser);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const disable = useMutation({
    mutationFn: () => api.post('/auth/2fa/disable', { password, code }),
    onSuccess: () => { patchUser({ twoFactor: { enabled: false } }); toast.success('Two-factor authentication is off'); setPassword(''); setCode(''); onOpenChange(false); },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Turn off two-factor authentication</DialogTitle>
          <DialogDescription>Enter your password and a current code (or a recovery code) to confirm.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => { e.preventDefault(); disable.mutate(); }} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="disable-password">Password</Label>
            <PasswordInput id="disable-password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="disable-code">Authentication or recovery code</Label>
            <Input id="disable-code" value={code} onChange={(e) => setCode(e.target.value.trim())} autoComplete="one-time-code" maxLength={16} />
          </div>
          <Button type="submit" variant="destructive" disabled={!password || code.length < 6 || disable.isPending}>
            {disable.isPending && <Loader2 className="animate-spin" />} Turn off
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function TwoFactorSection() {
  const enabled = useAuth((s) => !!s.user?.twoFactor.enabled);
  const [enableOpen, setEnableOpen] = useState(false);
  const [disableOpen, setDisableOpen] = useState(false);

  return (
    <SettingsSection title="Two-factor authentication" description="Require a code from an authenticator app when you sign in, on top of your password.">
      <div className="flex items-center justify-between gap-4 rounded-xl border p-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className={enabled ? 'flex size-10 items-center justify-center rounded-full bg-online/15 text-online' : 'flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground'}>
            <ShieldCheck className="size-5" />
          </span>
          <div>
            <p className="font-medium">{enabled ? 'Turned on' : 'Turned off'}</p>
            <p className="text-[13px] text-muted-foreground">{enabled ? 'Your account asks for a code at sign-in.' : 'Recommended for everyone.'}</p>
          </div>
        </div>
        {enabled ? (
          <Button variant="outline" onClick={() => setDisableOpen(true)}>Turn off</Button>
        ) : (
          <Button variant="ink" onClick={() => setEnableOpen(true)}>Set up</Button>
        )}
      </div>
      <EnableDialog open={enableOpen} onOpenChange={setEnableOpen} />
      <DisableDialog open={disableOpen} onOpenChange={setDisableOpen} />
    </SettingsSection>
  );
}
