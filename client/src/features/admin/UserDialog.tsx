import { Ban, BadgeCheck, KeyRound, Loader2, LogOut, PauseCircle, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { getErrorMessage } from '@/lib/api';
import { useAuth } from '@/stores/auth';
import { useAdminUser, useUserAction } from './queries';
import { AccountStatusBadge, fullDate, RoleBadge } from './shared';
import type { AdminRole } from './types';

type Pending = null | 'suspend' | 'ban' | 'restore' | 'logout' | 'reset2fa';

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 truncate text-sm">{children}</dd>
    </div>
  );
}

function ReasonDialog({ title, description, confirmLabel, withDays, open, loading, onClose, onSubmit }: {
  title: string; description: string; confirmLabel: string; withDays?: boolean; open: boolean; loading: boolean;
  onClose: () => void; onSubmit: (reason: string, days?: number) => void;
}) {
  const [reason, setReason] = useState('');
  const [days, setDays] = useState('7');
  const valid = reason.trim().length >= 3;
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !loading) { onClose(); setReason(''); } }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (valid) onSubmit(reason.trim(), withDays && days !== 'forever' ? Number(days) : undefined); }}>
          <div className="grid gap-1.5">
            <Label htmlFor="mod-reason">Reason</Label>
            <Input id="mod-reason" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Shown in the audit log" />
          </div>
          {withDays && (
            <div className="grid gap-1.5">
              <Label htmlFor="mod-days">Length</Label>
              <Select id="mod-days" value={days} onChange={(e) => setDays(e.target.value)} className="w-full">
                {[['1', '1 day'], ['3', '3 days'], ['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['forever', 'Until restored']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            </div>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>Cancel</Button>
            <Button type="submit" variant="destructive" disabled={!valid || loading}>{loading && <Loader2 className="animate-spin" />} {confirmLabel}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Everything staff can do to one account. Admin-only controls are hidden from moderators (the server enforces this too). */
export function UserDialog({ userId, onClose }: { userId: string | null; onClose: () => void }) {
  const me = useAuth((s) => s.user);
  const isAdmin = me?.role === 'admin';
  const { data, isPending, isError, error } = useAdminUser(userId);
  const action = useUserAction(userId ?? '');
  const [pending, setPending] = useState<Pending>(null);
  const user = data?.user;
  const self = user?.id === me?.id;
  // Moderators can only act on regular users; admins on anyone but themselves.
  const canAct = !!user && !self && (isAdmin || user.role === 'user');
  const done = () => setPending(null);
  const run = (a: Parameters<typeof action.mutate>[0]) => action.mutate(a, { onSuccess: done });

  return (
    <>
      <Dialog open={userId !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{user ? user.name : 'User'}</DialogTitle>
            <DialogDescription>{user ? `@${user.username}` : 'Account details and moderation actions'}</DialogDescription>
          </DialogHeader>

          {isPending && <div className="flex justify-center py-10" role="status" aria-label="Loading"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>}
          {isError && <p className="py-6 text-center text-sm text-destructive">{getErrorMessage(error)}</p>}

          {user && data && (
            <div className="grid gap-5">
              <div className="flex items-center gap-3">
                <UserAvatar name={user.name} src={user.avatarUrl} size="lg" />
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                  <RoleBadge role={user.role} /><AccountStatusBadge status={user.status} />
                  {user.isVerified && <Badge tone="accent"><BadgeCheck />Verified</Badge>}
                  {user.twoFactorEnabled && <Badge tone="outline"><KeyRound />2FA</Badge>}
                </div>
                <Button asChild variant="outline" size="sm"><Link to={`/${user.username}`} onClick={onClose}>View profile</Link></Button>
              </div>

              {user.status === 'suspended' && user.suspension && (
                <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm">
                  Suspended{user.suspension.until ? ` until ${fullDate(user.suspension.until)}` : ' until restored'}{user.suspension.reason ? `: ${user.suspension.reason}` : '.'}
                </p>
              )}

              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
                <Fact label="Email">{user.email}{!user.emailVerified && <span className="text-muted-foreground"> (unverified)</span>}</Fact>
                <Fact label="Joined">{fullDate(user.createdAt)}</Fact>
                <Fact label="Last sign-in">{fullDate(user.lastLoginAt)}</Fact>
                <Fact label="Posts"><span className="tnum">{user.postsCount.toLocaleString()}</span></Fact>
                <Fact label="Followers"><span className="tnum">{user.followersCount.toLocaleString()}</span></Fact>
                <Fact label="Reports against"><span className="tnum">{data.reportsAgainst}</span></Fact>
              </dl>

              {self ? (
                <p className="text-sm text-muted-foreground">This is your account. Use Settings to manage it.</p>
              ) : !canAct ? (
                <p className="text-sm text-muted-foreground">Only administrators can take action on staff accounts.</p>
              ) : (
                <div className="grid gap-4 border-t pt-4">
                  <div className="flex flex-wrap gap-2">
                    {user.status === 'active' || user.status === 'deactivated' ? (
                      <Button variant="outline" size="sm" onClick={() => setPending('suspend')}><PauseCircle /> Suspend</Button>
                    ) : (
                      <Button variant="outline" size="sm" onClick={() => setPending('restore')}><RotateCcw /> Restore account</Button>
                    )}
                    {isAdmin && user.status !== 'banned' && <Button variant="outline" size="sm" onClick={() => setPending('ban')} className="text-destructive"><Ban /> Ban</Button>}
                    <Button variant="outline" size="sm" onClick={() => setPending('logout')}><LogOut /> Sign out everywhere</Button>
                    {isAdmin && user.twoFactorEnabled && <Button variant="outline" size="sm" onClick={() => setPending('reset2fa')}><KeyRound /> Reset 2FA</Button>}
                  </div>

                  {isAdmin && (
                    <div className="flex flex-wrap items-end gap-4">
                      <div className="grid gap-1.5">
                        <Label htmlFor="role-select">Role</Label>
                        <Select id="role-select" value={user.role} disabled={action.isPending} onChange={(e) => run({ kind: 'role', role: e.target.value as AdminRole })}>
                          <option value="user">User</option><option value="moderator">Moderator</option><option value="admin">Administrator</option>
                        </Select>
                      </div>
                      <Button variant="secondary" size="sm" disabled={action.isPending} onClick={() => run({ kind: 'verified', isVerified: !user.isVerified })}>
                        <BadgeCheck /> {user.isVerified ? 'Remove verified badge' : 'Give verified badge'}
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {data.recentActivity.length > 0 && (
                <section aria-label="Recent activity" className="border-t pt-4">
                  <h3 className="mb-2 text-sm font-semibold">Recent activity</h3>
                  <ul className="grid max-h-40 gap-1.5 overflow-y-auto text-[13px]">
                    {data.recentActivity.map((a) => (
                      <li key={a.id} className="flex justify-between gap-3"><span className="truncate font-mono text-xs">{a.action}</span><time className="shrink-0 text-muted-foreground" dateTime={a.createdAt}>{fullDate(a.createdAt)}</time></li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ReasonDialog open={pending === 'suspend'} withDays title={`Suspend ${user?.name ?? 'user'}?`} description="They are signed out and can't use Connectly until the suspension ends or you restore them." confirmLabel="Suspend" loading={action.isPending} onClose={done} onSubmit={(reason, days) => run({ kind: 'suspend', reason, ...(days ? { days } : {}) })} />
      <ReasonDialog open={pending === 'ban'} title={`Ban ${user?.name ?? 'user'}?`} description="A ban signs them out everywhere and blocks sign-in. You can restore the account later." confirmLabel="Ban account" loading={action.isPending} onClose={done} onSubmit={(reason) => run({ kind: 'ban', reason })} />
      <ConfirmDialog open={pending === 'restore'} onOpenChange={(o) => !o && done()} title="Restore this account?" description="They can sign in and post again right away." confirmLabel="Restore account" loading={action.isPending} onConfirm={() => run({ kind: 'restore' })} />
      <ConfirmDialog open={pending === 'logout'} onOpenChange={(o) => !o && done()} title="Sign out of every device?" description="All of their sessions end. They can sign back in with their password." confirmLabel="Sign out everywhere" loading={action.isPending} onConfirm={() => run({ kind: 'force-logout' })} />
      <ConfirmDialog open={pending === 'reset2fa'} onOpenChange={(o) => !o && done()} title="Remove two-factor authentication?" description="Only do this after verifying the person's identity. Their account is protected by a password alone until they set 2FA up again." confirmLabel="Remove 2FA" destructive loading={action.isPending} onConfirm={() => run({ kind: 'reset-2fa' })} />
    </>
  );
}
