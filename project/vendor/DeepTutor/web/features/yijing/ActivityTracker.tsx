"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { COURSE_ID, experienceRequest } from "./api";

/** A heartbeat represents a bounded interval, never a page-open duration. */
export default function ActivityTracker() {
  const pathname = usePathname();
  useEffect(() => {
    const kind = /textbooks|reading/.test(pathname) ? "reading" : /practice/.test(pathname) ? "practice" : /mindmap|graph/.test(pathname) ? "knowledge" : /chat/.test(pathname) ? "chat" : null;
    if (!kind) return;
    const activityId = crypto.randomUUID();
    let device = "";
    try { device = localStorage.getItem("yijing:device") || crypto.randomUUID(); localStorage.setItem("yijing:device", device); } catch { device = activityId; }
    let interaction = -Infinity, interactionWall = 0, start = 0, sequence = 0;
    const active = () => document.visibilityState === "visible" && document.hasFocus() && performance.now()-interaction < 60000;
    const touch = () => { interaction = performance.now(); interactionWall = Date.now()/1000; if (!start && active()) start = interactionWall; };
    const flush = () => {
      const now = Date.now()/1000;
      const end = Math.min(now, interactionWall+60);
      if (start && end-start >= 1 && end-start <= 45) {
        const documentId=pathname.startsWith("/textbooks/")?decodeURIComponent(pathname.split("/")[2]):"";
        const practiceSessionId=pathname.startsWith("/practice/sessions/")?pathname.split("/")[3]:"";
        const sessionId=pathname.startsWith("/chat/")?pathname.split("/")[2]:"";
        const value = { source_key: `${activityId}:${sequence++}`, activity_id: activityId, device_id: device, course_id: COURSE_ID, kind, document_id:documentId, session_id:sessionId, practice_session_id:practiceSessionId, started_at: start, ended_at: end };
        void experienceRequest("/activity", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value), keepalive: true }).catch(() => { /* No offline estimates or synthetic catch-up. */ });
      }
      start = active() ? now : 0;
    };
    const pause = () => { flush(); start = 0; };
    const visibility = () => { if (document.visibilityState !== "visible") pause(); };
    for (const event of ["pointerdown", "keydown", "wheel", "touchstart"]) window.addEventListener(event, touch, { passive: true });
    window.addEventListener("blur", pause);
    document.addEventListener("visibilitychange", visibility);
    const timer = window.setInterval(flush, 30000);
    return () => {
      pause(); window.clearInterval(timer);
      for (const event of ["pointerdown", "keydown", "wheel", "touchstart"]) window.removeEventListener(event, touch);
      window.removeEventListener("blur", pause); document.removeEventListener("visibilitychange", visibility);
    };
  }, [pathname]);
  return null;
}
