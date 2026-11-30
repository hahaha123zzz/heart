"""Durable practice sets around existing scoped question bank and conservative grader."""
from __future__ import annotations
import asyncio
from hashlib import sha256
import json
import time
from uuid import uuid4
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from deeptutor.api.routers.auth import require_auth
from .yijing_store import current_store, COURSE


class CreateSet(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request_id: str = Field(min_length=16, max_length=80)
    question_ids: list[str] = Field(min_length=1,max_length=30)
    mode: Literal["practice","test"] = "practice"


class Draft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = Field(ge=0)
    answers: dict[str,str] = Field(max_length=30)


class SubmitSet(Draft):
    request_id: str = Field(min_length=16, max_length=80)


def digest(value):
    return sha256(json.dumps(value,sort_keys=True,ensure_ascii=False).encode()).hexdigest()


def question_version(value):
    return digest({key:value.get(key) for key in ("id","question","question_type","options","correct_answer","explanation","key_verified","material_id","knowledge_id")})


def _load(session_id):
    with current_store().connect() as db:
        row=db.execute("SELECT * FROM practice_sessions WHERE id=?",(session_id,)).fetchone()
    if not row: raise HTTPException(404,"练习记录不存在")
    result=dict(row)
    for key in ("questions","answers","results"): result[key]=json.loads(result[key])
    return result


def public(row, *, active_seconds=None, measure=True):
    value=dict(row)
    value.pop("request_id",None)
    value["active_seconds"] = current_store().activity_total("practice:"+value["id"]) if measure else active_seconds
    # All answer/rubric fields are removed server-side until the whole set ends.
    if value["status"] != "completed":
        value["questions"]=[{k:v for k,v in q.items() if k not in {"correct_answer","explanation","key_verified"}} for q in value["questions"]]
        value["results"]=[]
    confirmed=[r for r in value["results"] if r["confirmed"] and r["correct"] is not None]
    value["summary"]={"questions":len(value["questions"]),"answered":sum(bool(a.strip()) for a in value["answers"].values()),
        "confirmed_count":len(confirmed),"correct_count":sum(r["correct"] for r in confirmed),
        "pending_count":sum(not r["confirmed"] for r in value["results"]),
        "accuracy":sum(r["correct"] for r in confirmed)/len(confirmed) if confirmed else None}
    return value


async def visible_entries(*, all_workspaces=True):
    if all_workspaces:
        from deeptutor.services.workspace.navigation import read_workspace_indexes
        async def read():
            return await visible_entries(all_workspaces=False)
        rows, unavailable = await read_workspace_indexes(read)
        if unavailable:
            raise HTTPException(503, "部分学习空间暂不可用，请稍后重新读取完整题库")
        return rows
    from .yijing_api import _course
    docs=_course()
    from deeptutor.services.session import get_sqlite_session_store
    store=get_sqlite_session_store()
    # Existing question table is authoritative. Restrict to authorised material,
    # explicit course-bound conversations, or the owner's manual imports.
    from deeptutor.services.practice.storage import PracticeStore
    practice=PracticeStore(store.db_path)
    material_ids={r["version"][:16] for r in docs}
    with store._connect() as db:
        ids=[r[0] for r in db.execute("SELECT id FROM notebook_entries ORDER BY created_at DESC,id DESC")]
    result=[]
    for entry_id in ids:
        if not practice.is_visible(entry_id): continue
        entry=await store.get_notebook_entry(entry_id)
        if entry and (entry.get("material_id") in material_ids or current_store().course_for(entry.get("session_id"))==COURSE):
            # Explicit imported answer keys are user-supplied grading references;
            # unreviewed generated keys remain provisional even if they match.
            from deeptutor.services.workspace.context import current_workspace_id
            result.append({"id":f"{current_workspace_id()}~{entry_id}","native_question_id":entry_id,
                "content_workspace_id":current_workspace_id(),"question":entry["question"],"question_type":entry["question_type"],
                "options":entry.get("options",{}),"correct_answer":entry.get("correct_answer",""),
                "explanation":entry.get("explanation",""),"knowledge_id":entry.get("knowledge_point_id",""),
                "material_id":entry.get("material_id",""),"material_title":entry.get("material_title",""),
                "source_session_id":entry.get("session_id"),"origin_type":entry.get("origin_type",""),
                "key_verified":entry.get("origin_type")=="external_import"})
    return result


def _validated_answers(row, answers):
    if not set(answers).issubset({str(q["id"]) for q in row["questions"]}) or any(len(v)>20000 for v in answers.values()):
        raise HTTPException(422,"答案不属于当前练习或内容过长")
    return answers


async def authorize_set(row):
    entries={q["id"]:q for q in await visible_entries()}
    for question in row["questions"]:
        current=entries.get(question["id"])
        if not current: raise HTTPException(404,"原题不存在或已失去访问权限")
        if question_version(current)!=question_version(question): raise HTTPException(409,"题目或答案版本已变化，请重新开始练习")


def install_practice(app):
    router=APIRouter(prefix="/api/heart/experience/practice",dependencies=[Depends(require_auth)])

    @router.get("/questions")
    async def bank(knowledge_id: str = "", offset:int=Query(0,ge=0),limit:int=Query(20,ge=1,le=100)):
        rows=await visible_entries()
        if knowledge_id: rows=[q for q in rows if q["knowledge_id"]==knowledge_id]
        return {"items":[{k:v for k,v in q.items() if k not in {"correct_answer","explanation","key_verified"}} for q in rows[offset:offset+limit]],
                "total":len(rows),"offset":offset,"next_offset":offset+limit if offset+limit<len(rows) else None}

    @router.post("/sessions")
    async def create(body:CreateSet):
        if len(set(body.question_ids))!=len(body.question_ids): raise HTTPException(422,"不能重复选择同一题目")
        entries={q["id"]:q for q in await visible_entries()}
        if not set(body.question_ids).issubset(entries): raise HTTPException(404,"题目不存在或未授权")
        store=current_store()
        with store.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            existing=db.execute("SELECT id,mode,questions FROM practice_sessions WHERE request_id=?",(body.request_id,)).fetchone()
            if existing:
                if existing["mode"]!=body.mode or [q["id"] for q in json.loads(existing["questions"])]!=body.question_ids: raise HTTPException(409,"重复编号对应其他练习")
                session_id=existing["id"]
            else:
                session_id=uuid4().hex; now=time.time()
                db.execute("INSERT INTO practice_sessions(id,request_id,course_id,mode,status,questions,created_at,updated_at) VALUES(?,?,?,?,'active',?,?,?)",
                    (session_id,body.request_id,COURSE,body.mode,json.dumps([entries[i] for i in body.question_ids],ensure_ascii=False),now,now))
        return public(_load(session_id))

    @router.get("/sessions")
    async def history(offset:int=Query(0,ge=0),limit:int=Query(20,ge=1,le=100)):
        from .yijing_api import _course
        _course()
        visible={q["id"] for q in await visible_entries()}
        with current_store().connect() as db:
            ids=[r[0] for r in db.execute("SELECT id FROM practice_sessions ORDER BY updated_at DESC")]
        rows=[_load(s) for s in ids]
        rows=[r for r in rows if all(q["id"] in visible for q in r["questions"])]
        return {"items":[public(r) for r in rows[offset:offset+limit]],"total":len(rows),"next_offset":offset+limit if offset+limit<len(rows) else None}

    @router.get("/sessions/{session_id}")
    async def read(session_id:str):
        row=_load(session_id);await authorize_set(row)
        return public(row)

    @router.put("/sessions/{session_id}/draft")
    async def draft(session_id:str,body:Draft):
        row=_load(session_id);await authorize_set(row);answers=_validated_answers(row,body.answers)
        with current_store().connect() as db:
            updated=db.execute("UPDATE practice_sessions SET answers=?,revision=revision+1,updated_at=? WHERE id=? AND revision=? AND status='active'",(json.dumps(answers),time.time(),session_id,body.revision))
            if not updated.rowcount: raise HTTPException(409,"练习已更新或已交卷，请重新读取")
        return public(_load(session_id))

    @router.post("/sessions/{session_id}/submit")
    async def submit(session_id:str,body:SubmitSet):
        row=_load(session_id);await authorize_set(row);answers=_validated_answers(row,body.answers)
        from deeptutor.services.practice.answers import check_answer
        results=[]
        for question in row["questions"]:
            answer=answers.get(str(question["id"]),"")
            correct=check_answer(question,answer) if answer.strip() else None
            verified=correct is not None and question["key_verified"]
            results.append({"question_id":question["id"],"answer":answer,"correct":correct,"confirmed":verified,
                "status":"confirmed" if verified else "provisional" if correct is not None else "pending_assessment",
                "method":"stored_objective_key" if correct is not None else "requires_rubric",
                "notice":"按你导入的客观题答案核对" if verified else "生成答案尚未审核，不计入正式错题与掌握状态" if correct is not None else "暂无可靠评分依据，保留作答等待评估"})
        receipt_hash=digest({"session_id":session_id,"answers":answers})
        active_seconds=current_store().activity_total("practice:"+session_id)
        with current_store().connect() as db:
            db.execute("BEGIN IMMEDIATE")
            old=db.execute("SELECT * FROM practice_receipts WHERE request_id=?",(body.request_id,)).fetchone()
            if old:
                if old["answer_hash"]!=receipt_hash: raise HTTPException(409,"提交编号对应的答案不一致")
                return json.loads(old["result"])
            updated=db.execute("UPDATE practice_sessions SET answers=?,results=?,status='completed',revision=revision+1,updated_at=?,completed_at=? WHERE id=? AND revision=? AND status='active'",(json.dumps(answers),json.dumps(results),time.time(),time.time(),session_id,body.revision))
            if not updated.rowcount: raise HTTPException(409,"练习已交卷或答案版本已变化")
            final=dict(row,answers=answers,results=results,status="completed",revision=body.revision+1,completed_at=time.time())
            output=public(final,active_seconds=active_seconds,measure=False)
            db.execute("INSERT INTO practice_receipts VALUES(?,?,?,?)",(body.request_id,session_id,receipt_hash,json.dumps(output)))
        return output

    @router.get("/mistakes")
    async def mistakes(knowledge_id:str="",offset:int=Query(0,ge=0),limit:int=Query(20,ge=1,le=100)):
        entries={q["id"]:q for q in await visible_entries()}
        with current_store().connect() as db:
            rows=db.execute("SELECT * FROM practice_sessions WHERE status='completed' ORDER BY completed_at DESC").fetchall()
        attempts={}
        for row in rows:
            for result in json.loads(row["results"]):
                q=entries.get(result["question_id"])
                if not q or knowledge_id and q["knowledge_id"]!=knowledge_id: continue
                attempts.setdefault(q["id"],[]).append({**result,"session_id":row["id"],"created_at":row["completed_at"]})
        output=[]
        for key,history in attempts.items():
            wrong=[r for r in history if r["confirmed"] and r["correct"] is False]
            if wrong:
                output.append({"question":entries[key],"history":history,"wrong_count":len(wrong),
                    "status":"reviewed" if history[0]["confirmed"] and history[0]["correct"] is True else "needs_review"})
        return {"items":output[offset:offset+limit],"total":len(output),"next_offset":offset+limit if offset+limit<len(output) else None}

    app.include_router(router)
