"use client";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import ChatWorkspace from "@/features/chat/components/ChatWorkspace";
import { fetchTextbooks } from "./api";
import { useExperience } from "./useExperience";
import { Empty, Failure, Loading } from "./ExperienceUI";

export default function TextbookReader() {
  const params = useParams<{ textbookId: string }>();
  const query = useSearchParams();
  const textbooks = useExperience(fetchTextbooks);
  let documentId = params.textbookId;
  try { documentId = decodeURIComponent(documentId); } catch { /* Invalid locators use the safe missing-resource view. */ }
  const chapter = textbooks.data?.find(c => c.document_id === documentId);
  if (textbooks.loading) return <div className="p-8"><Loading /></div>;
  if (textbooks.error) return <div className="p-8"><Failure message={textbooks.error} retry={textbooks.retry} /></div>;
  if (!chapter) return <Empty title="教材不存在或未授权" action={<Link href="/textbooks?library=1">返回教材列表</Link>}>请从你的教材列表重新打开。</Empty>;
  const page = Number(query.get("page") || chapter.last_position?.locator || 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > chapter.page_count || query.has("materialId") && query.get("materialId") !== chapter.reading_material_id || query.has("revision") && Number(query.get("revision")) !== chapter.reading_material_revision) return <Empty title="阅读位置或教材版本已变化" action={<Link href="/textbooks">重新选择教材</Link>}>保留了原始引用信息，请核对教材后重新打开。</Empty>;
  return <ChatWorkspace key={chapter.document_id} initialReader={{ materialId: chapter.reading_material_id, materialRevision: chapter.reading_material_revision, locator: page }} />;
}
