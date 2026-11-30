"use client";

import { useEffect, type ReactNode } from "react";
import Link, { useLinkStatus } from "next/link";
import { ArrowUpRight, BookOpen, ChartNoAxesCombined, CircleHelp, Flame, Focus, Sparkles } from "lucide-react";
import { useCapabilityAccess } from "@/components/access/CapabilityAccessContext";
import { fetchDashboard, fetchKnowledge, pointStatus } from "./api";
import { useExperience } from "./useExperience";
import { Empty, Failure, Loading, Trend, activityDayLabel } from "./ExperienceUI";
import { profileReportHref, type ReportSection } from "./profile-report-links";
import styles from "./Yijing.module.css";

const loadDashboard = () => fetchDashboard(7);

function PendingReportLink() {
  const { pending } = useLinkStatus();
  return pending ? <span className={styles.pendingLink} role="status">正在打开学习档案…</span> : null;
}

function ReportLink({ section, href, className, label, children }: {
  section: ReportSection;
  href: string;
  className?: string;
  label: string;
  children?: ReactNode;
}) {
  return (
    <Link
      href={href}
      scroll={false}
      className={className}
      aria-label={label}
      onNavigate={() => {
        window.history.replaceState({ ...window.history.state, yijingReportSection: section }, "");
      }}
    >
      {children}
      <PendingReportLink />
    </Link>
  );
}

function ReportCard({ section, title, icon, callToAction, wide, children }: {
  section: ReportSection;
  title: string;
  icon: ReactNode;
  callToAction: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section id={`home-report-${section}`} className={`${styles.card} ${styles.reportCard} ${wide ? styles.span8 : styles.span4}`}>
      <div className={styles.cardHeading}>
        <h2>{icon}<span>{title}</span></h2>
        <ReportLink section={section} href={profileReportHref(section)} className={styles.reportCardLink} label={`${callToAction}：${title}`}>
          {callToAction}<ArrowUpRight size={16} />
        </ReportLink>
      </div>
      {children}
    </section>
  );
}

export default function HomeReport() {
  const { has } = useCapabilityAccess();
  const dashboard = useExperience(loadDashboard);
  const knowledge = useExperience(fetchKnowledge);
  const value = dashboard.data;
  const recent = (knowledge.data?.points ?? [])
    .filter(point => point.last_question_at || point.assessed_at)
    .sort((a, b) => Math.max(b.last_question_at ?? 0, Date.parse(b.assessed_at ?? "") / 1000 || 0)
      - Math.max(a.last_question_at ?? 0, Date.parse(a.assessed_at ?? "") / 1000 || 0))
    .slice(0, 3);

  useEffect(() => {
    if (!value) return;
    const section = window.history.state?.yijingReportSection;
    if (typeof section !== "string") return;
    const card = document.getElementById(`home-report-${section}`);
    if (!card) return;
    card.scrollIntoView({ block: "nearest" });
    card.querySelector("a")?.focus({ preventScroll: true });
    const state = { ...window.history.state };
    delete state.yijingReportSection;
    window.history.replaceState(state, "");
  }, [value]);

  return (
    <section className={styles.heroReport} aria-label="我的学习摘要">
      <div className={styles.reportEyebrow}>
        <span>每一步理解，都值得被记住</span>
        <Link href={profileReportHref("rhythm")}>完整学习档案<ArrowUpRight size={13} /></Link>
      </div>
      {!has("llm") && (
        <div className={styles.notice}>
          <Sparkles size={16} />
          <span>连接模型后，即可开始真实 AI 辅导。</span>
          <Link href="/settings/model" className="ml-auto whitespace-nowrap text-primary">前往配置 →</Link>
        </div>
      )}
      {dashboard.error && <Failure message={dashboard.error} retry={dashboard.retry} />}
      {dashboard.loading ? <Loading /> : value && (
        <div className={styles.grid}>
          <ReportCard section="rhythm" title="学习趋势" icon={<ChartNoAxesCombined />} callToAction="近 7 天" wide>
            {value.activity.has_data ? (
              <>
                <div className={styles.metric}>{(value.activity.seconds / 60).toFixed(1)}<small>分钟有效学习</small></div>
                <Trend activity={value.activity} dayLink={(day) => (
                  <ReportLink section="rhythm" href={profileReportHref("rhythm", day.date)} className={styles.barLink} label={activityDayLabel(day)} />
                )} />
              </>
            ) : (
              <Empty title="第一段学习旅程，从这里开始">完成一次阅读、提问或练习后生成学习报告。</Empty>
            )}
          </ReportCard>
          <ReportCard section="coverage" title="知识掌握" icon={<Focus />} callToAction="查看评估覆盖">
            <div className={styles.ring}>
              <b>{value.mastery.coverage === null ? "—" : `${Math.round(value.mastery.coverage * 100)}%`}</b>
              <span>评估覆盖</span>
            </div>
            <p className={`${styles.muted} text-center`}>
              {value.mastery.total_count === null ? "知识目录待审核" : `${value.mastery.assessed_count} / ${value.mastery.total_count} 个知识点已评估`}
            </p>
          </ReportCard>
          <ReportCard section="activity" title="连续学习" icon={<Flame />} callToAction="查看学习足迹">
            <div className={styles.streak}><Flame /><div className={styles.metric}>{value.streak_days || "—"}<small>天</small></div></div>
            <div className={styles.week}>
              {value.heatmap.days.slice(-7).map(day => (
                <ReportLink key={day.date} section="activity" href={profileReportHref("activity", day.date)} label={activityDayLabel(day)} className={styles.weekLink}>
                  <span><i data-active={day.seconds > 0}>{day.seconds > 0 ? "✓" : "·"}</i>{day.date.slice(-2)}</span>
                </ReportLink>
              ))}
            </div>
          </ReportCard>
          <ReportCard section="knowledge" title="近期知识足迹" icon={<BookOpen />} callToAction="查看知识画像" wide>
            {recent.map(point => (
              <ReportLink key={point.id} section="knowledge" href={profileReportHref("knowledge", point.id)} label={`查看知识状态：${point.name}`} className={`${styles.pointRow} ${styles.reportItemLink}`}>
                <span className="!text-[13px] !text-foreground">{point.name}</span><span>{pointStatus(point)}</span>
              </ReportLink>
            ))}
            {knowledge.error && <div className={styles.reportItemLink}><Failure message={knowledge.error} retry={knowledge.retry} /></div>}
            {!knowledge.loading && !knowledge.error && !recent.length && (
              <p className={styles.muted}><CircleHelp size={15} className="inline mr-2" />完成提问归类或有依据的知识评估后，这里会显示近期知识足迹。</p>
            )}
          </ReportCard>
          <div className={`${styles.encourage} ${styles.span12}`}>
            <div><Sparkles size={25} /><div><strong>把今天的一个疑问，变成明天的理解。</strong><p>{value.recommendation.text}</p></div></div>
            <Link href="/textbooks">开始阅读 →</Link>
          </div>
        </div>
      )}
    </section>
  );
}
