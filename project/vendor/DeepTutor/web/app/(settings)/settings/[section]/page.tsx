import SettingsPageContent from "@/components/settings/SettingsPageContent";
import { StudentSettingsSection } from "@/features/yijing/Settings";

export default async function SettingsSectionPage({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  return <StudentSettingsSection section={section}><SettingsPageContent section={section} /></StudentSettingsSection>;
}
