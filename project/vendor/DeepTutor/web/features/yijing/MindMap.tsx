"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { BookOpen, ChevronDown, Download, Expand, Focus, Info, MessageCircle, Minus, Plus, Search, X } from "lucide-react";
import { setPendingPrompt } from "@/lib/pending-prompt";
import { listSessions, type SessionSummary } from "@/lib/session-api";
import { experienceRequest, fetchKnowledge, fetchTextbooks, pointStatus, questionHref, readerHref, type KnowledgePoint, type QuestionLink, type QuestionPage, type TextbookChapter } from "./api";
import { useExperience } from "./useExperience";
import { CoursePicker, Empty, Failure, Loading, Page } from "./ExperienceUI";
import styles from "./Yijing.module.css";

type Node={id:string;name:string;x:number;y:number;kind:"book"|"chapter"|"section"|"catalog"|"point";parent?:string;chapter?:TextbookChapter;page?:number;point?:KnowledgePoint};
export default function MindMap(){
  const query=useSearchParams(),router=useRouter(),knowledge=useExperience(fetchKnowledge),textbooks=useExperience(fetchTextbooks);
  const [search,setSearch]=useState(""),[collapsed,setCollapsed]=useState(false);
  const [scale,setScale]=useState(.85),[pan,setPan]=useState({x:20,y:15}),[organizer,setOrganizer]=useState(query.get("mode")==="questions");
  const frame=useRef<HTMLDivElement>(null),drag=useRef<{x:number;y:number;px:number;py:number}|null>(null);
  const selectedId=query.get("nodeId")||"book";
  const nodes=useMemo(()=>{
    const values:Node[]=[{id:"book",name:"实验心理学（第3版）",x:40,y:340,kind:"book"}];
    if(!collapsed){
      (textbooks.data||[]).forEach((chapter,index)=>{const id=`chapter-${chapter.chapter_id}`;values.push({id,name:chapter.title,x:340,y:40+index*80,kind:"chapter",parent:"book",chapter});if(selectedId===id||selectedId.startsWith(`${id}-section-`))chapter.sections.forEach((section,i)=>values.push({id:`${id}-section-${section.id}`,name:section.title,x:650,y:40+index*80+i*90,kind:"section",parent:id,chapter,page:section.page}));});
      values.push({id:"catalog",name:knowledge.data?.catalog_available?"已确认知识目录":"候选知识目录 · 待审核",x:650,y:30,kind:"catalog"});
      (knowledge.data?.points||[]).forEach((point,index)=>values.push({id:point.id,name:point.name,x:970,y:30+index*105,kind:"point",parent:"catalog",point}));
    }
    return values;
  },[textbooks.data,knowledge.data,collapsed,selectedId]);
  const selected=nodes.find(n=>n.id===selectedId)||nodes[0];
  const matches=search.trim()?nodes.filter(n=>n.name.includes(search.trim())).slice(0,8):[];
  function center(node:Node=nodes[0]){const bounds=frame.current?.getBoundingClientRect();if(bounds)setPan({x:bounds.width/2-(node.x+110)*scale,y:bounds.height/2-(node.y+36)*scale});}
  function select(node:Node){const next=new URLSearchParams(query.toString());next.set("nodeId",node.id);router.push(`/mindmap?${next}`,{scroll:false});center(node);setSearch("");}
  useEffect(()=>{if(knowledge.data?.points.some(p=>p.id===selectedId)){const point=nodes.find(n=>n.id===selectedId);if(point)center(point);}},[knowledge.data,selectedId]);
  function exportMap(){
    const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]!));
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1240 1000"><rect width="1240" height="1000" fill="#f7f9fc"/>${nodes.map(n=>`<g><rect x="${n.x}" y="${n.y}" width="225" height="68" rx="12" fill="white" stroke="#dce3eb"/><text x="${n.x+15}" y="${n.y+28}" font-size="12" fill="#24334b">${escape(n.name.slice(0,17))}</text><text x="${n.x+15}" y="${n.y+50}" font-size="10" fill="#637189">${escape(n.point?pointStatus(n.point):n.kind==="catalog"?"非掌握度数据":"教材目录")}</text></g>`).join("")}</svg>`;
    const url=URL.createObjectURL(new Blob([svg],{type:"image/svg+xml"}));const a=document.createElement("a");a.href=url;a.download="忆径伴读-知识结构.svg";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <Page eyebrow="FOLLOW THE CONNECTIONS" title="思维导图" description="把知识连成路径，让每一个问题都找到来处。" wide action={<CoursePicker/>}>
    <div className={styles.toolbar}><div className="relative"><label className={styles.search}><Search size={15}/><input aria-label="搜索知识节点" value={search} onChange={e=>setSearch(e.target.value)} placeholder="搜索章节或知识点…"/></label>{search&&<div className="absolute inset-x-0 top-full z-20 mt-1 rounded-xl border border-border bg-card p-2 shadow-xl">{matches.length?matches.map(n=><button className="block w-full rounded-lg p-2 text-left text-xs hover:bg-muted" key={n.id} onClick={()=>select(n)}>{n.name}</button>):<p className="p-2 text-xs text-muted-foreground">没有匹配的节点</p>}</div>}</div><button className={styles.secondary} onClick={()=>setOrganizer(v=>!v)}><MessageCircle size={15}/>整理历史提问</button></div>
    {(knowledge.error||textbooks.error)&&<Failure message={knowledge.error||textbooks.error} retry={()=>{knowledge.retry();textbooks.retry();}}/>}
    <div className="mb-5"><Link className={styles.secondary} href="/learning/graph">查看 LightRAG 概念关系图 ↗</Link></div>
    {organizer&&<HistoryOrganizer onUpdated={()=>{knowledge.retry();}} onClose={()=>setOrganizer(false)}/>}
    {knowledge.loading||textbooks.loading?<Loading/>:<><div className={styles.notice}><Info size={16}/>{knowledge.data?.notice||"知识状态来自服务端的当前版本评估；图谱结构与个人掌握状态分别展示。"}</div><div className={styles.mapLayout}><div ref={frame} className={styles.mapCanvas} role="application" aria-label="可拖动的知识结构画布" tabIndex={0} onPointerDown={e=>{if((e.target as Element).closest("button"))return;drag.current={x:e.clientX,y:e.clientY,px:pan.x,py:pan.y};e.currentTarget.setPointerCapture(e.pointerId);}} onPointerMove={e=>{if(drag.current)setPan({x:drag.current.px+e.clientX-drag.current.x,y:drag.current.py+e.clientY-drag.current.y});}} onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}} onKeyDown={e=>{if(e.target!==e.currentTarget)return;const deltas:Record<string,[number,number]>={ArrowLeft:[-30,0],ArrowRight:[30,0],ArrowUp:[0,-30],ArrowDown:[0,30]};if(deltas[e.key]){e.preventDefault();setPan(p=>({x:p.x+deltas[e.key][0],y:p.y+deltas[e.key][1]}));}}}>
      <div style={{transform:`translate(${pan.x}px,${pan.y}px) scale(${scale})`,transformOrigin:"0 0",position:"absolute",inset:0}}><svg width="1240" height="1100" className="pointer-events-none absolute" aria-hidden="true">{nodes.filter(n=>n.parent).map(n=>{const parent=nodes.find(v=>v.id===n.parent);return parent?<path key={n.id} d={`M ${parent.x+225} ${parent.y+35} C ${parent.x+280} ${parent.y+35}, ${n.x-55} ${n.y+35}, ${n.x} ${n.y+35}`} fill="none" stroke="var(--border)" strokeWidth="2"/>:null;})}</svg>{nodes.map(node=><button type="button" key={node.id} className={`${styles.mapNode} ${node.kind==="book"?styles.mapRoot:""}`} style={{left:node.x,top:node.y,width:225}} aria-pressed={selectedId===node.id} onClick={()=>select(node)}><strong>{node.name}</strong><small>{node.point?`${node.point.question_count} 条真实提问`:node.kind==="book"?`${textbooks.data?.length||0} 个教材章节`:node.kind==="catalog"?(knowledge.data?.catalog_available?"目录已确认":"尚不参与掌握统计"):node.kind==="chapter"?`${node.chapter?.sections.length} 个小节 · 点击展开`:"教材小节"}</small></button>)}</div>
      <div className={styles.mapTools}><button aria-label="缩小导图" onClick={()=>setScale(v=>Math.max(.3,v-.1))}><Minus size={16}/></button><span>{Math.round(scale*100)}%</span><button aria-label="放大导图" onClick={()=>setScale(v=>Math.min(1.6,v+.1))}><Plus size={16}/></button><button aria-label="居中当前节点" onClick={()=>center(selected)}><Focus size={16}/></button><button aria-label={collapsed?"展开导图":"折叠导图"} onClick={()=>setCollapsed(v=>!v)}><ChevronDown size={16}/></button><button aria-label="全屏导图" onClick={()=>void(frame.current?.requestFullscreen())}><Expand size={16}/></button><button aria-label="导出知识结构 SVG" onClick={exportMap}><Download size={16}/></button></div>
    </div><NodeDetail key={selected.id} node={selected} points={knowledge.data?.points||[]} onUpdated={knowledge.retry}/></div></>}
  </Page>;
}

function NodeDetail({node,points,onUpdated}:{node:Node;points:KnowledgePoint[];onUpdated:()=>void}){
  const router=useRouter(),point=node.point;
  const [offset,setOffset]=useState(0),[edit,setEdit]=useState<QuestionLink|null>(null),[ids,setIds]=useState<string[]>([]),[error,setError]=useState("");
  const load=useCallback(()=>experienceRequest<QuestionPage>(`/questions?limit=10&offset=${offset}${point?`&knowledge_id=${encodeURIComponent(point.id)}`:"&unclassified=true"}`),[point,offset]);
  const questions=useExperience(load);
  async function save(){if(!edit)return;try{await experienceRequest(`/sessions/${encodeURIComponent(edit.session_id)}/messages/${edit.message_id}/knowledge`,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({knowledge_ids:ids})});setEdit(null);questions.retry();onUpdated();}catch(err){setError(err instanceof Error?err.message:"归类失败");}}
  return <aside className={styles.mapDetail} aria-label="知识详情"><span className={styles.badge}>{point?pointStatus(point):node.kind==="book"?"已授权教材":"教材结构"}</span><h2>{node.name}</h2><p>{point?.description||node.chapter?point?.description||`本章共 ${node.chapter?.page_count} 页，${node.chapter?.sections.length} 个小节。章节结构来自真实教材目录。`:"从左侧选择章节或知识点，查看来源和真实提问。"}</p>
    <div className={styles.detailActions}>{node.chapter&&<Link href={readerHref(node.chapter,node.page||1)}>查看教材 ↗</Link>}{point&&<><Link href={`/practice?knowledgeId=${encodeURIComponent(point.id)}`}>专项练习</Link><Link href={`/practice?tab=mistakes&knowledgeId=${encodeURIComponent(point.id)}`}>关联错题</Link><button className="rounded-lg border border-border px-2.5 py-2 text-[11px]" onClick={()=>{setPendingPrompt(`请结合当前已授权教材，帮助我理解“${point.name}”。请先说明概念依据，不要据此推断我的掌握程度。`);router.push("/chat");}}>AI 讲解</button></>}</div>
    {point&&<div className="rounded-xl bg-muted/40 p-3"><p>真实提问：{point.question_count} 条</p><p>当前可核验评估凭证：{point.evidence_count} 条</p><p>{point.assessed_at?`评估更新：${new Date(point.assessed_at).toLocaleString("zh-CN")}`:"暂无与当前目录一致的可靠评估。"}</p></div>}
    <h3 className="flex items-center gap-2"><MessageCircle size={14}/>{point?"这个知识点的真实提问":"待归类的真实提问"}</h3>{error&&<Failure message={error} retry={()=>setError("")}/>} {questions.error&&<Failure message={questions.error} retry={questions.retry}/>} {questions.loading?<p>正在读取…</p>:questions.data?.items.length?questions.data.items.map(q=><div className={styles.question} key={`${q.session_id}:${q.message_id}`}><div><p>{q.content}</p><small>{new Date(q.created_at*1000).toLocaleString("zh-CN")} · {q.session_title}</small><div className="mt-3 flex flex-wrap gap-3 text-[11px] text-primary"><Link href={questionHref(q)}>查看原对话 ↗</Link><button onClick={()=>{setEdit(q);setIds(q.knowledge_ids);}}>修正归类</button><button onClick={()=>{setPendingPrompt(`接着这条提问，我想进一步理解：\n${q.content}`);router.push(`/chat/${encodeURIComponent(q.session_id)}`);}}>继续提问</button></div></div></div>):<p>{point?"还没有归属于这个知识点的真实提问。":"当前没有已整理但未归类的提问。可在“整理历史提问”中确认会话所属教材。"}</p>}
    {(offset>0||questions.data?.next_offset!==null&&questions.data?.next_offset!==undefined)&&<div className="mt-4 flex justify-between"><button disabled={!offset} onClick={()=>setOffset(v=>Math.max(0,v-10))}>上一页</button><button disabled={questions.data?.next_offset==null} onClick={()=>setOffset(questions.data!.next_offset!)}>下一页</button></div>}
    {edit&&<div className="mt-5 rounded-xl border border-primary/30 p-4"><strong className="text-xs">修正这条提问的知识关联</strong><p className="my-3 !text-[11px]">可以关联多个知识点，或清空以保留“未归类”。人工选择不会被后台自动覆盖。</p>{points.map(p=><label key={p.id} className="my-2 flex gap-2 text-xs"><input type="checkbox" checked={ids.includes(p.id)} onChange={e=>setIds(v=>e.target.checked?[...v,p.id]:v.filter(id=>id!==p.id))}/>{p.name}</label>)}<div className="mt-4 flex gap-2"><button className={styles.primary} onClick={()=>void save()}>保存归类</button><button className={styles.secondary} onClick={()=>setEdit(null)}>取消</button></div></div>}
  </aside>;
}

function HistoryOrganizer({onUpdated,onClose}:{onUpdated:()=>void;onClose:()=>void}){
  const [offset,setOffset]=useState(0),[rows,setRows]=useState<SessionSummary[]>([]),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState("");
  const load=useCallback(()=>listSessions(20,offset,{allWorkspaces:true,force:true}),[offset]);
  const sessions=useExperience(load);
  useEffect(()=>{if(sessions.data)setRows(sessions.data);},[sessions.data]);
  async function bind(row:SessionSummary){setBusy(row.session_id);setError("");try{await experienceRequest(`/sessions/${encodeURIComponent(row.session_id)}/course?dt_workspace=${encodeURIComponent(row.content_workspace_id||"")}`,{method:"POST"});setNotice("已确认教材归属，正在后台整理；稍后刷新知识详情查看。");onUpdated();}catch(err){setError(err instanceof Error?err.message:"无法整理");}finally{setBusy("");}}
  return <section className={`${styles.card} mb-5`} aria-label="整理历史提问"><div className="mb-4 flex items-center justify-between"><h2 className="text-sm font-semibold">确认历史会话的教材归属</h2><button aria-label="关闭历史整理" onClick={onClose}><X size={17}/></button></div><p className={styles.muted}>只有你确认属于本教材的会话才会整理。后台仅依据原始用户消息和明确的知识名称归类；不明确的内容保留未归类。</p>{(error||sessions.error)&&<Failure message={error||sessions.error} retry={sessions.retry}/>} {notice&&<p role="status" className="my-3 text-xs text-primary">{notice}</p>}{rows.length?rows.map(row=><div key={`${row.content_workspace_id}:${row.session_id}`} className={styles.pointRow}><span className="min-w-0 !text-foreground">{row.title}</span><button className={styles.secondary} disabled={!!busy} onClick={()=>void bind(row)}>{busy===row.session_id?"正在整理…":"归属实验心理学并整理"}</button></div>):!sessions.loading&&<Empty title="还没有历史对话">开始一次真实提问后，可在这里整理教材归属。</Empty>}<div className="mt-4 flex gap-4 text-xs"><button disabled={!offset} onClick={()=>setOffset(v=>Math.max(0,v-20))}>上一页</button><button disabled={rows.length<20} onClick={()=>setOffset(v=>v+20)}>下一页</button></div></section>;
}
