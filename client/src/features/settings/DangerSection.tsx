import { useMutation } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { PasswordInput } from '@/components/common/Field';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { api, getErrorMessage } from '@/lib/api';
import { useAuth } from '@/stores/auth';
import { SettingsSection } from './SettingsSection';

export function DangerSection() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const deactivate = useMutation({
    mutationFn: () => api.post('/auth/deactivate', { password }),
    onSuccess: () => { toast.success('Account deactivated', { description: 'Sign in again any time to reactivate it.' }); useAuth.getState().clear(); },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  return (
    <SettingsSection title="Deactivate account" description="Hides your profile and posts. Signing in again brings everything back." tone="danger">
      <div><Button variant="outline" className="border-destructive/50 text-destructive hover:bg-destructive/10" onClick={() => setOpen(true)}>Deactivate account</Button></div>
      <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setPassword(''); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Deactivate your account?</DialogTitle>
            <DialogDescription>You'll be signed out on every device. Enter your password to confirm.</DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => { e.preventDefault(); deactivate.mutate(); }} className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="deactivate-password">Password</Label>
              <PasswordInput id="deactivate-password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            </div>
            <Button type="submit" variant="destructive" disabled={!password || deactivate.isPending}>
              {deactivate.isPending && <Loader2 className="animate-spin" />} Deactivate
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </SettingsSection>
  );
}
