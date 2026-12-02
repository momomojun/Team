"use client";

import type { CSSProperties, ReactNode } from "react";
import { closedIn } from "@/components/attractions/attraction-card";
import { CommonsImage } from "@/components/commons-image";
import type { HeaderPhoto } from "@/components/site/page-header";
import type { AttractionWithPhoto } from "@/data/attractions";
import type { Photo } from "@/data/attractions/types";
import { fill, formatDuration, joinAnd } from "@/i18n/format";
import { popularRank } from "@/lib/popularity";
import { formatClock } from "@/lib/sun";
import { recordYears, ROAD_LIKELY, roadStatus } from "@/lib/roads";
import { dayColor } from "./day-colors";
import { roadNoteFor, roadWarn } from "./road-note";
import type { DayView, PlannerText } from "./types";

/** 早于这个时间出发，算“一早就要出发” */
const EARLY_DEPART = 6 * 60 + 30;
/** 晚于这个时间才回到住处，提醒一下 */
const LATE_RETURN = 21 * 60 + 30;
/** 每段行程最多点名几个景点 */
const HIGHLIGHTS = 4;
const KM_PER_MILE = 1.609;
const money = (amount: number) => `$${Math.round(amount).toLocaleString("en-US")}`;

/** 出发地和终点是不是同一个地方（生成攻略时两头的 id 不一样，按名字和位置比） */
function samePlace(a: { id: string; name: string; lat: number; lon: number }, b: { id: string; name: string; lat: number; lon: number }) {
  return a.id === b.id || a.name === b.name || (Math.abs(a.lat - b.lat) < 0.001 && Math.abs(a.lon - b.lon) < 0.001);
}

/** 必去优先，其次按热度名次（徒步按 AllTrails 的） */
function importance(stop: AttractionWithPhoto) {
  return (stop.mustSee ? 0 : 1000) + (popularRank(stop) ?? 500);
}

/** 这天主要在哪个公园：景点最多的那个 */
function mainPark(view: DayView): string | undefined {
  const counts = new Map<string, number>();
  for (const { stop } of view.rows) counts.set(stop.park, (counts.get(stop.park) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** 封面上的字一行一行浮上来（只在第一次出现时；减少动画时不动） */
const rise = (index: number): CSSProperties => ({ animationDelay: `${120 + index * 90}ms` });

/**
 * 行程总览：一句话概括（几天、几个公园、从哪到哪）、几个数字、按公园分段的描述、
 * 开车最多的一天和要注意的事，再加每天一张照片卡，点一张跳到那天。
 * 12-01 改版（仓库主人：行程页要照首页的风格、做到 awwwards 获奖作品的水准）：最上面是封面——这趟几座公园的大照片拼在一起，
 * 大标题、日期和几个数字压在照片下半部；原来每天一行的表格换成照片卡（这天最重要的一站的照片、大号的天数、去哪几站、几点到几点、住哪）
 */
export function TripOverview({
  views,
  dateLabels,
  parkName,
  month,
  startDate,
  dayCount,
  text,
  onJump,
  extraNotes = [],
  seriousNote,
  budget,
  covers = [],
  dayPhotos = [],
  children,
}: {
  views: DayView[];
  /** 每天的日期（定了出发日期才有） */
  dateLabels: (string | null)[];
  parkName: (code: string) => string;
  month: number | null;
  startDate: string;
  dayCount: number;
  text: PlannerText;
  onJump: (day: number) => void;
  /** 天气、实时公告要注意的事，接在后面 */
  extraNotes?: string[];
  /** 排进了行程、但要请用户务必慎重考虑的（婴儿要背着爬梯子、带老人走特别累的路线）：放在“要注意”的最前面、最醒目 */
  seriousNote?: string;
  /** 预算合计（美元） */
  budget?: { total: number; perPerson: number };
  /** 封面照片：这趟去的公园的首图（最多三张拼在一起） */
  covers?: HeaderPhoto[];
  /** 每天照片卡用的照片（这天最重要的一站的第一张；图集还没取到是 undefined） */
  dayPhotos?: (Photo | undefined)[];
  /** 接在总览下面的内容（公园实时公告） */
  children?: ReactNode;
}) {
  const t = text.plan.overview;
  const duration = (minutes: number) => formatDuration(minutes, text.units);
  const stops = views.flatMap((view) => view.rows.map((row) => row.stop));
  if (stops.length === 0) return null;

  const origin = views[0]?.from;
  const destination = views.at(-1)?.to;
  const parkCodes = [...new Set(stops.map((stop) => stop.park))];
  const parkList = parkCodes.map(parkName).join(" · ");
  const parkJoined = joinAnd(parkCodes.map(parkName), t.and, text.units);
  const mustSee = stops.filter((stop) => stop.mustSee).length;
  // 没安排景点、但要换住处的一天（比如最后一天开回机场）也是开车的一天
  const moving = (view: DayView) => view.rows.length === 0 && view.timeline.returnAt !== undefined;
  const totalDrive = views.reduce((sum, view) => sum + (view.rows.length > 0 || moving(view) ? view.timeline.driveMin : 0), 0);
  const activeDays = views.filter((view) => view.rows.length > 0 || moving(view));
  const averageDrive = activeDays.length ? Math.round(totalDrive / activeDays.length) : 0;
  const hikeKm = stops.reduce((sum, stop) => sum + (stop.hike?.distanceMi ?? 0), 0) * KM_PER_MILE;
  // 中间几晚住过的地方（不算出发地和终点）
  const stays = views
    .slice(0, -1)
    .map((view) => view.to)
    .filter((lodging) => lodging && !lodging.endpoint);
  const stayCount = new Set(stays.map((lodging) => lodging!.id)).size;
  const departs = activeDays.map((view) => view.timeline.departAt).filter((m): m is number => m !== undefined);
  const earliest = departs.length ? Math.min(...departs) : undefined;

  // 按主要公园把连续的几天分成一段
  const segments: { from: number; to: number; park?: string }[] = [];
  for (const view of views) {
    const park = mainPark(view);
    const last = segments.at(-1);
    if (last && last.park === park) last.to = view.day;
    else segments.push({ from: view.day, to: view.day, park });
  }
  const range = (from: number, to: number) =>
    from === to ? fill(t.oneDay, { n: from + 1 }) : fill(t.dayRange, { a: from + 1, b: to + 1 });
  const segmentText = segments.map((segment) => {
    const days = views.slice(segment.from, segment.to + 1);
    if (!segment.park) {
      const last = days.at(-1);
      return days.every(moving) && last?.to
        ? fill(t.transferDays, { range: range(segment.from, segment.to), to: last.to.name })
        : fill(t.restDays, { range: range(segment.from, segment.to) });
    }
    const segmentStops = days.flatMap((view) => view.rows.map((row) => row.stop));
    const picked = new Set(
      [...segmentStops]
        .sort((a, b) => importance(a) - importance(b))
        .slice(0, HIGHLIGHTS)
        .map((stop) => stop.id),
    );
    // 挑出来的景点按游览顺序念
    const highlights = segmentStops.filter((stop) => picked.has(stop.id)).map((stop) => stop.nameZh);
    const more = segmentStops.length - highlights.length;
    const lodging = [
      ...new Set(
        days
          .map((view) => view.to)
          .filter((stay) => stay && !stay.endpoint)
          .map((stay) => stay!.name),
      ),
    ];
    return fill(t.segment, {
      range: range(segment.from, segment.to),
      park: parkName(segment.park),
      highlights: highlights.join(text.units.listSep),
      more: more > 0 ? fill(t.more, { n: segmentStops.length }) : "",
      lodging: lodging.length ? fill(t.segmentLodging, { names: lodging.join(text.units.listSep) }) : "",
    });
  });

  // 开车最多的一天，第一天、最后一天多半是进出公园的长途
  const longest = activeDays.reduce((best, view) => (view.timeline.driveMin > best.timeline.driveMin ? view : best), activeDays[0]);
  const longestReason =
    longest.day === 0 && origin?.endpoint === "origin"
      ? fill(t.fromOrigin, { name: origin.name })
      : longest.day === views.length - 1 && destination?.endpoint === "destination"
        ? fill(t.toDestination, { name: destination.name })
        : "";

  // 要注意的事
  const notes: string[] = [];
  for (const view of activeDays) {
    const first = view.timeline.entries[0];
    if (view.timeline.departAt !== undefined && view.timeline.departAt < EARLY_DEPART) {
      notes.push(
        fill(first?.slot === "sunrise" ? t.earlySunrise : t.early, {
          day: view.day + 1,
          time: formatClock(view.timeline.departAt, text.units.clock),
          name: view.rows[0]?.stop.nameZh ?? "",
        }),
      );
    }
    if (view.timeline.returnAt !== undefined && view.timeline.returnAt > LATE_RETURN) {
      notes.push(fill(t.late, { day: view.day + 1, time: formatClock(view.timeline.returnAt, text.units.clock) }));
    }
    if (view.timeline.overloaded) notes.push(fill(t.overloaded, { day: view.day + 1 }));
    const fullLots = view.timeline.entries.flatMap((entry, k) =>
      entry.warnings.includes("parkingFull") && view.rows[k]?.item.status === "planned" ? [view.rows[k].stop.nameZh] : [],
    );
    if (fullLots.length) notes.push(fill(t.parking, { day: view.day + 1, names: fullLots.join(text.units.listSep) }));
  }
  // 班车：哪几天要坐哪条线
  const shuttleDays = new Map<string, number[]>();
  for (const view of activeDays) {
    const lines = new Set(
      [...view.timeline.entries.map((entry) => entry.shuttle?.line), view.timeline.returnShuttle?.line].filter(
        (line): line is string => Boolean(line),
      ),
    );
    for (const line of lines) shuttleDays.set(line, [...(shuttleDays.get(line) ?? []), view.day + 1]);
  }
  for (const [line, days] of shuttleDays) {
    notes.push(fill(t.shuttle, { line: text.shuttleNames[line] ?? line, days: days.join(text.units.listSep), count: days.length }));
  }
  const booking = stops.filter((stop) => stop.permit);
  if (booking.length) notes.push(fill(t.booking, { n: booking.length, names: booking.map((s) => s.nameZh).join(text.units.listSep) }));
  const closedNow = stops.filter((stop) => closedIn(stop, null) === "all");
  if (closedNow.length) notes.push(fill(t.closedNow, { names: closedNow.map((s) => s.nameZh).join(text.units.listSep) }));
  // 季节性道路：定了日期就按每天的日期看往年通不通，不到一半的年份通车才提醒；路通了就能去的景点不再按月份说
  const byRoad = new Set<string>();
  for (const view of startDate ? views : []) {
    const said = new Set<string>();
    for (const { item, stop } of view.rows) {
      const road = view.date ? roadNoteFor(stop.id, view.date, text) : null;
      if (!road) continue;
      if (road.decides) byRoad.add(stop.id);
      if (item.status !== "planned" || !road.note || !roadWarn(road) || said.has(road.road.id)) continue;
      said.add(road.road.id);
      // 这几天里哪天往年通车的年份至少一半、把握最大，提一句挪过去
      const later = views
        .map((other) => ({ day: other.day, status: other.date ? roadStatus(road.road, other.date) : null }))
        .flatMap(({ day, status }) =>
          status?.kind === "odds" && status.open / status.known >= ROAD_LIKELY
            ? [{ day, n: status.known, k: status.open, phase: status.phase }]
            : [],
        )
        .sort((a, b) => b.k / b.n - a.k / a.n)[0];
      notes.push(
        fill(text.plan.roads.overview, {
          day: view.day + 1,
          road: road.name,
          note: road.note,
          later: later
            ? fill(later.phase === "opening" ? text.plan.roads.later : text.plan.roads.earlier, {
                day: later.day + 1,
                years: recordYears(later.n, text.plan.roads),
                k: later.k,
              })
            : "",
        }),
      );
    }
  }
  const closedMonth =
    month !== null ? stops.filter((stop) => closedIn(stop, month) === "month" && !byRoad.has(stop.id)) : [];
  if (closedMonth.length) notes.push(fill(t.closed, { names: closedMonth.map((s) => s.nameZh).join(text.units.listSep), month: month! }));
  const emptyDays = views.filter((view) => view.rows.length === 0 && !moving(view)).map((view) => view.day + 1);
  if (emptyDays.length) notes.push(fill(t.emptyDays, { days: emptyDays.join(text.units.listSep), count: emptyDays.length }));
  notes.push(...extraNotes);

  const dateRange =
    startDate && dateLabels[0] && dateLabels.at(-1)
      ? fill(t.dateRange, { from: dateLabels[0], to: dateLabels.at(-1)! })
      : month !== null
        ? fill(t.monthOnly, { m: month })
        : null;
  const stats: [string, string, string?][] = [
    [t.stops, fill(t.stopsValue, { n: stops.length }), mustSee ? fill(t.mustSee, { n: mustSee }) : undefined],
    [t.drive, duration(totalDrive), fill(t.perDay, { d: duration(averageDrive) })],
    ...(hikeKm >= 1 ? ([[t.hike, fill(t.kmValue, { km: Math.round(hikeKm), mi: Math.round(hikeKm / 1.609) })]] as [string, string][]) : []),
    ...(stayCount ? ([[t.lodging, fill(t.lodgingValue, { n: stayCount })]] as [string, string][]) : []),
    ...(earliest !== undefined ? ([[t.earliest, formatClock(earliest, text.units.clock)]] as [string, string][]) : []),
    ...(budget
      ? ([[t.budget, money(budget.total), fill(t.budgetSub, { amount: money(budget.perPerson) })]] as [string, string, string][])
      : []),
  ];

  return (
    <section id="plan-overview" className="scroll-mt-32">
      {covers.length > 0 ? (
        <div className="relative -mx-5 overflow-hidden bg-night text-white sm:-mx-10">
          {/* 几座公园的首图拼在一起，中间留一像素的缝（首页的照片墙那样） */}
          <div className={`absolute inset-0 grid gap-px ${covers.length === 1 ? "" : covers.length === 2 ? "grid-cols-2" : "grid-cols-3"}`}>
            {covers.slice(0, 3).map((photo, index) => (
              <div key={photo.src} className="relative overflow-hidden">
                <CommonsImage
                  src={photo.src}
                  alt=""
                  fill
                  priority={index === 0}
                  sizes={covers.length === 1 ? "100vw" : `${Math.ceil(100 / Math.min(covers.length, 3))}vw`}
                  className="animate-drift object-cover"
                />
              </div>
            ))}
          </div>
          {/* 下半部压深，字看得清；最上面也压一点，页头压在照片上看得清 */}
          <div
            aria-hidden
            className="absolute inset-0 bg-[linear-gradient(to_top,rgb(0_8_21/0.94)_0%,rgb(0_8_21/0.72)_40%,rgb(0_8_21/0.42)_72%,rgb(0_8_21/0.5)_100%)]"
          />
          <div className="relative mx-auto flex min-h-[min(84vh,800px)] max-w-[1600px] flex-col justify-end px-5 pt-36 pb-12 sm:px-10 sm:pb-16">
            <p className="cover-rise eyebrow text-clay-600" style={rise(0)}>
              {t.eyebrow}
            </p>
            <h2
              className="cover-rise mt-5 max-w-5xl font-serif text-[clamp(2.6rem,6.2vw,5.8rem)] leading-[1.06] tracking-[0.02em] text-balance [word-break:keep-all]"
              style={rise(1)}
            >
              {fill(t.title, { parks: parkList, days: dayCount })}
            </h2>
            {dateRange && (
              <p className="cover-rise mt-5 text-[15px] tracking-[0.12em] text-white/80" style={rise(2)}>
                {dateRange}
              </p>
            )}
            <dl
              className="cover-rise mt-10 grid grid-cols-2 gap-x-6 gap-y-7 border-t border-white/20 pt-7 sm:grid-cols-3 lg:grid-cols-6"
              style={rise(3)}
            >
              {stats.map(([label, value, sub]) => (
                <div key={label} className="flex flex-col-reverse">
                  <dt className="mt-2.5 text-[12px] tracking-[0.06em] text-white/60">
                    {label}
                    {sub && <span className="ml-2 text-white/80">{sub}</span>}
                  </dt>
                  <dd className="font-serif text-[clamp(1.5rem,2.3vw,2.1rem)] leading-none tabular-nums lining-nums">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
          <p className="absolute right-4 bottom-3 max-w-[60%] truncate text-right text-[10px] tracking-[0.06em] text-white/50 sm:right-10">
            {covers.slice(0, 3).map((photo, index) => (
              <a key={photo.src} href={photo.href} target="_blank" rel="noreferrer" className="hover:text-white">
                {index > 0 && " / "}
                {photo.caption} · {photo.credit}
              </a>
            ))}
          </p>
        </div>
      ) : (
        <>
          <h2 className="section-title">{t.eyebrow}</h2>
          <div className="mt-6 flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2">
            <h3 className="font-serif text-[clamp(1.8rem,3vw,2.6rem)] leading-tight">{fill(t.title, { parks: parkList, days: dayCount })}</h3>
            {dateRange && <p className="text-sm text-ink-soft">{dateRange}</p>}
          </div>
          <dl className="mt-8 grid grid-cols-2 border-t border-line sm:grid-cols-3 lg:grid-cols-6">
            {stats.map(([label, value, sub]) => (
              <div key={label} className="flex flex-col-reverse border-b border-line py-4 pr-4">
                <dt className="mt-1.5 text-xs text-mute">
                  {label}
                  {sub && <span className="ml-2 text-ink-soft">{sub}</span>}
                </dt>
                <dd className="text-[22px] leading-7 font-medium tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </>
      )}

      <div className="mt-12 grid gap-10 lg:grid-cols-12">
        <div className="space-y-4 font-serif text-[16px] leading-8 text-ink-soft lg:col-span-7">
          <p className="text-ink">
            {origin && destination
              ? fill(t.opening, {
                  origin: origin.name,
                  days: dayCount,
                  parks: parkJoined,
                  n: stops.length,
                  back: fill(samePlace(origin, destination) ? t.backSame : t.backOther, { destination: destination.name }),
                })
              : fill(t.openingNoOrigin, { days: dayCount, parks: parkJoined, n: stops.length })}
          </p>
          <p>{segmentText.join("")}</p>
          {longest && (
            <p>
              {fill(t.driveLine, {
                total: duration(totalDrive),
                day: longest.day + 1,
                longest: duration(longest.timeline.driveMin),
                reason: longestReason,
              })}
            </p>
          )}
        </div>
        {(notes.length > 0 || seriousNote) && (
          <div className="lg:col-span-5">
            <p className="text-xs tracking-[0.1em] text-clay-700">{t.headsUp}</p>
            {seriousNote && <p className="mt-3 bg-alert px-4 py-3 text-sm font-medium leading-6 text-white">{seriousNote}</p>}
            <ul className="mt-3 space-y-2 border-l border-clay-600 pl-4 text-sm leading-6 text-ink-soft">
              {notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* 每天一张照片卡：这天最重要的一站的照片、大号的天数、去哪几站、几点到几点、开车多久、住哪；点一张跳到那天 */}
      <ol className="mt-12 grid grid-cols-2 gap-px sm:grid-cols-3 lg:grid-cols-4">
        {views.map((view) => {
          const names = view.rows.map((row) => row.stop.nameZh);
          const lodging = view.day < views.length - 1 || !view.to?.endpoint ? view.to?.name : undefined;
          const photo = dayPhotos[view.day];
          const hours =
            view.rows.length > 0 && view.timeline.entries.length > 0
              ? `${formatClock(view.timeline.departAt ?? view.timeline.entries[0].start, text.units.clock)}–${formatClock(
                  view.timeline.returnAt ?? view.timeline.entries.at(-1)!.end,
                  text.units.clock,
                )}`
              : moving(view)
                ? `${formatClock(view.timeline.departAt!, text.units.clock)}–${formatClock(view.timeline.returnAt!, text.units.clock)}`
                : null;
          return (
            <li key={view.day}>
              <button
                type="button"
                onClick={() => onJump(view.day)}
                className="group relative block aspect-[4/5] w-full overflow-hidden bg-paper-deep text-left text-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-clay-600 sm:aspect-[3/4]"
              >
                {photo && (
                  <CommonsImage
                    src={photo.large ?? photo.url}
                    alt=""
                    fill
                    sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
                    className="object-cover transition-transform duration-[1400ms] ease-[cubic-bezier(0.2,0.7,0.2,1)] group-hover:scale-[1.05]"
                  />
                )}
                <span
                  aria-hidden
                  className="absolute inset-0 bg-[linear-gradient(to_top,rgb(0_8_21/0.92)_0%,rgb(0_8_21/0.55)_45%,rgb(0_8_21/0.05)_75%)]"
                />
                <span className="absolute inset-x-0 bottom-0 flex flex-col p-4 sm:p-5">
                  <span className="flex items-end justify-between gap-3">
                    <span className="font-serif text-[clamp(2.6rem,4.4vw,3.8rem)] leading-[0.9] tabular-nums lining-nums">
                      {String(view.day + 1).padStart(2, "0")}
                    </span>
                    <span aria-hidden className="mb-2 h-[3px] w-8" style={{ backgroundColor: dayColor(view.day) }} />
                  </span>
                  <span className="mt-3 text-[12px] tracking-[0.1em] text-white/70">
                    {fill(text.plan.day, { n: view.day + 1 })}
                    {dateLabels[view.day] && <span className="ml-2">{dateLabels[view.day]}</span>}
                  </span>
                  <span className="mt-2 line-clamp-3 font-serif text-[15px] leading-6">
                    {names.length ? names.join(text.units.listSep) : moving(view) ? t.table.move : t.table.free}
                  </span>
                  {hours && (
                    <span className="mt-2 text-[12px] text-white/65 tabular-nums">
                      {hours}
                      <span className="ml-2">{duration(view.timeline.driveMin)}</span>
                    </span>
                  )}
                  {lodging && (
                    <span className="mt-1 truncate text-[12px] text-white/65">
                      {t.table.sleep}
                      {text.units.colon}
                      {lodging}
                    </span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {children}
    </section>
  );
}
