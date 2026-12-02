import { PageHeader } from '@/components/layout/PageHeader';
import { AppearanceSection } from '@/features/settings/AppearanceSection';
import { BlockedSection } from '@/features/settings/BlockedSection';
import { DangerSection } from '@/features/settings/DangerSection';
import { PasswordSection } from '@/features/settings/PasswordSection';
import { PrivacySection } from '@/features/settings/PrivacySection';
import { SessionsSection } from '@/features/settings/SessionsSection';
import { TwoFactorSection } from '@/features/settings/TwoFactorSection';

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" />
      <AppearanceSection />
      <PrivacySection />
      <BlockedSection />
      <PasswordSection />
      <TwoFactorSection />
      <SessionsSection />
      <DangerSection />
    </>
  );
}
