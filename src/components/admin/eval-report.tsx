/**
 * 后台的“测试和评测”页（/[locale]/admin/evals，11-22 仓库主人：把测试写进后台，从后台点进去看几轮测试的结果和对比）。
 * 数据是 src/data/eval-history.ts（按 copilot/eval/RESULTS.md 整理的静态数据，RESULTS.md 加了新的一轮就在那里补一条），
 * 不连 Copilot 服务；中英两套字写在这里和数据里，不进网站的翻译表
 */
import Link from "next/link";
import type { AdminLang } from "./architecture-diagram";
import { EVAL_ROUNDS, FINETUNE, FINETUNE_FLOW, GATES, KIND_LABEL, MODEL_COMPARE, MODEL_MATRIX, SOFT, TEST_LAYERS, type CompareRow, type EvalKind } from "@/data/eval-history";

const TEXT = {
  zh: {
    eyebrow: "Copilot 后台",
    heading: "测试和评测",
    intro:
      "网站和 Copilot 每一轮测试的成绩和对比。门禁每个 PR 都跑（回放录好的模型回答，不调云端）；模型对照、多 agent 对照是在本机或用免费额度单独跑的，每一轮都记在 copilot/eval/RESULTS.md。",
    back: "← 回到后台",
    layers: "测试一共几层",
    layersNote: "从最快、最便宜的到最慢、要模型的",
    soft: "多 agent 对照调度员",
    softNote: "软要求题：用户说了“中间休息一天”“每天开车不超过 3 小时”这类要求，排出来的行程做到了没有（代码逐条判）",
    softV1: "soft-v1：30 道有软要求的题（10 道英文、2 道多轮）",
    softV2: "soft-v2：20 道对照题（10 道中文、10 道英文），用户什么软要求都没提，不能无中生有",
    dispatcher: "调度员（原来的）",
    team: "多 agent",
    afterFix: "修了 S07、S13 以后",
    caught: (n: number) => `模型编了 ${n} 条，代码核对拦下`,
    invented: (n: number) => `无中生有 ${n} 题`,
    compare: "各模型对比",
    compareNote: "同一套题换模型跑，一行一个模型；粗体是这一列最好的（一半以上并列最高就不标），“微调后”那一行绿色是比原版好的",
    colModel: "模型",
    colRole: "在哪用",
    colSingle: "单句耗时",
    colTurn: "长对话每轮",
    oldMark: "12 月以前在旧代码上测的",
    jump: "跳到",
    models: "本机模型的更多项目（11-22）",
    modelsNote: "多轮对话、读公告、回答问题这些只在本机三个模型上比过：Qwen3.5 4B、Qwen3.5 35B-A3B、gpt-oss 20B；粗体是这一行最好的",
    suite: "评测组",
    finetune: "微调前后：在学校集群上微调本机模型",
    finetuneNote: "12-09，三个模型一个一个训：同一份训练数据，只学 Intake（从一句话里摘条件），LoRA。每格是“原版 → 微调后”，绿色是变好的",
    ftFlow: "流程：三个模型走的是同一条路（照组员画的 Qwen4 流程图重画）",
    ftGpu: "训练",
    ftParams: "训练的参数",
    ftEval: "怎么评测",
    notRun: "没测",
    gates: "门禁：每个 PR 都跑",
    gatesNote: "回放录好的回答，不调模型：多数组是本机 Qwen3.5 4B 录的，找资料、search agent、真实说法三组是 Gemini（线上模型）录的；低于基线不能合并",
    thisRun: "现在",
    baseline: "基线",
    rounds: "历次评测",
    roundsNote: "新的在上面；只列每一轮的主要数字，细节在 RESULTS.md",
    result: "结果",
    model: "模型 / 做法",
    score: "成绩",
  },
  en: {
    eyebrow: "Copilot dashboard",
    heading: "Tests and evals",
    intro:
      "Every round of results and comparisons for the site and the Copilot. The gates run on every PR (replaying recorded model answers, no cloud calls); model and multi-agent comparisons are run separately, locally or on free tiers, and each round is logged in copilot/eval/RESULTS.md.",
    back: "← Back to the dashboard",
    layers: "Layers of testing",
    layersNote: "From the fastest and cheapest to the slowest, model-backed ones",
    soft: "Multi-agent vs the dispatcher",
    softNote: "Soft-wish cases: the user asks for things like “a rest day in the middle” or “no more than 3 hours of driving a day”; code checks each one against the planned trip",
    softV1: "soft-v1: 30 cases with soft wishes (10 in English, 2 multi-turn)",
    softV2: "soft-v2: 20 control cases (10 Chinese, 10 English) with no soft wishes; nothing may be invented",
    dispatcher: "Dispatcher (before)",
    team: "Multi-agent",
    afterFix: "after fixing S07 and S13",
    caught: (n: number) => `${n} invented by the model, caught by the code check`,
    invented: (n: number) => `${n} invented`,
    compare: "All models compared",
    compareNote: "The same suites run on each model, one row per model; bold is the best in each column (not marked when more than half tie for the top), and green in a “fine-tuned” row means better than the base model",
    colModel: "Model",
    colRole: "Role",
    colSingle: "Per sentence",
    colTurn: "Per long-chat turn",
    oldMark: "measured before December on older code",
    jump: "Jump to",
    models: "More local-model comparisons (Nov 22)",
    modelsNote: "Multi-turn, alert reading and Q&A were only compared on three local models: Qwen3.5 4B, Qwen3.5 35B-A3B and gpt-oss 20B; bold is the best in each row",
    suite: "Suite",
    finetune: "Before and after fine-tuning on the school cluster",
    finetuneNote: "12-09, three models trained one at a time on the same data, Intake only (pulling conditions out of one message), with LoRA. Each cell is “base → fine-tuned”; green means better",
    ftFlow: "Workflow: all three models took the same path (redrawn from a teammate's Qwen4 diagram)",
    ftGpu: "Training",
    ftParams: "Trained parameters",
    ftEval: "How it was evaluated",
    notRun: "not run",
    gates: "Gates: run on every PR",
    gatesNote: "Replays recorded answers, no model calls: most suites were recorded with local Qwen3.5 4B, while retrieval, the search agent and real phrasing were recorded with Gemini (the production model); anything below baseline blocks the merge",
    thisRun: "Now",
    baseline: "Baseline",
    rounds: "Every round",
    roundsNote: "Newest first; headline numbers only, details in RESULTS.md. Result labels are quoted as written there, in Chinese",
    result: "Results",
    model: "Model / variant",
    score: "Score",
  },
} as const;

function Section({ id, title, note, children }: { id?: string; title: string; note?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mt-16 scroll-mt-24">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-line pb-3">
        <h2 className="font-serif text-2xl">{title}</h2>
        {note && <p className="max-w-3xl text-[11px] leading-5 text-mute">{note}</p>}
      </div>
      {children}
    </section>
  );
}

/** 一根横条：passed / total，颜色区分做法 */
function Bar({ label, passed, total, tone, sub }: { label: string; passed: number; total: number; tone: "pine" | "clay" | "mute"; sub?: string }) {
  const color = tone === "pine" ? "bg-pine-500" : tone === "clay" ? "bg-clay-600" : "bg-ink/25";
  return (
    <div className="grid grid-cols-[8.5rem_1fr_3.5rem] items-center gap-3 py-1.5 text-[13px]">
      <span className="truncate text-ink-soft" title={label}>{label}</span>
      <span className="relative h-3 bg-paper-deep">
        <span className={`absolute inset-y-0 left-0 ${color}`} style={{ width: `${(passed / total) * 100}%` }} />
      </span>
      <span className="text-right tabular-nums">
        {passed}/{total}
      </span>
      {sub && <span className="col-span-3 -mt-1 pl-[9.25rem] text-[11px] text-mute">{sub}</span>}
    </div>
  );
}

/** 微调表的一格比原版好不好：“3·33”这种先比组再比轮，耗时取区间的第一个数 */
function improved(before: string, after: string | null, better: "higher" | "lower"): boolean {
  if (after === null) return false;
  const nums = (text: string) => text.split("·").map((part) => Number.parseFloat(part));
  const [a, b] = [nums(before), nums(after)];
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return better === "higher" ? b[i] > a[i] : b[i] < a[i];
  }
  return false;
}

/** “25/25”“0.755”“82%”这类成绩换成可比的数（越大越好）；比不了的是 null */
function value(score: string): number | null {
  const ratio = score.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
  if (ratio) return Number(ratio[1]) / Number(ratio[2]);
  const pct = score.match(/^(\d+(?:\.\d+)?)%/);
  if (pct) return Number(pct[1]) / 100;
  const num = score.match(/^\d+(?:\.\d+)?$/);
  return num ? Number(score) : null;
}

/** 各模型对比的一格：12 月以前测的加 †，最好的粗体，微调后比原版好的标绿 */
function CompareTable({ t, zh }: { t: (typeof TEXT)[AdminLang]; zh: boolean }) {
  const cols = MODEL_COMPARE.columns;
  const allRows = MODEL_COMPARE.groups.flatMap((group) => group.rows);
  const best = new Map(
    cols.map((col) => {
      const nums = allRows.map((row) => (row.cells[col.key] ? value(row.cells[col.key]!) : null)).filter((n): n is number => n !== null);
      const top = Math.max(...nums);
      // 一半以上都是最高分（单句那几套大家都接近满分）就不加粗，免得整列都是粗体
      return [col.key, nums.length > 1 && nums.filter((n) => n === top).length * 2 <= nums.length ? top : null] as const;
    }),
  );
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full min-w-[1080px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-line align-bottom">
            <th className="eyebrow py-2.5 pr-4 text-left font-normal text-mute">{t.colModel}</th>
            <th className="eyebrow py-2.5 pr-4 text-left font-normal text-mute">{t.colRole}</th>
            {cols.map((col) => (
              <th key={col.key} className="py-2.5 pr-3 text-right text-[11px] leading-4 font-normal text-mute">
                {zh ? col.zh : col.en}
                <span className="block tabular-nums">/{col.total}</span>
              </th>
            ))}
            <th className="py-2.5 pr-3 text-right text-[11px] leading-4 font-normal text-mute">{t.colSingle}</th>
            <th className="py-2.5 text-right text-[11px] leading-4 font-normal text-mute">{t.colTurn}</th>
          </tr>
        </thead>
        {MODEL_COMPARE.groups.map((group) => (
          <tbody key={group.en}>
            <tr>
              <td colSpan={cols.length + 4} className="eyebrow pt-6 pb-2 text-gold-deep">
                {zh ? group.zh : group.en}
              </td>
            </tr>
            {group.rows.map((row, index) => {
              const base: CompareRow | undefined = row.finetuned ? group.rows[index - 1] : undefined;
              return (
                <tr key={`${row.name}-${index}`} className={`border-b border-line/60 ${row.finetuned ? "bg-paper-deep/60" : ""}`}>
                  <td className={`py-2 pr-4 whitespace-nowrap ${row.finetuned ? "pl-4 text-ink-soft" : "font-medium"}`}>{row.finetuned ? `↳ ${zh ? "微调后" : "fine-tuned"}` : row.name}</td>
                  <td className="py-2 pr-4 text-[12px] whitespace-nowrap text-mute">{row.finetuned ? "" : zh ? row.roleZh : row.roleEn}</td>
                  {cols.map((col) => {
                    const cell = row.cells[col.key];
                    if (!cell) return <td key={col.key} className="py-2 pr-3 text-right text-line">—</td>;
                    const old = row.old?.includes(col.key);
                    const isBest = best.get(col.key) !== null && value(cell) === best.get(col.key);
                    const better = base?.cells[col.key] ? (value(cell) ?? 0) > (value(base.cells[col.key]!) ?? 0) : false;
                    return (
                      <td
                        key={col.key}
                        title={old ? t.oldMark : undefined}
                        className={`py-2 pr-3 text-right whitespace-nowrap tabular-nums ${isBest ? "font-semibold" : ""} ${better ? "text-pine-600" : old ? "text-mute" : ""}`}
                      >
                        {cell}
                        {old && <sup className="ml-0.5 text-[9px]">†</sup>}
                      </td>
                    );
                  })}
                  <td className="py-2 pr-3 text-right text-[12px] whitespace-nowrap tabular-nums text-ink-soft">{zh ? row.singleZh : (row.singleEn ?? row.singleZh.replace("约 ", "~"))}</td>
                  <td className="py-2 text-right text-[12px] whitespace-nowrap tabular-nums text-ink-soft">{row.turn ?? ""}</td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}

export function EvalReport({ lang, locale }: { lang: AdminLang; locale: string }) {
  const t = TEXT[lang];
  const zh = lang === "zh";
  const rounds = [...EVAL_ROUNDS].reverse();
  return (
    <div className="mx-auto w-full max-w-[1400px] px-4 pt-28 pb-24 sm:px-10">
      <Link href={`/${locale}/admin`} className="text-[12px] text-mute hover:text-ink">
        {t.back}
      </Link>
      <p className="eyebrow mt-6 text-mute">{t.eyebrow}</p>
      <h1 className="mt-4 font-serif text-[clamp(2.2rem,4vw,3.4rem)] leading-tight">{t.heading}</h1>
      <p className="mt-3 max-w-3xl text-sm leading-7 text-ink-soft">{t.intro}</p>

      <nav className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px] text-ink-soft">
        <span className="eyebrow text-mute">{t.jump}</span>
        {([
          ["compare", t.compare],
          ["finetune", t.finetune],
          ["soft", t.soft],
          ["gates", t.gates],
          ["layers", t.layers],
          ["rounds", t.rounds],
        ] as const).map(([id, label]) => (
          <a key={id} href={`#${id}`} className="link-line">
            {label}
          </a>
        ))}
      </nav>

      <Section id="compare" title={t.compare} note={t.compareNote}>
        <CompareTable t={t} zh={zh} />
        <ul className="mt-4 max-w-4xl list-disc space-y-1.5 pl-5 text-[12.5px] leading-6 text-ink-soft">
          {(zh ? MODEL_COMPARE.notesZh : MODEL_COMPARE.notesEn).map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </Section>

      <Section id="finetune" title={t.finetune} note={t.finetuneNote}>
        <p className="eyebrow mt-8 text-mute">{t.ftFlow}</p>
        <ol className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {FINETUNE_FLOW.map((step, i) => {
            const last = i === FINETUNE_FLOW.length - 1;
            const rowEnd = i % 3 === 2;
            return (
              <li
                key={step.en}
                className={`relative flex min-h-[15rem] flex-col p-7 ${last ? "bg-pine-800 text-paper" : "border border-line bg-paper shadow-[0_18px_36px_-30px_rgb(26_21_14/0.5)]"}`}
              >
                <div className="flex items-baseline gap-4">
                  <span className={`font-serif text-[3.2rem] leading-none tabular-nums ${last ? "text-gold" : "text-gold/80"}`}>{String(i + 1).padStart(2, "0")}</span>
                  <h3 className="font-serif text-[1.6rem] leading-tight">{zh ? step.zh : step.en}</h3>
                </div>
                <span className={`mt-4 block h-px w-12 ${last ? "bg-gold/60" : "bg-gold-deep/50"}`} />
                <p className={`mt-4 text-[14px] leading-7 ${last ? "text-pine-100" : "text-ink-soft"}`}>{zh ? step.detailZh : step.detailEn}</p>
                {step.perModel && (
                  <dl className={`mt-auto pt-5 ${last ? "" : "text-[13px]"}`}>
                    {FINETUNE.models.map((model, m) => (
                      <div
                        key={model.name}
                        className={`flex items-baseline justify-between gap-3 border-t py-1.5 ${last ? "border-paper/15" : "border-line/70"}`}
                      >
                        <dt className={`text-[12.5px] ${last ? "text-pine-200" : "text-mute"}`}>{model.name.replace("-A3B", "")}</dt>
                        <dd className={`tabular-nums ${last ? `font-serif ${m === 2 ? "text-[1.55rem] text-gold" : "text-[1.15rem]"}` : ""}`}>{step.perModel![m]}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {!rowEnd && !last && (
                  <span aria-hidden className="absolute top-1/2 -right-[13px] z-10 hidden size-[22px] -translate-y-1/2 place-items-center rounded-full border border-gold-deep/40 bg-paper text-[12px] text-gold-deep lg:grid">
                    →
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-line">
                <th className="eyebrow py-2.5 pr-4 text-left font-normal text-mute">{t.suite}</th>
                {FINETUNE.models.map((model) => (
                  <th key={model.name} className="py-2.5 pr-4 text-right font-normal whitespace-nowrap">
                    <span className="eyebrow text-mute">{model.name}</span>
                    <a href={`https://github.com/momomojun/Team/pull/${model.pr}`} className="ml-2 text-[11px] text-mute underline-offset-2 hover:text-ink hover:underline">
                      #{model.pr}
                    </a>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {([
                [t.ftGpu, (m: (typeof FINETUNE.models)[number]) => (zh ? m.gpuZh : m.gpuEn)],
                [t.ftParams, (m: (typeof FINETUNE.models)[number]) => (zh ? m.paramsZh : m.paramsEn)],
                [t.ftEval, (m: (typeof FINETUNE.models)[number]) => (zh ? m.evalZh : m.evalEn)],
              ] as const).map(([label, pick]) => (
                <tr key={label} className="border-b border-line/60 text-[12.5px] text-mute">
                  <td className="py-2 pr-4">{label}</td>
                  {FINETUNE.models.map((model) => (
                    <td key={model.name} className="py-2 pr-4 text-right">
                      {pick(model)}
                    </td>
                  ))}
                </tr>
              ))}
              {FINETUNE.rows.map((row) => (
                <tr key={row.suiteEn} className="border-b border-line/60">
                  <td className="py-2 pr-4 text-ink-soft">{zh ? row.suiteZh : row.suiteEn}</td>
                  {row.cells.map(([before, after], index) => (
                    <td key={index} className="py-2 pr-4 text-right whitespace-nowrap tabular-nums">
                      <span className="text-mute">{before}</span>
                      <span className="mx-1.5 text-mute">→</span>
                      {after === null ? (
                        <span className="text-mute">{t.notRun}</span>
                      ) : (
                        <span className={improved(before, after, row.better) ? "font-semibold text-pine-600" : ""}>{after}</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="mt-4 max-w-4xl list-disc space-y-1.5 pl-5 text-[12.5px] leading-6 text-ink-soft">
          {(zh ? FINETUNE.notesZh : FINETUNE.notesEn).map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </Section>

      <Section id="soft" title={t.soft} note={t.softNote}>
        <div className="mt-6 grid gap-x-12 gap-y-8 lg:grid-cols-2">
          <div>
            <p className="text-[13px] font-medium">{t.softV1}</p>
            {SOFT.v1.map((row) => (
              <div key={row.model} className="mt-3">
                <p className="eyebrow text-mute">{row.model}</p>
                <Bar label={t.dispatcher} passed={row.dispatcher} total={SOFT.v1Total} tone="mute" />
                <Bar label={t.team} passed={row.team} total={SOFT.v1Total} tone="pine" />
                {row.teamFixed !== undefined && row.teamFixed !== row.team && (
                  <Bar label={`${t.team} · ${t.afterFix}`} passed={row.teamFixed} total={SOFT.v1Total} tone="clay" />
                )}
              </div>
            ))}
          </div>
          <div>
            <p className="text-[13px] font-medium">{t.softV2}</p>
            {SOFT.v2.length === 0 && <p className="mt-3 text-sm text-mute">—</p>}
            {SOFT.v2.map((row) => (
              <div key={row.model} className="mt-3">
                <p className="eyebrow text-mute">{row.model}</p>
                <Bar label={t.dispatcher} passed={row.dispatcher} total={SOFT.v2Total} tone="mute" />
                <Bar
                  label={t.team}
                  passed={row.team}
                  total={SOFT.v2Total}
                  tone="pine"
                  sub={[row.invented > 0 ? t.invented(row.invented) : "", row.caught > 0 ? t.caught(row.caught) : ""].filter(Boolean).join(" · ") || undefined}
                />
              </div>
            ))}
          </div>
        </div>
      </Section>

      <Section id="gates" title={t.gates} note={t.gatesNote}>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-line">
                <th className="eyebrow py-2.5 pr-4 text-left font-normal text-mute">{t.suite}</th>
                <th className="eyebrow py-2.5 pr-4 text-right font-normal text-mute">{t.thisRun}</th>
                <th className="eyebrow py-2.5 pr-4 text-right font-normal text-mute">{t.baseline}</th>
              </tr>
            </thead>
            <tbody>
              {GATES.map((gate) => (
                <tr key={gate.suiteEn} className="border-b border-line/60">
                  <td className="py-2 pr-4 text-ink-soft">{zh ? gate.suiteZh : gate.suiteEn}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{zh ? gate.score : ("scoreEn" in gate ? gate.scoreEn : gate.score)}</td>
                  <td className="py-2 pr-4 text-right tabular-nums text-mute">{gate.baseline}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section id="layers" title={t.layers} note={t.layersNote}>
        <div className="mt-4 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
          {TEST_LAYERS.map((layer) => (
            <div key={layer.nameEn} className="border-b border-line py-4">
              <p className="eyebrow text-mute">{zh ? layer.nameZh : layer.nameEn}</p>
              <p className="mt-2 font-serif text-[1.9rem] leading-none tabular-nums">{zh ? layer.count : ("countEn" in layer ? layer.countEn : layer.count)}</p>
              <p className="mt-2 text-[12px] leading-5 text-ink-soft">{zh ? layer.whatZh : layer.whatEn}</p>
              <p className="mt-1 text-[11px] text-mute">
                <code>{layer.command}</code>
              </p>
            </div>
          ))}
        </div>
      </Section>

      <Section id="local" title={t.models} note={t.modelsNote}>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-line">
                <th className="eyebrow py-2.5 pr-4 text-left font-normal text-mute">{t.suite}</th>
                {MODEL_MATRIX.models.map((model) => (
                  <th key={model} className="eyebrow py-2.5 pr-4 text-right font-normal whitespace-nowrap text-mute">
                    {model}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {MODEL_MATRIX.rows.map((row) => {
                const numbers = row.values.map(value);
                const best = Math.max(...numbers.map((n) => n ?? -Infinity));
                return (
                  <tr key={row.suiteEn} className="border-b border-line/60">
                    <td className="py-2 pr-4 text-ink-soft">{zh ? row.suiteZh : row.suiteEn}</td>
                    {row.values.map((cell, index) => (
                      <td key={index} className={`py-2 pr-4 text-right tabular-nums ${numbers[index] === best && numbers.filter((n) => n === best).length < numbers.filter((n) => n !== null).length ? "font-semibold" : ""}`}>
                        {cell}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[11px] leading-5 text-mute">{zh ? MODEL_MATRIX.speedZh : MODEL_MATRIX.speedEn}</p>
      </Section>

      <Section id="rounds" title={t.rounds} note={t.roundsNote}>
        <ol className="mt-2">
          {rounds.map((round) => (
            <li key={`${round.date}-${round.titleEn}`} className="grid gap-x-8 gap-y-2 border-b border-line py-6 lg:grid-cols-[11rem_1fr_1.1fr]">
              <div>
                <p className="tabular-nums text-[13px]">{round.date}</p>
                <p className="mt-1 inline-block border border-line px-1.5 py-0.5 text-[10px] tracking-wide text-mute uppercase">
                  {KIND_LABEL[round.kind as EvalKind][lang]}
                </p>
              </div>
              <div>
                <h3 className="font-serif text-lg leading-snug">{zh ? round.titleZh : round.titleEn}</h3>
                <p className="mt-2 text-[13px] leading-6 text-ink-soft">{zh ? round.summaryZh : round.summaryEn}</p>
              </div>
              {round.results.length > 0 && (
                <table className="w-full self-start border-collapse text-[12.5px]">
                  <tbody>
                    {round.results.map((result, index) => (
                      <tr key={index} className="border-b border-line/50 last:border-b-0">
                        <td className="py-1 pr-3 text-ink-soft">{result.suite}</td>
                        <td className="py-1 pr-3 text-mute">{result.model}</td>
                        <td className="py-1 text-right whitespace-nowrap tabular-nums" title={result.note}>
                          {result.score}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </li>
          ))}
        </ol>
      </Section>
    </div>
  );
}
