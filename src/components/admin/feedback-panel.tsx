"use client";

/**
 * 后台的“用户反馈”（12-04，数据飞轮）：Copilot /stats 的 feedback（copilot/nps_copilot/feedback.py 的 summary）。
 * 上面按版本统计：轮数、👍 👎、点踩的比例、各种信号的次数（新版本上线以后点踩、纠正变多了，就是该回滚的信号）；
 * 下面是最近的反馈：这一趟前面说过的话、回复的开头、哪里不对；每条能“复制成评测题草稿”，粘进 copilot/eval/cases/ 的新文件，
 * 先写期望、提交，再第一次跑（GUIDE.md 的“加评测样例”），修好以后当门禁。中英两套字（英文版给老师看）
 */
import { useState } from "react";
import type { AdminLang } from "./architecture-diagram";

export interface FeedbackSummary {
  versions: Record<
    string,
    { turns: number; up: number; down: number; down_rate: number | null; reasons: Record<string, number>; signals: Record<string, number> }
  >;
  recent: {
    at: string | null;
    session: string;
    turn: number | null;
    rating?: "up" | "down" | null;
    reasons?: string[] | null;
    note?: string | null;
    signal?: string | null;
    detail?: string | null;
    version: string | null;
    said: string;
    reply: string;
    status: string | null;
    latency_ms: number | null;
    history: string[];
    draft: Record<string, unknown> | null;
  }[];
  total: number;
}

const TEXT = {
  zh: {
    title: "用户反馈",
    note: "对话框里点的 👍 👎，加上看出来的信号；按会话号和第几轮对上那一轮。新版本上线以后点踩、纠正变多就该回滚",
    head: ["版本", "轮数", "👍", "👎", "点踩比例", "点踩的原因", "看出来的信号"],
    recent: "最近的反馈",
    empty: "还没有反馈。对话框每条回复下面有 👍 👎；用户纠正、排完自己改行程、追问了没再回这些不用点也会记。",
    up: "👍 有用",
    down: "👎 不太对",
    reasons: { misread: "没听懂", bad_plan: "行程不合理", wrong_answer: "回答不对", slow: "太慢", other: "其他" } as Record<string, string>,
    signals: {
      corrected: "下一句在纠正",
      edited_after: "排完自己改了行程",
      retry: "点了再试一次",
      client_error: "网页这边出错",
      abandoned: "追问了没再回",
    } as Record<string, string>,
    edits: { remove: "删了景点", move: "挪了景点", skip: "标了跳过", lodging: "换了住处", add: "加了景点" } as Record<string, string>,
    history: "这一趟说过的话",
    reply: "回复的开头",
    copy: "复制成评测题草稿",
    copied: "已复制：粘进 copilot/eval/cases/ 的新文件，先写好最后一轮的期望再跑",
    total: (n: number) => `这段时间一共 ${n} 条`,
    paren: (x: string) => `（${x}）`,
    sep: "、",
  },
  en: {
    title: "User feedback",
    note: "Thumbs up/down from the chat plus inferred signals, matched to the exact turn by session and turn number. If a new version brings more thumbs-down or corrections, roll it back",
    head: ["Version", "Turns", "👍", "👎", "Thumbs-down rate", "Reasons for 👎", "Inferred signals"],
    recent: "Recent feedback",
    empty: "No feedback yet. Every reply in the chat has 👍 👎; corrections, edits right after a plan and abandoned follow-ups are recorded without a click.",
    up: "👍 Helpful",
    down: "👎 Not quite right",
    reasons: { misread: "Misunderstood", bad_plan: "Plan doesn't work", wrong_answer: "Wrong answer", slow: "Too slow", other: "Other" } as Record<string, string>,
    signals: {
      corrected: "Next message corrects it",
      edited_after: "Edited the trip right after",
      retry: "Clicked Try again",
      client_error: "Error in the browser",
      abandoned: "Left a follow-up unanswered",
    } as Record<string, string>,
    edits: { remove: "removed a stop", move: "moved a stop", skip: "skipped a stop", lodging: "changed lodging", add: "added a stop" } as Record<string, string>,
    history: "Messages in this trip",
    reply: "Start of the reply",
    copy: "Copy as an eval case draft",
    copied: "Copied: paste into a new file in copilot/eval/cases/, write the last turn's expectation, then run it",
    total: (n: number) => `${n} in this period`,
    paren: (x: string) => ` (${x})`,
    sep: ", ",
  },
};

const clock = (at: string | null) => (at ? at.slice(5, 16).replace("T", " ") : "—");

export function FeedbackPanel({ data, lang }: { data: FeedbackSummary; lang: AdminLang }) {
  const t = TEXT[lang];
  const [copied, setCopied] = useState<string | null>(null);
  const versions = Object.entries(data.versions).sort(([a], [b]) => b.localeCompare(a, undefined, { numeric: true }));
  const counts = (record: Record<string, number>, names: Record<string, string>) =>
    Object.entries(record)
      .sort((a, b) => b[1] - a[1])
      .map(([key, n]) => `${names[key] ?? key} ${n}`)
      .join(t.sep) || "—";
  return (
    <section className="mt-16">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-line pb-3">
        <h2 className="font-serif text-2xl">{t.title}</h2>
        <p className="text-[11px] leading-5 text-mute">{t.note}</p>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[720px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-line">
              {t.head.map((cell, index) => (
                <th key={cell} className={`py-2 pr-4 text-[11px] font-normal tracking-[0.06em] text-mute ${index > 0 && index < 5 ? "text-right" : "text-left"}`}>
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {versions.map(([version, item]) => (
              <tr key={version} className="border-b border-line/60">
                <td className="py-2.5 pr-4 whitespace-nowrap">{version.replace("copilot/", "")}</td>
                <td className="py-2.5 pr-4 text-right tabular-nums">{item.turns}</td>
                <td className="py-2.5 pr-4 text-right tabular-nums">{item.up}</td>
                <td className="py-2.5 pr-4 text-right tabular-nums">{item.down}</td>
                <td className={`py-2.5 pr-4 text-right tabular-nums ${item.down_rate !== null && item.down_rate >= 0.3 ? "text-clay-700" : ""}`}>
                  {item.down_rate === null ? "—" : `${Math.round(item.down_rate * 100)}%`}
                </td>
                <td className="py-2.5 pr-4 text-[12px]">{counts(item.reasons, t.reasons)}</td>
                <td className="py-2.5 pr-4 text-[12px]">{counts(item.signals, t.signals)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-8 flex flex-wrap items-baseline justify-between gap-3">
        <h3 className="font-serif text-lg">{t.recent}</h3>
        <p className="text-[11px] text-mute">{t.total(data.total)}</p>
      </div>
      {data.recent.length === 0 ? (
        <p className="mt-3 text-sm text-mute">{t.empty}</p>
      ) : (
        <ol className="mt-3 divide-y divide-line border-y border-line">
          {data.recent.map((item) => {
            const key = `${item.at}-${item.session}-${item.turn}-${item.signal ?? item.rating}`;
            const label = item.rating
              ? item.rating === "up"
                ? t.up
                : t.down
              : `${t.signals[item.signal ?? ""] ?? item.signal}${item.detail ? t.paren(t.edits[item.detail] ?? item.detail) : ""}`;
            return (
              <li key={key} className="grid gap-x-6 gap-y-2 py-4 text-sm md:grid-cols-[11rem_1fr]">
                <div className="text-[12px] text-mute">
                  <p className="tabular-nums">{clock(item.at)}</p>
                  <p className="mt-0.5 text-[11px]">
                    {(item.version ?? "").replace("copilot/", "")} · #{item.session.slice(0, 6)} · {item.turn ?? "—"}
                  </p>
                  <p className={`mt-1.5 ${item.rating === "down" || item.signal ? "text-clay-700" : "text-pine-600"}`}>{label}</p>
                  {item.reasons && item.reasons.length > 0 && (
                    <p className="mt-0.5 text-clay-700">{item.reasons.map((reason) => t.reasons[reason] ?? reason).join(t.sep)}</p>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="leading-6">{item.said || "—"}</p>
                  {item.note && <p className="mt-1 border-l-2 border-clay-600 pl-2.5 leading-6 text-ink-soft">{item.note}</p>}
                  {(item.history.length > 1 || item.reply) && (
                    <details className="mt-2 text-[12px] leading-5 text-ink-soft">
                      <summary className="cursor-pointer text-mute hover:text-ink">
                        {item.history.length > 1 ? t.history : t.reply}
                      </summary>
                      {item.history.length > 1 && (
                        <ol className="mt-1.5 list-decimal space-y-0.5 pl-5">
                          {item.history.map((message, index) => (
                            <li key={index}>{message}</li>
                          ))}
                        </ol>
                      )}
                      {item.reply && <p className="mt-2 whitespace-pre-line text-mute">{item.reply.slice(0, 600)}</p>}
                    </details>
                  )}
                  {item.draft && (
                    <button
                      type="button"
                      onClick={() =>
                        void navigator.clipboard?.writeText(JSON.stringify(item.draft)).then(() => {
                          setCopied(key);
                          setTimeout(() => setCopied((current) => (current === key ? null : current)), 4000);
                        })
                      }
                      className="link-line mt-2 text-[12px] text-ink-soft"
                    >
                      {copied === key ? t.copied : t.copy}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
