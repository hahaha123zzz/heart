"use client";
import { useCallback, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Check, ClipboardCheck, RotateCcw, Sparkles } from "lucide-react";
import Markdown from "@/components/common/MarkdownRenderer";
import { setPendingPrompt } from "@/lib/pending-prompt";
import { createSet, getSet } from "./practice-api";
import { useExperience } from "./useExperience";
import { Empty, Failure, Loading, Page } from "./ExperienceUI";
import styles from "./Yijing.module.css";

export default function PracticeReport(){
  const {sessionId}=useParams<{sessionId:string}>(),router=useRouter();
  const load=useCallback(()=>getSet(sessionId),[sessionId]),resource=useExperience(load);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const value=resource.data;
  async function retry(){if(!value||busy)return;setBusy(true);try{const ids=value.results.filter(r=>r.confirmed&&r.correct===false).map(r=>r.question_id);const next=await createSet(ids.length?ids:value.questions.map(q=>q.id),"practice");router.push(`/practice/sessions/${next.id}`);}catch(err){setError(err instanceof Error?err.message:"无法开始重练");setBusy(false);}}
  return <Page eyebrow="A LITTLE CLEARER THAN BEFORE" title="练习报告" description="看见已经理解的，也为还没想通的留一点空间。" action={<Link className={styles.secondary} href="/practice?tab=history">全部记录<ArrowRight size={14}/></Link>}>
    {(error||resource.error)&&<Failure message={error||resource.error} retry={resource.retry}/>} {resource.loading?<Loading/>:value?.status==="completed"?<><div className={styles.stats}>{[{label:"本次题目",value:value.summary.questions,unit:"题"},{label:"已确认核对",value:value.summary.confirmed_count,unit:"题"},{label:"确认正确率",value:value.summary.accuracy===null?"—":`${Math.round(value.summary.accuracy*100)}%`,unit:value.summary.accuracy===null?"暂无评分":"已核对题目"},{label:"待评估",value:value.summary.pending_count,unit:"题"}].map(item=><div className={styles.card} key={item.label}><div className={styles.statLabel}>{item.label}</div><div className={styles.metric}>{item.value}<small>{item.unit}</small></div></div>)}</div><div className={styles.notice}><ClipboardCheck size={17}/>正确率仅以有可靠客观答案的已核对题目为分母。未审核的生成答案和主观作答不计入正式错题或知识掌握；本次时长未单独统计。</div><div className="mb-6 flex flex-wrap gap-3"><button className={styles.primary} disabled={busy} onClick={()=>void retry()}><RotateCcw size={15}/>{busy?"正在开始…":"错题重练 / 再练一次"}</button><Link className={styles.secondary} href="/textbooks">回顾教材</Link><Link className={styles.secondary} href="/profile">查看学习档案</Link></div><div className="space-y-4">{value.questions.map((q,index)=>{const result=value.results.find(r=>r.question_id===q.id);return <section className={styles.card} key={q.id}><div className="mb-5 flex justify-between gap-3"><span className={styles.badge}>第 {index+1} 题</span><span className={styles.badge} data-status={result?.confirmed?(result.correct?"mastered":"not_mastered"):"unknown"}>{result?.confirmed?(result.correct?"已核对 · 正确":"已核对 · 错误"):result?.status==="provisional"?"暂定结果，待审核":"待评估"}</span></div><Markdown content={q.question}/><div className="mt-5 rounded-xl bg-muted/40 p-4 text-sm"><p>你的答案：{value.answers[q.id]||"未作答"}</p>{q.correct_answer&&<p className="mt-2">存储的参考答案：{q.correct_answer}</p>}</div>{q.explanation&&<div className="mt-5 text-sm"><Markdown content={q.explanation}/></div>}<p className="mt-4 text-xs text-muted-foreground">{result?.notice}</p><button className={`${styles.secondary} mt-5`} onClick={()=>{setPendingPrompt(`我想回顾这道练习，请先给思路提示。\n练习记录：${value.id}\n题号：${q.id}\n题目：${q.question}\n我的答案：${value.answers[q.id]||"未作答"}\n评分状态：${result?.status||"待评估"}`);router.push("/chat");}}><Sparkles size={14}/>请 AI 陪我梳理</button></section>;})}</div></>:value&&<Empty title="练习还在进行中" action={<Link className={styles.primary} href={`/practice/sessions/${value.id}`}>继续作答</Link>}>交卷后即可查看报告，当前不会提前展示答案。</Empty>}
  </Page>;
}
