import { apiFetch, apiUrl } from "@/lib/api";

export const COURSE_ID = "experimental-psychology-3";
export const EXPERIENCE_EVENT = "yijing:experience-changed";
const BASE = "/api/heart/experience";
export type PreferenceKey = "answer_length" | "example_density" | "learning_pace" | "explanation_order" | "question_frequency" | "teaching_sequence" | "style_suggestions";
export type ExperienceProfile = { nickname: string; bio: string; revision: number; preferences: Partial<Record<PreferenceKey, number | null>> };
export type QuestionLink = { message_id: number; session_id: string; content_workspace_id: string; content: string; created_at: number; session_title: string; knowledge_ids: string[]; provenance: string; manual: boolean; catalog_version: string; course_id: string };
export type KnowledgePoint = { id: string; name: string; description: string; chapter_id: number | null; section_id: number | null; objective_id: string | null; mapping_status: string; assessment_status: "mastered" | "not_mastered" | "unassessed"; mastery_value: number | null; evidence_count: number; question_count: number; last_question_at: number | null; assessed_at: string | null; state_version: string; sync_pending: boolean; sync_blocked: boolean; version_mismatch: boolean; source_job_id: string | null };
export type KnowledgeResult = { course_id: string; catalog_available: boolean; catalog_version: string; state_version: string; points: KnowledgePoint[]; notice: string };
export type Activity = { days: { date: string; seconds: number }[]; seconds: number; tracked_since: number | null; timezone: string; unit: string; method: string; has_data: boolean };
export type Dashboard = { course_id: string; state_version: string; catalog_version: string; catalog_available: boolean; notice: string; range_days: number; activity: Activity; heatmap: Activity; streak_days: number; active_days: number; comparison: { previous_seconds: number; change_ratio: number | null }; mastery: { mastered_count: number; assessed_count: number; total_count: number | null; mastery_value: number | null; coverage: number | null }; question_count: number; unclassified_count: number; recent_questions: QuestionLink[]; documents_count: number; radar: { status: string; notice: string }; recommendation: { text: string; action: string } };
export type QuestionPage = { items: QuestionLink[]; total: number; offset: number; next_offset: number | null };
export type TextbookChapter = { document_id: string; chapter_id: number; title: string; version: string; page_count: number; reading_material_id: string; reading_material_revision: number; last_position?:{locator:number;updated_at:number}|null; sections: { id: number; title: string; page: number; y: number }[] };

export async function experienceRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(apiUrl(BASE + path), init);
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    const detail = typeof data?.detail === "string" ? data.detail : response.status === 403 ? "没有权限访问此内容" : response.status === 429 ? "操作较频繁，请稍后重试" : "暂时无法读取，请重试";
    throw new Error(detail);
  }
  return response.json();
}
export const fetchExperienceProfile = () => experienceRequest<ExperienceProfile>("/profile");
export const fetchDashboard = (days = 30) => experienceRequest<Dashboard>(`/dashboard?days=${days}&tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai")}`);
export const fetchKnowledge = () => experienceRequest<KnowledgeResult>("/knowledge");
export async function saveExperienceProfile(value: Partial<ExperienceProfile> & { revision: number }) {
  const profile = await experienceRequest<ExperienceProfile>("/profile", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value) });
  window.dispatchEvent(new Event(EXPERIENCE_EVENT));
  return profile;
}
export async function fetchTextbooks(): Promise<TextbookChapter[]> {
  const response = await apiFetch(apiUrl("/api/heart/legacy-reader/chapters"));
  if (!response.ok) throw new Error("教材列表暂不可用，请重试");
  return response.json();
}
export const questionHref = (q: Pick<QuestionLink, "session_id" | "message_id" | "content_workspace_id">) => `/chat/${encodeURIComponent(q.session_id)}?messageId=${q.message_id}&dt_workspace=${encodeURIComponent(q.content_workspace_id)}`;
export const readerHref = (chapter: TextbookChapter, page?:number) => `/textbooks/${encodeURIComponent(chapter.document_id)}/read?materialId=${encodeURIComponent(chapter.reading_material_id)}&revision=${chapter.reading_material_revision}&page=${page??chapter.last_position?.locator??1}`;
export const pointStatus = (point: KnowledgePoint) => point.version_mismatch ? "版本已变化" : point.sync_pending ? "评估同步中" : point.sync_blocked ? "评估待核验" : point.mapping_status === "version_unavailable" ? "映射版本待核验" : point.mapping_status === "ambiguous" ? "映射存在歧义" : point.mapping_status === "unmapped" ? "尚未映射" : point.mapping_status !== "confirmed" ? "待审核" : point.assessment_status === "mastered" ? "已掌握" : point.assessment_status === "not_mastered" ? "待巩固" : "暂无评估";
