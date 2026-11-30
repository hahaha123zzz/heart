"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslation } from "react-i18next";
import { fetchAuthStatus, type AuthStatus } from "@/lib/auth";
import { UserAvatar } from "@/components/UserAvatar";
import Tooltip from "@/shared/ui/Tooltip";
import { fetchExperienceProfile } from "@/features/yijing/api";
import { useExperience } from "@/features/yijing/useExperience";

interface ProfileLinkProps {
  collapsed?: boolean;
}

export function ProfileLink({ collapsed = false }: ProfileLinkProps) {
  const pathname = usePathname();
  const { t } = useTranslation();
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const personal = useExperience(fetchExperienceProfile);

  useEffect(() => {
    let cancelled = false;
    const refresh = () => fetchAuthStatus().then((next) => {
      // Only surface the link when auth is on AND the user is signed in.
      if (!cancelled && next?.enabled && next?.authenticated) setStatus(next);
    });
    void refresh();
    window.addEventListener("zhixue:avatar-changed", refresh);
    return () => { cancelled = true; window.removeEventListener("zhixue:avatar-changed", refresh); };
  }, []);

  if (!status?.username) return null;

  const active = pathname.startsWith("/profile") || pathname === "/settings/profile";
  const href = status.role === "admin" ? "/account" : "/settings/profile";
  const name = personal.data?.nickname || status.username;
  const avatar = (
    <UserAvatar
      username={status.username}
      userId={status.user_id}
      avatar={status.avatar}
      role={status.role}
      size={collapsed ? 18 : 16}
      suppressTitle
    />
  );

  if (collapsed) {
    return (
      <Tooltip label={`${t("My profile")} — ${name}`} side="right">
        <Link
          href={href}
          prefetch={false}
          className={`rounded-lg p-2 transition-colors
            ${
              active
                ? "bg-[var(--primary)]/10 text-[var(--primary)]"
                : "text-[var(--muted-foreground)] hover:bg-[var(--background)]/50 hover:text-[var(--foreground)]"
            }`}
          aria-label={t("My profile")}
        >
          {avatar}
        </Link>
      </Tooltip>
    );
  }

  return (
    <Tooltip label={t("My profile")} as="div" className="w-full" side="right">
      <Link
        href={href}
        prefetch={false}
        className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] transition-colors
          ${
            active
              ? "bg-[var(--primary)]/10 text-[var(--primary)]"
              : "text-[var(--muted-foreground)] hover:bg-[var(--background)]/50 hover:text-[var(--foreground)]"
          }`}
      >
        {avatar}
        <span className="truncate">{name}</span>
      </Link>
    </Tooltip>
  );
}
