"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import Modal from "@/components/common/Modal";
import { searchSessions, sessionWorkspaceId, type SessionSearchPage } from "@/lib/session-api";
import { sessionRoute } from "@/lib/mastery-session";

const pageSize = 12;

export function ConversationSearch({ onNavigate }: { onNavigate: () => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState<SessionSearchPage | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open || !query.trim()) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      searchSessions(query.trim(), pageSize, offset, controller.signal, { allWorkspaces: true })
        .then(setResult)
        .catch(() => { if (!controller.signal.aborted) setError("搜索暂不可用，请重试。"); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [open, query, offset]);
  return <>
    <button type="button" aria-label="搜索对话" className="grid size-8 place-items-center rounded-lg hover:bg-muted" onClick={() => setOpen(true)}><Search size={15} /></button>
    {open && <Modal isOpen={open} onClose={() => setOpen(false)} title="搜索对话" width="lg">
      <div className="space-y-4 p-5">
        <input autoFocus aria-label="搜索标题或消息" value={query} onChange={event => { setQuery(event.target.value); setResult(null); setOffset(0); setError(""); }} className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm" placeholder="搜索标题或消息正文…" />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {query.trim() && !result && !error && <p role="status" className="text-sm text-muted-foreground">正在搜索…</p>}
        {result?.total === 0 && <p className="text-sm text-muted-foreground">没有匹配的对话。</p>}
        <div className="max-h-[45vh] space-y-2 overflow-y-auto">{result?.sessions.map(row => {
          const url = new URL(sessionRoute(row), window.location.origin);
          if (row.match_message_id) url.searchParams.set("messageId", String(row.match_message_id));
          const workspace = sessionWorkspaceId(row);
          if (workspace) url.searchParams.set("dt_workspace", workspace);
          return <Link key={workspace + row.session_id} className="block rounded-xl border border-border p-3 hover:bg-muted" href={url.pathname + url.search} onClick={() => { setOpen(false); onNavigate(); }}><strong className="block truncate text-sm">{row.title}</strong><p className="mt-1 line-clamp-2 break-words text-xs text-muted-foreground">{row.match_excerpt}</p></Link>;
        })}</div>
        {result && result.total > pageSize && <div className="flex justify-between text-sm"><button disabled={!offset} onClick={() => { setOffset(Math.max(0, offset - pageSize)); setResult(null); }}>上一页</button><span>{offset + 1}–{Math.min(result.total, offset + pageSize)} / {result.total}</span><button disabled={offset + pageSize >= result.total} onClick={() => { setOffset(offset + pageSize); setResult(null); }}>下一页</button></div>}
      </div>
    </Modal>}
  </>;
}
