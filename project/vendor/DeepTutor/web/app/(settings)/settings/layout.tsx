"use client";

import { redirect, usePathname } from "next/navigation";
import { YijingSettingsShell, STUDENT_SETTINGS_PATHS } from "@/features/yijing/Settings";
import SettingsMain from "@/components/settings/SettingsMain";
import {
  ModelCatalogProvider,
  SettingsDraftProvider,
  SettingsProvider,
  UiSettingsProvider,
} from "@/features/settings/store";
import { SettingsAccessProvider, useSettingsAccess } from "@/features/settings/navigation/SettingsAccessProvider";
import { SettingsTourOverlay } from "@/components/settings/SettingsTourOverlay";

export default function SettingsLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <SettingsAccessProvider><SettingsContent>{children}</SettingsContent></SettingsAccessProvider>;
}

function SettingsContent({ children }: Readonly<{ children: React.ReactNode }>) {
  const access = useSettingsAccess();
  const pathname = usePathname();
  if (!access.resolved) return <div aria-busy="true">正在读取账号设置…</div>;
  if (pathname === "/settings/preferences") redirect("/profile?tab=preferences");
  if (access.hideAdminOnly) {
    if (!STUDENT_SETTINGS_PATHS.has(pathname)) redirect("/settings/model");
    return <YijingSettingsShell>{children}</YijingSettingsShell>;
  }
  return (
    <SettingsProvider>
        <UiSettingsProvider>
          <ModelCatalogProvider>
            <SettingsDraftProvider>
              <SettingsMain>{children}</SettingsMain>
              {/* Mounted once at the layout level so the cross-route guided tour
                  survives navigation between the hub and its sub-pages. */}
              <SettingsTourOverlay />
            </SettingsDraftProvider>
          </ModelCatalogProvider>
        </UiSettingsProvider>
    </SettingsProvider>
  );
}
