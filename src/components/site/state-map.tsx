"use client";

/**
 * 页头“公园”菜单里的美国地图（12-09 仓库主人：按片区列着太繁琐，也看不出在哪个州）：50 个州加两块海外领地，
 * 有国家公园的州是浅绿、能点，没有的是米灰、点了只说“没有国家公园”；点一个州，它在地图上升起来，州里的公园按编号画出圆点，
 * 右边（手机上是下面）列出这些公园。加拿大落基山不在美国地图上，单独一个按钮。
 * 州界路径（四十多 KB）打开菜单时才下载（us-map.generated.ts），公园的位置是服务端按同样的投影算好传进来的（src/lib/us-map.ts）
 */
import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { IconArrowRight } from "@/components/icons";
import { US_MAP_HEIGHT, US_MAP_WIDTH, usMapPieces } from "@/data/us-map-pieces.generated";
import type { UsMapState } from "@/data/us-map.generated";
import { fill, otherName } from "@/i18n/format";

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
}

export interface StateMapText {
  byState: string;
  mapHint: string;
  parkCount: string;
  noParks: string;
  noParksNote: string;
  allStates: string;
  legendParks: string;
  legendNone: string;
  territory: string;
  alsoIn: string;
  canada: string;
  sites: string;
  inSeason: string;
  allParks: string;
}

const CANADA = "canada";

const noSubscribe = () => () => {};
/** 当前月份只在浏览器里算（页面是静态生成的），服务端渲染时不显示“当季” */
export const useMonth = () =>
  useSyncExternalStore(
    noSubscribe,
    () => new Date().getMonth() + 1,
    () => null,
  );

/** 打开菜单时才下载州界；下载过一次模块就缓存着，再打开不用等 */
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

export function StateMap({
  locale,
  parks,
  stateNames,
  territories,
  text,
  onNavigate,
  compact = false,
}: {
  locale: string;
  parks: MenuPark[];
  /** 州代码 → 这个语言的州名 */
  stateNames: Record<string, string>;
  /** 海外领地的代码 */
  territories: string[];
  text: StateMapText;
  onNavigate: () => void;
  /** 手机和平板：地图在上、列表在下 */
  compact?: boolean;
}) {
  const states = useStates();
  const month = useMonth();
  const [selected, setSelected] = useState<string | null>(null);
  const [hoverPark, setHoverPark] = useState<string | null>(null);
  const listSep = locale === "en" ? ", " : "、";

  // 州 → 州里的公园（跨州的公园每个州都算），按地图上从北往南、从西往东排，编号和圆点一一对应
  const byState = useMemo(() => {
    const map = new Map<string, MenuPark[]>();
    for (const park of parks) {
      for (const code of park.states) map.set(code, [...(map.get(code) ?? []), park]);
      if (!park.states.length) map.set(CANADA, [...(map.get(CANADA) ?? []), park]);
    }
    for (const list of map.values()) list.sort((a, b) => (a.at && b.at ? a.at[1] - b.at[1] || a.at[0] - b.at[0] : 0));
    return map;
  }, [parks]);
  const parkStates = [...byState.keys()].filter((code) => code !== CANADA);
  const stateCount = parkStates.filter((code) => !territories.includes(code)).length;
  const territoryCount = parkStates.filter((code) => territories.includes(code)).length;
  const chosen = selected ? (byState.get(selected) ?? []) : [];
  // 只有有公园的州才升起来；没有公园的州点了只在旁边说一句“没有国家公园”
  const raised = chosen.length ? states?.find((state) => state.code === selected) : undefined;

  const select = (code: string | null) => {
    setSelected(code);
    setHoverPark(null);
  };

  const map = (
    <div>
      <svg
        viewBox={`0 0 ${US_MAP_WIDTH} ${US_MAP_HEIGHT}`}
        className={`block h-auto w-full ${compact ? "" : "max-h-[calc(100vh-12rem)]"}`}
        role="group"
        aria-label={text.byState}
        onClick={(event) => {
          // 点在海上：回到所有州
          if (event.target === event.currentTarget) select(null);
        }}
      >
        {/* 阿拉斯加、夏威夷和两块领地的小框 */}
        {Object.entries(usMapPieces)
          .filter(([id]) => id !== "lower48")
          .map(([id, piece]) => (
            <rect
              key={id}
              x={piece.box[0] - 4}
              y={piece.box[1] - 4}
              width={piece.box[2] + 8}
              height={piece.box[3] + 8}
              className="fill-none stroke-line"
              strokeDasharray="3 3"
              pointerEvents="none"
            />
          ))}
        {states?.map((state) => {
          const count = byState.get(state.code)?.length ?? 0;
          const name = stateNames[state.code] ?? state.name;
          const title = count ? `${name} · ${fill(text.parkCount, { n: count })}` : fill(text.noParks, { state: name });
          return (
            <path
              key={state.code}
              d={state.d}
              vectorEffect="non-scaling-stroke"
              className={`us-state ${count ? "us-state-park" : "us-state-none"} ${raised && selected !== state.code ? "opacity-60" : ""}`}
              onClick={() => select(state.code === selected ? null : state.code)}
              {...(count
                ? {
                    role: "button",
                    tabIndex: 0,
                    "aria-label": title,
                    "aria-pressed": selected === state.code,
                    onKeyDown: (event: React.KeyboardEvent) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        select(state.code === selected ? null : state.code);
                      }
                    },
                  }
                : {})}
            >
              <title>{title}</title>
            </path>
          );
        })}
        {/* 有公园的州写上代码 */}
        {states
          ?.filter((state) => byState.has(state.code) && state.code !== raised?.code && !territories.includes(state.code))
          .map((state) => (
            <text
              key={state.code}
              x={state.label[0]}
              y={state.label[1]}
              dy="0.35em"
              textAnchor="middle"
              pointerEvents="none"
              className="fill-pine-700 font-sans text-[11px] tracking-[0.08em]"
            >
              {state.code}
            </text>
          ))}
        {/* 两块领地的名字写在框下面 */}
        {territories.map((code) => {
          const box = usMapPieces[code.toLowerCase()]?.box;
          return box ? (
            <text key={code} x={box[0] + box[2] / 2} y={box[1] + box[3] + 16} textAnchor="middle" pointerEvents="none" className="fill-mute text-[10px]">
              {stateNames[code]}
            </text>
          ) : null;
        })}
        {/* 点中的州：升起来，圆点和它一起 */}
        {raised && (
          <g key={raised.code} className={`us-state-raise ${raised.piece === "lower48" ? "" : `us-raise-${raised.piece}`}`} pointerEvents="none">
            <path
              d={raised.d}
              vectorEffect="non-scaling-stroke"
              className="fill-pine-500 stroke-pine-700"
            />
            {chosen.map((park, index) =>
              park.at ? (
                <g key={park.code} transform={`translate(${park.at[0]} ${park.at[1]})`}>
                  <circle
                    r={hoverPark === park.code ? 9 : 7}
                    className={`stroke-paper transition-[r] ${hoverPark === park.code ? "fill-ink" : "fill-gold"}`}
                    strokeWidth={1.5}
                  />
                  <text
                    dy="0.35em"
                    textAnchor="middle"
                    className={`font-sans text-[8.5px] font-medium ${hoverPark === park.code ? "fill-paper" : "fill-on-gold"}`}
                  >
                    {index + 1}
                  </text>
                </g>
              ) : null,
            )}
          </g>
        )}
      </svg>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] text-ink-soft">
        <span>
          <i className="mr-1.5 inline-block size-2.5 border border-pine-400 bg-pine-100 align-middle" />
          {text.legendParks}
        </span>
        <span>
          <i className="mr-1.5 inline-block size-2.5 border border-line bg-paper-deep align-middle" />
          {text.legendNone}
        </span>
        {byState.has(CANADA) && (
          <button
            type="button"
            onClick={() => select(selected === CANADA ? null : CANADA)}
            aria-pressed={selected === CANADA}
            className={`border px-2.5 py-1 tracking-[0.08em] transition-colors ${selected === CANADA ? "border-pine-500 bg-pine-500 text-paper" : "border-ink/25 hover:border-ink"}`}
          >
            {text.canada} · {fill(text.parkCount, { n: byState.get(CANADA)!.length })}
          </button>
        )}
      </div>
    </div>
  );

  const detail = (
    <div className="min-w-0">
      {!selected ? (
        <>
          <p className="eyebrow text-mute">{text.byState}</p>
          <p className="mt-3 text-[13px] leading-6 text-ink-soft">{fill(text.mapHint, { states: stateCount, territories: territoryCount })}</p>
          <ul className="mt-5 flex flex-wrap gap-1.5">
            {parkStates
              .sort((a, b) => (byState.get(b)?.length ?? 0) - (byState.get(a)?.length ?? 0))
              .map((code) => (
                <li key={code}>
                  <button
                    type="button"
                    onClick={() => select(code)}
                    className="border border-line px-2 py-1 text-[12px] transition-colors hover:border-pine-500 hover:text-pine-700"
                  >
                    {stateNames[code]} <span className="tabular-nums text-mute">{byState.get(code)?.length}</span>
                  </button>
                </li>
              ))}
          </ul>
        </>
      ) : (
        <>
          <button type="button" onClick={() => select(null)} className="text-[12px] text-mute hover:text-ink">
            ← {text.allStates}
          </button>
          <p className="eyebrow mt-4 text-mute">
            {selected === CANADA ? "Canada" : territories.includes(selected) ? text.territory : selected}
          </p>
          <h3 className="mt-1 font-serif text-3xl leading-tight">{selected === CANADA ? text.canada : stateNames[selected]}</h3>
          {chosen.length ? (
            <>
              <p className="mt-1 text-[12px] text-mute">{fill(text.parkCount, { n: chosen.length })}</p>
              <ol className="mt-4 space-y-1">
                {chosen.map((park, index) => {
                  const others = park.states.filter((code) => code !== selected).map((code) => stateNames[code]);
                  return (
                    <li key={park.code} onMouseEnter={() => setHoverPark(park.code)} onMouseLeave={() => setHoverPark(null)}>
                      <Link
                        href={`/${locale}/parks/${park.code}`}
                        onClick={onNavigate}
                        onFocus={() => setHoverPark(park.code)}
                        onBlur={() => setHoverPark(null)}
                        className="group grid grid-cols-[1.5rem_1fr] gap-x-2 py-1.5"
                      >
                        <span
                          className={`mt-1 inline-flex size-5 items-center justify-center rounded-full text-[10px] tabular-nums transition-colors ${
                            hoverPark === park.code ? "bg-ink text-paper" : "bg-gold text-on-gold"
                          } ${park.at ? "" : "invisible"}`}
                        >
                          {index + 1}
                        </span>
                        <span>
                          <span className="font-serif text-lg leading-tight transition-colors group-hover:text-clay-700">{park.nameZh}</span>
                          {month !== null && park.bestMonths.includes(month) && (
                            <span className="ml-2 align-middle text-[10px] tracking-[0.1em] text-clay-700">{text.inSeason}</span>
                          )}
                          {park.site && <span className="ml-2 align-middle text-[10px] tracking-[0.1em] text-mute">{text.sites}</span>}
                          <span className="block text-[10px] tracking-[0.14em] text-mute uppercase">{otherName(park.nameZh, park.nameEn)}</span>
                          {others.length > 0 && <span className="block text-[11px] text-mute">{fill(text.alsoIn, { states: others.join(listSep) })}</span>}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ol>
            </>
          ) : (
            <>
              <p className="mt-3 text-sm text-ink">{fill(text.noParks, { state: stateNames[selected] })}</p>
              <p className="mt-2 text-[13px] leading-6 text-ink-soft">{text.noParksNote}</p>
            </>
          )}
        </>
      )}
      <Link href={`/${locale}/parks`} onClick={onNavigate} className="link-line mt-8 inline-flex items-center gap-2 text-xs tracking-[0.12em]">
        {text.allParks}
        <IconArrowRight />
      </Link>
    </div>
  );

  return compact ? (
    <div className="space-y-6">
      {map}
      {detail}
    </div>
  ) : (
    <div className="grid grid-cols-[minmax(0,1fr)_20rem] items-start gap-x-12 xl:grid-cols-[minmax(0,1fr)_24rem]">
      {map}
      {detail}
    </div>
  );
}
