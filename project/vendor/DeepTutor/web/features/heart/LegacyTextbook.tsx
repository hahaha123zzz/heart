"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronLeft, House, ListTree, MessageSquarePlus, Search } from "lucide-react";
import type { LegacyReaderContext } from "@/lib/legacy-reader-context";
import { apiFetch } from "@/lib/api";

type Chapter = {
  document_id: string;
  chapter_id: number;
  title: string;
  version: string;
  page_count: number;
  reading_material_id?: string;
  reading_material_revision?: number;
  sections: { id: number; title: string; page: number; y: number }[];
};
type ReaderAction = {
  material_id?: string;
  reader_action: string;
  locator?: number;
};
type PDFSelection = {
  document_id: string;
  version: string;
  kind: "text" | "area";
  rects: { page: number; x1: number; y1: number; x2: number; y2: number }[];
  text: string;
};
export type LegacyCitationReference = PDFSelection & { kind: "text" };
type PDFPosition = {
  chapter?: number;
  document_id?: string;
  version?: string;
  page?: number;
  section?: number;
};
type ReaderApi = {
  mount: (
    el: HTMLElement,
    metadata: unknown,
    reference: LegacyCitationReference | null,
    onAsk?: (selection: PDFSelection) => void,
  ) => void;
  unmount: (el: HTMLElement) => void;
};

declare global {
  interface Window {
    TextbookPDF?: ReaderApi;
  }
}

type TextbookAttachment = {
  type: string;
  filename: string;
  base64: string;
  previewUrl: string;
  size: number;
  mimeType: string;
};

export function LegacyTextbook({
  focused = false,
  onClose,
  onAsk,
  onAttach,
  onReaderContext,
  target,
}: {
  focused?: boolean;
  onClose: () => void;
  onAsk: (text: string, context: LegacyReaderContext) => void;
  onAttach?: (attachment: TextbookAttachment) => void;
  onReaderContext: (context: LegacyReaderContext) => void;
  target?: {
    materialId: string;
    materialRevision?: number;
    locator: number;
    reference?: LegacyCitationReference;
    nonce?: number;
  } | null;
}) {
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [documentId, setDocumentId] = useState("");
  const [sectionId, setSectionId] = useState(0);
  const [activeSection, setActiveSection] = useState<number>();
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [expandedChapter, setExpandedChapter] = useState("");
  const [directoryJump, setDirectoryJump] = useState(0);
  const directoryButton = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [metadata, setMetadata] = useState<Record<string, unknown> | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const pendingJump = useRef<{ documentId: string; locator: number; highlight: boolean; showNotice: boolean } | null>(null);
  const [pageTarget, setPageTarget] = useState<number | null>(null);
  const [readerTarget, setReaderTarget] = useState<typeof target>(target ?? null);
  const [searchText,setSearchText] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchHits,setSearchHits] = useState<{page:number;excerpt:string;rects:LegacyCitationReference['rects']}[]>([]);
  const [searching,setSearching] = useState(false);
  const [searchError,setSearchError] = useState("");
  const positionTimer = useRef<ReturnType<typeof setTimeout>|null>(null);
  const pendingPositionSave = useRef<(()=>void)|null>(null);
  const savedPosition = useRef("");
  useEffect(()=>{return()=>{if(positionTimer.current)clearTimeout(positionTimer.current);pendingPositionSave.current?.();};},[]);
  useEffect(()=>{
    if(searchText.trim().length<2||!documentId){setSearchHits([]);return;}
    const controller=new AbortController();
    const timer=setTimeout(()=>{setSearching(true);setSearchError("");apiFetch(`/api/heart/legacy-reader/documents/${encodeURIComponent(documentId)}/search?q=${encodeURIComponent(searchText.trim())}`,{signal:controller.signal}).then(async response=>{if(!response.ok)throw new Error("全文搜索暂不可用，请重试");return response.json();}).then(value=>{if(!controller.signal.aborted)setSearchHits(value.items);}).catch(err=>{if(!controller.signal.aborted)setSearchError(err.message);}).finally(()=>{if(!controller.signal.aborted)setSearching(false);});},300);
    return()=>{clearTimeout(timer);controller.abort();};
  },[searchText,documentId]);

  useEffect(() => {
    const follow = (event: Event) => {
      const action = (event as CustomEvent<ReaderAction>).detail;
      if (action?.reader_action !== "goto" || !action.material_id || !action.locator) return;
      setReaderTarget({ materialId: action.material_id, locator: action.locator, nonce: Date.now() });
    };
    window.addEventListener("dt:reader-action", follow);
    return () => window.removeEventListener("dt:reader-action", follow);
  }, []);

  useEffect(() => {
    if (target) setReaderTarget(target);
  }, [target]);

  useEffect(() => {
    if (!readerTarget || !chapters.length) return;
    const matches = chapters.filter(
      (chapter) =>
        (chapter.reading_material_id || chapter.version.slice(0, 16)) ===
        readerTarget.materialId,
    );
    if (matches.length !== 1) {
      setError("引用对应的教材不存在或版本已变化。");
      return;
    }
    const chapter = matches[0];
    if (readerTarget.locator < 1 || readerTarget.locator > chapter.page_count) {
      setError("引用页码超出当前教材范围。");
      return;
    }
    setDocumentId(chapter.document_id);
    setSectionId(chapter.sections[0]?.id ?? 0);
    pendingJump.current = {
      documentId: chapter.document_id,
      locator: readerTarget.locator,
      showNotice: !focused || Boolean(readerTarget.nonce || readerTarget.reference),
      highlight: readerTarget.reference?.version === chapter.version &&
        readerTarget.reference.document_id === chapter.document_id,
    };
    setPageTarget(readerTarget.locator);
    setError(pendingJump.current.showNotice ? "正在定位教材引用页……" : "");
  }, [readerTarget, chapters, focused]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/heart/legacy-reader/chapters", {
      credentials: "include",
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then((items: Chapter[]) => {
        setChapters(items);
        if (items.length) {
          setDocumentId(items[0].document_id);
          setSectionId(items[0].sections[0]?.id ?? 0);
        } else {
          setError("当前账号没有可阅读的教材。");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("教材目录读取失败，请关闭后重试。");
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!documentId) return;
    const controller = new AbortController();
    setMetadata(null);
    fetch(`/api/heart/legacy-reader/documents/${encodeURIComponent(documentId)}`, {
      credentials: "include",
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then(setMetadata)
      .catch(() => {
        if (!controller.signal.aborted) setError("教材读取失败，请重试。");
      });
    return () => controller.abort();
  }, [documentId]);

  useEffect(() => {
    if (window.TextbookPDF) {
      setReady(true);
      return;
    }
    const script = document.createElement("script");
    script.type = "module";
    script.src = "/static/pdf-reader/reader.js";
    script.onload = () => setReady(true);
    script.onerror = () => setError("阅读器加载失败，请刷新页面重试。");
    document.body.appendChild(script);
    return () => script.remove();
  }, []);

  useEffect(() => {
    const handlePosition = (event: Event) => {
      const position = (event as CustomEvent<PDFPosition>).detail;
      const chapter = chapters.find(
        (item) =>
          item.document_id === position?.document_id &&
          item.version === position?.version,
      );
      const locator = Number(position?.page);
      if (!chapter || !Number.isSafeInteger(locator) || locator < 1) return;
      setActiveSection(position.section);
      const positionKey=`${chapter.document_id}:${locator}`;
      if(savedPosition.current!==positionKey){
        if(positionTimer.current)clearTimeout(positionTimer.current);
        pendingPositionSave.current=()=>{
          pendingPositionSave.current=null;
          const material=chapter.reading_material_id||chapter.version.slice(0,16);
          void apiFetch(`/api/reading/materials/${encodeURIComponent(material)}/position`,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({locator,percentage:locator/chapter.page_count}),keepalive:true}).then(response=>{if(!response.ok)throw new Error();savedPosition.current=positionKey;}).catch(()=>setError("阅读位置暂未保存，请稍后重试；教材仍可继续阅读。"));
        };
        positionTimer.current=setTimeout(()=>pendingPositionSave.current?.(),500);
      }
      if (pendingJump.current?.documentId === chapter.document_id && pendingJump.current.locator === locator) {
        const { highlight, showNotice } = pendingJump.current;
        pendingJump.current = null;
        setError(showNotice ? (highlight ? "已定位到引用原文。" : "已定位到引用页。") : "");
      }
      onReaderContext({
        materialId: chapter.reading_material_id || chapter.version.slice(0, 16),
        materialRevision: chapter.reading_material_revision || 1,
        documentId: chapter.document_id,
        version: chapter.version,
        chapterId: chapter.chapter_id,
        chapterTitle: `第${chapter.chapter_id}章 ${chapter.title}`,
        locator,
        source: "viewport",
      });
    };
    window.addEventListener("pdf-position", handlePosition);
    return () => window.removeEventListener("pdf-position", handlePosition);
  }, [chapters, onReaderContext]);

  useEffect(() => {
    const element = host.current;
    return () => { if (element) window.TextbookPDF?.unmount(element); };
  }, [documentId]);

  useEffect(() => {
    const element = host.current;
    const chapter = chapters.find((item) => item.document_id === documentId);
    const section = chapter?.sections.find((item) => item.id === sectionId) ?? { id: 0, page: 1, y: 0 };
    if (!element || !ready || !metadata || metadata.document_id !== documentId || !window.TextbookPDF) return;
    const reference = readerTarget?.reference;
    const activeReference = pageTarget && reference?.document_id === metadata.document_id
      && reference.version === metadata.version && reference.rects[0]?.page === pageTarget
      ? reference : null;

    window.TextbookPDF.mount(
      element,
      {
        ...metadata,
        focused,
        section: pageTarget ? { ...section, page: pageTarget, y: 0 } : section,
        jumpToken: readerTarget?.nonce ?? pageTarget ?? directoryJump,
      },
      activeReference,
      async (selection) => {
        try {
          const response = await fetch("/api/heart/legacy-reader/selection", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(selection),
          });
          if (!response.ok) throw new Error();
          const result = await response.json();
          const reference = result.reference as {
            document_id: string;
            version: string;
            chapter_id: number;
            rects: PDFSelection["rects"];
          };
          const sourceChapter = chapters.find(
            (item) =>
              item.document_id === reference.document_id &&
              item.version === reference.version &&
              item.chapter_id === reference.chapter_id,
          );
          const firstRect = reference.rects?.[0];
          if (!sourceChapter || !firstRect) throw new Error();

          let attachmentFilename: string | undefined;
          if (selection.kind === "area") {
            const image = result.images?.[0];
            if (!image || !onAttach) throw new Error();
            attachmentFilename = image.filename;
            const previewUrl = `data:image/png;base64,${image.base64}`;
            onAttach({
              type: "image",
              filename: image.filename,
              base64: image.base64,
              previewUrl,
              size: Math.floor(image.base64.length * 3 / 4),
              mimeType: "image/png",
            });
          }

          const context: LegacyReaderContext = {
            materialId: sourceChapter.reading_material_id || reference.version.slice(0, 16),
            materialRevision: sourceChapter.reading_material_revision || 1,
            documentId: reference.document_id,
            version: reference.version,
            chapterId: reference.chapter_id,
            chapterTitle: `第${sourceChapter.chapter_id}章 ${sourceChapter.title}`,
            locator: firstRect.page,
            source: "selection",
            selection: {
              kind: selection.kind,
              rects: reference.rects,
              text: String(result.text || "").slice(0, 4000),
              ...(attachmentFilename ? { attachmentFilename } : {}),
            },
          };
          if (selection.kind === "area") {
            onAsk("请结合教材解释我圈出的图、公式或表格。", context);
          } else {
            if (!result.text) throw new Error();
            onAsk("请结合教材解释这段内容。", context);
          }
        } catch {
          setError("选区验证失败，请重新选择。");
        }
      },
    );
  }, [chapters, directoryJump, documentId, focused, metadata, onAsk, onAttach, pageTarget, readerTarget?.nonce, readerTarget?.reference, ready, sectionId]);

  function goToSection(chapter: Chapter, section?: Chapter["sections"][number]) {
    pendingJump.current = null;
    setReaderTarget(null);
    setDocumentId(chapter.document_id);
    setSectionId(section?.id ?? 0);
    setActiveSection(section?.id);
    setPageTarget(section ? null : 1);
    setDirectoryJump(value => value + 1);
    setError("");
    setDirectoryOpen(false);
    directoryButton.current?.focus();
  }

  const chapter = chapters.find((item) => item.document_id === documentId);
  return (
    <aside
      aria-label="教材阅读器"
      className={`relative flex h-full min-h-0 w-full min-w-0 flex-col bg-background ${focused ? "yj-focus-reader" : "border-r border-border"}`}
    >
      <link rel="stylesheet" href="/static/pdf-reader/reader.css" />
      <div className={`relative flex flex-wrap items-center gap-2 border-b p-3 ${focused ? "yj-focus-reader-toolbar" : ""}`} onKeyDown={event => {
        if (event.key === "Escape" && directoryOpen) {
          setDirectoryOpen(false);
          directoryButton.current?.focus();
        }
      }}>
        {focused ? <><Link href="/textbooks" className="inline-flex shrink-0 items-center gap-1 text-sm"><ChevronLeft size={16} />我的教材</Link><strong className="hidden whitespace-nowrap text-sm sm:inline">实验心理学（第3版）</strong></> : <strong>教材阅读器</strong>}
        {focused ? <button ref={directoryButton} type="button" aria-expanded={directoryOpen} aria-controls="yj-reader-directory" className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-sm hover:bg-muted" onClick={() => {
          setExpandedChapter(documentId);
          setDirectoryOpen(value => !value);
          setSearchOpen(false);
        }}><ListTree size={16} />目录</button> : <select
          aria-label="教材章节"
          value={documentId}
          onChange={(event) => {
            if (!focused && !window.confirm("切换章节后，后续提问将以新章节为来源；已有对话仍会保留。确认切换吗？")) return;
            const item = chapters.find((row) => row.document_id === event.target.value);
            setError("");
            setPageTarget(null);
            setReaderTarget(null);
            setDocumentId(event.target.value);
            setSectionId(item?.sections[0]?.id ?? 0);
          }}
        >
          {chapters.map((item) => (
            <option key={item.document_id} value={item.document_id}>
              第{item.chapter_id}章 {item.title}
            </option>
          ))}
        </select>}
        {!focused && <select
          aria-label="教材小节"
          value={sectionId}
          onChange={(event) => {
            setPageTarget(null);
            setSectionId(Number(event.target.value));
          }}
        >
          {chapter?.sections.map((item) => (
            <option key={item.id} value={item.id}>{item.title}</option>
          ))}
        </select>}
        {focused ? <>
          <button type="button" className="rounded-md p-1.5 hover:bg-muted" aria-label="本章搜索" aria-expanded={searchOpen} onClick={() => { setDirectoryOpen(false); setSearchOpen(value => !value); setSearchText(""); }}><Search size={16} /></button>
          <Link href="/" className="rounded-md p-1.5 hover:bg-muted" aria-label="首页" title="返回首页"><House size={16} /></Link>
          <Link href="/chat" className="rounded-md p-1.5 hover:bg-muted" aria-label="新建对话" title="新建对话"><MessageSquarePlus size={16} /></Link>
        </> : <button type="button" onClick={onClose} className="ml-auto rounded border px-3 py-1">关闭</button>}
        {focused && directoryOpen && <nav id="yj-reader-directory" aria-label="教材目录" className="yj-reader-directory">
          {chapters.map(item => (
            <div key={item.document_id}>
              <button type="button" aria-expanded={expandedChapter === item.document_id} data-current={documentId === item.document_id} onClick={() => {
                if (!item.sections.length) { goToSection(item); return; }
                setExpandedChapter(value => value === item.document_id ? "" : item.document_id);
              }}><span>第 {item.chapter_id} 章 {item.title}</span><ChevronDown size={15} /></button>
              {expandedChapter === item.document_id && item.sections.length > 0 && <ul>
                {item.sections.map(section => <li key={section.id}><button type="button" aria-current={documentId === item.document_id && (activeSection ?? sectionId) === section.id ? "location" : undefined} onClick={() => goToSection(item, section)}><span>{section.title}</span><small>{section.page}</small></button></li>)}
              </ul>}
            </div>
          ))}
        </nav>}
      </div>
      {(!focused || searchOpen) && <div className="yj-reader-search relative z-10 border-b border-border bg-card px-3 py-2"><div className="flex gap-2"><input value={searchText} onChange={e=>setSearchText(e.target.value)} aria-label="本章全文搜索" placeholder="本章全文搜索（至少两个字）" className="min-w-0 flex-1 rounded-lg border border-border bg-card px-3 py-1.5 text-xs outline-none focus:border-primary"/><button type="button" className="px-2 text-xs text-muted-foreground" onClick={()=>{setSearchText("");setSearchHits([]);}}>清除</button></div>{searchText.trim().length>=2&&<div className="absolute inset-x-3 top-full z-40 max-h-64 overflow-auto rounded-xl border border-border bg-card p-2 shadow-xl">{searching?<p className="p-3 text-xs text-muted-foreground">正在搜索真实 PDF 文本…</p>:searchError?<p role="alert" className="p-3 text-xs text-destructive">{searchError}</p>:searchHits.length?searchHits.map(hit=><button className="block w-full rounded-lg p-3 text-left hover:bg-muted" key={hit.page} onClick={()=>{const selectedChapter=chapters.find(c=>c.document_id===documentId);if(!selectedChapter)return;setReaderTarget({materialId:selectedChapter.reading_material_id||selectedChapter.version.slice(0,16),locator:hit.page,nonce:Date.now(),reference:{document_id:documentId,version:selectedChapter.version,kind:"text",text:searchText.trim(),rects:hit.rects}});setSearchText("");}}><strong className="text-xs text-primary">第 {hit.page} 页</strong><p className="mt-1 text-xs leading-relaxed text-muted-foreground">{hit.excerpt}</p></button>):<p className="p-3 text-xs text-muted-foreground">未找到对应文字；扫描图片中的文字无法进行全文检索。</p>}</div>}</div>}
      {error ? <p role="status" className={focused ? "absolute inset-x-3 bottom-3 z-10 w-fit rounded border border-border bg-card px-3 py-2 text-xs shadow-sm" : "p-2"}>{error}</p> : null}
      <div ref={host} className="relative min-h-0 flex-1" />
    </aside>
  );
}
