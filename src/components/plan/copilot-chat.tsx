"use client";

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { CommonsImage } from "@/components/commons-image";
import { IconArrowDown, IconArrowUp, IconCheck, IconClose } from "@/components/icons";
import type { HeaderPhoto } from "@/components/site/page-header";
import { fill } from "@/i18n/format";
import { noteCopilotApplied, sendFeedback, type FeedbackReason } from "@/lib/copilot/feedback";
import { replyBlocks, type DayBlock, type ReplyBlock } from "@/lib/copilot/reply-blocks";
import { useTrip, type Trip } from "@/lib/trip-store";
import { dayColor } from "./day-colors";
import type { PlannerText } from "./types";

/**
 * 行程页的对话框：用一句话说需求，Copilot（AI 模型 + 网站的排行程引擎）追问、排出行程，行程原样放进下面的行程页，
 * 之后还能接着说“第二天轻松一点”“第三晚住 Jackson”。经 /api/copilot/chat 中转。
 * 11-20 改版：放在行程页最上面当首屏（大照片做底），一直显示：还在确认 Copilot 开没开时写“正在唤醒”，连不上就写“暂时用不了”。
 * 11-27 改版（仓库主人：规划行程时 ChatGPT 的交互最好，照着学）：
 * - 还没开始时是首屏（大标题 + 输入框 + 几句例子）；一开始说话就变成对话：上面一条细标题和“新对话”，中间一栏对话可以滚动，输入框在下面；
 * - 回复按块排版（reply-blocks.ts）：每天一段路线（出发、各站的时间、住哪），列表、小标题分开，不再是一大段字；
 * - 新的回复一块一块出来（像 ChatGPT 边写边出），出完才显示选项、按钮；系统设了“减少动画”的一下子全出来；
 * - 等回复时写着真实做到哪一步、用了几秒；回复下面一行写这一轮哪几个角色做了事（点开看每一步），模型做的是金点；
 * - 追问的选项放在这条回复里面，带编号（直接打“2”也行）；排好以后给几句接着说的例子；
 * - 每条回复能复制；等回复时发送键变成“停止”；往上翻了，右下角出“回到最新”；出错了能“再试一次”
 */
interface Question {
  kind: string;
  text: string;
  /** 选公园、机场的是 {zh, en}；选节奏这类是 {label, note}（已经按对话的语言写好） */
  options?: { zh?: string; en?: string; label?: string; note?: string }[];
}

/** 这一轮谁做了什么（Copilot 的 steps，11-23）：调度员、search agent、规划 agent、行程引擎、审查 agent…… */
interface AgentStep {
  who: string;
  text: string;
  /** 这一步调了模型（不然是确定的代码） */
  model: boolean;
}

interface Message {
  id: number;
  /** note：网站自己说的一句（停下了、出错了），不存、不算对话 */
  role: "user" | "copilot" | "note";
  text: string;
  question?: Question | null;
  steps?: AgentStep[];
  /** 这一句排出了新的行程，已经放进行程页 */
  applied?: boolean;
  planned?: boolean;
  /** 这一轮用了多少毫秒 */
  ms?: number;
  /** 刚到的回复：一块一块出来；恢复出来的旧对话直接全显示 */
  fresh?: boolean;
  /** 出错的 note：可以再试一次 */
  retry?: string;
  /** Copilot 的会话号和第几轮：👍 👎 按它对上 Copilot 日志里的这一轮（12-04；恢复出来的旧对话没有，不显示 👍 👎） */
  session?: string;
  turn?: number | null;
  /** 用户这一轮说的话（反馈里带上） */
  said?: string;
}

/** Copilot 边做边报的一步（真实的步骤，不是按时间假装走进度） */
type Step = "understand" | "read" | "alerts" | "plan" | "write" | "answer";
interface Conditions {
  parks: string[];
  parkCodes: string[];
  startDate?: string | null;
  month?: number | null;
  days?: number | null;
  origin?: string | null;
}
interface Progress {
  steps: Step[];
  conditions?: Conditions;
  started: number;
  /** 最近一步是什么时候报的 */
  at?: number;
  /** 回复到了：车开到头 */
  done?: boolean;
}

function persistChat(sessionId: string | null, messages: Message[]) {
  void fetch("/api/me/chat", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sessionId,
      messages: messages.filter((message) => message.role !== "note").map((message) => ({ role: message.role, text: message.text })),
    }),
  }).catch(() => undefined);
}

interface ChatReply {
  session: string;
  status: "needs_input" | "planned" | "error";
  text: string;
  question: Question | null;
  steps?: AgentStep[];
  trip: Trip | null;
  turn?: number | null;
}

type ChatText = PlannerText["plan"]["copilot"];

let nextId = 1;
const newId = () => nextId++;

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** 手机宽度：输入框的提示换成短的（长的一句在窄屏上折成三行） */
const NARROW = "(max-width: 639px)";
const subscribeNarrow = (callback: () => void) => {
  const query = window.matchMedia(NARROW);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
};
const useNarrow = () => useSyncExternalStore(subscribeNarrow, () => window.matchMedia(NARROW).matches, () => false);

export function CopilotChat({
  text,
  english,
  onTrip,
  photo,
}: {
  text: PlannerText;
  english: boolean;
  /** 排出了行程：放进行程页；返回 false 表示用户不想换掉现在的行程 */
  onTrip: (trip: Trip) => boolean;
  /** 首屏的底图（行程里第一座公园的首图） */
  photo?: HeaderPhoto;
}) {
  const t = text.plan.copilot;
  const [available, setAvailable] = useState<boolean | null>(null);
  const trip = useTrip();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  // 从首页搜索框、“照这句话排”过来的（?q=一句话）：先填进输入框，等用户按发送（Copilot 可能还在唤醒）
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q")?.trim();
    if (!q) return;
    const timer = setTimeout(() => setDraft(q.slice(0, 2000)));
    return () => clearTimeout(timer);
  }, []);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  // 最新那条回复还在一块一块地出：出完才显示选项、接着说的例子
  const [revealing, setRevealing] = useState<number | null>(null);
  const session = useRef<string | null>(null);
  // 上一次放进行程页的行程：只是回答问题、条件没变时不重新放（免得冲掉用户手动调整的）
  const lastTrip = useRef<string | null>(null);
  const sectionRef = useRef<HTMLElement>(null);
  /** 底部的输入条：它有多高写进 --copilot-dock，行程页别的浮条（“新加的景点还没排进行程”）垫在它上面，不重叠 */
  const dockRef = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const dockInput = useRef<HTMLTextAreaElement>(null);
  const abort = useRef<AbortController | null>(null);
  // 12-01：对话不再关在一个能滚动的小框里，跟着整页往下排；发出一句话，把这句话滚到屏幕上方（ChatGPT 的做法），回复在下面接着出
  const pinId = useRef<number | null>(null);
  // 往下翻到行程里了（对话框整个在屏幕上方）：底部出一条随时能接着说的输入条
  const [offscreen, setOffscreen] = useState(false);
  const offscreenRef = useRef(false);
  // 在输入条那里说的，回复到了先在输入条上面出一张小卡片（这一条的 id）
  const [notice, setNotice] = useState<number | null>(null);
  // 前面的对话默认收起来，只留最近几条
  const [showEarlier, setShowEarlier] = useState(false);
  const narrow = useNarrow();

  useEffect(() => {
    // 网站这边最多等 30 秒；Modal 冷启动偶尔更久，没连上就隔 10 秒再问，一共问 4 次（约 1 分半）才说“暂时用不了”
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = (left: number) =>
      fetch("/api/copilot/chat")
        .then((response) => response.json())
        .then((health: { available: boolean }) => health.available)
        .catch(() => false)
        .then((ok) => {
          if (!alive) return;
          if (ok || left <= 1) setAvailable(ok);
          else timer = setTimeout(() => void check(left - 1), 10_000);
        });
    void check(4);
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    let cancel = false;
    fetch("/api/me/chat")
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { sessionId?: string | null; messages?: { role: "user" | "copilot"; text: string }[] } | null) => {
        // 已经开始新的对话了（会话号有了）就不再接上次的
        if (cancel || !data?.messages?.length || session.current !== null) return;
        const restored = data.messages.map((message) => ({ id: newId(), role: message.role, text: message.text }));
        session.current = data.sessionId ?? null;
        setMessages((current) => (current.length ? current : restored));
      })
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, []);

  useLayoutEffect(() => {
    const id = pinId.current;
    if (id === null) return;
    pinId.current = null;
    document.getElementById(`chat-msg-${id}`)?.scrollIntoView({ block: "start", behavior: reducedMotion() ? "auto" : "smooth" });
  }, [messages]);

  useEffect(() => {
    const element = sectionRef.current;
    if (!element) return;
    // 对话框整个滚出屏幕上方才算“翻到行程里了”；页头盖住的那一条不算看得见
    const observer = new IntersectionObserver(
      ([entry]) => {
        const away = !entry.isIntersecting && entry.boundingClientRect.top < 0;
        offscreenRef.current = away;
        setOffscreen(away);
        if (!away) setNotice(null);
      },
      { rootMargin: "-72px 0px 0px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Copilot 回了一句以后存一次（只存回复以后的，不存恢复出来的）
  const saveAfterRender = useRef(false);
  useEffect(() => {
    if (!saveAfterRender.current) return;
    saveAfterRender.current = false;
    persistChat(session.current, messages);
  }, [messages]);

  // 输入框跟着字数长高，最多八行左右（底部的输入条最多五行），再多就在框里滚
  useLayoutEffect(() => {
    for (const [box, max] of [
      [input.current, 208],
      [dockInput.current, 128],
    ] as const) {
      if (!box) continue;
      box.style.height = "auto";
      box.style.height = `${Math.min(box.scrollHeight, max)}px`;
    }
  }, [draft, offscreen]);

  const send = async (said: string) => {
    const message = said.trim();
    if (!message || busy || !available) return;
    const userId = newId();
    // 在对话框里说的才滚动；在底部输入条说的，人还在看行程，不动
    if (!offscreenRef.current) pinId.current = userId;
    setNotice(null);
    setMessages((current) => [...current.filter((item) => !item.retry), { id: userId, role: "user", text: message }]);
    setDraft("");
    setBusy(true);
    setRevealing(null);
    const started = Date.now();
    setProgress({ steps: [], started });
    const controller = new AbortController();
    abort.current = controller;
    const note = (textOf: string, retry?: string, kind?: string) => {
      const id = newId();
      // 网页这边出错、连不上、被限流：记一条信号（连不上的时候多半也送不到，算了）
      if (kind && session.current) void sendFeedback({ session: session.current, signal: "client_error", detail: kind, said: message });
      if (offscreenRef.current) setNotice(id);
      setMessages((current) => [...current, { id, role: "note", text: textOf, ...(retry ? { retry } : {}) }]);
    };
    try {
      const response = await fetch("/api/copilot/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: message, session: session.current, stream: true }),
        signal: controller.signal,
      });
      let reply: (ChatReply & { error?: string; retryAfter?: number }) | null = null;
      if (response.ok && response.headers.get("Content-Type")?.includes("ndjson") && response.body) {
        // 边做边报：一行一个 JSON，进度一到就显示，最后一行是这一轮的回复
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.trim()) continue;
            const event = JSON.parse(line) as { type: string; step?: Step; conditions?: Conditions } & ChatReply & { error?: string };
            if (event.type === "progress" && event.step) {
              const step = event.step;
              setProgress((current) =>
                current
                  ? current.steps.includes(step)
                    ? { ...current, conditions: event.conditions ?? current.conditions }
                    : { ...current, steps: [...current.steps, step], at: Date.now(), conditions: event.conditions ?? current.conditions }
                  : current,
              );
            } else if (event.type === "reply") reply = event;
            else if (event.type === "error") reply = { ...event, error: event.error ?? "copilot" };
          }
        }
      } else reply = (await response.json()) as ChatReply & { error?: string };
      if (!response.ok || !reply || reply.error) {
        note(
          reply?.error === "offline" ? t.offline : reply?.error === "rate_limited" ? fill(t.rateLimited, { n: reply.retryAfter ?? 60 }) : t.error,
          message,
          reply?.error ?? `http_${response.status}`,
        );
        return;
      }
      // 车开到终点、帐篷亮起来，再换成回复
      setProgress((current) => (current ? { ...current, done: true } : current));
      await new Promise((resolve) => setTimeout(resolve, reducedMotion() ? 0 : 500));
      session.current = reply.session;
      let applied = false;
      if (reply.trip) {
        const key = JSON.stringify(reply.trip);
        if (key !== lastTrip.current && onTrip(reply.trip)) {
          lastTrip.current = key;
          applied = true;
          // 之后十几分钟里用户自己改行程，算一条“排得不合心意”的信号
          noteCopilotApplied(reply.session, reply.turn ?? null, message);
        }
      }
      const saved = reply;
      const id = newId();
      // 存进 Neon 在下面的 effect 里做：setState 的更新函数要保持“纯”，React 可能跑两遍
      saveAfterRender.current = true;
      setRevealing(id);
      if (offscreenRef.current) setNotice(id);
      setMessages((current) => [
        ...current,
        {
          id,
          role: "copilot" as const,
          text: saved.text,
          question: saved.question,
          steps: saved.steps,
          applied,
          planned: saved.status === "planned",
          ms: Date.now() - started,
          fresh: true,
          session: saved.session,
          turn: saved.turn ?? null,
          said: message,
        },
      ]);
    } catch {
      if (controller.signal.aborted) note(t.stopped);
      else note(t.offline, message, "network");
    } finally {
      abort.current = null;
      setBusy(false);
      setProgress(null);
    }
  };

  const retry = (said: string) => {
    if (session.current) void sendFeedback({ session: session.current, signal: "retry", said });
    // 把出错那句的原话拿掉再发一遍（send 会重新加上）
    setMessages((current) => {
      let lastUser = -1;
      current.forEach((item, index) => {
        if (item.role === "user" && item.text === said) lastUser = index;
      });
      return current.filter((item, index) => index !== lastUser && !item.retry);
    });
    void send(said);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) abort.current?.abort();
    else void send(draft);
  };
  const restart = () => {
    abort.current?.abort();
    session.current = null;
    lastTrip.current = null;
    setMessages([]);
    setRevealing(null);
    setNotice(null);
    setShowEarlier(false);
    input.current?.focus();
  };

  const lastCopilot = [...messages].reverse().find((message) => message.role === "copilot");
  const last = messages.at(-1);
  const settled = !busy && last?.role === "copilot" && revealing !== last.id;
  // Copilot 还在追问、这次对话还没排出行程，下面显示的却是以前的行程：说一声，免得当成排错了（11-05 仓库主人就误会了）
  const oldTripBelow =
    settled &&
    Boolean(last?.question) &&
    !messages.some((message) => message.applied) &&
    (trip.pool.length > 0 || trip.days.some((day) => day.length > 0));

  const status = available === null ? t.waking : available === false ? t.unavailable : null;
  const chatting = messages.length > 0;
  const hasTrip = trip.days.some((day) => day.length > 0);
  // 前面的对话收起来：只留最近一问一答（加上中间的提示）
  const hiddenCount = showEarlier ? 0 : Math.max(0, messages.length - RECENT);
  const visible = messages.slice(hiddenCount);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // 回车发送，Shift + 回车换行；输入法正在选字时的回车不算
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (!busy) void send(draft);
    }
  };
  const sendButton = (size: string) =>
    busy ? (
      <button
        type="submit"
        aria-label={t.stop}
        title={t.stop}
        className={`flex ${size} shrink-0 items-center justify-center border border-white/40 text-white transition-colors hover:border-clay-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-clay-600`}
      >
        <i aria-hidden className="block size-3 bg-current" />
      </button>
    ) : (
      <button
        type="submit"
        aria-label={t.send}
        title={t.send}
        disabled={!draft.trim() || !available}
        className={`flex ${size} shrink-0 items-center justify-center bg-gold text-on-gold transition-[background-color,opacity] hover:bg-gold-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-clay-600 disabled:opacity-35`}
      >
        <IconArrowUp className="text-lg" />
      </button>
    );

  // 还没开始时：白底的输入框（和首页的搜索框一样）；对话里：深色的输入框，和这一页一个颜色
  const composer = (
    <form onSubmit={submit} className={`w-full ${chatting ? "" : "mt-10"}`}>
      <div
        className={`flex items-end gap-2 p-2 transition-colors ${
          chatting
            ? "border border-white/15 bg-[#0b1526]/95 shadow-[0_-18px_40px_-24px_rgb(0_0_0/0.9)] focus-within:border-clay-600/70"
            : "border border-white/20 bg-night/70 backdrop-blur-sm focus-within:border-clay-600/80"
        }`}
      >
        <label className="min-w-0 flex-1">
          <span className="sr-only">{t.placeholder}</span>
          <textarea
            ref={input}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            rows={1}
            maxLength={2000}
            placeholder={chatting ? (narrow ? t.dockHint : t.followUp) : t.placeholder}
            className={`block max-h-52 min-h-12 w-full resize-none px-4 py-3 text-left font-serif text-base leading-6 focus:outline-none ${
              chatting ? "bg-transparent text-white placeholder:text-white/40" : "bg-white text-[#1a150e] placeholder:text-[#8a8278]"
            }`}
          />
        </label>
        {sendButton("size-12")}
      </div>
    </form>
  );

  const footer = (
    <p
      className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-white/65 ${chatting ? "mt-2.5 justify-between" : "mt-6 justify-center text-[13px]"}`}
      aria-live="polite"
    >
      {status ? (
        <span>
          <span aria-hidden className={available === null ? "mr-1.5 animate-pulse text-clay-600" : "mr-1.5 text-white/50"}>
            ●
          </span>
          {status}
        </span>
      ) : (
        chatting && <span className="hidden sm:inline">{t.hint}</span>
      )}
      <a href="#plan-wizard" className="link-line text-clay-600">
        {t.manual}
      </a>
    </p>
  );

  const noticeMessage = notice !== null ? messages.find((message) => message.id === notice) : undefined;
  const showDock = available === true && offscreen && (chatting || hasTrip);
  useEffect(() => {
    const root = document.documentElement;
    const dock = dockRef.current;
    if (!showDock || !dock) {
      root.style.setProperty("--copilot-dock", "0px");
      return;
    }
    // 输入条高度 + 离屏幕底边的距离（bottom-3 / sm:bottom-6）
    const update = () => root.style.setProperty("--copilot-dock", `${Math.ceil(window.innerHeight - dock.getBoundingClientRect().top)}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(dock);
    // 输入条是滑进来的（dock-in），滑完再量一次
    dock.addEventListener("animationend", update);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      dock.removeEventListener("animationend", update);
      window.removeEventListener("resize", update);
      root.style.setProperty("--copilot-dock", "0px");
    };
  }, [showDock]);

  return (
    <>
      <section
        ref={sectionRef}
        id="plan-copilot"
        className="theme-dark relative -mx-5 scroll-mt-16 overflow-clip bg-night text-white sm:-mx-10 print:hidden"
      >
        {!chatting ? (
          <>
            {photo && <CommonsImage src={photo.src} alt="" fill priority sizes="100vw" className="animate-drift object-cover" />}
            <div aria-hidden className="absolute inset-0 bg-black/55" />
          </>
        ) : (
          photo && (
            // 对话里：照片只留在最上面一截，往下慢慢没进夜色里（像封面），对话读起来不累
            <div aria-hidden className="absolute inset-x-0 top-0 h-[460px] overflow-hidden">
              <CommonsImage src={photo.src} alt="" fill sizes="100vw" className="object-cover opacity-60" />
              <div className="absolute inset-0 bg-[linear-gradient(to_bottom,rgb(0_8_21/0.55)_0%,rgb(0_8_21/0.82)_45%,rgb(0_8_21)_100%)]" />
            </div>
          )
        )}

        {!chatting ? (
          <div className="relative mx-auto flex min-h-[560px] max-w-4xl flex-col items-center justify-center px-5 py-16 text-center sm:px-10 sm:py-24">
            <p className="eyebrow text-clay-600">{t.eyebrow}</p>
            <h1 className="mt-6 font-serif text-[clamp(2.4rem,5vw,4.4rem)] leading-[1.12] text-balance [word-break:keep-all]">{t.title}</h1>
            <p className="mt-6 max-w-2xl text-[15px] leading-8 text-white/80">{t.intro}</p>
            {composer}
            <ExampleTabs groups={t.exampleGroups} t={t} disabled={!available} onSend={(said) => void send(said)} />
            {footer}
            <p className="mt-6 max-w-2xl text-[11px] leading-5 text-white/55">{t.note}</p>
          </div>
        ) : (
          <div className="relative mx-auto flex max-w-3xl flex-col px-5 pt-28 sm:px-8 sm:pt-32">
            <header className="flex items-end justify-between gap-4 border-b border-white/12 pb-4">
              <div className="min-w-0">
                <p className="eyebrow text-clay-600">{t.name}</p>
                <h1 className="mt-2 truncate font-serif text-[clamp(1.35rem,2.4vw,1.75rem)] leading-tight text-white/92">{t.title}</h1>
              </div>
              <button
                type="button"
                onClick={restart}
                className="shrink-0 border border-white/25 px-3 py-1.5 text-[12px] tracking-[0.06em] text-white/85 transition-colors hover:border-clay-600 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-clay-600"
              >
                {t.newChat}
              </button>
            </header>

            {hiddenCount > 0 && (
              <button
                type="button"
                onClick={() => setShowEarlier(true)}
                className="mt-6 flex items-center gap-3 self-start text-[12px] text-white/55 transition-colors hover:text-white"
              >
                <span aria-hidden className="h-px w-6 bg-white/25" />
                {fill(t.earlier, { n: hiddenCount })}
              </button>
            )}

            <ol className="space-y-8 py-8" aria-live="polite">
              {visible.map((message) => (
                <li key={message.id} id={`chat-msg-${message.id}`} className="scroll-mt-32">
                  {message.role === "user" ? (
                    <div className="flex justify-end">
                      <p className="max-w-[85%] border border-white/10 bg-white/[0.07] px-4 py-2.5 text-[15px] leading-7 whitespace-pre-line text-white">
                        {message.text}
                      </p>
                    </div>
                  ) : message.role === "note" ? (
                    <NoteLine message={message} t={t} disabled={busy || !available} onRetry={retry} />
                  ) : (
                    <CopilotMessage
                      message={message}
                      t={t}
                      english={english}
                      animate={message.id === revealing}
                      latest={message.id === lastCopilot?.id && settled}
                      onRevealed={() => setRevealing((current) => (current === message.id ? null : current))}
                      onSend={(said) => void send(said)}
                    />
                  )}
                </li>
              ))}
              {busy && (
                <li>
                  <ChatProgress progress={progress ?? { steps: [], started: Date.now() }} english={english} text={t} />
                </li>
              )}
            </ol>
            {oldTripBelow && <p className="-mt-2 mb-6 text-xs leading-6 text-white/65">{t.oldTrip}</p>}

            {/* 输入框粘在屏幕底部（对话长了也一直看得见），上面一层渐变把滚过去的字压暗 */}
            <div className="sticky bottom-0 z-10 -mx-5 bg-[linear-gradient(to_top,rgb(0_8_21)_55%,rgb(0_8_21/0))] px-5 pt-6 pb-5 sm:-mx-8 sm:px-8">
              {composer}
              {footer}
            </div>
          </div>
        )}
        {photo && (
          <a
            href={photo.href}
            target="_blank"
            rel="noreferrer"
            className={`absolute right-4 text-[10px] tracking-[0.06em] text-white/55 hover:text-white sm:right-10 ${chatting ? "top-20 hidden sm:block" : "bottom-3"}`}
          >
            {photo.caption} · {photo.credit}
          </a>
        )}
      </section>

      {/* 12-01：翻到行程里了，底部一条输入条，随时能接着说（“第三天轻松一点”）；回复到了在上面出一张小卡片 */}
      {showDock && (
        // 手机上靠左（右下角留给“回到顶部”）；平板居中；宽屏和左边的行程一样宽、对齐，不挡右边的地图
        <div ref={dockRef} className="theme-dark dock-in fixed right-[4.5rem] bottom-3 left-3 z-40 bg-transparent sm:right-auto sm:bottom-6 sm:left-1/2 sm:w-[min(40rem,calc(100vw-14rem))] sm:-translate-x-1/2 lg:left-[max(2.5rem,calc((100vw-1600px)/2+2.5rem))] lg:w-[calc((min(100vw,1600px)-8.5rem)*7/12)] lg:translate-x-0 print:hidden">
          {noticeMessage && (
            <DockNotice
              message={noticeMessage}
              t={t}
              english={english}
              onOpen={() => {
                setNotice(null);
                document.getElementById(`chat-msg-${noticeMessage.id}`)?.scrollIntoView({ block: "start", behavior: "smooth" });
              }}
              onDismiss={() => setNotice(null)}
              onSend={(said) => void send(said)}
              onRetry={retry}
              disabled={busy}
            />
          )}
          <form
            onSubmit={submit}
            className="flex items-end gap-1.5 border border-white/15 bg-[#0b1526]/95 p-1.5 text-white shadow-[0_24px_60px_-18px_rgb(0_0_0/0.85)] transition-colors focus-within:border-clay-600/70"
          >
            <button
              type="button"
              onClick={() => sectionRef.current?.scrollIntoView({ block: "end", behavior: "smooth" })}
              title={t.dockOpen}
              className="hidden h-10 shrink-0 items-center px-2.5 font-serif text-[14px] text-clay-600 transition-colors hover:text-clay-700 sm:flex"
            >
              {t.name}
            </button>
            {busy ? (
              <p className="flex min-h-10 min-w-0 flex-1 items-center gap-3 px-3 text-[13px]" aria-live="polite">
                <span className="chat-shimmer truncate">
                  {progress?.steps.at(-1) ? (t.working as Record<Step, string>)[progress.steps.at(-1)!] : t.thinking}
                </span>
              </p>
            ) : (
              <label className="min-w-0 flex-1">
                <span className="sr-only">{t.followUp}</span>
                <textarea
                  ref={dockInput}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={onKeyDown}
                  rows={1}
                  maxLength={2000}
                  placeholder={chatting ? t.dockHint : t.dockStart}
                  className="block max-h-32 min-h-10 w-full resize-none bg-transparent px-2.5 py-2 font-serif text-[15px] leading-6 text-white placeholder:text-white/40 focus:outline-none"
                />
              </label>
            )}
            {sendButton("size-10")}
          </form>
        </div>
      )}
    </>
  );
}

/** 模型做事的角色（金点）；行程引擎是确定的代码（白点） */
const MODEL_ROLES = new Set(["dispatcher", "planner", "reviewer", "search_agent", "qa", "writer"]);

/**
 * 首屏的例句（12-03）：三组切换——有要求也能照顾（多 agent）、一句话排行程、先问问题。每张卡片下面写这一句会经过哪几个角色，
 * 让第一次来的人一眼看出 Copilot 是几个 agent 分工做的，点一下就发出去
 */
function ExampleTabs({
  groups,
  t,
  disabled,
  onSend,
}: {
  groups: ChatText["exampleGroups"];
  t: ChatText;
  disabled: boolean;
  onSend: (said: string) => void;
}) {
  const [active, setActive] = useState(0);
  const roles = t.roles as Record<string, string>;
  const group = groups[active] ?? groups[0];
  return (
    <div className="mt-6 w-full text-left">
      <div role="tablist" aria-label={t.name} className="flex flex-wrap justify-center gap-x-6 gap-y-2 border-b border-white/12">
        {groups.map((item, index) => (
          <button
            key={item.title}
            type="button"
            role="tab"
            aria-selected={index === active}
            onClick={() => setActive(index)}
            className={`-mb-px border-b-2 px-1 pb-2.5 text-[13px] tracking-[0.06em] transition-colors ${
              index === active ? "border-clay-600 text-white" : "border-transparent text-white/55 hover:text-white/85"
            }`}
          >
            {item.title}
          </button>
        ))}
      </div>
      <p className="mt-3 text-center text-[12px] leading-6 text-white/60">{group.note}</p>
      <ul key={group.title} className="chat-in mt-3 grid gap-2 sm:grid-cols-3">
        {group.items.map((item) => (
          <li key={item.text}>
            <button
              type="button"
              onClick={() => onSend(item.text)}
              disabled={disabled}
              className="flex h-full w-full flex-col border border-white/20 bg-night/40 px-4 py-3 text-left transition-colors hover:border-clay-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-clay-600 disabled:cursor-default disabled:hover:border-white/20"
            >
              <span className="font-serif text-[14px] leading-6 text-white/88">{item.text}</span>
              <span className="mt-auto flex flex-wrap items-center gap-x-1.5 gap-y-1 pt-3 text-[11px] text-white/55">
                {item.agents.map((who, index) => (
                  <span key={who} className="inline-flex items-center gap-1.5">
                    {index > 0 && <span aria-hidden className="text-white/25">›</span>}
                    <i aria-hidden className={`inline-block size-1.5 rounded-full ${MODEL_ROLES.has(who) ? "bg-clay-600" : "bg-white/50"}`} />
                    {roles[who] ?? who}
                  </span>
                ))}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 最近几条对话一直显示，更早的收起来 */
const RECENT = 4;

/** 网站自己说的一句：停下了、出错了（能再试一次） */
function NoteLine({ message, t, disabled, onRetry }: { message: Message; t: ChatText; disabled: boolean; onRetry: (said: string) => void }) {
  return (
    <p className="flex flex-wrap items-center gap-3 border-l-2 border-clay-600/60 pl-3 text-[13px] leading-6 text-white/70">
      <span>{message.text}</span>
      {message.retry && (
        <button type="button" onClick={() => onRetry(message.retry!)} disabled={disabled} className="link-line text-clay-600 disabled:opacity-50">
          {t.retry}
        </button>
      )}
    </p>
  );
}

/** 在底部输入条那里说的：回复到了先在上面出一张小卡片（第一段话、追问的选项），点“看完整对话”滚上去 */
function DockNotice({
  message,
  t,
  english,
  onOpen,
  onDismiss,
  onSend,
  onRetry,
  disabled,
}: {
  message: Message;
  t: ChatText;
  english: boolean;
  onOpen: () => void;
  onDismiss: () => void;
  onSend: (said: string) => void;
  onRetry: (said: string) => void;
  disabled: boolean;
}) {
  const first = useMemo(() => replyBlocks(message.text).find((block) => block.kind === "para"), [message.text]);
  const options = message.question?.options ?? [];
  return (
    <div className="chat-in mb-2 border border-white/12 bg-[#0b1526]/95 p-4 text-white shadow-[0_24px_60px_-24px_rgb(0_0_0/0.9)]">
      <div className="flex items-start justify-between gap-3">
        <p className="eyebrow text-clay-600">
          {t.name}
          {message.applied && <span className="ml-3 normal-case tracking-normal text-pine-600">{t.dockUpdated}</span>}
        </p>
        <button type="button" onClick={onDismiss} aria-label={t.dismiss} title={t.dismiss} className="-mt-1 -mr-1 p-1 text-white/50 hover:text-white">
          <IconClose />
        </button>
      </div>
      {message.role === "note" ? (
        <div className="mt-2">
          <NoteLine message={message} t={t} disabled={disabled} onRetry={onRetry} />
        </div>
      ) : (
        <p className="mt-2 line-clamp-3 font-serif text-[15px] leading-7 text-white/90">{first?.kind === "para" ? first.text : message.text}</p>
      )}
      {options.length > 0 && (
        <ol className="mt-3 flex flex-wrap gap-1.5">
          {options.slice(0, 4).map((option, index) => {
            const label = option.label ?? (english ? option.en : option.zh) ?? "";
            return (
              <li key={label}>
                <button
                  type="button"
                  onClick={() => onSend(label)}
                  disabled={disabled}
                  className="flex min-h-9 items-baseline gap-2 border border-white/20 px-3 py-1.5 text-[13px] transition-colors hover:border-clay-600"
                >
                  <span className="font-serif text-clay-600 tabular-nums">{index + 1}</span>
                  {label}
                </button>
              </li>
            );
          })}
        </ol>
      )}
      <button type="button" onClick={onOpen} className="link-line mt-3 text-[12px] text-white/70 hover:text-white">
        {t.dockOpen}
      </button>
    </div>
  );
}

/** 回复里连着的几天合成一组（一排每天的卡片），别的块照旧 */
type Group = { kind: "days"; days: DayBlock[] } | { kind: "block"; block: ReplyBlock };

function groupBlocks(blocks: ReplyBlock[]): Group[] {
  const groups: Group[] = [];
  for (const block of blocks) {
    const previous = groups.at(-1);
    if (block.kind === "day" && previous?.kind === "days") previous.days.push(block);
    else groups.push(block.kind === "day" ? { kind: "days", days: [block] } : { kind: "block", block });
  }
  return groups;
}

/** 一条 Copilot 回复：按块排版，新的一块一块出；下面是这一轮谁做了什么、追问的选项、复制和看行程、接着说的例子 */
function CopilotMessage({
  message,
  t,
  english,
  animate,
  latest,
  onRevealed,
  onSend,
}: {
  message: Message;
  t: ChatText;
  english: boolean;
  animate: boolean;
  latest: boolean;
  onRevealed: () => void;
  onSend: (said: string) => void;
}) {
  const groups = useMemo(() => groupBlocks(replyBlocks(message.text)), [message.text]);
  // 父组件每次渲染都给新的回调：放进 ref，免得一块一块出的计时器被重置
  const revealed = useRef(onRevealed);
  useEffect(() => {
    revealed.current = onRevealed;
  }, [onRevealed]);
  const [shown, setShown] = useState(() => (animate && !reducedMotion() ? 1 : groups.length));
  const done = shown >= groups.length;
  useEffect(() => {
    if (done) {
      revealed.current();
      return;
    }
    // 一块一块出：每天的卡片那一组停得久一点，整条回复一般一两秒出完
    const group = groups[shown - 1];
    const wait = group?.kind === "days" ? 160 + group.days.length * 60 : 110;
    const timer = setTimeout(() => setShown((count) => count + 1), wait);
    return () => clearTimeout(timer);
  }, [shown, done, groups]);

  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(message.text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };
  const options = latest ? (message.question?.options ?? []) : [];

  return (
    <article className="text-left">
      {message.steps && message.steps.length > 0 && <AgentSteps steps={message.steps} ms={message.ms} t={t} />}
      <div className="space-y-3.5">
        {groups.slice(0, shown).map((group, index) => (
          <div key={index} className={animate ? "chat-in" : undefined}>
            {group.kind === "days" ? (
              <DayStrip days={group.days} t={t} english={english} linked={Boolean(message.applied)} />
            ) : (
              <Block block={group.block} t={t} />
            )}
          </div>
        ))}
      </div>

      {done && options.length > 0 && (
        <div className="chat-in mt-4">
          <p className="text-[12px] text-white/55">{t.pick}</p>
          <ol className="mt-2 flex flex-wrap gap-2">
            {options.map((option, index) => {
              const label = option.label ?? (english ? option.en : option.zh) ?? "";
              return (
                <li key={label}>
                  <button
                    type="button"
                    onClick={() => onSend(label)}
                    className="flex min-h-11 items-baseline gap-2.5 border border-white/25 px-3.5 py-2 text-left text-[14px] transition-colors hover:border-clay-600 hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-clay-600"
                  >
                    <span className="font-serif text-[13px] text-clay-600 tabular-nums">{index + 1}</span>
                    <span>{label}</span>
                    {option.note && <span className="text-[12px] text-white/55">{option.note}</span>}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {done && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px] text-white/55">
          <button type="button" onClick={copy} className="inline-flex items-center gap-1.5 transition-colors hover:text-white">
            {copied ? <IconCheck /> : <CopyGlyph />}
            {copied ? t.copied : t.copy}
          </button>
          {message.session && message.turn ? <FeedbackBar message={message} t={t} /> : null}
          {message.applied && (
            <a href="#plan-overview" className="inline-flex items-center gap-1.5 text-clay-600 transition-colors hover:text-clay-700">
              <IconArrowDown />
              {t.viewTrip}
            </a>
          )}
        </div>
      )}

      {done && latest && message.planned && !message.question && (
        <ul className="chat-in mt-4 flex flex-wrap gap-2">
          {t.followUps.map((said) => (
            <li key={said}>
              <button
                type="button"
                onClick={() => onSend(said)}
                className="min-h-9 border border-white/15 px-3 py-1.5 text-[13px] text-white/75 transition-colors hover:border-clay-600 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-clay-600"
              >
                {said}
              </button>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

/**
 * 12-01：回复里的每天不再逐站列一长串（下面的行程页里已经有了），排成一排卡片：第几天、日期、去哪几站、住哪，
 * 每天一种颜色（和行程页、地图一样），点一张跳到行程页的那一天；想看逐站的时间再展开
 */
function DayStrip({ days, t, english, linked }: { days: DayBlock[]; t: ChatText; english: boolean; linked: boolean }) {
  const [open, setOpen] = useState(false);
  const sep = english ? ", " : "、";
  return (
    <section className="pt-1">
      {/* 一格一格用边框拼（不用 gap 透出底色）：最后一排没排满时空着的地方不会是一块灰 */}
      <ol
        className={`grid border-t border-l border-white/10 ${
          days.length === 1
            ? "grid-cols-1"
            : days.length === 2
              ? "grid-cols-2"
              : days.length === 4
                ? "grid-cols-2 sm:grid-cols-4"
                : "grid-cols-2 sm:grid-cols-3"
        }`}
      >
        {days.map((day, index) => {
          const n = Number(/\d+/.exec(day.title)?.[0] ?? index + 1);
          const names = day.stops.map((stop) => stop.name);
          const shownNames = names.slice(0, 3).join(sep);
          const summary = names.length
            ? names.length > 3
              ? `${shownNames} ${fill(t.moreStops, { n: names.length - 3 })}`
              : shownNames
            : (day.rest ?? day.end ?? "");
          const target = () => document.getElementById(`plan-day-${n - 1}`);
          return (
            <li key={day.title} className="border-r border-b border-white/10">
              <button
                type="button"
                disabled={!linked}
                onClick={() => target()?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" })}
                className="group flex h-full w-full flex-col p-3.5 text-left transition-colors enabled:hover:bg-white/[0.045] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-clay-600 disabled:cursor-default"
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="flex items-center gap-2.5">
                    <span className="font-serif text-[26px] leading-none text-white tabular-nums lining-nums">{String(n).padStart(2, "0")}</span>
                    <span aria-hidden className="h-[3px] w-5" style={{ backgroundColor: dayColor(n - 1) }} />
                  </span>
                  <span className="truncate text-[11px] text-white/50">{day.detail}</span>
                </span>
                <span className="mt-3 line-clamp-3 font-serif text-[14px] leading-6 text-white/88">{summary}</span>
                {day.stay && (
                  <span className="mt-auto block truncate pt-2.5 text-[12px] text-white/50">
                    <span className="mr-1.5 text-clay-600">{t.stay}</span>
                    {day.stay}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="mt-2.5 inline-flex items-center gap-1.5 text-[12px] text-white/55 transition-colors hover:text-white"
      >
        {open ? t.hideTimes : t.showTimes}
        <span aria-hidden className={`transition-transform ${open ? "-rotate-90" : "rotate-90"}`}>
          ›
        </span>
      </button>
      {open && (
        <div className="chat-in mt-3 space-y-3.5">
          {days.map((day) => (
            <DayRoute key={day.title} day={day} t={t} />
          ))}
        </div>
      )}
    </section>
  );
}

const REASONS: FeedbackReason[] = ["misread", "bad_plan", "wrong_answer", "slow", "other"];

/**
 * 每条回复下面的 👍 👎（12-04，数据飞轮）：点赞直接记；点踩先问哪里不对（可以多选、可以写一句），发送以后写“谢谢”。
 * 记下的按会话号和第几轮对上 Copilot 日志里的这一轮，后台“用户反馈”里能看到、能复制成评测题
 */
function FeedbackBar({ message, t }: { message: Message; t: ChatText }) {
  const f = t.feedback;
  const [state, setState] = useState<"idle" | "asking" | "sent">("idle");
  const [rating, setRating] = useState<"up" | "down" | null>(null);
  const [reasons, setReasons] = useState<FeedbackReason[]>([]);
  const [note, setNote] = useState("");
  const send = (value: "up" | "down", picked: FeedbackReason[] = [], said = "") => {
    setRating(value);
    setState("sent");
    void sendFeedback({
      session: message.session!,
      turn: message.turn,
      rating: value,
      reasons: picked,
      note: said.trim(),
      said: message.said,
      reply: message.text,
    });
  };
  const thumb = (value: "up" | "down") => (
    <button
      type="button"
      aria-label={value === "up" ? f.up : f.down}
      title={value === "up" ? f.up : f.down}
      aria-pressed={rating === value}
      disabled={state === "sent"}
      onClick={() => {
        if (value === "up") send("up");
        else {
          setRating("down");
          setState("asking");
        }
      }}
      className={`inline-flex size-7 items-center justify-center transition-colors disabled:cursor-default ${
        rating === value ? "text-clay-600" : "text-white/50 hover:text-white"
      }`}
    >
      <ThumbGlyph down={value === "down"} filled={rating === value} />
    </button>
  );
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1 gap-y-2">
      {thumb("up")}
      {thumb("down")}
      {state === "sent" && <span className="chat-in ml-1 text-white/55">{f.thanks}</span>}
      {state === "asking" && (
        <span className="chat-in mt-1 block w-full basis-full border border-white/12 bg-white/[0.03] p-3 text-[12px] text-white/75">
          <span className="block">{f.ask}</span>
          <span className="mt-2 flex flex-wrap gap-1.5">
            {REASONS.map((reason) => {
              const on = reasons.includes(reason);
              return (
                <button
                  key={reason}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setReasons((current) => (on ? current.filter((item) => item !== reason) : [...current, reason]))}
                  className={`border px-2.5 py-1 transition-colors ${on ? "border-clay-600 text-white" : "border-white/20 hover:border-white/45"}`}
                >
                  {f.reasons[reason]}
                </button>
              );
            })}
          </span>
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={2}
            maxLength={500}
            placeholder={f.notePlaceholder}
            className="mt-2 block w-full resize-none border border-white/15 bg-transparent px-2.5 py-2 text-[13px] text-white placeholder:text-white/35 focus:border-clay-600/70 focus:outline-none"
          />
          <span className="mt-2 flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => send("down", reasons, note)} className="bg-gold px-3 py-1.5 text-on-gold hover:bg-gold-deep">
              {f.send}
            </button>
            <button
              type="button"
              onClick={() => {
                setRating(null);
                setState("idle");
              }}
              className="text-white/55 hover:text-white"
            >
              {f.cancel}
            </button>
            <span className="text-[11px] text-white/45">{f.privacy}</span>
          </span>
        </span>
      )}
    </span>
  );
}

const ThumbGlyph = ({ down, filled }: { down: boolean; filled: boolean }) => (
  <svg viewBox="0 0 16 16" aria-hidden className={`size-3.5 ${down ? "rotate-180" : ""}`} fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.3} strokeLinejoin="round">
    <path d="M5.5 14H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h2.5M5.5 14V7l2.6-5.2a1.3 1.3 0 0 1 2.4.8L10 6h3.1a1.4 1.4 0 0 1 1.4 1.6l-.8 5.2A1.4 1.4 0 0 1 12.3 14H5.5Z" />
  </svg>
);

const CopyGlyph = () => (
  <svg viewBox="0 0 16 16" aria-hidden className="size-3.5" fill="none" stroke="currentColor" strokeWidth={1.3}>
    <rect x="5.5" y="5.5" width="8" height="8" />
    <path d="M3 10.5H2.5V2.5H10.5V3" />
  </svg>
);

/** 把网址变成链接（民宿的 Airbnb 链接） */
function linkify(textOf: string): ReactNode {
  const parts = textOf.split(/(https?:\/\/\S+)/);
  if (parts.length === 1) return textOf;
  return parts.map((part, index) =>
    /^https?:\/\//.test(part) ? (
      <a key={index} href={part} target="_blank" rel="noreferrer" className="link-line break-all text-clay-600">
        {part.replace(/^https?:\/\/(www\.)?/, "").split("/")[0]}
      </a>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  );
}

function Block({ block, t }: { block: ReplyBlock; t: ChatText }) {
  if (block.kind === "day") return <DayRoute day={block} t={t} />;
  if (block.kind === "heading") return <h3 className="pt-1 text-[13px] tracking-[0.04em] text-clay-600">{block.text}</h3>;
  if (block.kind === "list") return <ListBlock items={block.items} t={t} />;
  return <p className="font-serif text-[16px] leading-8 text-white/92">{linkify(block.text)}</p>;
}

/** 列表：超过五条的先收起来（“没排进去的”常常有十几条），留前四条 */
function ListBlock({ items, t }: { items: string[]; t: ChatText }) {
  const [open, setOpen] = useState(false);
  const shown = open || items.length <= 5 ? items : items.slice(0, 4);
  return (
    <div>
      <ul className="space-y-1.5">
        {shown.map((item, index) => (
          <li key={index} className="relative pl-4 font-serif text-[15px] leading-7 text-white/85">
            <i aria-hidden className="absolute top-[0.8em] left-0 block h-px w-2 bg-clay-600/70" />
            {linkify(item)}
          </li>
        ))}
      </ul>
      {shown.length < items.length && (
        <button type="button" onClick={() => setOpen(true)} className="mt-1.5 pl-4 text-[12px] text-white/55 transition-colors hover:text-white">
          {fill(t.moreItems, { n: items.length - shown.length })}
        </button>
      )}
    </div>
  );
}

/**
 * 一天：左边一条金色的路线，每一站是路上的一个点，时间在前；早上从哪出发、开多久写在最上面，晚上住哪写在最下面（“住”）。
 * 这是对话框里唯一花了心思的样子，别的都保持安静
 */
function DayRoute({ day, t }: { day: DayBlock; t: ChatText }) {
  const row = "grid grid-cols-[3.4rem_1fr] items-baseline gap-x-3";
  return (
    <section className="pt-2">
      <h3 className="flex flex-wrap items-baseline gap-x-3 font-serif">
        <span className="text-[17px] text-white">{day.title}</span>
        <span className="text-[13px] text-white/55">{day.detail}</span>
      </h3>
      <ol className="relative mt-2 ml-[0.2rem] space-y-1.5 border-l border-clay-600/45 pl-4">
        {day.leave && (
          <li className={`${row} text-[13px] text-white/60`}>
            <time className="tabular-nums lining-nums">{day.leave.time}</time>
            <span>
              {fill(t.leave, { from: day.leave.from })}
              {day.leave.drive && <span className="ml-1.5 text-white/45">{fill(t.drive, { d: day.leave.drive })}</span>}
            </span>
          </li>
        )}
        {day.rest && <li className="text-[14px] text-white/60">{day.rest}</li>}
        {day.stops.map((stop, index) => (
          <li key={index} className={`${row} relative`}>
            <i aria-hidden className="absolute top-[0.62em] -left-[20px] block size-[7px] rounded-full bg-clay-600 ring-[3px] ring-night" />
            <time className="font-serif text-[14px] text-clay-700 tabular-nums lining-nums">{stop.time}</time>
            <span className="font-serif text-[15px] leading-7 text-white/92">
              {stop.name}
              {stop.local && <span className="ml-1.5 text-[12px] text-white/45">{stop.local}</span>}
            </span>
          </li>
        ))}
        {(day.stay || day.end) && (
          <li className={`${row} text-[13px] text-white/65`}>
            <span className="text-clay-600">{day.stay ? t.stay : ""}</span>
            {/* 英文模板写的是“drive back to …”，一行开头要大写 */}
            <span>{day.stay ?? (day.end ? day.end[0].toUpperCase() + day.end.slice(1) : "")}</span>
          </li>
        )}
      </ol>
    </section>
  );
}

/**
 * 回复上面一行小字：这一轮哪几个角色做了事（模型做的是金点，确定的代码是白点）、用了几秒；点开看每一步具体做了什么。
 * 11-23 仓库主人：看不出 search agent 和多 agent 在哪里——所以角色名一直写在外面，细节收起来（ChatGPT 的“已思考 12 秒”）
 */
function AgentSteps({ steps, ms, t }: { steps: AgentStep[]; ms?: number; t: ChatText }) {
  const roles = t.roles as Record<string, string>;
  const names = steps.map((step) => roles[step.who] ?? step.who);
  return (
    <details className="group mb-3 text-[12px] leading-6 text-white/55">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 marker:hidden hover:text-white/80 [&::-webkit-details-marker]:hidden">
        <span className="text-white/45">{t.steps}</span>
        {names.map((name, index) => (
          <span key={index} className="inline-flex items-center gap-1.5">
            {index > 0 && <span aria-hidden className="text-white/25">›</span>}
            <i aria-hidden className={`inline-block size-1.5 rounded-full ${steps[index].model ? "bg-clay-600" : "bg-white/50"}`} />
            {name}
          </span>
        ))}
        {ms !== undefined && <span className="text-white/40 tabular-nums">{fill(t.seconds, { n: Math.max(1, Math.round(ms / 1000)) })}</span>}
        <span aria-hidden className="text-white/40 transition-transform group-open:rotate-90">›</span>
      </summary>
      <ol className="mt-1.5 space-y-0.5 border-l border-white/15 pl-3">
        {steps.map((step, index) => (
          <li key={index} className="flex gap-2">
            <i aria-hidden className={`mt-[9px] inline-block size-1.5 shrink-0 rounded-full ${step.model ? "bg-clay-600" : "bg-white/50"}`} />
            <span>{step.text}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}

/** 每一步做完时进度条走到哪（0–1）；两步之间慢慢往下一步挪，不会停住，也不会超过下一步 */
const MARK: Record<Step, number> = { understand: 0.08, read: 0.22, alerts: 0.36, plan: 0.48, write: 0.82, answer: 0.4 };
const NEXT: Record<Step, number> = { understand: 0.2, read: 0.45, alerts: 0.46, plan: 0.8, write: 0.97, answer: 0.95 };

function progressOf(progress: Progress, now: number): number {
  if (progress.done) return 1;
  const step = progress.steps.at(-1);
  const from = step ? MARK[step] : 0;
  const to = step ? NEXT[step] : 0.07;
  const waited = Math.max(0, now - (progress.at ?? progress.started)) / 1000;
  return from + (to - from) * (1 - Math.exp(-waited / 9));
}

// 画面：远山、近山和松树，前面一条公路；车沿着路往右开，开过的路是砂岩红，太阳跟着升起来，开到头是今晚的帐篷
const W = 600;
const ROAD_FROM = 26;
const ROAD_TO = 566;
const roadY = (x: number) => 128 + 5 * Math.sin(x / 61 + 0.7);
const hillY = (x: number) => 103 + 5 * Math.sin(x / 47) + 4 * Math.sin(x / 113 + 1.3);
const trace = (f: (x: number) => number, from: number, to: number) =>
  Array.from({ length: Math.round((to - from) / 6) + 1 }, (_, i) => {
    const x = Math.min(to, from + i * 6);
    return `${i ? "L" : "M"}${x.toFixed(1)} ${f(x).toFixed(1)}`;
  }).join(" ");
const ROAD = trace(roadY, ROAD_FROM, ROAD_TO);
const HILL = trace(hillY, 0, W);
const RIDGE = "M0 88 L34 78 L70 84 L112 58 L144 70 L190 46 L226 66 L262 56 L300 74 L336 62 Q350 34 384 32 L388 32 L391 70 L430 60 L468 52 L506 70 L548 56 L600 66";
const PINES = [52, 63, 74, 206, 218, 418, 431, 512, 523, 534];
const POSTS = [0.25, 0.5, 0.75];

/**
 * 等回复时的过渡：一张国家公园公路旅行的小画，进度条就是那条路。进度按 Copilot 真实做到的步骤推（边做边报）；
 * 最上面一行写真实的这一步（“在排每天的路线”）和用了几秒，下面一句话跟着进度换；认出了公园、日期、天数先写出来
 */
function ChatProgress({ progress, english, text }: { progress: Progress; english: boolean; text: ChatText }) {
  const t = text.progress;
  const answering = progress.steps.includes("answer") && !progress.steps.includes("plan");
  const lines = answering ? t.answer : t.plan;
  // 车、路、太阳每帧直接改 SVG（不经过 React）：显示的进度每帧往真实进度靠一点（新的一步报上来时不会一下跳过去），
  // 车每帧都按路的曲线算位置、跟着坡度转。下面那句话、路边的里程桩、终点的帐篷、秒数只在变了的时候才改（React 状态）
  const progressRef = useRef(progress);
  const carRef = useRef<SVGGElement>(null);
  const sunRef = useRef<SVGGElement>(null);
  const roadRef = useRef<SVGPathElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [marks, setMarks] = useState({ line: 0, posts: 0, done: false, seconds: 0 });
  useEffect(() => {
    progressRef.current = progress;
  }, [progress]);
  const lineCount = lines.length;
  useEffect(() => {
    const calm = reducedMotion();
    let shown = progressOf(progressRef.current, Date.now());
    let last = performance.now();
    let raf = 0;
    let percent = -1;
    let seconds = -1;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(64, now - last);
      last = now;
      const target = progressOf(progressRef.current, Date.now());
      // 指数地追过去（回复到了追得快一点），只往前不往后
      shown = calm ? target : Math.max(shown, shown + (target - shown) * (1 - Math.exp(-dt / (progressRef.current.done ? 160 : 420))));
      const x = ROAD_FROM + shown * (ROAD_TO - ROAD_FROM);
      const tilt = (Math.atan((5 / 61) * Math.cos(x / 61 + 0.7)) * 180) / Math.PI;
      carRef.current?.setAttribute("transform", `translate(${x.toFixed(2)} ${roadY(x).toFixed(2)}) rotate(${tilt.toFixed(2)})`);
      sunRef.current?.setAttribute("transform", `translate(0 ${((1 - shown) * 62).toFixed(2)})`);
      if (roadRef.current) roadRef.current.style.strokeDasharray = `${shown.toFixed(4)} 1`;
      const rounded = Math.round(shown * 100);
      const elapsed = Math.floor((Date.now() - progressRef.current.started) / 1000);
      if (rounded !== percent || elapsed !== seconds) {
        percent = rounded;
        seconds = elapsed;
        rootRef.current?.setAttribute("aria-valuenow", String(rounded));
        const next = {
          line: Math.min(lineCount - 1, Math.floor(shown * lineCount)),
          posts: POSTS.filter((at) => shown >= at).length,
          done: shown >= 0.999,
          seconds: elapsed,
        };
        setMarks((current) =>
          current.line === next.line && current.posts === next.posts && current.done === next.done && current.seconds === next.seconds ? current : next,
        );
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [lineCount]);
  const line = lines[Math.min(lines.length - 1, marks.line)];
  const step = progress.steps.at(-1);
  const working = step ? (text.working as Record<Step, string>)[step] : text.thinking;
  const conditions = progress.conditions;
  const when = conditions?.startDate
    ? fill(t.from, { m: Number(conditions.startDate.slice(5, 7)), d: Number(conditions.startDate.slice(8, 10)) })
    : conditions?.month
      ? fill(t.month, { m: conditions.month })
      : null;
  const summary = conditions
    ? [
        conditions.parks.join(english ? " + " : "、"),
        when,
        conditions.days ? fill(t.days, { n: conditions.days }) : null,
        conditions.origin ? fill(t.origin, { origin: conditions.origin }) : null,
      ]
        .filter(Boolean)
        .join(english ? ", " : "，")
    : null;
  return (
    <div ref={rootRef} className="max-w-lg" role="progressbar" aria-label={t.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={0}>
      <p className="flex items-baseline gap-3 text-[13px]">
        <span key={working} className="chat-shimmer">
          {working}
        </span>
        <span className="text-white/40 tabular-nums">{fill(text.seconds, { n: marks.seconds })}</span>
      </p>
      {summary && <p className="mt-2 font-serif text-lg leading-snug lining-nums">{summary}</p>}
      <svg viewBox={`0 0 ${W} 150`} className="mt-2 block w-full" aria-hidden="true">
        {/* 太阳：画在山后面，进度越多升得越高 */}
        <g ref={sunRef} transform="translate(0 62)">
          <circle cx={462} cy={36} r={12} className="fill-clay-300" opacity={0.85} />
        </g>
        <path d={`${RIDGE} L600 150 L0 150 Z`} className="fill-paper-deep" />
        <path d={RIDGE} fill="none" className="stroke-ink/25" strokeWidth={1} strokeLinejoin="round" />
        <path d={`${HILL} L600 150 L0 150 Z`} className="fill-paper" />
        <path d={HILL} fill="none" className="stroke-ink/50" strokeWidth={1} />
        {PINES.map((px, i) => {
          const h = 11 + (i % 3) * 3;
          const base = hillY(px) + 2;
          return <path key={px} d={`M${px - 3.6} ${base} L${px} ${base - h} L${px + 3.6} ${base} Z`} className="fill-ink-soft" />;
        })}
        {/* 路：还没开的是虚线，开过的是砂岩红 */}
        <path d={ROAD} fill="none" className="stroke-ink/12" strokeWidth={7} strokeLinecap="round" />
        <path d={ROAD} fill="none" pathLength={1} className="stroke-ink/40" strokeWidth={1.1} strokeDasharray="0.01 0.012" />
        <path ref={roadRef} d={ROAD} fill="none" pathLength={1} className="stroke-clay-600" strokeWidth={2.4} strokeLinecap="round" strokeDasharray="0 1" />
        {POSTS.map((at, index) => {
          const px = ROAD_FROM + at * (ROAD_TO - ROAD_FROM);
          const py = roadY(px) + 7;
          return (
            <path
              key={at}
              d={`M${px} ${py} V${py + 7}`}
              className={`${index < marks.posts ? "stroke-clay-600" : "stroke-ink/35"} transition-colors duration-300`}
              strokeWidth={1.4}
            />
          );
        })}
        {/* 起点的路牌、终点的帐篷（今晚住的地方） */}
        <path d={`M${ROAD_FROM - 6} ${roadY(ROAD_FROM) + 3} V${roadY(ROAD_FROM) - 16}`} className="stroke-ink" strokeWidth={1.4} />
        <rect x={ROAD_FROM - 13} y={roadY(ROAD_FROM) - 22} width={14} height={8} className="fill-clay-700" />
        <g transform={`translate(${ROAD_TO + 18} ${roadY(ROAD_TO) + 2})`}>
          <path
            d="M-13 0 L-1 -15 L1 -15 L13 0 Z"
            className={`${marks.done ? "fill-clay-600" : "fill-paper"} stroke-ink transition-colors duration-500`}
            strokeWidth={1.2}
            strokeLinejoin="round"
          />
          <path d="M-4 0 L0 -7 L4 0 Z" className="fill-ink" />
          <path d="M-1 -15 L-3 -18 M1 -15 L3 -18 M-17 0 H17" className="stroke-ink" strokeWidth={1} strokeLinecap="round" />
        </g>
        {/* 车 */}
        <g ref={carRef} transform={`translate(${ROAD_FROM} ${roadY(ROAD_FROM)})`}>
          <path d="M-9 -3.2 L-9 -7.6 Q-9 -8.6 -8 -8.6 L-5.4 -8.6 L-3 -12.4 L4.2 -12.4 L6.8 -8.6 L8.4 -8.6 Q9.4 -8.6 9.4 -7.6 L9.4 -3.2 Z" className="fill-ink" />
          <path d="M-2.2 -11.2 L-0.4 -11.2 L-0.4 -8.8 L-3.8 -8.8 Z M0.8 -11.2 L3.6 -11.2 L5.4 -8.8 L0.8 -8.8 Z" className="fill-paper/85" />
          <circle cx={-5} cy={-2.6} r={2.3} className="fill-ink stroke-paper" strokeWidth={0.9} />
          <circle cx={5.4} cy={-2.6} r={2.3} className="fill-ink stroke-paper" strokeWidth={0.9} />
        </g>
      </svg>
      <p key={line} className="tour-pop mt-1 text-sm text-ink-soft">
        {line}
      </p>
    </div>
  );
}
