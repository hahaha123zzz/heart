"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check, ImageUp, Monitor, ShieldCheck, Sparkles, UserRound } from "lucide-react";
import AppShell from "@/components/layout/AppShell";
import UtilitySidebar from "@/components/sidebar/UtilitySidebar";
import { getProfile, removeAvatarImage, uploadAvatarImage, type ProfileInfo } from "@/lib/profile-api";
import { cropToSquareBlob } from "@/lib/avatar-upload";
import { invalidateAuthStatusCache } from "@/lib/auth";
import { UserAvatar } from "@/components/UserAvatar";
import { ACCENT_THEMES, getAccentTheme, getThemePreference, setAccentTheme, setThemePreference, type AccentTheme, type ThemePreference } from "@/lib/theme";
import StudentMemorySettings from "@/features/heart/StudentMemorySettings";
import { StudentEvaluationSettings } from "@/features/heart/StudentAssessments";
import StudentAccountSettings from "@/features/heart/StudentAccountSettings";
import { fetchExperienceProfile, saveExperienceProfile, type ExperienceProfile, type PreferenceKey } from "./api";
import { useExperience } from "./useExperience";
import { Failure, Loading, Page } from "./ExperienceUI";
import styles from "./Yijing.module.css";

const navigation = [
  { key: "profile", label: "个人资料", icon: UserRound },
  { key: "appearance", label: "外观与显示", icon: Monitor },
  { key: "model", label: "AI 模型", icon: Sparkles },
  { key: "privacy", label: "记忆与安全", icon: ShieldCheck },
] as const;
export const STUDENT_SETTINGS_PATHS = new Set(navigation.map(n => `/settings/${n.key}`));

export function YijingSettingsShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return <AppShell sidebar={<UtilitySidebar />}><Page eyebrow="MAKE IT YOURS" title="设置" description="照顾你的学习习惯，也照顾每一次使用的感受。"><div className={styles.settingsGrid}><nav className={styles.settingsNav} aria-label="设置分类">{navigation.map(({key,label,icon:Icon}) => <Link key={key} href={`/settings/${key}`} aria-current={pathname === `/settings/${key}` ? "page" : undefined}><Icon />{label}</Link>)}</nav><div className={styles.settingsBody}>{children}</div></div></Page></AppShell>;
}

export function PersonalSettings() {
  const experience = useExperience(fetchExperienceProfile);
  const [account, setAccount] = useState<ProfileInfo | null>(null);
  const [nickname, setNickname] = useState("");
  const [bio, setBio] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { getProfile().then(setAccount).catch(() => setError("账号资料暂不可用，请刷新重试")); }, []);
  useEffect(() => { if (experience.data) { setNickname(experience.data.nickname); setBio(experience.data.bio); } }, [experience.data]);
  async function save(event: React.FormEvent) {
    event.preventDefault(); if (!experience.data || busy) return;
    setBusy(true); setError(""); setSaved(false);
    try { await saveExperienceProfile({ revision: experience.data.revision, nickname, bio }); setSaved(true); experience.retry(); }
    catch (err) { setError(err instanceof Error ? err.message : "保存失败"); }
    finally { setBusy(false); }
  }
  async function avatar(source?: File) {
    if (busy || !account) return;
    if (source && (!source.type.startsWith("image/") || source.size > 20*1024*1024)) { setError("请选择小于 20 MB 的图片"); return; }
    setBusy(true); setError("");
    try { let value = ""; if (source) value = await uploadAvatarImage(await cropToSquareBlob(source)); else await removeAvatarImage(); setAccount({...account,avatar:value}); invalidateAuthStatusCache(); window.dispatchEvent(new Event("zhixue:avatar-changed")); }
    catch (err) { setError(err instanceof Error ? err.message : "头像保存失败"); }
    finally { setBusy(false); if (file.current) file.current.value = ""; }
  }
  return <><h2>个人资料</h2><p>用熟悉的名字，开启属于你的学习空间。</p>{(error || experience.error) && <Failure message={error || experience.error} retry={experience.retry} />}{experience.loading ? <Loading /> : <form className={styles.card} onSubmit={save}>
    <div className={styles.avatarForm}><UserAvatar username={account?.username || ""} userId={account?.id} avatar={account?.avatar} size={76} /><div><strong className="text-sm">你的头像</strong><p className="my-2 text-xs text-muted-foreground">支持常见图片格式，自动居中裁切。</p><div className="flex flex-wrap gap-2"><button className={styles.secondary} type="button" disabled={busy || !account} onClick={() => file.current?.click()}><ImageUp size={15} />更换头像</button>{account?.avatar?.startsWith("img:") && <button type="button" disabled={busy} className="text-xs text-muted-foreground" onClick={() => void avatar()}>恢复默认</button>}</div><input ref={file} hidden type="file" accept="image/*" aria-label="选择头像图片" onChange={e => { const value=e.target.files?.[0]; if(value) void avatar(value); }} /></div></div>
    <div className={styles.formGrid}><div className={styles.field}><label htmlFor="yj-name">显示名称</label><input id="yj-name" maxLength={40} value={nickname} onChange={e => {setNickname(e.target.value);setSaved(false);}} placeholder="希望怎么称呼你？" /><small>会同步到账号下的其他设备。</small></div><div className={styles.field}><label htmlFor="yj-account">登录账号</label><input id="yj-account" value={account?.username || ""} disabled /><small>登录账号由管理方维护。</small></div><div className={`${styles.field} col-span-full`}><label htmlFor="yj-bio">一句话介绍</label><textarea id="yj-bio" maxLength={160} value={bio} onChange={e => {setBio(e.target.value);setSaved(false);}} placeholder="分享此刻的学习心情…" /><small>{bio.length}/160 · 介绍用于个人展示，不会作为教学指令发送。</small></div></div>
    <div className={styles.formFooter}>{saved ? <span role="status" className={styles.success}><Check size={14} />资料已保存</span> : <span>你的资料仅对当前账号可见。</span>}<button className={styles.primary} disabled={busy || !experience.data} type="submit"><Check size={15} />{busy ? "保存中…" : "保存更改"}</button></div>
  </form>}</>;
}

const preferenceRows: { key: PreferenceKey; label: string; description: string; options: [string,string,string] }[] = [
  {key:"answer_length", label:"回答长度",description:"先抓住要点，或展开完整推导。",options:["简洁","适中","详细"]},
  {key:"example_density",label:"举例密度",description:"辅助例子会与教材原题区分展示。",options:["必要时","适量","多举例"]},
  {key:"learning_pace",label:"学习节奏",description:"让解释的推进速度更适合你。",options:["慢一点","适中","紧凑"]},
  {key:"explanation_order",label:"讲解顺序",description:"选择更容易进入理解的方式。",options:["先结论","按问题","先情境"]},
  {key:"question_frequency",label:"理解检查",description:"是否在适合时邀请你做简短检查。",options:["少提问","必要时","适当邀请"]},
  {key:"teaching_sequence",label:"讲练顺序",description:"本轮明确要求始终优先。",options:["先练后讲","灵活安排","先讲后练"]},
  {key:"style_suggestions",label:"风格调整建议",description:"可提出建议，长期设置仍由你确认。",options:["少建议","必要时","适当建议"]},
];
export function PreferencesEditor() {
  const experience = useExperience(fetchExperienceProfile);
  const [preferences, setPreferences] = useState<ExperienceProfile["preferences"]>({});
  const [busy,setBusy]=useState(false), [error,setError]=useState(""), [saved,setSaved]=useState(false);
  useEffect(()=>{if(experience.data) setPreferences(experience.data.preferences);},[experience.data]);
  async function save() {
    if(!experience.data || busy) return; setBusy(true);setError("");setSaved(false);
    try { await saveExperienceProfile({revision:experience.data.revision,preferences}); setSaved(true); experience.retry(); }
    catch(err){setError(err instanceof Error?err.message:"保存失败");} finally{setBusy(false);}
  }
  return <><h2>学习偏好</h2><p>在下一轮辅导中生效。教材准确性、安全规则和你本轮明确的要求优先。</p>{(error||experience.error)&&<Failure message={error||experience.error} retry={experience.retry}/>} {experience.loading?<Loading/>:<div className={styles.card}>{preferenceRows.map(row=>{const value=preferences[row.key];const selected=value==null?-1:value<.34?0:value>.66?2:1;return <div className={styles.preference} key={row.key}><div><h3>{row.label}</h3><p>{row.description}</p>{selected<0&&<small className={styles.muted}>尚未设置，使用默认方式</small>}</div><div className={styles.segments} role="group" aria-label={row.label}>{row.options.map((label,index)=><button key={label} type="button" aria-pressed={selected===index} onClick={()=>{setPreferences(v=>({...v,[row.key]:[0,.5,1][index]}));setSaved(false);}}>{label}</button>)}</div></div>;})}<div className={styles.formFooter}><span role="status">{saved?"偏好已保存，下一轮使用新设置。":"既有回答会保留，修改后不会自动重新生成。"}</span><button className={styles.primary} type="button" disabled={busy||!experience.data} onClick={()=>void save()}>{busy?"保存中…":"保存偏好"}</button></div></div>}</>;
}

export function AppearanceSettings() {
  const [accent,changeAccent]=useState<AccentTheme>(getAccentTheme);
  const [mode,changeMode]=useState<ThemePreference>(getThemePreference);
  const [error,setError]=useState("");
  return <><h2>外观与显示</h2><p>主题会保留在当前浏览器；原始品牌 Logo 保持不变。</p>{error&&<Failure message={error} retry={()=>setError("")}/>}<div className={styles.card}><h3 className="text-sm font-semibold">主题色</h3><div className={styles.swatches}>{ACCENT_THEMES.map(t=><button key={t.id} type="button" aria-pressed={accent===t.id} onClick={()=>{try{setAccentTheme(t.id);changeAccent(t.id);}catch{setError("浏览器未能保存主题，请检查存储后重试");}}}><i style={{background:t.color}}/>{t.label}{accent===t.id&&<Check size={13}/>}</button>)}</div><div className="mt-8 mb-3 text-sm font-semibold">显示模式</div><div className={styles.segments} role="group" aria-label="显示模式">{([{id:"snow",label:"浅色"},{id:"dark",label:"深色"},{id:"system",label:"跟随系统"}] as const).map(t=><button type="button" key={t.id} aria-pressed={mode===t.id} onClick={()=>{if(setThemePreference(t.id))changeMode(t.id);else setError("外观保存失败");}}>{t.label}</button>)}</div><StudentAccountSettings/></div></>;
}

export function PrivacySettings() { return <><h2>记忆与安全</h2><p>由你决定哪些内容用于后续辅导，保留已有的记忆与评估控制。</p><div className={styles.card}><StudentMemorySettings/><StudentEvaluationSettings/><div className="mt-6 flex gap-4 text-xs text-primary"><Link href="/memory">管理学习记忆 →</Link><Link href="/account">账号与密码管理 →</Link></div></div></>; }

export function StudentSettingsSection({section,children}:{section:string;children:ReactNode}) { return section==="appearance"?<AppearanceSettings/>:section==="privacy"?<PrivacySettings/>:children; }
