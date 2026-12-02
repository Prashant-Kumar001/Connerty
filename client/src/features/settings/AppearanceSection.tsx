import { Monitor, Moon, Sun } from 'lucide-react';
import type { ThemePreference } from '@/lib/types';
import { useAuth } from '@/stores/auth';
import { useTheme } from '@/stores/theme';
import { Segmented, SettingRow, SettingsSection } from './SettingsSection';
import { usePatchProfile } from './usePatchProfile';

export function AppearanceSection() {
  const theme = useTheme((s) => s.theme);
  const setTheme = useTheme((s) => s.setTheme);
  const signedIn = useAuth((s) => !!s.user);
  const patch = usePatchProfile({ quiet: true });

  const choose = (next: ThemePreference) => {
    setTheme(next); // applies instantly on this device
    if (signedIn) patch.mutate({ settings: { theme: next } }); // and remembered on the account
  };

  return (
    <SettingsSection title="Appearance" description="System follows your device's light or dark setting.">
      <SettingRow label="Theme">
        <Segmented
          label="Theme"
          value={theme}
          onChange={choose}
          options={[
            { value: 'light', label: 'Light', icon: <Sun className="size-4" /> },
            { value: 'dark', label: 'Dark', icon: <Moon className="size-4" /> },
            { value: 'system', label: 'System', icon: <Monitor className="size-4" /> },
          ]}
        />
      </SettingRow>
    </SettingsSection>
  );
}
