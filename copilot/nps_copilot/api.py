"""HTTP 服务（FastAPI）。装了 langgraph 时一轮对话按 graph.py 的流程图跑，对话状态存在 LangGraph 的检查点里
（copilot/data/sessions.sqlite），Copilot 重启以后用原来的会话 id 接着说；没装就只在内存里，重启就没了。

POST /sessions                   → {"session": "...", "greeting": "..."}
POST /sessions/{id}/messages     {"text": "..."} → 这一轮的回复（status、text、question、request、result）
GET  /health                     → 版本、构建的 commit、提示词版本和 hash、模型、行程引擎能不能用
GET  /tts?text=…&lang=zh-CN       → 这一句的配音（MP3，本机 Kokoro，见 tts.py）；没装模型时 503
GET  /stats?days=7               → 运行日志的统计（和 python -m nps_copilot stats 一样）：按版本的成功率、耗时，按模型的调用、token、花费，
                                   按天的数字、最近 30 轮、读公告的关闭清单状态（网站的后台 /admin 读这个）

放到公网（Hugging Face Spaces）时的护栏在 guard.py：设了 COPILOT_TOKEN 就要请求头 X-Copilot-Token；发一句话、配音按来源限流。
"""
from __future__ import annotations

import datetime as dt
import os
import shutil

import json
import queue
import re
import threading

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel

from . import __version__, alerts_live, data_version, embeddings, feedback, guard, ledger, monitor, publish, snapshot, steps, tts, vectors
from . import graph as graph_module
from .pipeline import VERSION, Session, prompt_hashes
from .plan_client import live_closures
from .providers import ProviderError, chat_provider

app = FastAPI(title="NPS Guide Copilot", version=__version__)
# 计费总账每小时发到 GitHub 一次，线上的后台也看得到（start.cmd 设了；Docker、Space 里没有 git，不设）
if os.environ.get("COPILOT_PUBLISH_USAGE") == "1":
    publish.start_hourly()
# 计费总账（ledger.py）里这个服务的调用记成聊天（读公告时调用的模型也在这里，按聊天算）
os.environ.setdefault("COPILOT_SOURCE", "chat")
sessions: dict[str, Session] = {}
# LangGraph 的流程图和检查点（第一次用到时才建：chat_provider() 配错了也不影响 /health）
_graph: graph_module.CopilotGraph | None = None
_graph_ready = False


def copilot_graph() -> graph_module.CopilotGraph | None:
    global _graph, _graph_ready
    if not _graph_ready:
        _graph = graph_module.build(chat_provider)
        _graph_ready = True
    return _graph


def find_session(session_id: str) -> Session | None:
    graph = copilot_graph()
    return graph.get(session_id) if graph else sessions.get(session_id)


def run_turn(session: Session, text: str):
    graph = copilot_graph()
    return graph.send(session.id, text) if graph else session.send(text)


async def guard_request(request: Request, call_next):
    """口令和限流（guard.py）：口令不对 401；发一句话、配音超了次数 429 + Retry-After"""
    headers = {key.lower(): value for key, value in request.headers.items()}
    path = request.url.path
    if not guard.authorized(path, headers):
        return JSONResponse({"error": "unauthorized"}, status_code=401)
    kind = guard.kind_of(request.method, path)
    if kind:
        wait = guard.limiter.check(kind, guard.client_of(headers, request.client.host if request.client else None))
        if wait is not None:
            return JSONResponse({"error": "rate_limited", "retry_after": wait}, status_code=429, headers={"Retry-After": str(wait)})
    return await call_next(request)


app.middleware("http")(guard_request)


class NewSession(BaseModel):
    reference_date: str | None = None
    writer_model: bool = False


class Message(BaseModel):
    text: str


class Feedback(BaseModel):
    """一条用户反馈（feedback.py）：点的 👍 👎（rating）或者网站看出来的信号（signal），按会话号、第几轮对上运行日志"""
    session: str
    turn: int | None = None
    rating: str | None = None
    reasons: list[str] = []
    note: str = ""
    signal: str | None = None
    detail: str = ""
    said: str = ""
    reply: str = ""


# 启动时先验货：网站导出的资料字段不对、前后对不上，服务直接起不来（报出每一处），不等到聊天时半路出错（snapshot.py）
SNAPSHOT = snapshot.check()

@app.get("/health")
def health() -> dict:
    try:
        provider = chat_provider()
    except ProviderError as error:  # COPILOT_STEP_MODELS 写错、没配 key：照样回 /health，写明是什么错
        return {"version": VERSION, "build": os.environ.get("COPILOT_BUILD_SHA"), "provider": None, "model": None,
                "error": str(error), "prompts": prompt_hashes(), "data": data_version.current(), "plan_tool": "missing"}
    names = lambda item: [getattr(p, "model", p.name) for p in getattr(item, "providers", [item])]  # noqa: E731
    return {
        "version": VERSION,
        "build": os.environ.get("COPILOT_BUILD_SHA"),
        "provider": provider.name,
        "model": getattr(provider, "model", None),
        # 按顺序试的几个模型（前一个出错换下一个）
        "chain": names(getattr(provider, "default", provider)),
        # 单独换了模型的步骤：{步骤: [先试的, 出错再按平常的顺序]}
        "steps": {step: names(item) for step, item in getattr(provider, "steps", {}).items()},
        "prompts": prompt_hashes(),
        # 数据版本：网站数据、给 Copilot 的资料、各地叫法按内容算的 hash（data_version.py）
        "data": data_version.current(),
        # 启动时校验过的数据快照：每份几条
        "snapshot": SNAPSHOT,
        # 现在的公告关闭清单（哪天读的、内容 hash、几条）
        "alerts_data": data_version.alerts_snapshot(live_closures()),
        "plan_tool": "http" if os.environ.get("COPILOT_PLAN_URL") else ("cli" if shutil.which("node") else "missing"),
        # 讲解版的配音：本机 Kokoro 能不能用
        "tts": "kokoro" if tts.available() else None,
        # 放到公网时有没有设口令（不显示口令本身）
        "auth": bool(guard.token()),
        # 一轮对话怎么跑：LangGraph（对话存档，重启不丢）还是直接调
        "graph": "langgraph" if graph_module.enabled() else None,
        # 回答问题前怎么找资料：bm25 / vector / hybrid（只报设置，不查数据库：后台每 30 秒问一次，会让 Neon 一直醒着）
        "retrieval": vectors.mode(),
        "embed_model": (os.environ.get("COPILOT_EMBED_MODEL") or embeddings.DEFAULT_MODEL) if vectors.mode() != "bm25" else None,
    }


@app.get("/tts")
def speak(text: str, lang: str = "zh-CN", voice: str | None = None) -> Response:
    text = text.strip()
    if not text:
        raise HTTPException(400, "empty")
    if not tts.available():
        raise HTTPException(503, "tts_unavailable")
    try:
        audio = tts.synthesize(text, lang, voice)
    except Exception as error:  # 模型出错（声音名字写错之类）：网站退回浏览器的声音
        raise HTTPException(500, f"tts_failed: {error}") from error
    # 同一句话的配音不会变：浏览器可以一直缓存
    return Response(audio, media_type="audio/mpeg", headers={"Cache-Control": "public, max-age=31536000, immutable"})


@app.get("/stats")
def stats(days: int = 7) -> dict:
    days = max(1, min(days, 90))
    rows = monitor.load(days)
    fb_events = feedback.load(days)
    return {"days": days, "versions": monitor.summarize(rows), "usage": monitor.usage(rows), "daily": monitor.daily(rows),
            "recent": monitor.recent(rows), "alerts": alerts_live.status(),
            # 用户反馈（12-04）：按版本的 👍 👎、信号，最近几条和评测题草稿
            "feedback": feedback.summary(rows, fb_events),
            # SLO 健康与告警检查
            "slo": monitor.check_slo(rows, fb_events),
            # 计费总账：这台机器上所有调用（聊天、评测、裁判……），后台再加上每晚 GitHub 上读公告的那一份
            "billing": {**monitor.billing(ledger.load(days)), "machine": ledger.machine()}}


@app.post("/feedback")
def post_feedback(body: Feedback) -> dict:
    """用户反馈：👍 👎（点踩带原因）或者网站看出来的信号。不调模型，只写进反馈日志"""
    event = feedback.record(body.model_dump())
    if event is None:
        raise HTTPException(400, "bad_feedback")
    return {"ok": True}


@app.post("/sessions")
def create(body: NewSession) -> dict:
    graph = copilot_graph()
    reference = body.reference_date or dt.date.today().isoformat()
    if graph:
        session = graph.create(reference, writer_model=body.writer_model)
    else:
        session = Session(chat_provider(), reference, writer_model=body.writer_model)
        sessions[session.id] = session
    return {"session": session.id, "greeting": "说说你的行程：想去哪、什么时候、玩几天、从哪飞。"}


def reply_body(reply) -> dict:
    # steps：这一轮谁做了什么（调度员、search agent、规划 agent、行程引擎、审查 agent……），网站在回复下面列出来（11-23）
    zh = bool(re.search(r"[一-鿿]", reply.text or ""))
    # turn：第几轮，网站的 👍 👎 按它对上运行日志里的这一轮（12-04）
    return {"status": reply.status, "text": reply.text, "question": reply.question, "request": reply.request, "result": reply.result,
            "steps": steps.steps(reply.trace or {}, zh), "turn": (reply.trace or {}).get("turn")}


def _guard_blocked_reply(text: str, rule: str) -> dict:
    zh = bool(re.search(r"[\u4e00-\u9fff]", text or ""))
    msg = (
        "检测到疑似提示词注入或越权指令，已由安全护栏拦截。请直接告诉我你想去的国家公园、出行日期、天数与出发机场。"
        if zh
        else "This request triggered our prompt-injection safety guardrail. Please share your national park destination, dates, trip length, and departure airport."
    )
    return {
        "status": "needs_input",
        "text": msg,
        "question": {"kind": "parks", "text": msg, "options": []},
        "request": None,
        "result": None,
        "steps": [],
        "turn": None,
        "guard_blocked": rule,
    }


@app.post("/sessions/{session_id}/messages")
def send(session_id: str, body: Message, stream: bool = False):
    """stream=1：边做边报，一行一个 JSON（NDJSON）：{"type": "progress", "step": …} 若干行，最后一行 {"type": "reply", …}
    （出错是 {"type": "error", "status": 503, "detail": …}）。网站的对话框按这些步骤显示进度"""
    session = find_session(session_id)
    if session is None:
        raise HTTPException(404, "没有这个会话")
    if guard.injection_guard_enabled() and (rule := guard.detect_injection(body.text)):
        monitor.log_guard_block(session_id, body.text, rule, VERSION)
        blocked = _guard_blocked_reply(body.text, rule)
        if not stream:
            return blocked

        def blocked_stream():
            yield json.dumps({"type": "reply", **blocked}, ensure_ascii=False) + "\n"

        return StreamingResponse(blocked_stream(), media_type="application/x-ndjson", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})
    # 这句是在纠正上一轮（“不对，我说的是……”）：给上一轮记一条反馈（不影响这一轮怎么答）
    try:
        feedback.note_correction(session_id, session.turn, body.text)
    except OSError:
        pass
    if not stream:
        try:
            reply = run_turn(session, body.text)
        except ProviderError as error:
            raise HTTPException(503, str(error)) from error
        return reply_body(reply)

    events: queue.Queue = queue.Queue()

    def run() -> None:
        session.progress = lambda event: events.put({"type": "progress", **event})
        try:
            events.put({"type": "reply", **reply_body(run_turn(session, body.text))})
        except ProviderError as error:
            events.put({"type": "error", "status": 503, "detail": str(error)})
        except Exception as error:  # 别的错误也要告诉网站，不然对话框一直转
            events.put({"type": "error", "status": 500, "detail": str(error)})
        finally:
            session.progress = None
            events.put(None)

    threading.Thread(target=run, daemon=True).start()

    def lines():
        while (event := events.get()) is not None:
            yield json.dumps(event, ensure_ascii=False, default=str) + "\n"

    return StreamingResponse(lines(), media_type="application/x-ndjson", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})
