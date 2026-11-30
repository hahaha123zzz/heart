"use client";

import { useParams, usePathname, useSearchParams, useRouter } from "next/navigation";
import { useMemo } from "react";

export function routeSessionId(value: string | undefined): string | null {
  const normalized = value?.trim() ?? "";
  return normalized || null;
}

export function shouldRevalidateCachedSession(input: {
  routeSessionId: string | null;
  selectedSessionId: string | null;
  hasCachedMessages: boolean;
  isStreaming: boolean;
}): boolean {
  return Boolean(
    input.routeSessionId &&
    input.hasCachedMessages &&
    !input.isStreaming &&
    input.routeSessionId === input.selectedSessionId,
  );
}

export function useChatRouteSession() {
  const params = useParams<{ sessionId?: string }>();
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams();
  const readingSession = pathname.startsWith("/textbooks/") ? query.get("conversationId") || undefined : undefined;
  const sessionId = useMemo(
    () => routeSessionId(params.sessionId || readingSession),
    [params.sessionId, readingSession],
  );
  return { router, sessionId };
}
