"use client";

import Link, { useLinkStatus } from "next/link";
import { ArrowRight, BookOpen } from "lucide-react";
import { fetchTextbooks, readerHref } from "./api";
import { useExperience } from "./useExperience";
import { Empty, Failure, Loading, Page } from "./ExperienceUI";
import styles from "./Yijing.module.css";

function ReadLabel({ continuing }: { continuing: boolean }) {
  const { pending } = useLinkStatus();
  return <span>{pending ? "正在打开…" : continuing ? "继续阅读" : "开始阅读"}<ArrowRight size={15} /></span>;
}

export default function TextbooksPage() {
  const textbooks = useExperience(fetchTextbooks);
  const chapters = textbooks.data ?? [];
  const last = chapters.filter(chapter => chapter.last_position?.updated_at)
    .sort((a, b) => (b.last_position?.updated_at ?? 0) - (a.last_position?.updated_at ?? 0))[0];
  const entry = last ?? chapters[0];

  return (
    <Page eyebrow="YOUR LEARNING LIBRARY" title="我的教材" description="选择课本，开始阅读。">
      {textbooks.error && <Failure message={textbooks.error} retry={textbooks.retry} />}
      {textbooks.loading ? <Loading /> : entry ? (
        <div className={styles.bookGrid}>
          <Link className={styles.book} href={readerHref(entry)}>
            <div className={styles.cover}>
              <BookOpen size={48} strokeWidth={1.3} />
              <span>EXPERIMENTAL PSYCHOLOGY</span>
            </div>
            <div className={styles.bookBody}>
              <h2>实验心理学（第3版）</h2>
              <div className={styles.bookMeta}>
                <span>{last ? `第 ${last.chapter_id} 章 · 第 ${last.last_position?.locator ?? 1} 页` : `${chapters.length} 章`}</span>
                <ReadLabel continuing={Boolean(last)} />
              </div>
            </div>
          </Link>
        </div>
      ) : !textbooks.error && <Empty title="还没有可阅读的教材">教材完成导入并授权后会显示在这里。</Empty>}
    </Page>
  );
}
