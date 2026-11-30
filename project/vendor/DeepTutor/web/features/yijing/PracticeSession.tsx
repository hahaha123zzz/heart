"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, ClipboardCheck, Save, ShieldCheck } from "lucide-react";
import Markdown from "@/components/common/MarkdownRenderer";
import { draftSet, getSet, submitSet, type PracticeSet } from "./practice-api";
import { useExperience } from "./useExperience";
import { Empty, Failure, Loading, Page } from "./ExperienceUI";
import styles from "./Yijing.module.css";

export default function PracticeSession() {
  const {sessionId}=useParams<{sessionId:string}>(),router=useRouter();
  const load=useCallback(()=>getSet(sessionId),[sessionId]);
  const resource=useExperience(load);
  const [session,setSession]=useState<PracticeSet|null>(null),[answers,setAnswers]=useState<Record<string,string>>({});
  const [seed,setSeed]=useState<PracticeSet|null>(null);
  if(resource.data && resource.data!==seed){setSeed(resource.data);setSession(resource.data);setAnswers(resource.data.answers);}
  const [index,setIndex]=useState(0),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const answerRef=useRef<Record<string,string>>({}),revision=useRef(0),savedHash=useRef(""),initialized=useRef("");
  const saveChain=useRef<Promise<void>>(Promise.resolve()),submitId=useRef(crypto.randomUUID());
  useEffect(()=>{if(resource.data){const value=resource.data;initialized.current=sessionId;revision.current=value.revision;answerRef.current=value.answers;savedHash.current=JSON.stringify(value.answers);if(value.status==="completed")router.replace(`/practice/reports/${value.id}`);}},[resource.data,sessionId,router]);
  const flush=useCallback(()=>{
    const run=saveChain.current.catch(()=>undefined).then(async()=>{
      const value={...answerRef.current},hash=JSON.stringify(value);
      if(hash===savedHash.current)return;
      const updated=await draftSet(sessionId,revision.current,value);
      revision.current=updated.revision;savedHash.current=hash;setNotice("进度已保存");
    });
    saveChain.current=run;
    return run;
  },[sessionId]);
  useEffect(()=>{if(!session||session.status!=="active")return;const timer=window.setTimeout(()=>void flush().catch(err=>setError(err instanceof Error?err.message:"保存进度失败")),700);return()=>window.clearTimeout(timer);},[answers,session,flush]);
  async function submit(){if(busy||!session)return;const unanswered=session.questions.filter(q=>!answerRef.current[String(q.id)]?.trim()).length;if(unanswered&&!window.confirm(`还有 ${unanswered} 道题未作答，确认结束并保留空白作答吗？`))return;setBusy(true);setError("");try{await flush();await submitSet(sessionId,revision.current,answerRef.current,submitId.current);router.replace(`/practice/reports/${sessionId}`);}catch(err){setError(err instanceof Error?err.message:"交卷失败，已保留作答");setBusy(false);}}
  function change(value:string){if(!session)return;const next={...answerRef.current,[session.questions[index].id]:value};answerRef.current=next;setAnswers(next);setNotice("正在保存…");}
  const question=session?.questions[index];
  return <Page eyebrow="ONE QUESTION, ONE STEP" title={session?.mode==="test"?"专注测试":"练习时间"} description="允许自己慢慢思考，每一次尝试都在让理解更清晰。" action={<Link className={styles.secondary} href="/practice?tab=history"><ArrowLeft size={15}/>返回练习</Link>}>
    {(error||resource.error)&&<Failure message={error||resource.error} retry={()=>{resource.retry();setError("");}}/>}{resource.loading?<Loading/>:session&&question?<><div className={styles.notice}><ShieldCheck size={16}/>{session.mode==="test"?"测试进行中，服务器不会提前返回答案或解析。交卷后统一查看结果。":"作答进度会自动保存。交卷后按已有评分依据核对，不确定的题目保留待评估状态。"}</div><div className={styles.grid}><section className={`${styles.card} ${styles.span8}`}><div className="mb-6 flex items-center justify-between"><span className={styles.badge}>第 {index+1} / {session.questions.length} 题</span><span className={styles.muted}>{question.question_type}</span></div><div className="text-base leading-loose"><Markdown content={question.question}/></div><div className="mt-7 space-y-3">{Object.entries(question.options||{}).length?Object.entries(question.options).map(([key,value])=>{const multi=["multi_choice","multiple_select"].includes(question.question_type);const selected=(answers[question.id]||"").split(",").includes(key);return <label key={key} className="flex cursor-pointer items-start gap-3 rounded-xl border border-border px-4 py-3.5 hover:bg-muted/30"><input type={multi?"checkbox":"radio"} name={`question-${question.id}`} checked={selected} onChange={()=>change(multi?(selected?(answers[question.id]||"").split(",").filter(v=>v!==key):[...(answers[question.id]||"").split(",").filter(Boolean),key]).join(","):key)} className="mt-1.5 accent-primary"/><span className="text-sm"><strong className="mr-3">{key}</strong>{value}</span></label>;}):<div className={styles.field}><label htmlFor="practice-answer">你的答案</label><textarea id="practice-answer" className="!min-h-40" maxLength={20000} value={answers[question.id]||""} onChange={e=>change(e.target.value)} placeholder="写下你的思路或答案…"/></div>}</div><div className={styles.formFooter}><button className={styles.secondary} disabled={index===0||busy} onClick={()=>{void flush().catch(()=>undefined);setIndex(i=>i-1);}}><ArrowLeft size={14}/>上一题</button><span role="status">{notice}</span><button className={styles.primary} disabled={index===session.questions.length-1||busy} onClick={()=>{void flush().catch(()=>undefined);setIndex(i=>i+1);}}>下一题<ArrowRight size={14}/></button></div></section><aside className={`${styles.card} ${styles.span4}`}><h2 className="mb-6 flex items-center gap-2 text-sm font-semibold"><ClipboardCheck size={17}/>答题卡</h2><div className="grid grid-cols-5 gap-2">{session.questions.map((q,i)=><button className={`rounded-lg border p-2 text-xs ${answers[q.id]?.trim()?"border-primary bg-primary/10 text-primary":"border-border"}`} key={q.id} aria-current={i===index?"step":undefined} aria-label={`第${i+1}题${answers[q.id]?.trim()?"，已答":"，未答"}`} onClick={()=>setIndex(i)}>{i+1}</button>)}</div><p className="my-6 text-xs text-muted-foreground">已作答 {Object.values(answers).filter(v=>v.trim()).length} / {session.questions.length} 题</p><button className={`${styles.secondary} w-full mb-3`} disabled={busy} onClick={()=>void flush().catch(err=>setError(err.message))}><Save size={15}/>保存进度</button><button className={`${styles.primary} w-full`} disabled={busy} onClick={()=>void submit()}><Check size={15}/>{busy?"正在提交…":"结束并交卷"}</button></aside></div></>:!resource.error&&<Empty title="没有可作答的题目">请返回题库重新选择题目。</Empty>}
  </Page>;
}
