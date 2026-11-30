"use client";

import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { ChartNoAxesCombined, ChevronDown, MessageCircle, PanelRight, Sparkles, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import styles from "./ReaderWorkspace.module.css";

type Usage = { date: string; total_tokens: number; estimated_calls: number; tracked_turns: number; turns: number };
type Balance = {
  status: "available" | "not_configured" | "unsupported" | "unauthorized" | "unavailable";
  balances?: { currency: "CNY" | "USD"; total_balance: string }[];
  checked_at?: string;
};
const balanceNotes = {
  not_configured: "请先在 AI 模型设置中保存个人模型。",
  unsupported: "当前服务没有接入余额查询。",
  unauthorized: "DeepSeek 未授权查询余额，请检查 Key。",
  unavailable: "暂时无法读取余额，请稍后刷新。",
};
const number = new Intl.NumberFormat("zh-CN");

async function read<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await apiFetch(path, { signal, cache: "no-store" });
  if (!response.ok) throw new Error("读取失败");
  return response.json();
}

function UsagePanel({ sessionTokens, sessionEstimated }: { sessionTokens: number | null; sessionEstimated: boolean }) {
  const [request, setRequest] = useState(0);
  const [usage, setUsage] = useState<Usage | null>();
  const [balance, setBalance] = useState<Balance>();
  useEffect(() => {
    const controller = new AbortController();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
    void read<Usage>(`/api/heart/model/usage-today?tz=${encodeURIComponent(tz)}`, controller.signal)
      .then(value => { if (!controller.signal.aborted) setUsage(value); })
      .catch(() => { if (!controller.signal.aborted) setUsage(null); });
    void read<Balance>("/api/heart/model/balance", controller.signal)
      .then(value => { if (!controller.signal.aborted) setBalance(value); })
      .catch(() => { if (!controller.signal.aborted) setBalance({ status: "unavailable" }); });
    return () => controller.abort();
  }, [request]);

  return (
    <div className={styles.usage} aria-live="polite">
      <dl>
        <div>
          <dt>今日已记录 Token</dt>
          <dd>{usage === undefined ? "读取中…" : !usage ? "暂不可用" : usage.turns > 0 && usage.tracked_turns === 0 ? "未返回" : number.format(usage.total_tokens)}</dd>
          {!!usage?.estimated_calls && <small>含估算</small>}
          {usage && usage.turns > usage.tracked_turns && <small>部分请求未返回用量</small>}
        </div>
        <div>
          <dt>DeepSeek API 账号余额</dt>
          {balance?.status === "available"
            ? balance.balances?.map(item => <dd key={item.currency}>{item.currency === "USD" ? "$" : "¥"}{item.total_balance} <small>{item.currency}</small></dd>)
            : <dd className="!text-sm">{balance ? balanceNotes[balance.status] : "读取中…"}</dd>}
          {balance?.checked_at && <small>更新于 {new Date(balance.checked_at).toLocaleTimeString("zh-CN")}</small>}
        </div>
      </dl>
      <details>
        <summary>当前伴读会话</summary>
        <p>{sessionTokens === null ? "暂无用量记录" : `${number.format(sessionTokens)} Token`}{sessionEstimated && " · 含估算"}</p>
      </details>
      <button type="button" className={styles.control} disabled={usage === undefined || balance === undefined} onClick={() => {
        setUsage(undefined);
        setBalance(undefined);
        setRequest(value => value + 1);
      }}>刷新</button>
    </div>
  );
}

export function FocusTextbookWorkspace({ reader, children, chatOpen, onChatOpen, locationLabel, streaming, hasAnswer, sessionTokens, sessionEstimated }: {
  open: boolean;
  onClose: () => void;
  reader: ReactNode;
  children: ReactNode;
  chatOpen: boolean;
  onChatOpen: (open: boolean) => void;
  locationLabel?: string;
  streaming: boolean;
  hasAnswer: boolean;
  sessionTokens: number | null;
  sessionEstimated: boolean;
}) {
  const [panel, setPanel] = useState<"menu" | "usage" | null>(null);
  const [split, setSplit] = useState(false);
  const [side, setSide] = useState<"left" | "right">("right");
  const [dragOffset, setDragOffset] = useState(0);
  const drag = useRef<{ x: number; side: "left" | "right" } | null>(null);
  const suppressClick = useRef(false);
  const workspace = useRef<HTMLDivElement>(null);
  const chat = useRef<HTMLElement>(null);
  const pet = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!chatOpen) return;
    const frame = requestAnimationFrame(() => chat.current?.querySelector("textarea")?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [chatOpen]);

  useEffect(() => {
    if (!panel) return;
    menu.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [panel]);

  function showChat() {
    setPanel(null);
    onChatOpen(true);
  }

  function closeChat() {
    onChatOpen(false);
    setPanel(null);
    setSplit(false);
    setSide("right");
    requestAnimationFrame(() => pet.current?.focus({ preventScroll: true }));
  }

  function movePet(event: PointerEvent<HTMLButtonElement>) {
    if (!drag.current) return;
    const difference = event.clientX - drag.current.x;
    if (Math.abs(difference) < 8 && !suppressClick.current) return;
    suppressClick.current = true;
    const width = workspace.current?.clientWidth ?? 0;
    const distance = Math.max(0, width - (pet.current?.offsetWidth ?? 0) - 32);
    setDragOffset(drag.current.side === "right" ? Math.max(-distance, Math.min(0, difference)) : Math.min(distance, Math.max(0, difference)));
  }

  function dropPet(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current && suppressClick.current && event.type === "pointerup") {
      const bounds = workspace.current?.getBoundingClientRect();
      if (bounds) setSide(event.clientX - bounds.left < bounds.width / 2 ? "left" : "right");
    }
    drag.current = null;
    setDragOffset(0);
  }

  return (
    <div ref={workspace} className={styles.workspace} data-side={side} data-chat={chatOpen || undefined} data-split={split && chatOpen || undefined}
      onKeyDown={event => {
        if (event.key !== "Escape") return;
        if (chatOpen && chat.current?.contains(event.target as Node)) closeChat();
        else if (panel) { setPanel(null); pet.current?.focus(); }
      }}>
      <div className={styles.reader}>{reader}</div>
      <button type="button" className={`${styles.control} ${styles.launch}`} aria-expanded={chatOpen} onClick={chatOpen ? closeChat : showChat}><Sparkles size={16} /> AI 伴读</button>
        <button type="button" ref={pet} className={styles.pet} aria-label="桌宠菜单" aria-expanded={Boolean(panel)}
          data-pose={streaming ? "reading" : hasAnswer ? "answer" : "idle"}
          style={dragOffset ? { transform: `translateX(${dragOffset}px)` } : undefined}
          onPointerDown={event => {
            if (event.button !== 0) return;
            suppressClick.current = false;
            drag.current = { x: event.clientX, side };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={movePet} onPointerUp={dropPet} onPointerCancel={dropPet}
          onClick={event => {
            if (suppressClick.current && event.detail !== 0) { suppressClick.current = false; return; }
            setPanel(value => value === "menu" ? null : "menu");
          }}
          onKeyDown={event => {
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
              event.preventDefault();
              setSide(event.key === "ArrowLeft" ? "left" : "right");
            }
          }}>
          <span className={styles.sprite} aria-hidden="true" />
        </button>
      {panel && (
        <div ref={menu} className={styles.popover} aria-label={panel === "menu" ? "桌宠操作" : "用量与余额"}>
          {panel === "menu" ? (
            <>
              <button type="button" onClick={showChat}><MessageCircle size={16} />{hasAnswer || streaming ? "继续对话" : "问个问题"}</button>
              <button type="button" onClick={() => setPanel("usage")}><ChartNoAxesCombined size={16} />用量与余额</button>
              <button type="button" onClick={() => { setSide(value => value === "right" ? "left" : "right"); setPanel(null); pet.current?.focus(); }}><ChevronDown size={16} />移到另一侧</button>
            </>
          ) : (
            <>
              <header className={styles.panelHeader}><strong>用量与余额</strong><button type="button" aria-label="关闭用量与余额" onClick={() => { setPanel(null); pet.current?.focus(); }}><X size={18} /></button></header>
              <UsagePanel sessionTokens={sessionTokens} sessionEstimated={sessionEstimated} />
            </>
          )}
        </div>
      )}
      <section ref={chat} className={styles.chat} aria-label="教材 AI 伴读对话" hidden={!chatOpen}>
        <header className={styles.panelHeader}>
          <div><strong>AI 伴读</strong>{locationLabel && <p>{locationLabel}</p>}</div>
          <div className={styles.chatActions}>
            <button type="button" className={styles.split} aria-label={split ? "切回悬浮对话" : "切换左右分屏"} onClick={() => setSplit(value => !value)}><PanelRight size={18} /></button>
            <button type="button" aria-label="关闭伴读对话" onClick={closeChat}><X size={19} /></button>
          </div>
        </header>
        {children}
      </section>
    </div>
  );
}
