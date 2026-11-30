"use client";

import { useCallback, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { BookOpen, ChartNoAxesCombined, Clock3, Flame, Focus, Info, MessageCircle } from "lucide-react";
import { fetchDashboard, fetchKnowledge, pointStatus } from "./api";
import { useExperience } from "./useExperience";
import { PreferencesEditor } from "./Settings";
import { CardHeading, CoursePicker, Empty, Failure, Heatmap, Loading, Page, Trend, activityDayLabel } from "./ExperienceUI";
import { isReportSection } from "./profile-report-links";
import styles from "./Yijing.module.css";

export default function LearningProfile() {
  const query = useSearchParams();
  const router = useRouter();
  const tab = query.get("tab") || "overview";
  const requestedRange = Number(query.get("range"));
  const range = [7, 30, 90].includes(requestedRange) ? requestedRange : 30;
  const section = query.get("section");
  const date = query.get("date");
  const pointId = query.get("point");

  const load = useCallback(() => fetchDashboard(range), [range]);
  const dashboard = useExperience(load);
  const knowledge = useExperience(fetchKnowledge);
  const value = dashboard.data;
  const days = section === "rhythm" ? value?.activity.days : section === "activity" ? value?.heatmap.days : undefined;
  const day = days?.find(item => item.date === date);
  const selectedPoint = section === "knowledge" ? knowledge.data?.points.find(point => point.id === pointId) : undefined;
  const lastTarget = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isReportSection(section)) {
      lastTarget.current = null;
      return;
    }
    const target = document.getElementById(selectedPoint ? "profile-selected-point" : `profile-${section}`);
    if (target && target !== lastTarget.current) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: selectedPoint ? "center" : "start" });
      lastTarget.current = target;
    }
    if (section === "activity" && day) {
      document.getElementById("profile-selected-heatmap-day")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [tab, section, day, selectedPoint]);

  function setParam(key: string, nextValue: string) {
    const next = new URLSearchParams(query.toString());
    next.set(key, nextValue);
    if (key === "tab") {
      next.delete("section");
      next.delete("date");
      next.delete("point");
    } else if (section === "rhythm") {
      next.delete("date");
    }
    router.replace(`/profile?${next}`, { scroll: false });
  }

  const loadingDashboard = dashboard.loading
    ? <Loading />
    : dashboard.error && <Failure message={dashboard.error} retry={dashboard.retry} />;
  const stats = value ? [
    { icon: Clock3, label: "有效学习", amount: value.activity.has_data ? (value.activity.seconds / 60).toFixed(1) : "—", unit: "分钟" },
    { icon: MessageCircle, label: "真实提问", amount: value.question_count, unit: "条 · 本教材已归属会话" },
    { icon: Flame, label: "连续学习", amount: value.streak_days || "—", unit: "天 · 截至今天" },
    { icon: Focus, label: "已掌握知识点", amount: value.mastery.assessed_count ? value.mastery.mastered_count : "—", unit: value.mastery.assessed_count ? `已评估 ${value.mastery.assessed_count} 个` : "暂无可靠评估" },
  ] : [];
  const targetClass = `${styles.card} ${styles.reportTarget}`;

  return (
    <Page eyebrow="EVERY STEP COUNTS" title="学习档案" description="查看学习记录、知识状态和学习偏好。" action={<CoursePicker />}>
      <div className={styles.tabs} role="tablist" aria-label="学习档案分类">
        {[{ id: "overview", name: "学习概览" }, { id: "knowledge", name: "知识画像" }, { id: "preferences", name: "学习偏好" }].map(item => (
          <button key={item.id} role="tab" aria-selected={tab === item.id} onClick={() => setParam("tab", item.id)}>{item.name}</button>
        ))}
      </div>
      {tab === "preferences" ? <div className="max-w-3xl"><PreferencesEditor /></div> : (
        <>
          <div className={styles.toolbar}>
            <div className="flex items-center gap-2 text-xs text-muted-foreground"><Info size={15} />有效时长只统计页面可见、窗口聚焦且近期有操作的时段</div>
            <div className={styles.range} role="group" aria-label="学习时长与提问统计范围">
              {[7, 30, 90].map(days => (
                <button key={days} type="button" aria-pressed={range === days} onClick={() => setParam("range", String(days))}>近 {days} 天</button>
              ))}
            </div>
          </div>
          {value?.notice && <div className={styles.notice}><Info />{value.notice}</div>}
          {stats.length > 0 && (
            <div className={styles.stats}>
              {stats.map(item => (
                <div className={styles.card} key={item.label}>
                  <div className={styles.statLabel}><item.icon size={15} />{item.label}</div>
                  <div className={styles.metric}>{item.amount}<small>{item.unit}</small></div>
                </div>
              ))}
            </div>
          )}
          {tab === "overview" ? (
            <div className={styles.grid}>
              <section id="profile-rhythm" tabIndex={-1} aria-label="学习节奏" className={`${targetClass} ${styles.span8}`}>
                <CardHeading icon={<ChartNoAxesCombined />} title="学习节奏" />
                {day && section === "rhythm" && <p className={styles.reportSelection}>{activityDayLabel(day)}</p>}
                {value ? (
                  <>
                    <Trend activity={value.activity} selectedDate={section === "rhythm" ? day?.date : undefined} />
                    <p className={`${styles.muted} mt-6`}>
                      {value.comparison.change_ratio === null
                        ? "上一周期没有可比较记录，暂不计算变化率。"
                        : `比上一周期${value.comparison.change_ratio >= 0 ? "增加" : "减少"} ${Math.abs(value.comparison.change_ratio * 100).toFixed(1)}%。`}
                    </p>
                  </>
                ) : loadingDashboard}
              </section>
              <section className={`${styles.card} ${styles.span4}`}>
                <CardHeading icon={<Focus />} title="能力雷达" />
                {value ? <Empty title="等待足够的评估依据">{value.radar.notice}</Empty> : loadingDashboard}
              </section>
              <section id="profile-activity" tabIndex={-1} aria-label="学习足迹" className={`${targetClass} ${styles.span12}`}>
                <CardHeading icon={<Flame />} title="学习足迹 · 近 180 天" />
                {day && section === "activity" && <p className={styles.reportSelection}>{activityDayLabel(day)}</p>}
                {value ? (
                  <>
                    <Heatmap activity={value.heatmap} selectedDate={section === "activity" ? day?.date : undefined} />
                    <p className={`${styles.muted} mt-4`}>每格为当天有效学习分钟数，按 {value.activity.timezone} 划分。跨标签页与设备的重叠时段合并计算。</p>
                  </>
                ) : loadingDashboard}
              </section>
            </div>
          ) : (
            <div className={styles.grid}>
              <section className={`${styles.card} ${styles.span8}`}>
                <CardHeading icon={<BookOpen />} title="知识结构分布" href="/mindmap" />
                {knowledge.loading ? <Loading /> : knowledge.error ? <Failure message={knowledge.error} retry={knowledge.retry} />
                  : <div className={styles.treemap}>
                    {knowledge.data?.points.map(point => (
                      <Link href={`/mindmap?nodeId=${encodeURIComponent(point.id)}`} key={point.id}>
                        <strong>{point.name}</strong><span>{pointStatus(point)} · {point.evidence_count} 条可核验凭证</span>
                      </Link>
                    ))}
                  </div>}
                <p className={`${styles.muted} mt-4`}>每格代表一个知识点。掌握状态以文字标签为准。</p>
              </section>
              <section id="profile-coverage" tabIndex={-1} aria-label="评估覆盖" className={`${targetClass} ${styles.span4}`}>
                <CardHeading icon={<Focus />} title="评估覆盖" />
                {value ? (
                  <>
                    <div className={styles.ring}><b>{value.mastery.coverage === null ? "—" : `${Math.round(value.mastery.coverage * 100)}%`}</b><span>当前知识目录</span></div>
                    <p className={`${styles.muted} text-center`}>{value.mastery.total_count === null ? "目录尚未确认，不计算覆盖率。" : `${value.mastery.assessed_count} / ${value.mastery.total_count} 个知识点已评估`}</p>
                    <Link href="#profile-knowledge" className={`${styles.secondary} mt-4`}>查看知识状态与依据</Link>
                  </>
                ) : loadingDashboard}
              </section>
              <section id="profile-knowledge" tabIndex={-1} aria-label="知识状态与依据" className={`${targetClass} ${styles.span12}`}>
                <CardHeading title="知识状态与依据" />
                {knowledge.loading ? <Loading /> : knowledge.error ? <Failure message={knowledge.error} retry={knowledge.retry} /> : (
                  <>
                    {pointId && section === "knowledge" && !selectedPoint && <p className={styles.muted}>这个知识点暂不在当前目录中。</p>}
                    {knowledge.data?.points.length === 0 && <Empty title="暂无可显示的知识点">审核后的知识目录和评估结果会显示在这里。</Empty>}
                    {knowledge.data?.points.map(point => {
                      const selected = point.id === selectedPoint?.id;
                      return (
                        <div key={point.id} id={selected ? "profile-selected-point" : undefined} tabIndex={selected ? -1 : undefined}
                          className={`${styles.pointRow} ${selected ? styles.selectedReportPoint : ""}`}>
                          <div>
                            <strong className="text-sm font-medium">{point.name}</strong>
                            <p className={styles.muted}>
                              {point.evidence_count} 条可核验凭证 · {point.assessed_at ? new Date(point.assessed_at).toLocaleString("zh-CN") : "暂无与当前目录版本一致的评估"}
                            </p>
                            <Link className="text-xs text-primary underline" href={`/mindmap?nodeId=${encodeURIComponent(point.id)}`}>在思维导图中查看<span className="sr-only">{point.name}</span></Link>
                          </div>
                          <span className={styles.badge} data-status={point.assessment_status}>{pointStatus(point)}</span>
                        </div>
                      );
                    })}
                  </>
                )}
              </section>
            </div>
          )}
        </>
      )}
    </Page>
  );
}
