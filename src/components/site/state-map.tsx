"use client";

/**
 * 页头“公园”：一张铺满整个屏幕的美国地图（12-09 先做了下拉的地图，12-10 仓库主人要全屏版：鼠标停在一个州上，州稍微放大，
 * 连出很多条线到州里的每座国家公园，带照片；两个版本对比以后留了全屏版）。有国家公园的 30 个州和 2 块海外领地是砂色、能选，
 * 没有的留白；加拿大落基山不在美国地图上，单独一个按钮。
 *
 * 悬停什么时候开始、切换、结束（鼠标扫过地图会经过很多州，从州移到卡片上中间也会经过别的州）：
 * - 停在一个有公园的州上 ENTER_MS 才展开，扫过去的不展开；
 * - 已经展开一个州时，移到别的州要停 SWITCH_MS 才换过去，路过的不换；
 * - 鼠标在连线的卡片上不收起，可以去点卡片；
 * - 移到海上、没有公园的州、地图外面，LEAVE_MS 以后收起；
 * - 点一下州把它钉住（再点一下、点海上、按 Esc 放开）。悬停只认鼠标，触屏上靠点。
 * 照片是每座公园代表景点的第一张（Wikimedia Commons，500px），只在展开时才加载。
 * 宽屏：卡片按公园在州里的方位围成一圈，再互相推开、不出屏幕；线从放大后的圆点连到卡片最近的一边。
 * 窄屏（手机，NARROW 以下）：围一圈放不下，点一个州地图拉近到这个州，公园圆点标上编号，卡片带同样的编号在地图下面横着滑。
 * 州界路径（四十多 KB）打开地图时才下载（us-map.generated.ts），公园的位置是服务端按同样的投影算好传进来的（src/lib/us-map.ts）
 */
import Link from "next/link";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { IconClose } from "@/components/icons";
import { US_MAP_HEIGHT, US_MAP_WIDTH } from "@/data/us-map-pieces.generated";
import type { UsMapState } from "@/data/us-map.generated";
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
/** 比这窄（像素）按手机排：拉近到州、卡片在下面横着滑 */
const NARROW = 768;
/** 手机上拉近到州时最多放大几倍（罗得岛这种小州不至于糊成一片） */
const MAX_ZOOM = 8;
/** 手机上编号圆点的半径（屏幕像素） */
const DOT_R = 9;

export const CANADA = "canada";

export interface MenuPark {
  code: string;
  nameZh: string;
  nameEn: string;
  bestMonths: number[];
  /** 在哪几个州（两个字母的代码）；加拿大的是空的 */
  states: string[];
  /** 圆点在地图上的位置（viewBox 坐标）；加拿大的是 null */
  at: [number, number] | null;
  site: boolean;
  /** 卡片上的照片（代表景点的第一张，500px 宽） */
  photo?: string;
}

export interface ParksMapText {
  byState: string;
  /** 触屏上的提示（点一个州） */
  mapHint: string;
  /** 有鼠标时的提示（停在州上、点一下钉住） */
  hoverHint: string;
  parkCount: string;
  noParks: string;
  allStates: string;
  legendParks: string;
  legendNone: string;
  alsoIn: string;
  canada: string;
  sites: string;
  inSeason: string;
  allParks: string;
  close: string;
}

type Menu = { parks: MenuPark[]; stateNames: Record<string, string>; territories: string[] };
type Box = { left: number; top: number; k: number; width: number; height: number };
type Card = { park: MenuPark; dot: [number, number]; x: number; y: number };

const noSubscribe = () => () => {};
/** 当前月份只在浏览器里算（页面是静态生成的），服务端渲染时不显示“当季” */
const useMonth = () =>
  useSyncExternalStore(
    noSubscribe,
    () => new Date().getMonth() + 1,
    () => null,
  );

const HOVER_QUERY = "(hover: hover)";
const subscribeHover = (callback: () => void) => {
  const query = window.matchMedia(HOVER_QUERY);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
};
/** 有没有鼠标：提示写“停在州上”还是“点一个州” */
const useCanHover = () =>
  useSyncExternalStore(
    subscribeHover,
    () => window.matchMedia(HOVER_QUERY).matches,
    () => true,
  );

/** 打开地图时才下载州界；下载过一次模块就缓存着，再打开不用等 */
function useStates() {
  const [states, setStates] = useState<UsMapState[] | null>(null);
  useEffect(() => {
    let alive = true;
    import("@/data/us-map.generated").then((module) => alive && setStates(module.usMapStates));
    return () => {
      alive = false;
    };
  }, []);
  return states;
}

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
  // 推不开的（州在屏幕角上、公园又多，比如阿拉斯加 8 座：卡片被屏幕边挡住、越推越挤）：
  // 不重叠的卡片留在原处，剩下的在屏幕上找离原位置最近、不压别的卡片也不压州的空位
  const clash = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.abs(a.x - b.x) < CARD_W + GAP && Math.abs(a.y - b.y) < CARD_H + GAP;
  const onState = (x: number, y: number) =>
    !(x + CARD_W / 2 <= ax0 - GAP || x - CARD_W / 2 >= ax1 + GAP || y + CARD_H / 2 <= ay0 - GAP || y - CARD_H / 2 >= ay1 + GAP);
  const kept: Card[] = [];
  const stuck: Card[] = [];
  for (const card of cards) (kept.some((other) => clash(card, other)) ? stuck : kept).push(card);
  if (stuck.length) {
    const STEP = 12;
    const [x0, x1] = [clampX(-Infinity), clampX(Infinity)];
    const [y0, y1] = [clampY(-Infinity), clampY(Infinity)];
    for (const card of stuck) {
      let best: [number, number] | null = null;
      let bestCost = Infinity;
      for (let x = x0; x <= x1; x += STEP) {
        for (let y = y0; y <= y1; y += STEP) {
          if (kept.some((other) => clash({ x, y }, other))) continue;
          // 压住州的位置只在实在没地方时才用
          const cost = (x - card.x) ** 2 + (y - card.y) ** 2 + (onState(x, y) ? 1e9 : 0);
          if (cost < bestCost) {
            bestCost = cost;
            best = [x, y];
          }
        }
      }
      if (best) [card.x, card.y] = best;
      kept.push(card);
    }
  }
  return cards;
}

/** 线的终点：卡片边上离圆点最近的那一点 */
function edgePoint(card: Card): [number, number] {
  const x = Math.min(Math.max(card.dot[0], card.x - CARD_W / 2), card.x + CARD_W / 2);
  const y = Math.min(Math.max(card.dot[1], card.y - CARD_H / 2), card.y + CARD_H / 2);
  return [x, y];
}

/** 打开地图的按钮（电脑上是导航栏的“公园”，手机菜单里是“按州找国家公园”）和地图本身 */
export function ParksMapMenu({
  locale,
  menu,
  text,
  className,
  onNavigate,
  children,
}: {
  locale: string;
  menu: Menu;
  text: ParksMapText;
  className?: string;
  /** 点了公园、跳到别的页面时（手机上顺便关掉菜单） */
  onNavigate?: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className={className}>
        {children}
      </button>
      {open &&
        createPortal(
          <ParksMap
            locale={locale}
            {...menu}
            text={text}
            onClose={close}
            onNavigate={() => {
              setOpen(false);
              onNavigate?.();
            }}
          />,
          document.body,
        )}
    </>
  );
}

function ParksMap({
  locale,
  parks,
  stateNames,
  territories,
  text,
  onClose,
  onNavigate,
}: Menu & {
  locale: string;
  text: ParksMapText;
  onClose: () => void;
  onNavigate: () => void;
}) {
  const states = useStates();
  const month = useMonth();
  const canHover = useCanHover();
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
  const narrow = area.width > 0 && area.width < NARROW;

  // 州 → 州里的公园（跨州的公园每个州都算），按地图上从北往南、从西往东排，手机上的编号按这个顺序
  const byState = useMemo(() => {
    const map = new Map<string, MenuPark[]>();
    for (const park of parks) {
      for (const code of park.states) map.set(code, [...(map.get(code) ?? []), park]);
      if (!park.states.length) map.set(CANADA, [...(map.get(CANADA) ?? []), park]);
    }
    for (const list of map.values()) list.sort((a, b) => (a.at && b.at ? a.at[1] - b.at[1] || a.at[0] - b.at[0] : 0));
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
    // 手机菜单已经锁住了滚动：这里就不动（两个一起关掉时，谁先恢复都不会把页面锁死）
    const previous = document.body.style.overflow;
    if (previous !== "hidden") document.body.style.overflow = "hidden";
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
      if (previous !== "hidden") document.body.style.overflow = previous;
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
  const aim = useCallback(
    (target: string | null, ms: number) => {
      if (pending.current === target) return;
      pending.current = target;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        pending.current = undefined;
        setActive(target);
      }, ms);
    },
    [setActive],
  );

  const onMove = (event: React.PointerEvent) => {
    // 手指拖过、点完抬起也会有 pointermove / pointerleave：只有鼠标才算悬停
    if (event.pointerType !== "mouse" || pinnedRef.current) return;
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
    setNone(null);
    if (pinned && active === code) {
      // 手机上拉近以后整块屏幕都是这个州，点它不收起（用“所有州”或点海上回去）
      if (narrow) return;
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
  /** 点了没有国家公园的州：标题里说一声（触屏上没有悬停，只能靠点）；手机上拉近时点到旁边的州不算 */
  const tapNone = (code: string) => {
    if (narrow && active) return;
    release();
    setNone(code);
  };

  // 宽屏展开的州：中心、圆点（放大、抬起以后在屏幕上的位置）、卡片
  const shown = useMemo(() => {
    if (narrow || !active || !box || !area.width) return null;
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
  }, [narrow, active, box, area, chipAt, byState, shapes]);

  // 手机上拉近到展开的州：整张图平移、放大，让这个州（留一圈边）铺满地图框
  const zoom = useMemo(() => {
    const shape = narrow && active && active !== CANADA ? shapes.get(active) : undefined;
    if (!shape) return { s: 1, transform: "translate(0px, 0px) scale(1)" };
    const [x0, y0, x1, y1] = shape.bounds;
    const s = Math.min(US_MAP_WIDTH / ((x1 - x0) * 1.4), US_MAP_HEIGHT / ((y1 - y0) * 1.4), MAX_ZOOM);
    const tx = US_MAP_WIDTH / 2 - ((x0 + x1) / 2) * s;
    const ty = US_MAP_HEIGHT / 2 - ((y0 + y1) / 2) * s;
    return { s, transform: `translate(${tx}px, ${ty}px) scale(${s})` };
  }, [narrow, active, shapes]);
  /** 屏幕上的 1 像素是地图上的多少：手机上的圆点、编号不随拉近变大 */
  const px = box ? 1 / (box.k * zoom.s) : 1;

  const raised = active && active !== CANADA ? shapes.get(active) : undefined;
  const list = useMemo(() => (active ? (byState.get(active) ?? []) : []), [active, byState]);

  // 手机上的编号圆点：挨得太近的（拱门和峡谷地）几轮互相推开，推开了的从真实位置拉一条细线过去
  const marks = useMemo(() => {
    if (!narrow) return [];
    const min = (2 * DOT_R + 2) * px;
    const items = list.flatMap((park, i) => (park.at ? [{ park, n: i + 1, at: park.at, x: park.at[0], y: park.at[1] }] : []));
    for (let round = 0; round < 40; round++) {
      let moved = false;
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          const a = items[i];
          const b = items[j];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          let dist = Math.hypot(dx, dy);
          if (dist >= min) continue;
          if (dist < 1e-6) {
            dx = Math.cos(j);
            dy = Math.sin(j);
            dist = 1;
          }
          const push = (min - dist) / 2 / dist;
          a.x -= dx * push;
          a.y -= dy * push;
          b.x += dx * push;
          b.y += dy * push;
          moved = true;
        }
      }
      if (!moved) break;
    }
    return items;
  }, [narrow, list, px]);
  const parkStates = [...byState.keys()].filter((code) => code !== CANADA);
  const stateCount = parkStates.filter((code) => !territories.includes(code)).length;
  const others = (park: MenuPark) => park.states.filter((code) => code !== active).map((code) => stateNames[code]);
  const listSep = locale === "en" ? ", " : "、";

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={text.byState}
      className="fixed inset-0 z-[70] overflow-hidden bg-paper text-ink tracking-normal whitespace-normal"
      onPointerMove={onMove}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse" && !pinnedRef.current && activeRef.current) aim(null, LEAVE_MS);
      }}
    >
      {/* 标题栏 */}
      <div className="absolute inset-x-0 top-0 z-20 flex h-[84px] items-center justify-between gap-4 px-5 sm:gap-6 sm:px-10">
        <div className="min-w-0">
          {narrow && active ? (
            <button type="button" onClick={release} className="eyebrow text-mute hover:text-ink">
              ← {text.allStates}
            </button>
          ) : (
            <p className="eyebrow text-mute">{text.byState}</p>
          )}
          {active ? (
            <p className="mt-1 truncate font-serif text-[22px] leading-tight sm:text-[28px]">
              {active === CANADA ? text.canada : stateNames[active]}
              <span className="ml-3 align-middle text-[12px] tracking-[0.1em] text-mute">{fill(text.parkCount, { n: list.length })}</span>
            </p>
          ) : (
            <p className="mt-1.5 line-clamp-2 max-w-2xl text-[12px] leading-5 text-ink-soft sm:text-[13px] sm:leading-6">
              {none
                ? fill(text.noParks, { state: stateNames[none] })
                : fill(canHover && !narrow ? text.hoverHint : text.mapHint, { states: stateCount, territories: territories.length })}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={text.close}
          className="inline-flex shrink-0 items-center gap-2 text-[12px] tracking-[0.14em] text-ink-soft hover:text-ink"
        >
          <span className="hidden sm:inline">{text.close}</span>
          <IconClose className="text-lg" />
        </button>
      </div>

      {/* 地图：等比铺满标题栏下面的空间（手机上靠上，下面留给卡片） */}
      <div className={`absolute inset-x-0 top-[84px] bottom-12 flex justify-center px-5 sm:px-10 ${narrow ? "items-start pt-2" : "items-center"}`}>
        <div
          ref={boxRef}
          className="relative"
          style={{ width: `min(100%, calc((100vh - 84px - 3rem) * ${US_MAP_WIDTH / US_MAP_HEIGHT}))`, aspectRatio: `${US_MAP_WIDTH} / ${US_MAP_HEIGHT}` }}
        >
          <svg
            viewBox={`0 0 ${US_MAP_WIDTH} ${US_MAP_HEIGHT}`}
            className={`absolute inset-0 block size-full ${narrow ? "overflow-hidden" : "overflow-visible"}`}
            onPointerDown={(event) => {
              if (event.target === event.currentTarget) release();
            }}
          >
            <g className="us-full-zoom" style={{ transform: zoom.transform }}>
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
                    onClick={() => (count ? pin(state.code) : tapNone(state.code))}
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
              {/* 州名缩写：手机上地图太小，字看不清，不写 */}
              {!narrow &&
                states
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
                <g key={raised.code} className={narrow ? "us-full-focus" : "us-full-raise"} pointerEvents="none">
                  <path d={raised.d} vectorEffect="non-scaling-stroke" />
                  {narrow
                    ? marks.map((mark) => (
                        <g key={mark.park.code}>
                          {Math.hypot(mark.x - mark.at[0], mark.y - mark.at[1]) > 2 * px && (
                            <>
                              <line x1={mark.at[0]} y1={mark.at[1]} x2={mark.x} y2={mark.y} className="stroke-gold" strokeWidth={0.8 * px} />
                              <circle cx={mark.at[0]} cy={mark.at[1]} r={1.6 * px} className="fill-gold" />
                            </>
                          )}
                          <circle cx={mark.x} cy={mark.y} r={DOT_R * px} className="fill-gold stroke-ink" strokeWidth={0.8 * px} />
                          <text x={mark.x} y={mark.y} dy="0.35em" textAnchor="middle" className="fill-on-gold font-sans font-medium" style={{ fontSize: 10 * px }}>
                            {mark.n}
                          </text>
                        </g>
                      ))
                    : list.map((park) =>
                        park.at ? <circle key={park.code} cx={park.at[0]} cy={park.at[1]} r={3.2} className="fill-ink stroke-paper" strokeWidth={1} /> : null,
                      )}
                </g>
              )}
            </g>
          </svg>
        </div>
      </div>

      {/* 宽屏：连线和卡片按屏幕像素画在最上面一层 */}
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
              park={card.park}
              index={i}
              locale={locale}
              month={month}
              text={text}
              others={others(card.park)}
              listSep={listSep}
              onNavigate={onNavigate}
              className="pointer-events-auto absolute"
              style={{ left: card.x - CARD_W / 2, top: card.y - CARD_H / 2 }}
            />
          ))}
        </div>
      )}

      {/* 手机：卡片带编号，紧跟在地图下面横着滑（屏幕矮的时候不压住底下的按钮） */}
      {narrow && active && box && (
        <div
          key={active}
          className="absolute inset-x-0 z-10 flex snap-x snap-mandatory scroll-px-5 gap-3 overflow-x-auto px-5 pt-2 pb-3"
          style={{ top: Math.min(box.top + box.height + 8, area.height - BOTTOM - CARD_H - 20) }}
        >
          {list.map((park, i) => (
            <ParkCard
              key={park.code}
              park={park}
              index={i}
              number={active === CANADA ? undefined : i + 1}
              locale={locale}
              month={month}
              text={text}
              others={others(park)}
              listSep={listSep}
              onNavigate={onNavigate}
              className="shrink-0 snap-start"
            />
          ))}
        </div>
      )}

      {/* 图例和加拿大落基山（手机上只留按钮和“看全部公园”） */}
      <div className="absolute bottom-0 left-0 z-20 flex h-12 items-center gap-x-5 px-5 text-[11px] text-ink-soft sm:gap-x-6 sm:px-10">
        <span className="hidden sm:inline">
          <i className="mr-1.5 inline-block size-2.5 border border-gold-deep/50 bg-gold/20 align-middle" />
          {text.legendParks}
        </span>
        <span className="hidden sm:inline">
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
            className={`border px-2.5 py-1 tracking-[0.08em] transition-colors ${active === CANADA ? "border-gold-deep bg-gold/30 text-ink" : "border-ink/20 hover:border-gold-deep"}`}
          >
            {text.canada} · {fill(text.parkCount, { n: byState.get(CANADA)!.length })}
          </button>
        )}
        <Link href={`/${locale}/parks`} onClick={onNavigate} className="link-line ml-2 text-[11px] tracking-[0.12em]">
          {text.allParks}
        </Link>
      </div>
    </div>
  );
}

function ParkCard({
  park,
  index,
  number,
  locale,
  month,
  text,
  others,
  listSep,
  onNavigate,
  className,
  style,
}: {
  park: MenuPark;
  index: number;
  /** 手机上和地图圆点对应的编号 */
  number?: number;
  locale: string;
  month: number | null;
  text: ParksMapText;
  others: string[];
  listSep: string;
  onNavigate: () => void;
  className: string;
  style?: React.CSSProperties;
}) {
  const [loaded, setLoaded] = useState(false);
  return (
    <Link
      href={`/${locale}/parks/${park.code}`}
      onClick={onNavigate}
      className={`us-full-card group block overflow-hidden border border-line bg-paper shadow-[0_14px_30px_-18px_rgb(26_21_14/0.45)] transition-colors hover:border-gold-deep ${className}`}
      style={{ ...style, width: CARD_W, height: CARD_H, animationDelay: `${120 + index * 45}ms` }}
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
        {number !== undefined && (
          <span className="absolute top-2 left-2 grid size-5 place-items-center rounded-full border border-ink bg-gold font-sans text-[10px] font-medium text-on-gold">
            {number}
          </span>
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
