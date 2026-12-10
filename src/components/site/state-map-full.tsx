"use client";

/**
 * 页头“公园”的全屏版（12-10 仓库主人：地图铺满整个屏幕，鼠标停在一个州上，州稍微放大，连出很多条线到州里的每座国家公园，
 * 带照片；和下拉版 state-map.tsx 并排放在导航栏里，比较以后留一个）。
 *
 * 悬停什么时候开始、切换、结束（鼠标扫过地图会经过很多州，从州移到卡片上中间也会经过别的州）：
 * - 停在一个有公园的州上 ENTER_MS 才展开，扫过去的不展开；
 * - 已经展开一个州时，移到别的州要停 SWITCH_MS 才换过去，路过的不换；
 * - 鼠标在连线的卡片上不收起，可以去点卡片；
 * - 移到海上、没有公园的州、地图外面，LEAVE_MS 以后收起；
 * - 点一下州把它钉住（再点一下、点海上、按 Esc 放开），触屏上靠点。
 * 照片是每座公园代表景点的第一张（Wikimedia Commons，500px），只在展开时才加载。
 * 卡片位置：按公园在州里的方位围成一圈，再互相推开、不出屏幕；线从放大后的圆点连到卡片最近的一边
 */
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconClose } from "@/components/icons";
import { CANADA, type MenuPark, type StateMapText, useMonth, useStates } from "@/components/site/state-map";
import { US_MAP_HEIGHT, US_MAP_WIDTH } from "@/data/us-map-pieces.generated";
import { fill, otherName } from "@/i18n/format";

const ENTER_MS = 120;
const SWITCH_MS = 280;
const LEAVE_MS = 350;
/** 展开的州放大多少、往上抬多少（地图坐标），和 globals.css 的 .us-full-raise 一样 */
const RAISE_SCALE = 1.12;
const RAISE_LIFT = 10;
/** 卡片的大小（像素） */
const CARD_W = 184;
const CARD_H = 168;
const GAP = 14;
/** 顶上标题栏的高度（像素），卡片不压住它 */
const TOP = 84;
/** 底下图例栏的高度（像素），卡片也不压住它 */
const BOTTOM = 52;

export interface FullMapText extends StateMapText {
  close: string;
  hoverHint: string;
}

type Box = { left: number; top: number; k: number; width: number; height: number };
type Card = { park: MenuPark; dot: [number, number]; x: number; y: number };

/** 从 SVG 路径的数字里取出范围（地图坐标），用来算州的中心和大小 */
function bounds(d: string): [number, number, number, number] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const match of d.matchAll(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g)) {
    const x = Number(match[1]);
    const y = Number(match[2]);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

/**
 * 卡片围成一圈：先按公园相对州中心的方位排序，均匀分到一圈上（整体转到和实际方位最接近的角度），
 * 再几轮互相推开、限制在屏幕里
 */
function layout(
  center: [number, number],
  radius: number,
  dots: { park: MenuPark; dot: [number, number] }[],
  area: { width: number; height: number },
  /** 升起的州在屏幕上的范围：卡片不压在它上面（州在屏幕边上时，卡片被边缘挡回来会压住州，比如加州） */
  avoid: [number, number, number, number],
) {
  const n = dots.length;
  const angle = (dot: [number, number]) => Math.atan2(dot[1] - center[1], dot[0] - center[0]);
  const sorted = [...dots].sort((a, b) => angle(a.dot) - angle(b.dot));
  const step = (2 * Math.PI) / Math.max(n, 1);
  // 只有一两座时朝屏幕中心的反方向放（往外推，不压在地图中间）
  const outward = Math.atan2(center[1] - area.height / 2, center[0] - area.width / 2);
  let base = outward;
  if (n > 2) {
    let sin = 0;
    let cos = 0;
    sorted.forEach((item, i) => {
      sin += Math.sin(angle(item.dot) - i * step);
      cos += Math.cos(angle(item.dot) - i * step);
    });
    base = Math.atan2(sin, cos);
  } else if (n === 2) {
    base = outward - step / 4;
  }
  const clampX = (x: number) => Math.min(Math.max(x, CARD_W / 2 + GAP), area.width - CARD_W / 2 - GAP);
  const clampY = (y: number) => Math.min(Math.max(y, TOP + CARD_H / 2), area.height - BOTTOM - CARD_H / 2);
  const cards: Card[] = sorted.map((item, i) => ({
    ...item,
    x: clampX(center[0] + radius * Math.cos(base + i * step)),
    y: clampY(center[1] + radius * Math.sin(base + i * step)),
  }));
  const [ax0, ay0, ax1, ay1] = avoid;
  for (let round = 0; round < 60; round++) {
    let moved = false;
    // 压在州上的卡片：往上下左右里挪得最少、又不出屏幕的那个方向推出去
    for (const card of cards) {
      const left = card.x - CARD_W / 2;
      const right = card.x + CARD_W / 2;
      const top = card.y - CARD_H / 2;
      const bottom = card.y + CARD_H / 2;
      if (right <= ax0 - GAP || left >= ax1 + GAP || bottom <= ay0 - GAP || top >= ay1 + GAP) continue;
      const options = [
        { dx: ax0 - GAP - right, dy: 0 },
        { dx: ax1 + GAP - left, dy: 0 },
        { dx: 0, dy: ay0 - GAP - bottom },
        { dx: 0, dy: ay1 + GAP - top },
      ]
        .filter(({ dx, dy }) => clampX(card.x + dx) === card.x + dx && clampY(card.y + dy) === card.y + dy)
        .sort((a, b) => Math.abs(a.dx + a.dy) - Math.abs(b.dx + b.dy));
      if (!options.length) continue;
      card.x += options[0].dx;
      card.y += options[0].dy;
      moved = true;
    }
    for (let i = 0; i < cards.length; i++) {
      for (let j = i + 1; j < cards.length; j++) {
        const a = cards[i];
        const b = cards[j];
        const overlapX = CARD_W + GAP - Math.abs(a.x - b.x);
        const overlapY = CARD_H + GAP - Math.abs(a.y - b.y);
        if (overlapX <= 0 || overlapY <= 0) continue;
        moved = true;
        // 沿重叠少的那个方向推开
        if (overlapX < overlapY) {
          const push = (overlapX / 2) * (a.x < b.x ? -1 : 1);
          a.x = clampX(a.x + push);
          b.x = clampX(b.x - push);
        } else {
          const push = (overlapY / 2) * (a.y < b.y ? -1 : 1);
          a.y = clampY(a.y + push);
          b.y = clampY(b.y - push);
        }
      }
    }
    if (!moved) break;
  }
  return cards;
}

/** 线的终点：卡片边上离圆点最近的那一点 */
function edgePoint(card: Card): [number, number] {
  const x = Math.min(Math.max(card.dot[0], card.x - CARD_W / 2), card.x + CARD_W / 2);
  const y = Math.min(Math.max(card.dot[1], card.y - CARD_H / 2), card.y + CARD_H / 2);
  return [x, y];
}

export function FullscreenParksMenu({
  locale,
  menu,
  text,
  label,
}: {
  locale: string;
  menu: { parks: MenuPark[]; stateNames: Record<string, string>; territories: string[] };
  text: FullMapText;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className="nav-line inline-flex items-center gap-1.5">
        {label}
      </button>
      {open && createPortal(<FullscreenMap locale={locale} {...menu} text={text} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function FullscreenMap({
  locale,
  parks,
  stateNames,
  territories,
  text,
  onClose,
}: {
  locale: string;
  parks: MenuPark[];
  stateNames: Record<string, string>;
  territories: string[];
  text: FullMapText;
  onClose: () => void;
}) {
  const states = useStates();
  const month = useMonth();
  const rootRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const canadaRef = useRef<HTMLButtonElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [area, setArea] = useState({ width: 0, height: 0 });
  /** 加拿大落基山按钮的上边中点（屏幕像素）：它的卡片排在按钮上面 */
  const [chipAt, setChipAt] = useState<[number, number] | null>(null);
  const [active, setActiveState] = useState<string | null>(null);
  const [pinned, setPinnedState] = useState(false);
  const [none, setNone] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** 计时器要切到哪个州（null 是收起，undefined 是没有在等）；见下面 onMove */
  const pending = useRef<string | null | undefined>(undefined);
  const activeRef = useRef<string | null>(null);
  const pinnedRef = useRef(false);
  // 计时器、事件里要用最新的状态：改状态的同时改 ref（不等 effect，渲染慢的时候 effect 会落后）
  const setActive = useCallback((value: string | null) => {
    activeRef.current = value;
    setActiveState(value);
  }, []);
  const setPinned = useCallback((value: boolean) => {
    pinnedRef.current = value;
    setPinnedState(value);
  }, []);

  const byState = useMemo(() => {
    const map = new Map<string, MenuPark[]>();
    for (const park of parks) {
      for (const code of park.states) map.set(code, [...(map.get(code) ?? []), park]);
      if (!park.states.length) map.set(CANADA, [...(map.get(CANADA) ?? []), park]);
    }
    return map;
  }, [parks]);
  const shapes = useMemo(() => new Map((states ?? []).map((state) => [state.code, { ...state, bounds: bounds(state.d) }])), [states]);

  // 地图在屏幕上的位置和缩放：卡片、线都按屏幕像素算
  useLayoutEffect(() => {
    const measure = () => {
      const root = rootRef.current?.getBoundingClientRect();
      const rect = boxRef.current?.getBoundingClientRect();
      if (!root || !rect) return;
      setArea({ width: root.width, height: root.height });
      setBox({ left: rect.left - root.left, top: rect.top - root.top, k: rect.width / US_MAP_WIDTH, width: rect.width, height: rect.height });
      const chip = canadaRef.current?.getBoundingClientRect();
      if (chip) setChipAt([chip.left - root.left + chip.width / 2, chip.top - root.top]);
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (boxRef.current) observer.observe(boxRef.current);
    if (rootRef.current) observer.observe(rootRef.current);
    return () => observer.disconnect();
  }, []);

  // 后面的页面不跟着滚；Esc 先放开展开的州，再按一次关掉
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (activeRef.current) {
        pending.current = undefined;
        clearTimeout(timer.current);
        setActive(null);
        setPinned(false);
      } else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
      clearTimeout(timer.current);
    };
  }, [onClose, setActive, setPinned]);

  /**
   * 悬停只看“鼠标现在在什么上面”（整层的 pointermove），不靠每个州、每张卡片各自的进出事件：卡片和地图是叠着的两层，
   * 从卡片移到州上时进出事件的顺序靠不住。pending 记着计时器要切到哪（undefined 是没有在等），同一个目标只计一次时
   */
  const settle = useCallback(() => {
    pending.current = undefined;
    clearTimeout(timer.current);
  }, []);
  const aim = useCallback((target: string | null, ms: number) => {
    if (pending.current === target) return;
    pending.current = target;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      pending.current = undefined;
      setActive(target);
    }, ms);
  }, [setActive]);

  const onMove = (event: React.PointerEvent) => {
    if (pinnedRef.current) return;
    const element = event.target as Element;
    // 在卡片上：保持现在展开的
    if (element.closest(".us-full-card")) return settle();
    const code = element.closest<HTMLElement | SVGElement>("[data-state]")?.dataset.state;
    if (code && byState.has(code)) {
      setNone(null);
      if (code === activeRef.current) settle();
      else aim(code, activeRef.current ? SWITCH_MS : ENTER_MS);
      return;
    }
    // 没有公园的州、海上、标题栏：等一会儿收起
    setNone(code ?? null);
    if (activeRef.current) aim(null, LEAVE_MS);
    else settle();
  };
  const pin = (code: string) => {
    settle();
    if (pinned && active === code) {
      setPinned(false);
      setActive(null);
    } else {
      setActive(code);
      setPinned(true);
    }
  };
  const release = () => {
    settle();
    setPinned(false);
    setActive(null);
  };

  // 展开的州：中心、圆点（放大、抬起以后在屏幕上的位置）、卡片
  const shown = useMemo(() => {
    if (!active || !box || !area.width) return null;
    const list = byState.get(active) ?? [];
    if (active === CANADA) {
      if (!chipAt) return null;
      // 加拿大的按钮在左下角：卡片排成一行放在它上面
      const cards = list.map((park, i) => ({
        park,
        dot: chipAt,
        x: Math.min(chipAt[0] + (i - (list.length - 1) / 2) * (CARD_W + GAP) + CARD_W / 2, area.width - CARD_W / 2 - GAP),
        y: chipAt[1] - CARD_H / 2 - 60,
      }));
      return { center: chipAt, cards };
    }
    const shape = shapes.get(active);
    if (!shape) return null;
    const [x0, y0, x1, y1] = shape.bounds;
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const toScreen = (x: number, y: number): [number, number] => [
      box.left + (cx + (x - cx) * RAISE_SCALE) * box.k,
      box.top + (cy + (y - cy) * RAISE_SCALE - RAISE_LIFT) * box.k,
    ];
    const center = toScreen(cx, cy);
    const half = (Math.hypot(x1 - x0, y1 - y0) / 2) * RAISE_SCALE * box.k;
    const radius = Math.max(half + CARD_W * 0.55, (list.length * (CARD_W + GAP)) / (2 * Math.PI), 200);
    const dots = list.filter((park) => park.at).map((park) => ({ park, dot: toScreen(park.at![0], park.at![1]) }));
    const [sx0, sy0] = toScreen(x0, y0);
    const [sx1, sy1] = toScreen(x1, y1);
    return { center, cards: layout(center, radius, dots, area, [sx0, sy0, sx1, sy1]) };
  }, [active, box, area, chipAt, byState, shapes]);

  const raised = active && active !== CANADA ? shapes.get(active) : undefined;
  const parkStates = [...byState.keys()].filter((code) => code !== CANADA);
  const stateCount = parkStates.filter((code) => !territories.includes(code)).length;

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={text.byState}
      className="fixed inset-0 z-[70] overflow-hidden bg-paper text-ink tracking-normal whitespace-normal"
      onPointerMove={onMove}
      onPointerLeave={() => {
        if (!pinnedRef.current && activeRef.current) aim(null, LEAVE_MS);
      }}
    >
      {/* 标题栏 */}
      <div className="absolute inset-x-0 top-0 z-20 flex h-[84px] items-center justify-between gap-6 px-6 sm:px-10">
        <div className="min-w-0">
          <p className="eyebrow text-mute">{text.byState}</p>
          {active ? (
            <p className="mt-1 truncate font-serif text-[28px] leading-tight">
              {active === CANADA ? text.canada : stateNames[active]}
              <span className="ml-3 align-middle text-[12px] tracking-[0.1em] text-mute">
                {fill(text.parkCount, { n: byState.get(active)?.length ?? 0 })}
              </span>
            </p>
          ) : (
            <p className="mt-1.5 max-w-2xl text-[13px] leading-6 text-ink-soft">
              {none ? fill(text.noParks, { state: stateNames[none] }) : fill(text.hoverHint, { states: stateCount, territories: territories.length })}
            </p>
          )}
        </div>
        <button type="button" onClick={onClose} className="inline-flex shrink-0 items-center gap-2 text-[12px] tracking-[0.14em] text-ink-soft hover:text-ink">
          {text.close}
          <IconClose className="text-lg" />
        </button>
      </div>

      {/* 地图：等比铺满标题栏下面的空间 */}
      <div className="absolute inset-x-0 top-[84px] bottom-12 flex items-center justify-center px-6 sm:px-10">
        <div
          ref={boxRef}
          className="relative"
          style={{ width: `min(100%, calc((100vh - 84px - 3rem) * ${US_MAP_WIDTH / US_MAP_HEIGHT}))`, aspectRatio: `${US_MAP_WIDTH} / ${US_MAP_HEIGHT}` }}
        >
          <svg
            viewBox={`0 0 ${US_MAP_WIDTH} ${US_MAP_HEIGHT}`}
            className="absolute inset-0 block size-full overflow-visible"
            onPointerDown={(event) => {
              if (event.target === event.currentTarget) release();
            }}
          >
            {states?.map((state) => {
              const count = byState.get(state.code)?.length ?? 0;
              const name = stateNames[state.code] ?? state.name;
              return (
                <path
                  key={state.code}
                  d={state.d}
                  vectorEffect="non-scaling-stroke"
                  data-state={state.code}
                  className={`us-state ${count ? "us-state-park" : "us-state-none"} ${active && active !== state.code ? "opacity-40" : ""}`}
                  onClick={() => (count ? pin(state.code) : release())}
                  {...(count
                    ? {
                        role: "button",
                        tabIndex: 0,
                        "aria-label": `${name} · ${fill(text.parkCount, { n: count })}`,
                        "aria-pressed": active === state.code,
                        onKeyDown: (event: React.KeyboardEvent) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            pin(state.code);
                          }
                        },
                      }
                    : { "aria-hidden": true })}
                />
              );
            })}
            {states
              ?.filter((state) => byState.has(state.code) && state.code !== active && !territories.includes(state.code))
              .map((state) => (
                <text
                  key={state.code}
                  x={state.label[0]}
                  y={state.label[1]}
                  dy="0.35em"
                  textAnchor="middle"
                  pointerEvents="none"
                  className={`fill-mute font-sans text-[9px] tracking-[0.18em] transition-opacity ${active ? "opacity-30" : ""}`}
                >
                  {state.code}
                </text>
              ))}
            {raised && (
              <g key={raised.code} className="us-full-raise" pointerEvents="none">
                <path d={raised.d} vectorEffect="non-scaling-stroke" />
                {(byState.get(raised.code) ?? []).map((park) =>
                  park.at ? <circle key={park.code} cx={park.at[0]} cy={park.at[1]} r={3.2} className="fill-gold stroke-ink" strokeWidth={0.6} /> : null,
                )}
              </g>
            )}
          </svg>
        </div>
      </div>

      {/* 连线和卡片：按屏幕像素画在最上面一层 */}
      {shown && (
        <div key={active} className="pointer-events-none absolute inset-0 z-10">
          <svg className="absolute inset-0 size-full" aria-hidden="true">
            {shown.cards.map((card, i) => {
              const [ex, ey] = edgePoint(card);
              // 线稍微弯一点：控制点从中点往州中心的反方向偏
              const mx = (card.dot[0] + ex) / 2;
              const my = (card.dot[1] + ey) / 2;
              const nx = mx - shown.center[0];
              const ny = my - shown.center[1];
              const len = Math.hypot(nx, ny) || 1;
              const bend = Math.min(36, Math.hypot(ex - card.dot[0], ey - card.dot[1]) * 0.12);
              const d = `M${card.dot[0]},${card.dot[1]} Q${mx + (nx / len) * bend},${my + (ny / len) * bend} ${ex},${ey}`;
              return (
                <g key={card.park.code} className="us-full-line" style={{ animationDelay: `${i * 45}ms` }}>
                  <path d={d} pathLength={1} className="fill-none stroke-gold-deep" strokeWidth={0.9} />
                  <circle cx={ex} cy={ey} r={2.4} className="fill-gold" />
                </g>
              );
            })}
          </svg>
          {shown.cards.map((card, i) => (
            <ParkCard
              key={card.park.code}
              card={card}
              index={i}
              locale={locale}
              month={month}
              text={text}
              others={card.park.states.filter((code) => code !== active).map((code) => stateNames[code])}
              listSep={locale === "en" ? ", " : "、"}
              onNavigate={onClose}
            />
          ))}
        </div>
      )}

      {/* 图例和加拿大落基山 */}
      <div className="absolute bottom-0 left-0 z-20 flex h-12 items-center gap-x-6 px-6 text-[11px] text-ink-soft sm:px-10">
        <span>
          <i className="mr-1.5 inline-block size-2.5 border border-gold-deep/50 bg-gold/20 align-middle" />
          {text.legendParks}
        </span>
        <span>
          <i className="mr-1.5 inline-block size-2.5 border border-line bg-paper align-middle" />
          {text.legendNone}
        </span>
        {byState.has(CANADA) && (
          <button
            ref={canadaRef}
            type="button"
            data-state={CANADA}
            onClick={() => pin(CANADA)}
            aria-pressed={active === CANADA}
            className={`border px-2.5 py-1 tracking-[0.08em] transition-colors ${active === CANADA ? "border-ink bg-ink text-gold" : "border-ink/20 hover:border-gold-deep"}`}
          >
            {text.canada} · {fill(text.parkCount, { n: byState.get(CANADA)!.length })}
          </button>
        )}
        <Link href={`/${locale}/parks`} onClick={onClose} className="link-line ml-2 text-[11px] tracking-[0.12em]">
          {text.allParks}
        </Link>
      </div>
    </div>
  );
}

function ParkCard({
  card,
  index,
  locale,
  month,
  text,
  others,
  listSep,
  onNavigate,
}: {
  card: Card;
  index: number;
  locale: string;
  month: number | null;
  text: FullMapText;
  others: string[];
  listSep: string;
  onNavigate: () => void;
}) {
  const [loaded, setLoaded] = useState(false);
  const { park } = card;
  return (
    <Link
      href={`/${locale}/parks/${park.code}`}
      onClick={onNavigate}
      className="us-full-card group pointer-events-auto absolute block overflow-hidden border border-line bg-paper shadow-[0_14px_30px_-18px_rgb(26_21_14/0.45)] transition-colors hover:border-gold-deep"
      style={{ left: card.x - CARD_W / 2, top: card.y - CARD_H / 2, width: CARD_W, height: CARD_H, animationDelay: `${120 + index * 45}ms` }}
    >
      <span className="relative block h-[104px] overflow-hidden bg-paper-deep">
        {park.photo && (
          // eslint-disable-next-line @next/next/no-img-element -- Commons 的缩略图本身就是小图，展开时才渲染
          <img
            src={park.photo}
            alt=""
            loading="eager"
            decoding="async"
            onLoad={() => setLoaded(true)}
            className={`size-full object-cover transition-[opacity,transform] duration-700 group-hover:scale-[1.04] ${loaded ? "opacity-100" : "opacity-0"}`}
          />
        )}
      </span>
      <span className="block px-3 pt-2">
        <span className="block truncate font-serif text-[15px] leading-tight transition-colors group-hover:text-clay-700">
          {park.nameZh}
          {month !== null && park.bestMonths.includes(month) && <span className="ml-1.5 align-middle text-[9px] tracking-[0.1em] text-clay-700">{text.inSeason}</span>}
          {park.site && <span className="ml-1.5 align-middle text-[9px] tracking-[0.1em] text-mute">{text.sites}</span>}
        </span>
        <span className="mt-0.5 block truncate text-[9px] tracking-[0.14em] text-mute uppercase">{otherName(park.nameZh, park.nameEn)}</span>
        {others.length > 0 && <span className="block truncate text-[10px] text-mute">{fill(text.alsoIn, { states: others.join(listSep) })}</span>}
      </span>
    </Link>
  );
}
