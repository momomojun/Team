/**
 * 用户反馈（12-04，数据飞轮的第一步）：对话框的 👍 👎、点踩的原因，和网站看出来的信号，经 /api/copilot/feedback 送到 Copilot
 * （copilot/nps_copilot/feedback.py，按会话号和第几轮对上那一轮）。送不到就算了，不影响用网站。
 *
 * 看出来的信号（用户什么都不用做）：
 * - edited_after：Copilot 把行程放进行程页以后 15 分钟里，用户自己删景点、挪景点、标“跳过”、换住处、加景点（每种改法每一轮只记一次）；
 * - retry：出错以后点了“再试一次”；client_error：网页这边连不上、出错、被限流。
 * “不对，我说的是……”这种纠正在 Copilot 那边收到那句话时记；追问了没再回，后台按日志算
 */
export type FeedbackReason = "misread" | "bad_plan" | "wrong_answer" | "slow" | "other";
export type TripEditKind = "remove" | "move" | "skip" | "lodging" | "add";

export interface FeedbackEvent {
  session: string;
  turn?: number | null;
  rating?: "up" | "down";
  reasons?: FeedbackReason[];
  note?: string;
  signal?: "edited_after" | "retry" | "client_error";
  detail?: string;
  /** 这一轮用户说的话、Copilot 回复的开头：后台看、写评测题用 */
  said?: string;
  reply?: string;
}

export function sendFeedback(event: FeedbackEvent): Promise<boolean> {
  return fetch("/api/copilot/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...event, reply: event.reply?.slice(0, 1500), said: event.said?.slice(0, 600) }),
    // 关掉页面的时候也送得出去
    keepalive: true,
  })
    .then((response) => response.ok)
    .catch(() => false);
}

/** 排完以后多久之内自己改行程，算“排得不合心意” */
const EDIT_WINDOW_MS = 15 * 60_000;

let applied: { session: string; turn: number | null; said: string; at: number; reported: Set<TripEditKind> } | null = null;

/** Copilot 刚把一份行程放进行程页 */
export function noteCopilotApplied(session: string, turn: number | null, said: string) {
  applied = { session, turn, said, at: Date.now(), reported: new Set() };
}

/** 用户自己改了行程（行程页的删、挪、跳过、换住处、加景点调这里） */
export function noteTripEdit(kind: TripEditKind) {
  if (!applied || Date.now() - applied.at > EDIT_WINDOW_MS || applied.reported.has(kind)) return;
  applied.reported.add(kind);
  void sendFeedback({ session: applied.session, turn: applied.turn, signal: "edited_after", detail: kind, said: applied.said });
}
