/**
 * 后台的“模型调用架构图”：一句话从网站进来，经过 Copilot 的哪几步（多 agent 的规划、判分、审查最多 3 轮，search agent 和查询工具），
 * 每一步最多几轮、等多久、限流，哪几步调模型、按什么顺序换模型，
 * 每晚读 NPS 公告的那一路，排行程本身不用模型。和 docs/COPILOT.md 的设计一致；模型顺序优先用 /health 报的实际顺序（chain）。
 * 纯 SVG，中英文两套字（后台英文版给老师看）
 */

export type AdminLang = "zh" | "en";

/** 模型的叫法：/health 报的是型号 id */
const MODEL_NAMES: Record<string, { name: string; via: string; paid?: boolean }> = {
  "gemini-3.5-flash-lite": { name: "Gemini 3.5 Flash Lite", via: "Google" },
  "minimax/minimax-m3.1-flash:free": { name: "MiniMax M3.1 Flash", via: "OpenRouter" },
  "nvidia/nemotron-3.5-super-vl:free": { name: "Nemotron 3.5 Super", via: "OpenRouter" },
  "deepseek-flash": { name: "DeepSeek Flash", via: "DeepSeek", paid: true },
  "qwen/qwen3.8-27b": { name: "Qwen3.8 27B", via: "Groq" },
  "qwen3.5:4b-q4_K_M": { name: "Qwen3.5 4B", via: "Ollama" },
  "qwen3.5:35b-a3b-q4_K_M": { name: "Qwen3.5 35B-A3B", via: "Ollama" },
  "gpt-4.1-mini": { name: "GPT-4.1 mini", via: "OpenAI" },
};
// 免费的三家在前，付费的 DeepSeek 排在它们后面当备用（10-28 仓库主人定的），本机模型最后
const CHAT_DEFAULT = ["gemini-3.5-flash-lite", "nvidia/nemotron-3.5-super-vl:free", "qwen/qwen3.8-27b", "deepseek-flash", "qwen3.5:35b-a3b-q4_K_M"];
const ALERTS_DEFAULT = ["gemini-3.5-flash-lite", "nvidia/nemotron-3.5-super-vl:free", "qwen/qwen3.8-27b", "deepseek-flash", "qwen3.5:35b-a3b-q4_K_M"];

// 12-03 改版（仓库主人：架构图里看不出多 agent，也没写几轮、几秒）：服务里画出规划 agent → 行程引擎 → 逐条判分 → 审查 agent
// （最多 3 轮）和 search agent ⇄ 查询工具，每个框、箭头上写上限：几轮、几次、等多久、限流。数字和代码对得上：
// team.py MAX_ROUNDS、agent.py MAX_STEPS / MAX_CALLS / BUDGET_S、providers.py CHAT_TIMEOUT、dispatcher.py HISTORY_TURNS、
// chat/route.ts TIMEOUT_MS、upstream.ts HEALTH_TIMEOUT_MS、copilot-chat.tsx check(4)、plan_client.py / team.py 的 120 秒、
// deploy/modal/app.py（max_containers、scaledown_window、timeout）、guard.py 的限流
const TEXT = {
  zh: {
    title: "模型调用架构",
    note: "一句话从网站进来到回复出去经过哪几步、每一步最多几轮、等多久；砂岩红框是调模型的步骤，黑框是确定的代码，绿框是排行程引擎（不用模型）",
    user: ["用户", "行程页的对话框", "查 Copilot 开没开：30 秒 × 最多 4 次"],
    relay: ["Next.js 中转", "/api/copilot/chat · 边做边报", "等 Copilot 最多 120 秒"],
    service: "Copilot 服务 · Modal（只开 1 台 · 闲置 5 分钟关机 · 一次请求最多 180 秒）· Python · FastAPI · LangGraph",
    limits: "限流：每个来源每分钟 20 句、每天 300 句；所有人加起来每天 2000 句，超了返回 429",
    dispatch: ["调度员", "这句话要做哪几件事", "看最近 4 轮对话"],
    intake: ["摘条件", "公园、日期、天数、出发地", "代码核对，缺了就追问"],
    planner: ["规划 agent", "摘出软要求（24 种）", "代码核对原话和参数"],
    plan: ["行程引擎 plan_trip", "TypeScript · 同输入同结果", "一次最多 120 秒"],
    grade: ["逐条判分", "和评测同一个脚本", "一次最多 120 秒"],
    reviewer: ["审查 agent", "换节奏 · 加减景点 · 合并住处", "或者放弃这一条"],
    loop: "有没做到的：审查 agent 改了再排，最多 3 轮",
    done: "都做到了，或 3 轮用完",
    writer: ["写说明", "取舍说明（代码写）", "Writer 出错就用模板"],
    finish: ["收尾", "JSONL 日志", "检查点（SQLite）"],
    agent: ["search agent", "看了结果再决定：再查还是回答", "最多 4 次模型 · 一步查 3 个 · 共 20 秒"],
    tools: ["查询工具 · 网站资料", "开没开 · 车程 · 找景点……", "一次查询最多 60 秒"],
    lookup: "要查",
    results: "结果",
    stream: "每一步报给网站：进度条",
    llm: "模型",
    chatTitle: "调模型的几步都按这个顺序换模型",
    chatNote: "每次调模型最多等 20 秒：出错、没回、没配 key 就换下一个；都不行用本机模型。",
    chatNote2: "前三家是免费档，免费的都用完才轮到付费的 DeepSeek。",
    live: "现在服务实际用的",
    liveDiffers: "（和默认的不一样：比如只开了本机模型，或者某一家没配 key）",
    colon: "：",
    defaults: "设计的顺序（.env.local 里每一家都配了 key 时）",
    alertsTitle: "每晚读 NPS 公告（GitHub Actions）",
    alertsFlow: ["NPS API 公告", "读公告：关了哪个景点", "关闭清单", "两周内出发的行程不排"],
    alertsNote: "推理开 high；只读新出现、改过的几条",
    alertsUse: "关闭清单交给上面的行程引擎（绿框）",
    observe: "日志 → /stats → 本后台；CI 回放 11 组录好的回答（本机模型、Gemini），分数低于基线不让合并；评测成绩记到 MLflow",
  },
  en: {
    title: "Model call architecture",
    note: "The path a message takes from the website to the reply, with how many rounds and how long each step may take. Sandstone boxes call a model, black boxes are deterministic code, and the green box is the trip planner, which uses no model",
    user: ["User", "Chat on the trip page", "Health check: 30 s × up to 4"],
    relay: ["Next.js relay", "/api/copilot/chat · streams progress", "Waits up to 120 s for the Copilot"],
    service: "Copilot service · Modal (1 machine · sleeps after 5 idle min · 180 s per request) · Python · FastAPI · LangGraph",
    limits: "Rate limits: 20 messages a minute and 300 a day per source; 2,000 a day overall, then 429",
    dispatch: ["Dispatcher", "What does it ask?", "Sees the last 4 turns"],
    intake: ["Intake", "Parks, dates, days,", "origin · code checks"],
    planner: ["Planning agent", "Pulls out soft requests", "24 kinds, code-checked"],
    plan: ["plan_trip engine", "TypeScript · no model", "Up to 120 s a run"],
    grade: ["Grade each request", "Same script as evals", "Up to 120 s a run"],
    reviewer: ["Review agent", "Ease pace · add/drop stops", "Merge stays · or give up"],
    loop: "Unmet? The review agent adjusts and re-plans, up to 3 rounds",
    done: "All met, or 3 rounds used",
    writer: ["Write-up", "Trade-offs, in code", "Template if Writer fails"],
    finish: ["Finish", "JSONL log", "Checkpoint (SQLite)"],
    agent: ["Search agent", "Looks, then looks again or answers", "≤ 4 model calls · 3 lookups a step · 20 s"],
    tools: ["Lookups · site notes", "Open? Drive time? Sights…", "Up to 60 s a lookup"],
    lookup: "look up",
    results: "results",
    stream: "Each step is streamed to the site's progress bar",
    llm: "LLM",
    chatTitle: "Every model step tries models in this order",
    chatNote: "Each call waits up to 20 s: on an error, no reply or a missing key, the next one is tried; the local model is last.",
    chatNote2: "The first three are free tiers; paid DeepSeek is used only after they all fail.",
    live: "The running service is using",
    liveDiffers: " (differs from the default, e.g. only the local model is on or a provider has no key)",
    colon: ": ",
    defaults: "Designed order (when every provider has a key in .env.local)",
    alertsTitle: "Nightly NPS alerts (GitHub Actions)",
    alertsFlow: ["NPS API alerts", "Which sight is closed?", "Closure list", "Trips within 2 weeks skip it"],
    alertsNote: "High reasoning effort; only new or changed alerts are read",
    alertsUse: "The closure list feeds the trip planner above (green box)",
    observe: "Logs → /stats → this dashboard. CI replays 11 recorded eval sets (local model, Gemini) and blocks merges below baseline; eval scores go to MLflow",
  },
} as const;

export const CLAY = "#a04c2e";
export const INK = "#1c1b18";
export const PINE = "#4f6b3f";
export const MUTE = "#68615a";

export function Box({
  x,
  y,
  w,
  h = 64,
  lines,
  kind,
  tag,
}: {
  x: number;
  y: number;
  w: number;
  h?: number;
  lines: readonly string[];
  kind: "llm" | "code" | "engine" | "plain";
  tag?: string;
}) {
  const stroke = kind === "llm" ? CLAY : kind === "engine" ? PINE : INK;
  const fill = kind === "engine" ? "#e4eadc" : kind === "llm" ? "#f7ece5" : "var(--color-paper)";
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill={fill} stroke={stroke} strokeWidth={kind === "plain" ? 1 : 1.4} />
      {tag && (
        <g>
          <rect x={x + w - 46} y={y - 9} width={40} height={18} fill={CLAY} />
          <text x={x + w - 26} y={y + 4} textAnchor="middle" fontSize={11} fill="#fff" style={{ fontFamily: "var(--font-jost)" }}>
            {tag}
          </text>
        </g>
      )}
      <text x={x + 14} y={y + 27} fontSize={16} fill={INK} style={{ fontFamily: "var(--font-serif)" }}>
        {lines[0]}
      </text>
      {/* 第二行起是小字，一行 18 像素（四行的框 h 给 110） */}
      {lines.slice(1).map((line, i) => (
        <text key={i} x={x + 14} y={y + 48 + i * 18} fontSize={12} fill={MUTE}>
          {line}
        </text>
      ))}
    </g>
  );
}

export function Arrow({ d, dashed, color = INK }: { d: string; dashed?: boolean; color?: string }) {
  return <path d={d} fill="none" stroke={color} strokeWidth={1.3} strokeDasharray={dashed ? "5 4" : undefined} markerEnd={`url(#arrow-${color === CLAY ? "clay" : color === PINE ? "pine" : "ink"})`} />;
}

/** 一排模型：第一个最先试，后面的依次接着 */
function Chain({ x, y, models, width, lang }: { x: number; y: number; models: string[]; width: number; lang: AdminLang }) {
  const gap = 22;
  const w = (width - gap * (models.length - 1)) / models.length;
  return (
    <g>
      {models.map((id, i) => {
        const known = MODEL_NAMES[id];
        const left = x + i * (w + gap);
        // 五个模型时一格只有一百来宽：名字放不下就在中间的空格处折成两行（“Gemini 3.5 / Flash Lite”）
        const name = known?.name ?? id;
        const words = name.split(" ");
        const cut = name.length * 6.2 + 16 > w && words.length > 1 ? Math.ceil(words.length / 2) : words.length;
        const lines = [words.slice(0, cut).join(" "), words.slice(cut).join(" ")].filter(Boolean);
        return (
          <g key={`${id}-${i}`}>
            <rect x={left} y={y} width={w} height={60} fill={i === models.length - 1 && known?.via === "Ollama" ? "var(--color-paper-deep)" : "#f7ece5"} stroke={CLAY} strokeWidth={1.2} />
            <text x={left + 8} y={y + 18} fontSize={11.5} fill={INK}>
              <tspan fill={CLAY} style={{ fontFamily: "var(--font-jost)" }}>{i + 1} </tspan>
              {lines[0]}
              {lines[1] && (
                <tspan x={left + 18} dy={14}>
                  {lines[1]}
                </tspan>
              )}
            </text>
            <text x={left + 10} y={y + 50} fontSize={11} fill={MUTE}>
              {known?.via ?? ""}
              {known?.paid && <tspan fill={CLAY}>{lang === "zh" ? " · 付费" : " · paid"}</tspan>}
            </text>
            {i < models.length - 1 && <Arrow d={`M${left + w + 3} ${y + 30} H${left + w + gap - 3}`} color={CLAY} />}
          </g>
        );
      })}
    </g>
  );
}

/** 箭头的三种颜色（几张图共用；同一页里 id 重复也没关系，样子一样） */
export function Markers() {
  return (
    <defs>
      {[
        ["ink", INK],
        ["clay", CLAY],
        ["pine", PINE],
      ].map(([id, color]) => (
        <marker key={id} id={`arrow-${id}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill={color} />
        </marker>
      ))}
    </defs>
  );
}

export function ArchitectureDiagram({ lang, chain }: { lang: AdminLang; chain?: string[] | null }) {
  const t = TEXT[lang];
  // 图上总是画设计的顺序；服务报的实际顺序不一样（比如本机只开了 Ollama、某一家没配 key）就在下面另写一行
  const live = chain && chain.length > 0 ? chain : null;
  const differs = live !== null && live.join("|") !== CHAT_DEFAULT.join("|");
  return (
    <figure className="mt-6">
      <div className="no-scrollbar overflow-x-auto">
        <svg viewBox="0 0 1200 880" className="block h-auto w-full min-w-[920px]" role="img" aria-label={t.title}>
          <Markers />

          {/* 网站这一头 */}
          <Box x={20} y={20} w={260} h={82} lines={t.user} kind="plain" />
          <Box x={320} y={20} w={420} h={82} lines={t.relay} kind="code" />
          <Arrow d="M280 56 H316" />
          <Arrow d="M530 102 V146" />
          <text x={545} y={130} fontSize={11} fill={MUTE}>
            {t.stream}
          </text>

          {/* Copilot 服务 */}
          <rect x={20} y={150} width={1160} height={430} fill="none" stroke={INK} strokeWidth={1} strokeDasharray="2 3" />
          <text x={36} y={172} fontSize={12} fill={MUTE} style={{ fontFamily: "var(--font-jost)" }}>
            {t.service}
          </text>
          <text x={36} y={190} fontSize={11.5} fill={CLAY}>
            {t.limits}
          </text>

          <Box x={40} y={300} w={150} h={82} lines={t.dispatch} kind="llm" tag={t.llm} />

          {/* 排行程那一路：摘条件 → 规划 agent → 引擎 → 判分 → 审查 agent，没做到的再排（最多 3 轮） */}
          <Box x={215} y={208} w={180} h={82} lines={t.intake} kind="llm" tag={t.llm} />
          <Box x={410} y={208} w={180} h={82} lines={t.planner} kind="llm" tag={t.llm} />
          <Box x={605} y={208} w={170} h={82} lines={t.plan} kind="engine" />
          <Box x={790} y={208} w={170} h={82} lines={t.grade} kind="code" />
          <Box x={975} y={208} w={185} h={82} lines={t.reviewer} kind="llm" tag={t.llm} />
          <Arrow d="M395 249 H406" />
          <Arrow d="M590 249 H601" />
          <Arrow d="M775 249 H786" />
          <Arrow d="M960 249 H971" />
          {/* 审查 agent 改了以后回到引擎再排 */}
          <Arrow d="M1067 290 V320 H690 V294" color={CLAY} />
          <text x={1055} y={312} fontSize={10.5} fill={CLAY} textAnchor="end">
            {t.loop}
          </text>
          {/* 都做到了（或轮数用完）就写说明 */}
          <Arrow d="M820 320 V346" />
          <text x={812} y={340} fontSize={11} fill={MUTE} textAnchor="end">
            {t.done}
          </text>
          <Box x={790} y={350} w={170} h={82} lines={t.writer} kind="llm" tag={t.llm} />
          <Box x={975} y={350} w={185} h={82} lines={t.finish} kind="code" />
          <Arrow d="M960 391 H971" />

          {/* 问问题那一路：search agent ⇄ 查询工具 */}
          <Box x={230} y={460} w={310} h={82} lines={t.agent} kind="llm" tag={t.llm} />
          <Box x={600} y={460} w={180} h={82} lines={t.tools} kind="code" />
          <Arrow d="M540 484 H596" />
          <text x={548} y={478} fontSize={10.5} fill={MUTE}>
            {t.lookup}
          </text>
          <Arrow d="M600 516 H544" />
          <text x={548} y={530} fontSize={10.5} fill={MUTE}>
            {t.results}
          </text>
          <Arrow d="M385 542 V562 H1067 V436" />

          {/* 调度员分给两路 */}
          <Arrow d="M190 318 C204 318 200 249 211 249" />
          <Arrow d="M190 364 C214 364 206 500 226 500" />
          {/* 回复回到网站 */}
          <Arrow d="M1160 391 H1172 V100 C1172 56 1110 56 1070 56 H744" dashed />

          {/* 模型顺序：调模型的几步都走这一排 */}
          <rect x={20} y={610} width={640} height={210} fill="none" stroke={CLAY} strokeWidth={1} />
          <text x={36} y={638} fontSize={16} fill={INK} style={{ fontFamily: "var(--font-serif)" }}>
            {t.chatTitle}
          </text>
          <text x={36} y={660} fontSize={11} fill={MUTE}>
            {t.defaults}
          </text>
          <Chain x={36} y={678} models={CHAT_DEFAULT} width={608} lang={lang} />
          <text x={36} y={760} fontSize={11.5} fill={MUTE}>
            {t.chatNote}
          </text>
          <text x={36} y={777} fontSize={11.5} fill={MUTE}>
            {t.chatNote2}
          </text>
          {live && (
            <text x={36} y={796} fontSize={11.5} fill={differs ? CLAY : PINE}>
              ● {t.live}
              {t.colon}
              {live.map((id) => MODEL_NAMES[id]?.name ?? id).join(" → ")}
            </text>
          )}
          {differs && (
            <text x={36} y={812} fontSize={11} fill={MUTE}>
              {t.liveDiffers.trim()}
            </text>
          )}
          <Arrow d="M115 382 V606" dashed color={CLAY} />

          {/* 每晚读公告 */}
          <rect x={690} y={610} width={490} height={210} fill="none" stroke={INK} strokeWidth={1} strokeDasharray="2 3" />
          <text x={706} y={638} fontSize={16} fill={INK} style={{ fontFamily: "var(--font-serif)" }}>
            {t.alertsTitle}
          </text>
          {t.alertsFlow.map((label, i) => {
            const x = 706 + i * 118;
            const llm = i === 1;
            return (
              <g key={label}>
                <rect x={x} y={656} width={104} height={54} fill={llm ? "#f7ece5" : "var(--color-paper)"} stroke={llm ? CLAY : INK} strokeWidth={1.2} />
                {wrap(label, lang === "zh" ? 7 : 14).map((line, j) => (
                  <text key={j} x={x + 8} y={676 + j * 16} fontSize={11.5} fill={INK}>
                    {line}
                  </text>
                ))}
                {i < 3 && <Arrow d={`M${x + 106} 683 H${x + 116}`} />}
              </g>
            );
          })}
          {/* 五个模型一行放不下：前三个一行、后两个一行 */}
          <text x={706} y={734} fontSize={11} fill={MUTE}>
            {ALERTS_DEFAULT.slice(0, 3).map((id) => MODEL_NAMES[id]?.name ?? id).join(" → ")} →
          </text>
          <text x={706} y={750} fontSize={11} fill={MUTE}>
            {ALERTS_DEFAULT.slice(3).map((id) => MODEL_NAMES[id]?.name ?? id).join(" → ")}
          </text>
          <text x={706} y={770} fontSize={11} fill={MUTE}>
            {t.alertsNote}
          </text>
          <text x={706} y={788} fontSize={11} fill={PINE}>
            {t.alertsUse}
          </text>

          <text x={20} y={854} fontSize={12} fill={MUTE}>
            {t.observe}
          </text>
        </svg>
      </div>
      <figcaption className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[11px] text-ink-soft">
        <span>
          <i className="mr-1.5 inline-block size-2.5 border border-clay-600 bg-[#f7ece5] align-middle" />
          {lang === "zh" ? "调模型的步骤" : "Calls a model"}
        </span>
        <span>
          <i className="mr-1.5 inline-block size-2.5 border border-ink bg-paper align-middle" />
          {lang === "zh" ? "确定的代码" : "Deterministic code"}
        </span>
        <span>
          <i className="mr-1.5 inline-block size-2.5 border border-[#4f6b3f] bg-[#e4eadc] align-middle" />
          {lang === "zh" ? "排行程引擎（不用模型）" : "Trip planner (no model)"}
        </span>
        <span className="text-mute">{t.note}</span>
      </figcaption>
    </figure>
  );
}

/** 短框里的字按字数换行（中文按字，英文按词） */
export function wrap(text: string, max: number): string[] {
  if (/[一-鿿]/.test(text)) {
    const out: string[] = [];
    for (let i = 0; i < text.length; i += max) out.push(text.slice(i, i + max));
    return out;
  }
  const out: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if ((line + " " + word).trim().length > max && line) {
      out.push(line);
      line = word;
    } else line = (line + " " + word).trim();
  }
  if (line) out.push(line);
  return out;
}
