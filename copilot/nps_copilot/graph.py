"""用 LangGraph 跑一轮对话（计划书写的“LangGraph 编排”）：

流程图（`python -m nps_copilot graph` 画成 Mermaid）：

    START → understand ─┬─ dispatch ─┬─ team_plan ─┬─ plan_trip ─┬─ team_review ─┐
                        └─ legacy   ─┴─ finish     └─ finish     ├─ finalize    │
                                                                 └──────◄────────┘

- understand：这一轮开始 + 调度员决定做什么（Session.begin、understand）；
- dispatch / legacy：条件抽取、问答与编辑（Session.prepare_turn），不需要排行程则直接到 finish；
- team_plan：规划 agent 摘软要求并校验翻成引擎旋钮（Session.run_team_plan）；
- plan_trip：确定性行程引擎排行程 + soft-check 判分（Session.run_plan_trip）；
- team_review：审查 agent 针对未达标软要求协商调整（最多 3 轮，条件边回退到 plan_trip 重排）；
- finalize：计算取舍说明、Critic 检查与 Writer 生成说明（Session.run_finalize）；
- finish：写运行日志并存入 LangGraph SQLite 检查点（Session.finish、snapshot）。

每个节点调用 pipeline.py 里同一套步骤函数，评测（直接调 Session.send）与服务跑完全一致的逻辑。
"""
from __future__ import annotations

import os
import sqlite3
import threading
from pathlib import Path
from typing import TypedDict

from .catalog import ROOT
from .pipeline import Reply, Session
from .providers import Provider

DB = Path(os.environ.get("COPILOT_SESSIONS_DB", ROOT / "copilot" / "data" / "sessions.sqlite"))


def enabled() -> bool:
    if os.environ.get("COPILOT_GRAPH") == "0":
        return False
    try:
        import langgraph  # noqa: F401
        import langgraph.checkpoint.sqlite  # noqa: F401
    except ImportError:
        return False
    return True


class TurnState(TypedDict, total=False):
    message: str
    # understand 决定：dispatch / legacy
    route: str
    # 条件边走向：team_plan / plan_trip / team_review / finalize / finish
    next_step: str
    # 这一轮的回复（status、text、question、request、result），给 api.py
    reply: dict
    # 对话状态的存档：每轮 finish 写一次
    snapshot: str


class CopilotGraph:
    """一个 Copilot 服务一个：编好的流程图 + 检查点 + 内存里正在用的会话（重启以后从检查点恢复）"""

    def __init__(self, provider_factory, db: Path = DB):
        from langgraph.checkpoint.sqlite import SqliteSaver
        from langgraph.graph import END, START, StateGraph

        self.provider_factory = provider_factory
        self.live: dict[str, Session] = {}
        # 这一轮的中间结果（调度员的决定、日志、Outcome）：有 Python 对象，不放进检查点
        self.turns: dict[str, dict] = {}
        self.lock = threading.Lock()
        db.parent.mkdir(parents=True, exist_ok=True)
        self.saver = SqliteSaver(sqlite3.connect(str(db), check_same_thread=False))

        graph = StateGraph(TurnState)
        graph.add_node("understand", self._understand)
        graph.add_node("dispatch", self._prepare)
        graph.add_node("legacy", self._prepare)
        graph.add_node("team_plan", self._team_plan)
        graph.add_node("plan_trip", self._plan_trip)
        graph.add_node("team_review", self._team_review)
        graph.add_node("finalize", self._finalize)
        graph.add_node("finish", self._finish)

        graph.add_edge(START, "understand")
        graph.add_conditional_edges("understand", lambda state: state["route"], {"dispatch": "dispatch", "legacy": "legacy"})
        for node in ("dispatch", "legacy"):
            graph.add_conditional_edges(node, lambda state: state["next_step"], {"team_plan": "team_plan", "finish": "finish"})
        graph.add_conditional_edges("team_plan", lambda state: state["next_step"], {"plan_trip": "plan_trip", "finish": "finish"})
        graph.add_conditional_edges(
            "plan_trip",
            lambda state: state["next_step"],
            {"team_review": "team_review", "finalize": "finalize", "finish": "finish"},
        )
        graph.add_conditional_edges(
            "team_review",
            lambda state: state["next_step"],
            {"plan_trip": "plan_trip", "team_review": "team_review", "finalize": "finalize"},
        )
        graph.add_edge("finalize", "finish")
        graph.add_edge("finish", END)
        self.app = graph.compile(checkpointer=self.saver)

    # ---------- 会话 ----------
    def create(self, reference_date: str, writer_model: bool = False) -> Session:
        session = Session(self.provider_factory(), reference_date, writer_model=writer_model)
        self.live[session.id] = session
        return session

    def get(self, session_id: str) -> Session | None:
        """内存里的；不在（Copilot 重启过）就从检查点里最后一次存的状态恢复；都没有是 None"""
        session = self.live.get(session_id)
        if session is not None:
            return session
        state = self.app.get_state(self._config(session_id))
        snapshot = (state.values or {}).get("snapshot") if state else None
        if not snapshot:
            return None
        session = Session.restore(snapshot, self.provider_factory())
        self.live[session_id] = session
        return session

    def send(self, session_id: str, message: str) -> Reply | None:
        session = self.get(session_id)
        if session is None:
            return None
        # 同一个会话一次只跑一轮（同一个人连点两下）
        with self.lock:
            out = self.app.invoke({"message": message}, self._config(session_id))
        reply = out["reply"]
        return Reply(reply["status"], reply["text"], reply.get("question"), reply.get("request"), reply.get("result"), reply.get("trace", {}))

    def mermaid(self) -> str:
        return self.app.get_graph().draw_mermaid()

    # ---------- 节点 ----------
    @staticmethod
    def _config(session_id: str) -> dict:
        return {"configurable": {"thread_id": session_id}}

    @staticmethod
    def _id(config) -> str:
        return config["configurable"]["thread_id"]

    def _understand(self, state: TurnState, config) -> TurnState:
        session_id = self._id(config)
        session = self.live[session_id]
        turn = session.begin(state["message"])
        plan = session.understand(state["message"], turn)
        self.turns[session_id] = {"turn": turn, "plan": plan}
        return {"route": "dispatch" if plan is not None else "legacy"}

    def _prepare(self, state: TurnState, config) -> TurnState:
        session_id = self._id(config)
        session = self.live[session_id]
        current = self.turns[session_id]
        ctx = session.prepare_turn(current["plan"], state["message"], current["turn"])
        current["ctx"] = ctx
        if ctx.get("reply") is not None:
            current["reply"] = ctx["reply"]
            return {"next_step": "finish"}
        return {"next_step": "team_plan"}

    def _team_plan(self, state: TurnState, config) -> TurnState:
        session_id = self._id(config)
        session = self.live[session_id]
        current = self.turns[session_id]
        ctx = current["ctx"]
        session.run_team_plan(ctx)
        if ctx.get("reply") is not None:
            current["reply"] = ctx["reply"]
            return {"next_step": "finish"}
        return {"next_step": "plan_trip"}

    def _plan_trip(self, state: TurnState, config) -> TurnState:
        session_id = self._id(config)
        session = self.live[session_id]
        current = self.turns[session_id]
        ctx = current["ctx"]
        session.run_plan_trip(ctx)
        if ctx.get("reply") is not None:
            current["reply"] = ctx["reply"]
            return {"next_step": "finish"}
        return {"next_step": "team_review" if session.needs_team_review(ctx) else "finalize"}

    def _team_review(self, state: TurnState, config) -> TurnState:
        session_id = self._id(config)
        session = self.live[session_id]
        current = self.turns[session_id]
        ctx = current["ctx"]
        session.run_team_review(ctx)
        if ctx.get("review_trial") is not None:
            return {"next_step": "plan_trip"}
        if session.needs_team_review(ctx):
            return {"next_step": "team_review"}
        return {"next_step": "finalize"}

    def _finalize(self, state: TurnState, config) -> TurnState:
        session_id = self._id(config)
        session = self.live[session_id]
        current = self.turns[session_id]
        ctx = current["ctx"]
        session.run_finalize(ctx)
        current["reply"] = ctx["reply"]
        return {}

    def _finish(self, state: TurnState, config) -> TurnState:
        session_id = self._id(config)
        session = self.live[session_id]
        current = self.turns.pop(session_id)
        reply = session.finish(current["reply"], current["turn"])
        return {
            "reply": {"status": reply.status, "text": reply.text, "question": reply.question,
                      "request": reply.request, "result": reply.result, "trace": reply.trace},
            "snapshot": session.snapshot(),
        }


def build(provider_factory) -> CopilotGraph | None:
    return CopilotGraph(provider_factory) if enabled() else None


def default_graph(provider: Provider | None = None) -> CopilotGraph:
    """命令行画图用：不连模型"""
    from .providers import ScriptedProvider

    return CopilotGraph(lambda: provider or ScriptedProvider([]), db=Path(os.environ.get("COPILOT_SESSIONS_DB", ":memory:")))
