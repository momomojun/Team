/**
 * 用户反馈的中转（12-04，数据飞轮）：浏览器 → 这里 → Copilot 的 POST /feedback（copilot/nps_copilot/feedback.py）。
 * 对话框的 👍 👎、点踩的原因，和网站看出来的信号（排完以后自己改了行程、点了“再试一次”、网页这边出错）都走这里。
 * 只转发、不存；Copilot 没开、连不上就算了（反馈丢了不影响用网站），不报错给用户
 */
import { copilotHeaders } from "@/lib/copilot/upstream";

const BASE = (process.env.COPILOT_URL || "http://127.0.0.1:8765").replace(/\/$/, "");
/** 反馈很小，Modal 冷启动时也不用等很久：等不到就丢掉 */
const TIMEOUT_MS = 20_000;
const MAX_BYTES = 8_000;

export async function POST(request: Request) {
  const body = await request.text();
  if (body.length > MAX_BYTES) return Response.json({ ok: false, error: "too_large" }, { status: 413 });
  try {
    const response = await fetch(`${BASE}/feedback`, {
      method: "POST",
      headers: { ...copilotHeaders(request), "Content-Type": "application/json" },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    return Response.json({ ok: response.ok }, { status: response.ok ? 200 : response.status });
  } catch {
    return Response.json({ ok: false, error: "offline" }, { status: 502 });
  }
}
