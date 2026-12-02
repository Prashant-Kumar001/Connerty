import { Switch } from '@/components/ui/switch';
import type { DmPermission } from '@/lib/types';
import { useAuth } from '@/stores/auth';
import { Segmented, SettingRow, SettingsSection } from './SettingsSection';
import { usePatchProfile } from './usePatchProfile';

export function PrivacySection() {
  const user = useAuth((s) => s.user);
  const patch = usePatchProfile();
  if (!user) return null;
  const { settings } = user;

  return (
    <SettingsSection title="Privacy and messages" description="Control who can see your activity and who can contact you.">
      <SettingRow id="private" label="Private account" hint="People must request to follow you. Your posts are hidden from everyone else.">
        <Switch id="private" aria-describedby="private-hint" checked={user.isPrivate} onCheckedChange={(isPrivate) => patch.mutate({ isPrivate })} />
      </SettingRow>
      <SettingRow id="online" label="Show when I'm online" hint="Turn off to hide your green dot and 'typing' status from others.">
        <Switch id="online" aria-describedby="online-hint" checked={settings.showOnlineStatus} onCheckedChange={(showOnlineStatus) => patch.mutate({ settings: { showOnlineStatus } })} />
      </SettingRow>
      <SettingRow id="receipts" label="Read receipts" hint="Let people see when you've read their messages.">
        <Switch id="receipts" aria-describedby="receipts-hint" checked={settings.showReadReceipts} onCheckedChange={(showReadReceipts) => patch.mutate({ settings: { showReadReceipts } })} />
      </SettingRow>
      <SettingRow id="emails" label="Email notifications" hint="Get an email for new followers and replies.">
        <Switch id="emails" aria-describedby="emails-hint" checked={settings.emailNotifications} onCheckedChange={(emailNotifications) => patch.mutate({ settings: { emailNotifications } })} />
      </SettingRow>
      <div className="grid gap-2 py-2.5">
        <div>
          <p className="text-[15px] font-medium">Who can message you</p>
          <p className="mt-0.5 text-[13px] text-muted-foreground">People you already talk to can always reply.</p>
        </div>
        <div>
          <Segmented<DmPermission>
            label="Who can message you"
            value={settings.allowMessagesFrom}
            onChange={(allowMessagesFrom) => patch.mutate({ settings: { allowMessagesFrom } })}
            options={[
              { value: 'everyone', label: 'Everyone' },
              { value: 'followers', label: 'Followers' },
              { value: 'none', label: 'No one' },
            ]}
          />
        </div>
      </div>
    </SettingsSection>
  );
}
