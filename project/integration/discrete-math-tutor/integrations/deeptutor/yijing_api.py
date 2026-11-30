"""Authenticated student experience API. All identities come from native auth."""
from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager, suppress
from hashlib import sha256
import logging
import time
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from deeptutor.api.routers.auth import require_auth, TokenPayload

from . import yijing_store as data
from models.interaction_preferences import InteractionPreferences


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = Field(ge=0)
    nickname: str | None = Field(default=None, max_length=40)
    bio: str | None = Field(default=None, max_length=160)
    preferences: InteractionPreferences | None = None


class Heartbeat(BaseModel):
    model_config = ConfigDict(extra="forbid")
    source_key: str = Field(min_length=1, max_length=128)
    activity_id: str = Field(min_length=1, max_length=64)
    device_id: str = Field(min_length=1, max_length=64)
    session_id: str = Field(default="", max_length=128)
    practice_session_id: str = Field(default="", max_length=64)
    course_id: str = data.COURSE
    kind: str = Field(pattern="^(reading|chat|practice|knowledge)$")
    document_id: str = Field(default="", max_length=128)
    knowledge_ids: list[str] = Field(default_factory=list, max_length=20)
    started_at: float = Field(allow_inf_nan=False)
    ended_at: float = Field(allow_inf_nan=False)


class LinkUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    knowledge_ids: list[str] = Field(max_length=20)


def _course(course_id=data.COURSE):
    if course_id != data.COURSE:
        raise HTTPException(404, "教材不存在或未授权")
    from knowledge.pdf_reader import documents
    from deeptutor.multi_user.learning_access import learning_material_allowed
    rows = [r for r in documents() if learning_material_allowed(r["version"][:16])]
    if not rows:
        raise HTTPException(404, "教材不存在或未授权")
    return rows


async def _questions(knowledge_id=None, unclassified=False):
    """Live joins prevent session/message deletion or revocation resurrecting links."""
    from deeptutor.services.session import get_session_store
    from deeptutor.services.workspace.context import workspace_context
    from deeptutor.services.workspace import get_content_workspace_service
    store = data.current_store()
    permitted = {"", *[r["workspace_id"] for r in get_content_workspace_service().list_workspaces()]}
    with store.connect() as db:
        rows = db.execute("SELECT * FROM question_links WHERE course_id=? ORDER BY updated_at DESC,message_id DESC", (data.COURSE,)).fetchall()
    result, loaded = [], {}
    for row in rows:
        workspace, sid = data.session_identity(row["session_id"])
        if workspace not in permitted:
            continue
        identity = (workspace, sid)
        if identity not in loaded:
            with workspace_context(workspace):
                sessions = get_session_store()
                session = await sessions.get_session(sid)
                loaded[identity] = (session, {m["id"]: m for m in await sessions.get_messages(sid)}) if session and data.session_visible(sessions, sid) else (None, {})
        session, messages = loaded[identity]
        message = messages.get(row["message_id"])
        if not session or not message or message.get("role") != "user" or sha256(message["content"].encode()).hexdigest() != row["content_hash"]:
            continue
        ids = __import__("json").loads(row["knowledge_ids"])
        if knowledge_id and knowledge_id not in ids or unclassified and ids:
            continue
        result.append({"message_id": message["id"], "session_id": sid, "content": message["content"],
                       "created_at": message["created_at"], "session_title": session.get("title", "对话"),
                       "knowledge_ids": ids, "provenance": row["provenance"], "manual": bool(row["manual"]),
                       "catalog_version": row["catalog_version"], "course_id": data.COURSE, "content_workspace_id": workspace})
    return sorted(result, key=lambda r: (r["created_at"], r["message_id"]), reverse=True)


async def process_jobs():
    from deeptutor.multi_user.context import get_current_user_or_none
    from deeptutor.services.session import get_session_store
    user = get_current_user_or_none()
    if not user:
        return
    store, sessions = data.current_store(), get_session_store()
    from deeptutor.services.workspace.context import workspace_context
    from deeptutor.services.workspace import get_content_workspace_service
    permitted = {"", *[r["workspace_id"] for r in get_content_workspace_service().list_workspaces()]}
    states = await asyncio.to_thread(data.knowledge_states, user.username, user.id)
    with store.connect() as db:
        rows = db.execute("SELECT session_id FROM question_jobs WHERE status='queued' ORDER BY updated_at LIMIT 50").fetchall()
    for row in rows:
        try:
            workspace, session_id = data.session_identity(row[0])
            if workspace not in permitted:
                continue
            with workspace_context(workspace):
                await data.sync_session(data.current_store(), get_session_store(), session_id, states["points"], states["catalog_version"])
        except Exception:
            logging.getLogger(__name__).warning("Question classification deferred", exc_info=True)


def install_yijing(app):
    router = APIRouter(prefix="/api/heart/experience", dependencies=[Depends(require_auth)])

    @router.get("/profile")
    def profile(response: Response):
        response.headers["Cache-Control"] = "no-store"
        return data.current_store().profile()

    @router.put("/profile")
    def update_profile(body: ProfileUpdate):
        values = body.model_dump(exclude={"revision"}, exclude_none=True, exclude_unset=True)
        for key in ("nickname", "bio"):
            if key in values:
                values[key] = values[key].strip()
                if any(ord(c) < 32 and c not in "\n" for c in values[key]):
                    raise HTTPException(422, "资料包含无效字符")
        try:
            return data.current_store().save_profile(values, body.revision)
        except ValueError:
            raise HTTPException(409, "设置已在另一处更新，请重新读取后保存") from None

    @router.get("/knowledge")
    async def knowledge(response: Response, tasks: BackgroundTasks, payload: TokenPayload = Depends(require_auth), course_id: str = data.COURSE):
        _course(course_id)
        response.headers["Cache-Control"] = "no-store"
        result = await asyncio.to_thread(data.knowledge_states, payload.username, payload.user_id)
        questions = await _questions()
        for point in result["points"]:
            point["question_count"] = sum(point["id"] in q["knowledge_ids"] for q in questions)
            point["last_question_at"] = max((q["created_at"] for q in questions if point["id"] in q["knowledge_ids"]), default=None)
        tasks.add_task(process_jobs)
        return result

    @router.post("/activity")
    async def heartbeat(body: Heartbeat):
        docs = _course(body.course_id)
        if body.document_id and body.document_id not in {r["document_id"] for r in docs}:
            raise HTTPException(404, "教材不存在或未授权")
        if body.session_id:
            from deeptutor.services.session import get_session_store
            if not await get_session_store().get_session(body.session_id):
                raise HTTPException(404, "会话不存在")
            bound = data.current_store().course_for(body.session_id)
            if bound != body.course_id:
                raise HTTPException(409, "会话尚未绑定该教材")
        if body.practice_session_id:
            if body.session_id or body.kind != "practice":
                raise HTTPException(422,"练习活动上下文无效")
            from .yijing_practice import _load, authorize_set
            await authorize_set(_load(body.practice_session_id))
        if body.knowledge_ids:
            from deeptutor.multi_user.context import get_current_user_or_none
            user=get_current_user_or_none()
            states=await asyncio.to_thread(data.knowledge_states,user.username,user.id)
            if not set(body.knowledge_ids).issubset({p["id"] for p in states["points"]}):
                raise HTTPException(422,"知识点不存在")
        try:
            value=body.model_dump()
            if body.practice_session_id:value["session_id"]="practice:"+body.practice_session_id
            return data.current_store().heartbeat(value)
        except ValueError as exc:
            raise HTTPException(409 if str(exc) == "activity_conflict" else 422, "学习时段无效或重复编号内容冲突") from None

    @router.post("/sessions/{session_id}/course")
    async def bind(session_id: str, tasks: BackgroundTasks):
        _course()
        from deeptutor.services.session import get_session_store
        session = await get_session_store().get_session(session_id)
        if not session or not data.session_visible(get_session_store(), session_id):
            raise HTTPException(404, "会话不存在")
        try:
            data.current_store().bind(session_id, data.COURSE)
        except ValueError:
            raise HTTPException(409, "会话已经绑定其他教材") from None
        data.current_store().enqueue(session_id)
        tasks.add_task(process_jobs)
        return {"course_id": data.COURSE, "session_id": session_id, "classification": "queued"}

    @router.get("/questions")
    async def questions(response: Response, knowledge_id: str | None = None, unclassified: bool = False,
                        offset: int = Query(0, ge=0), limit: int = Query(20, ge=1, le=100)):
        _course()
        response.headers["Cache-Control"] = "no-store"
        rows = await _questions(knowledge_id, unclassified)
        return {"items": rows[offset:offset+limit], "total": len(rows), "offset": offset,
                "next_offset": offset+limit if offset+limit < len(rows) else None}

    @router.put("/sessions/{session_id}/messages/{message_id}/knowledge")
    async def correct(session_id: str, message_id: int, body: LinkUpdate, payload: TokenPayload = Depends(require_auth)):
        _course()
        from deeptutor.services.session import get_session_store
        sessions = get_session_store()
        session = await sessions.get_session(session_id)
        if not session or not data.session_visible(sessions, session_id):
            raise HTTPException(404, "会话不存在")
        message = next((m for m in await sessions.get_messages(session_id) if m["id"] == message_id and m["role"] == "user"), None)
        if not message:
            raise HTTPException(404, "提问不存在")
        states = await asyncio.to_thread(data.knowledge_states, payload.username, payload.user_id)
        if not set(body.knowledge_ids).issubset({p["id"] for p in states["points"]}):
            raise HTTPException(422, "知识点不存在")
        data.current_store().bind(session_id, data.COURSE)
        data.current_store().save_links(session_id, message, data.COURSE, body.knowledge_ids, states["catalog_version"], manual=True)
        return {"saved": True, "provenance": "manual", "knowledge_ids": body.knowledge_ids}

    @router.get("/dashboard")
    async def dashboard(response: Response, tasks: BackgroundTasks, payload: TokenPayload = Depends(require_auth),
                        days: int = Query(30), tz: str = Query("Asia/Shanghai", max_length=60), course_id: str = data.COURSE):
        docs = _course(course_id)
        if days not in (7, 30, 90, 180):
            raise HTTPException(422, "时间范围只能是 7、30、90 或 180 天")
        try:
            ZoneInfo(tz)
        except (ZoneInfoNotFoundError, ValueError):
            raise HTTPException(422, "时区无效") from None
        response.headers["Cache-Control"] = "no-store"
        store = data.current_store()
        states = await asyncio.to_thread(data.knowledge_states, payload.username, payload.user_id)
        activity = store.activity(course_id, days, tz)
        heatmap = store.activity(course_id, 180, tz)
        previous = store.activity(course_id, min(days*2, 360), tz)
        previous_seconds = sum(r["seconds"] for r in previous["days"][:-days])
        questions = await _questions()
        since = time.time()-days*86400
        selected = [q for q in questions if q["created_at"] >= since]
        active_days = [r for r in heatmap["days"] if r["seconds"] > 0]
        streak = 0
        for day in reversed(heatmap["days"]):
            if day["seconds"] <= 0:
                break
            streak += 1
        mastered = sum(p["assessment_status"] == "mastered" for p in states["points"])
        assessed = sum(p["assessment_status"] in ("mastered", "not_mastered") for p in states["points"])
        tasks.add_task(process_jobs)
        return {"course_id": course_id, "state_version": states["state_version"], "catalog_version": states["catalog_version"],
                "catalog_available": states["catalog_available"], "notice": states["notice"], "range_days": days,
                "activity": activity, "heatmap": heatmap, "streak_days": streak, "active_days": len(active_days),
                "comparison": {"previous_seconds": previous_seconds, "change_ratio": (activity["seconds"]-previous_seconds)/previous_seconds if previous_seconds else None},
                "mastery": {"mastered_count": mastered, "assessed_count": assessed,
                            "total_count": len(states["points"]) if states["catalog_available"] else None,
                            "mastery_value": None, "coverage": assessed/len(states["points"]) if states["catalog_available"] and states["points"] else None},
                "question_count": len(selected), "unclassified_count": sum(not q["knowledge_ids"] for q in selected),
                "recent_questions": selected[:5], "documents_count": len(docs),
                "radar": {"axes": [], "status": "insufficient_evidence", "notice": "当前没有具备统一评分依据的能力维度，不生成雷达数值。"},
                "recommendation": {"text": "从一次阅读或一个真实问题开始，让理解慢慢留下足迹。", "action": "textbooks"}}

    app.include_router(router)
    from .yijing_practice import install_practice
    install_practice(app)
