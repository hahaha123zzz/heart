"use client";
import type { ReactNode } from "react";
import { ArrowUpRight, BookOpen, CircleAlert, RefreshCw } from "lucide-react";
import Link from "next/link";
import type { Activity } from "./api";
import styles from "./Yijing.module.css";

export function Page({ eyebrow, title, description, action, children, wide = false }: { eyebrow: string; title: string; description: string; action?: ReactNode; children: ReactNode; wide?: boolean }) {
  return <div className={styles.page}><div className={`${styles.content} ${wide ? styles.wide : ""}`}><header className={styles.header}><div><div className={styles.eyebrow}>{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action}</header>{children}</div></div>;
}
export function CoursePicker() { return <div className={styles.coursePill}><BookOpen size={16} /><span>实验心理学（第3版）</span></div>; }
export function Failure({ message, retry }: { message: string; retry: () => void }) {
  return <div role="alert" className={styles.error}><CircleAlert size={18} /><span>{message}</span><button type="button" onClick={retry}><RefreshCw size={14} />重新读取</button></div>;
}
export function Loading() { return <div className={styles.skeleton} aria-label="正在读取学习记录" aria-busy="true"><i /><i /><i /></div>; }
export function Empty({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) { return <div className={styles.empty}><span className={styles.emptyIcon}><BookOpen size={25} /></span><h3>{title}</h3><p>{children}</p>{action}</div>; }
export function CardHeading({ icon, title, href, label = "查看详情" }: { icon?: ReactNode; title: string; href?: string; label?: string }) { return <div className={styles.cardHeading}><h2>{icon}<span>{title}</span></h2>{href && <Link href={href} aria-label={`${label}：${title}`}><span>{label}</span><ArrowUpRight size={16} /></Link>}</div>; }
export function activityDayLabel(day: Activity["days"][number]) {
  return `${day.date} · ${(day.seconds / 60).toFixed(1)} 分钟`;
}

export function Trend({ activity, selectedDate, dayLink }: {
  activity: Activity;
  selectedDate?: string | null;
  dayLink?: (day: Activity["days"][number]) => ReactNode;
}) {
  const values = activity.days.slice(-14);
  const max = Math.max(60, ...values.map(day => day.seconds));
  return (
    <div className={styles.trend} role={dayLink ? "group" : "img"} aria-label={`最近${values.length}天有效学习时长，单位分钟`}>
      <div className={styles.trendGrid}><span>{Math.ceil(max / 60)} 分钟</span><span>0</span></div>
      <div className={styles.bars}>
        {values.map(day => (
          <div key={day.date} title={activityDayLabel(day)} data-selected={day.date === selectedDate || undefined}>
            <i style={{ height: `${day.seconds / max * 100}%`, minHeight: day.seconds > 0 ? 3 : 0 }} />
            <small>{day.date.slice(5)}</small>
            {dayLink?.(day)}
          </div>
        ))}
      </div>
    </div>
  );
}

export function Heatmap({ activity, selectedDate }: { activity: Activity; selectedDate?: string | null }) {
  return (
    <div>
      <div className={styles.heatmap} role="img" aria-label="近180天有效学习时长，每格一天，单位分钟">
        {activity.days.map(day => (
          <span
            key={day.date}
            id={day.date === selectedDate ? "profile-selected-heatmap-day" : undefined}
            title={activityDayLabel(day)}
            data-level={day.seconds > 1800 ? 3 : day.seconds > 300 ? 2 : day.seconds > 0 ? 1 : 0}
            data-selected={day.date === selectedDate || undefined}
          />
        ))}
      </div>
      <div className={styles.heatmapLegend}>
        <span>{activity.days[0]?.date} — {activity.days.at(-1)?.date}</span>
        <span>少 <i /> <i data-level="1" /> <i data-level="2" /> <i data-level="3" /> 多</span>
      </div>
    </div>
  );
}
