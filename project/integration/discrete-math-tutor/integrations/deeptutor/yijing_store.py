"""Additive, account-scoped experience data; never owns Agent/RAG/mastery state.

SQLite follows the existing per-account session store. Schema v1 contains only
profile preferences, measured activity intervals, course bindings and question
classification. No textbook annotations or fabricated historical durations.
"""
from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
from pathlib import Path
import sqlite3
import time
from zoneinfo import ZoneInfo

COURSE = "experimental-psychology-3"
RULE = "literal-kc-v1"


class ExperienceStore:
    def __init__(self, path: Path, workspace_id=""):
        self.path = Path(path)
        self.workspace_id = workspace_id
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS profile (
                  id INTEGER PRIMARY KEY CHECK(id=1), nickname TEXT NOT NULL DEFAULT '',
                  bio TEXT NOT NULL DEFAULT '', preferences TEXT NOT NULL DEFAULT '{}',
                  revision INTEGER NOT NULL DEFAULT 0, updated_at REAL NOT NULL);
                CREATE TABLE IF NOT EXISTS activity (
                  source_key TEXT PRIMARY KEY, activity_id TEXT NOT NULL, device_id TEXT NOT NULL,
                  session_id TEXT NOT NULL, course_id TEXT NOT NULL, kind TEXT NOT NULL,
                  document_id TEXT NOT NULL, knowledge_ids TEXT NOT NULL,
                  started_at REAL NOT NULL, ended_at REAL NOT NULL, received_at REAL NOT NULL);
                CREATE INDEX IF NOT EXISTS activity_scope ON activity(course_id,started_at);
                CREATE TABLE IF NOT EXISTS session_courses (
                  session_id TEXT PRIMARY KEY, course_id TEXT NOT NULL, bound_at REAL NOT NULL);
                CREATE TABLE IF NOT EXISTS question_links (
                  session_id TEXT NOT NULL, message_id INTEGER NOT NULL, course_id TEXT NOT NULL,
                  knowledge_ids TEXT NOT NULL, provenance TEXT NOT NULL, catalog_version TEXT NOT NULL,
                  rule_version TEXT NOT NULL, manual INTEGER NOT NULL DEFAULT 0,
                  content_hash TEXT NOT NULL, updated_at REAL NOT NULL,
                  PRIMARY KEY(session_id,message_id,course_id));
                CREATE TABLE IF NOT EXISTS question_jobs (
                  session_id TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'queued',
                  updated_at REAL NOT NULL);
                CREATE TABLE IF NOT EXISTS practice_sessions (
                  id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE,
                  course_id TEXT NOT NULL, mode TEXT NOT NULL, status TEXT NOT NULL,
                  questions TEXT NOT NULL, answers TEXT NOT NULL DEFAULT '{}',
                  results TEXT NOT NULL DEFAULT '[]', revision INTEGER NOT NULL DEFAULT 0,
                  created_at REAL NOT NULL, updated_at REAL NOT NULL, completed_at REAL);
                CREATE TABLE IF NOT EXISTS practice_receipts (
                  request_id TEXT PRIMARY KEY, session_id TEXT NOT NULL,
                  answer_hash TEXT NOT NULL, result TEXT NOT NULL);
                PRAGMA user_version=1;
            """)

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path, timeout=15)
        db.row_factory = sqlite3.Row
        try:
            with db:
                yield db
        finally:
            db.close()

    def profile(self):
        with self.connect() as db:
            row = db.execute("SELECT * FROM profile WHERE id=1").fetchone()
        return ({"nickname": row["nickname"], "bio": row["bio"],
                 "preferences": json.loads(row["preferences"]), "revision": row["revision"]}
                if row else {"nickname": "", "bio": "", "preferences": {}, "revision": 0})

    def save_profile(self, values, revision):
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            current = db.execute("SELECT * FROM profile WHERE id=1").fetchone()
            if (current["revision"] if current else 0) != revision:
                raise ValueError("profile_conflict")
            before = self.profile() if current else {"nickname": "", "bio": "", "preferences": {}}
            merged = {**before, **values}
            if "preferences" in values:
                merged["preferences"] = {**before["preferences"], **values["preferences"]}
            db.execute("INSERT OR REPLACE INTO profile VALUES(1,?,?,?,?,?)",
                       (merged["nickname"], merged["bio"], json.dumps(merged["preferences"]), revision+1, time.time()))
        return self.profile()

    def bind(self, session_id, course_id):
        session_id = session_key(session_id, self.workspace_id)
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            old = db.execute("SELECT course_id FROM session_courses WHERE session_id=?", (session_id,)).fetchone()
            if old and old[0] != course_id:
                raise ValueError("course_conflict")
            db.execute("INSERT OR IGNORE INTO session_courses VALUES(?,?,?)", (session_id, course_id, time.time()))

    def course_for(self, session_id):
        session_id = session_key(session_id, self.workspace_id)
        with self.connect() as db:
            row = db.execute("SELECT course_id FROM session_courses WHERE session_id=?", (session_id,)).fetchone()
        return row[0] if row else None

    def heartbeat(self, value, now=None):
        """At most 45s, bounded server skew, immutable idempotency key."""
        now = time.time() if now is None else now
        start, end = value["started_at"], value["ended_at"]
        if not (0 < end-start <= 45 and now-120 <= start <= end <= now+5):
            raise ValueError("invalid_interval")
        payload = (value["source_key"], value["activity_id"], value["device_id"], value.get("session_id", ""),
                   value["course_id"], value["kind"], value.get("document_id", ""),
                   json.dumps(sorted(set(value.get("knowledge_ids", [])))), start, end)
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            old = db.execute("SELECT * FROM activity WHERE source_key=?", (payload[0],)).fetchone()
            if old and tuple(old)[:-1] != payload:
                raise ValueError("activity_conflict")
            db.execute("INSERT OR IGNORE INTO activity VALUES(?,?,?,?,?,?,?,?,?,?,?)", (*payload, now))
        return {"accepted": True, "duplicate": bool(old)}

    def activity(self, course_id, days=30, tz="Asia/Shanghai", now=None):
        zone = ZoneInfo(tz)
        now = time.time() if now is None else now
        today = datetime.fromtimestamp(now, zone).date()
        start_day = today - timedelta(days=days-1)
        start = datetime.combine(start_day, datetime.min.time(), zone).timestamp()
        with self.connect() as db:
            rows = db.execute("SELECT started_at,ended_at,kind FROM activity WHERE course_id=? AND ended_at>? AND started_at<=? ORDER BY started_at", (course_id, start, now)).fetchall()
            first = db.execute("SELECT MIN(started_at) FROM activity WHERE course_id=?", (course_id,)).fetchone()[0]
        # Union ALL kinds/devices/tabs before allocating to local calendar days.
        merged = union_intervals([(max(start, r[0]), min(now, r[1])) for r in rows])
        amounts = {str(start_day + timedelta(days=n)): 0.0 for n in range(days)}
        for left, right in merged:
            while left < right:
                local = datetime.fromtimestamp(left, zone)
                midnight = datetime.combine(local.date()+timedelta(days=1), datetime.min.time(), zone).timestamp()
                edge = min(right, midnight)
                amounts[str(local.date())] += edge-left
                left = edge
        return {"days": [{"date": k, "seconds": round(v, 2)} for k, v in amounts.items()],
                "seconds": round(sum(amounts.values()), 2), "tracked_since": first,
                "timezone": tz, "unit": "active_seconds", "method": "visible-focused-recent-input; interval union",
                "has_data": first is not None}

    def enqueue(self, session_id):
        session_id = session_key(session_id, self.workspace_id)
        with self.connect() as db:
            db.execute("INSERT INTO question_jobs VALUES(?,'queued',?) ON CONFLICT(session_id) DO UPDATE SET status='queued',updated_at=excluded.updated_at", (session_id, time.time()))

    def activity_total(self, session_id):
        with self.connect() as db:
            rows=db.execute("SELECT started_at,ended_at FROM activity WHERE course_id=? AND session_id=? ORDER BY started_at",(COURSE,session_id)).fetchall()
        return round(sum(end-start for start,end in union_intervals([(r[0],r[1]) for r in rows])),2) if rows else None

    def save_links(self, session_id, message, course_id, ids, catalog_version, manual=False):
        session_id = session_key(session_id, self.workspace_id)
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            old = db.execute("SELECT manual FROM question_links WHERE session_id=? AND message_id=? AND course_id=?", (session_id, message["id"], course_id)).fetchone()
            if old and old[0] and not manual:
                return
            db.execute("INSERT OR REPLACE INTO question_links VALUES(?,?,?,?,?,?,?,?,?,?)",
                       (session_id, message["id"], course_id, json.dumps(sorted(set(ids))),
                        "manual" if manual else "literal_name_or_alias" if ids else "unclassified",
                        catalog_version, RULE, int(manual), sha256(message["content"].encode()).hexdigest(), time.time()))

    def retire(self, session_id):
        session_id = session_key(session_id, self.workspace_id)
        with self.connect() as db:
            db.execute("DELETE FROM question_links WHERE session_id=?", (session_id,))
            db.execute("DELETE FROM question_jobs WHERE session_id=?", (session_id,))
            db.execute("DELETE FROM session_courses WHERE session_id=?", (session_id,))


def union_intervals(values):
    result = []
    for start, end in sorted(values):
        if end <= start:
            continue
        if result and start <= result[-1][1]:
            result[-1] = (result[-1][0], max(result[-1][1], end))
        else:
            result.append((start, end))
    return result


def classify(text, points):
    """Conservative literal labels only. Classification never changes mastery."""
    owners = {}
    for point in points:
        for name in [point["name"], *point.get("aliases", [])]:
            if isinstance(name, str) and len(name.strip()) >= 2:
                owners.setdefault(name.strip(), set()).add(point["id"])
    return sorted({next(iter(ids)) for name, ids in owners.items() if len(ids) == 1 and name in text})


def current_store():
    from deeptutor.multi_user.paths import get_account_path_service
    from deeptutor.services.workspace.context import current_workspace_id
    return ExperienceStore(get_account_path_service().get_chat_history_db().parent / "yijing.sqlite3", current_workspace_id())


def session_key(session_id, workspace_id=""):
    return json.dumps([workspace_id, session_id], separators=(",", ":"))


def session_identity(key):
    try:
        value = json.loads(key)
        if isinstance(value, list) and len(value) == 2 and all(isinstance(v, str) for v in value):
            return value
    except ValueError:
        pass
    return ["", key]


def session_visible(sessions, session_id):
    """Native get_session includes recycled rows; classification must exclude them."""
    with sessions._connect() as db:
        row = db.execute("SELECT id FROM sessions WHERE id=? AND deleted_at IS NULL", (session_id,)).fetchone()
    return bool(row)


def knowledge_states(owner, user_id):
    """Only published current snapshots can assert mastery; no numeric estimate."""
    from integrations.deeptutor.assessment_intake import confirmed_catalog
    catalog, version = confirmed_catalog()
    confirmed = bool(catalog)
    if not confirmed:
        from knowledge.kc_registry import REGISTRY_PATH
        raw = REGISTRY_PATH.read_bytes()
        record = json.loads(raw)
        catalog = {p["id"]: p for p in record.get("knowledge_components", []) if p.get("status") != "retired"}
        version = sha256(raw).hexdigest()
    from knowledge import student_graph
    graph, bindings, compatible = {}, {}, False
    if confirmed:
        try:
            release, _ = student_graph.release(COURSE)
            bindings, mapping_version, compatible = student_graph.bindings(release)
            graph = {"graph_release_id": release["release_id"], "mapping_version": mapping_version}
        except Exception:
            compatible = False
    points = {}
    if confirmed:
        from integrations.deeptutor.learning_projection import chapter_progress
        for chapter in sorted({p.get("chapter_id") for p in catalog.values() if p.get("chapter_id")}):
            points.update({p["id"]: p for p in chapter_progress(owner, user_id, chapter)["points"]})
    result = []
    for key, point in catalog.items():
        projected = points.get(key, {})
        snapshot = projected.get("snapshot") or {}
        mappings = [m for values in bindings.values() for m in values if m["kc_id"] == key]
        objectives = {m["objective_id"] for m in mappings}
        mapping_status = ("candidate" if not confirmed else "version_unavailable" if not compatible
                          else "unmapped" if not objectives else "ambiguous" if len(objectives) != 1 else "confirmed")
        from integrations.deeptutor.assessment_intake import RULE_VERSION
        current = bool(snapshot) and mapping_status == "confirmed" and snapshot.get("catalog_version") == version and snapshot.get("rule_version") == RULE_VERSION
        if graph:
            current = current and all(snapshot.get(k) == v for k, v in graph.items())
        status = ("mastered" if snapshot.get("assessed_mastered") else "not_mastered") if current else "unassessed"
        row = {"id": key, "knowledge_id": key, "name": point["name"], "aliases": point.get("aliases", []),
               "course_id": COURSE, "chapter_id": point.get("chapter_id"), "section_id": point.get("section_id"),
               "objective_id": next(iter(objectives)) if len(objectives) == 1 else None, "mapping_status": mapping_status,
               "assessment_status": status, "mastery_value": None, "evidence_count": 0,
               "assessed_at": snapshot.get("synced_at") if current else None,
               "catalog_version": version, "mapping_version": graph.get("mapping_version"),
               "graph_release_id": graph.get("graph_release_id"),
               "sync_pending": bool(projected.get("sync_pending")), "sync_blocked": bool(projected.get("sync_blocked")),
               "version_mismatch": bool(snapshot) and not current, "source_refs": point.get("source_refs", []),
               "description": point.get("observable", point.get("description", "")),
               "source_job_id": snapshot.get("job_id") if current else None}
        if current and row["source_job_id"]:
            from integrations.deeptutor.learning_projection import assessment_evidence
            receipt = assessment_evidence(owner, user_id, row["source_job_id"])
            row["evidence_count"] = int(bool(receipt and receipt.get("evidence")))
        row["state_version"] = sha256(json.dumps(row, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
        result.append(row)
    state_version = sha256(json.dumps([p["state_version"] for p in result]).encode()).hexdigest()
    return {"course_id": COURSE, "catalog_available": confirmed, "catalog_version": version,
            "state_version": state_version, "points": result,
            "notice": "" if confirmed else "缺少已确认的完整知识目录，候选知识点尚未审核，不参与掌握统计。"}


async def sync_session(store, sessions, session_id, points, version):
    """Revalidate durable authoritative rows on every job; deleted rows cannot return."""
    session = await sessions.get_session(session_id)
    course = store.course_for(session_id)
    if not session or not session_visible(sessions, session_id) or course != COURSE:
        store.retire(session_id)
        return
    messages = await sessions.get_messages(session_id)
    for message in messages:
        if message.get("role") == "user" and message.get("content", "").strip():
            store.save_links(session_id, message, course, classify(message["content"], points), version)
    with store.connect() as db:
        db.execute("UPDATE question_jobs SET status='completed',updated_at=? WHERE session_id=?", (time.time(), session_key(session_id, store.workspace_id)))


async def prepare_preferences(context):
    """Snapshot explicit preferences per turn, through the existing memory channel."""
    from deeptutor.multi_user.context import get_current_user_or_none
    user = get_current_user_or_none()
    if not user or user.is_admin:
        return
    import asyncio
    if context.config_overrides.get("_yijing_course_id") == COURSE:
        from .yijing_api import _course
        _course(COURSE)
        current_store().bind(context.session_id, COURSE)
    profile = await asyncio.to_thread(current_store().profile)
    from models.interaction_preferences import style_instructions, turn_style_overrides
    values = {k: v for k, v in profile["preferences"].items() if v is not None}
    values.update(turn_style_overrides(context.user_message))
    if not values:
        return
    text = style_instructions(values)
    if "answer_length" in values:
        text += "\n" + ("优先简洁回答。" if values["answer_length"] < .34 else "按需详细解释。" if values["answer_length"] > .66 else "保持适中的回答长度。")
    if "style_suggestions" in values:
        text += "\n" + ("不主动提出风格调整建议。" if values["style_suggestions"] < .34 else "必要时可以询问是否调整讲解风格，不可自行修改长期设置。")
    context.memory_context = (context.memory_context or "") + "\n\n" + text
    context.extension("yijing_preferences").update(revision=profile["revision"], values=values)
