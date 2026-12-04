"use client";

import { CommonsImage } from "@/components/commons-image";
import type { Photo } from "@/data/attractions/types";
import type { DragEvent, ReactNode } from "react";
import { fitSummary } from "@/components/attractions/family-fit";
import { KIND_COLORS } from "@/components/attractions/kinds";
import {
  IconAlert,
  IconClock,
  IconBed,
  IconCar,
  IconCheck,
  IconChevronRight,
  IconGrip,
  IconPause,
} from "@/components/icons";
import type { AttractionWithPhoto } from "@/data/attractions";
import type { ParkAlert } from "@/lib/alert-match";
import { fill, formatDuration, formatMonths, formatWeekdays, otherName } from "@/i18n/format";
import { closureOn } from "@/lib/closures";
import { monthOf } from "@/lib/dates";
import { moonNight } from "@/lib/moon";
import { popularRank } from "@/lib/popularity";
import { entryWindow, lodgingLeg, onlyAt, parkingOn, type TimelineEntry } from "@/lib/planner";
import type { Party } from "@/lib/suitability";
import { formatClock } from "@/lib/sun";
import { utcOffset, zoneOf } from "@/lib/time-zone";
import { datedSchedule, departuresOn, runsOn, tourScheduleOf, tourSeason } from "@/lib/tours";
import type { TripEditKind } from "@/lib/copilot/feedback";
import { moveItem, removeItem, setItemStatus } from "@/lib/trip-edit";
import type { Trip } from "@/lib/trip-store";
import { ActionMenu } from "./action-menu";
import { roadNoteFor, roadWarn } from "./road-note";
import type { DayView, DragSpot, PlannerText } from "./types";
import type { DayWeather } from "./weather";
import { gearDayOf, gearFor } from "./clothing";
import { GearLine, WeatherLine, weatherNotes } from "./weather-line";

export interface DragHandlers {
  source: DragSpot | null;
  target: DragSpot | null;
  start: (spot: DragSpot) => void;
  over: (spot: DragSpot) => void;
  drop: () => void;
  end: () => void;
}

/** serious：要请用户务必慎重考虑的（婴儿要背着爬梯子、带老人走特别累的路线），用最醒目的样式 */
type Tone = "serious" | "warn" | "info";

/** Google 地图一条路线最多这么多个途经点 */
const MAX_WAYPOINTS = 9;
const latLon = (place: { lat: number; lon: number }) => `${place.lat.toFixed(5)},${place.lon.toFixed(5)}`;

/** 这天的整条路线：从前一晚住处出发，依次经过还没去的景点（有步道口、停车场用那里），到当晚住处 */
function dayRouteUrl(
  from: { lat: number; lon: number } | undefined,
  stops: { lat: number; lon: number }[],
  to: { lat: number; lon: number } | undefined,
): string | null {
  const origin = from ?? stops[0];
  const destination = to ?? stops.at(-1);
  const waypoints = stops.slice(from ? 0 : 1, to ? undefined : -1);
  if (stops.length === 0 || !origin || !destination || waypoints.length > MAX_WAYPOINTS) return null;
  const params = new URLSearchParams({ api: "1", origin: latLon(origin), destination: latLon(destination), travelmode: "driving" });
  if (waypoints.length > 0) params.set("waypoints", waypoints.map(latLon).join("|"));
  return `https://www.google.com/maps/dir/?${params}`;
}

/** 等日落、等天黑空出来这么久，住处又在这么近的地方，就提一句可以先回去休息（来回之外至少歇这么久） */
const REST_WAIT_MIN = 90;
const REST_MAX_DRIVE = 40;
const REST_MIN_STAY = 45;

/**
 * 时间线几列：拖动把手（手机上拖不了，不显示）、时间、路线上的节点、内容；出发 / 开车 / 回住处的行也用同样的列宽，才能对齐。
 * 12-01 改版：节点串在一条这天颜色的竖线上（位置 = 行的左边距 + 把手 + 时间 + 节点的一半），每一站是带编号的圆点
 */
const gripCol = "hidden w-4 shrink-0 sm:block";
const timeCol = "w-[3.5rem] shrink-0 text-right tabular-nums sm:w-[4.5rem]";
const nodeCol = "flex w-6 shrink-0 justify-center";
const spineLeft = "left-[5.375rem] sm:left-[8.125rem]";
/** 内容从哪儿开始（公告跟内容对齐） */
const contentPad = "pl-[6.875rem] sm:pl-[9.625rem]";
/** 开始时间：大号衬线数字，lining-nums 让数字一样高 */
const clock = "block font-serif text-[18px] leading-6 text-ink lining-nums tabular-nums sm:text-[21px]";

/** 英文的 12 小时制（“7:34 a.m.”）：a.m. / p.m. 用小字另起一行，大号的数字不会被挤成两行 */
function ClockText({ value }: { value: string }) {
  const match = /^(.+?)\s*([ap]\.m\.)$/i.exec(value);
  if (!match) return <>{value}</>;
  return (
    <>
      {match[1]}
      <span className="block font-sans text-[10px] leading-3 tracking-[0.08em] text-mute">{match[2]}</span>
    </>
  );
}

export function DayCard({
  view,
  color,
  dayCount,
  itemCount,
  dateLabel,
  exactDate,
  parkNames,
  firstVisits,
  party,
  text,
  selectedId,
  openId,
  details,
  onSelect,
  onHover,
  onEdit,
  mapsUrl,
  drag,
  header,
  footer,
  weather,
  alertsFor,
  photos = [],
  thumb,
}: {
  view: DayView;
  /** 这天在整个行程地图上的颜色 */
  color: string;
  dayCount: number;
  /** trip.days[day].length，拖到末尾时用 */
  itemCount: number;
  dateLabel: string | null;
  /** 定了出发日期时这天的日期（只定了月份时没有）：季节性道路按这天算往年通不通 */
  exactDate: string | null;
  parkNames: string[];
  /** 这天第一次去的公园（公园代码）：时区的坑在这天说 */
  firstVisits: string[];
  /** 自动生成攻略时填的同行的人：不适合、要注意的景点标出来 */
  party?: Party;
  text: PlannerText;
  selectedId: string | null;
  /** 展开详情的景点 */
  openId: string | null;
  /** 景点详情：照片、评分、简介、提示 */
  details: (stop: AttractionWithPhoto) => ReactNode;
  /** 点景点：展开 / 收起详情，并在地图上选中 */
  onSelect: (id: string) => void;
  /** 鼠标停在某一站上（地图拉近过去）；离开时是 null */
  onHover?: (id: string | null) => void;
  /** kind：用户自己改了什么（反馈用：Copilot 排完以后马上自己改，说明排得不合心意） */
  onEdit: (change: (trip: Trip) => Trip, kind?: TripEditKind) => void;
  /** 景点在 Google Maps 上的搜索链接 */
  mapsUrl: (stop: AttractionWithPhoto) => string;
  drag: DragHandlers;
  /** 卡片顶部的内容，比如第 1 天的出发地 */
  header?: ReactNode;
  /** 卡片底部的内容：今晚住哪 */
  footer: ReactNode;
  /** 这天的天气：16 天内是预报，更远是往年同期 */
  weather?: DayWeather;
  /** NPS 实时公告里提到这个景点的 */
  alertsFor: (stop: AttractionWithPhoto) => ParkAlert[];
  /** 这天开头的照片横幅：这天最重要的几站（最多三张，图集还没取到时是空的） */
  photos?: { photo: Photo; name: string }[];
  /** 每一站的小照片（图集还没取到时没有） */
  thumb?: (stop: AttractionWithPhoto) => Photo | undefined;
}) {
  const t = text.plan;
  const { day, rows, sun, timeline, from } = view;
  const duration = (minutes: number) => formatDuration(minutes, text.units);
  const month = view.date ? monthOf(view.date) : null;
  // 临时关闭（施工、山洪……）：说为什么、什么时候重开
  const closureText = (id: string, warning: "tempClosed" | "maybeClosed") => {
    const state = closureOn(id, view.date);
    if (!state) return "";
    const { closure } = state;
    const md = (date: string) => ({ m: Number(date.slice(5, 7)), d: Number(date.slice(8, 10)) });
    if (warning === "maybeClosed") {
      return fill(t.warnings.maybeClosed, { checked: fill(t.roads.monthDay, md(closure.checked)), reason: text.closureReasons[id] ?? closure.reasonZh });
    }
    const until =
      closure.weekdays && closure.reopen
        ? fill(t.warnings.weekly, { days: formatWeekdays(closure.weekdays, text.units), ...md(closure.reopen) })
        : closure.reopen
          ? fill(t.warnings.reopenOn, md(closure.reopen))
          : t.warnings.reopenUnknown;
    return fill(t.warnings.tempClosed, { until, reason: text.closureReasons[id] ?? closure.reasonZh });
  };
  const isTarget = (index: number) => drag.target?.day === day && drag.target.index === index;
  const isSource = (index: number) => drag.source?.day === day && drag.source.index === index;

  // 季节性道路：这天第一个还没去的、要走这条路的景点下面说一次往年这天通不通
  const roadNotes = new Map(exactDate ? rows.map(({ stop }) => [stop.id, roadNoteFor(stop.id, exactDate, text)]) : []);
  const roadNoteAt = new Map<string, string>();
  for (const { item, stop } of rows) {
    const road = roadNotes.get(stop.id);
    if (road?.note && item.status === "planned" && !roadNoteAt.has(road.road.id)) roadNoteAt.set(road.road.id, stop.id);
  }

  const routeUrl = dayRouteUrl(
    from,
    rows.filter((row) => row.item.status === "planned").map((row) => row.stop.start ?? row.stop),
    view.to,
  );

  // 空出来很久、当晚住处不远：可以先回住处休息，单程多久
  const restBack = (k: number) => {
    const entry = timeline.entries[k];
    const previous = rows[k - 1]?.stop;
    if (!entry || entry.waitMin < REST_WAIT_MIN || !previous || !view.to || view.to.endpoint) return null;
    const back = lodgingLeg(view.to, previous, "back");
    return back <= REST_MAX_DRIVE && 2 * back + REST_MIN_STAY <= entry.waitMin ? back : null;
  };

  const monthDay = (md: string) => fill(t.roads.monthDay, { m: Number(md.slice(0, 2)), d: Number(md.slice(3, 5)) });
  const notesFor = (stop: AttractionWithPhoto) => {
    const notes: { text: string; tone: Tone }[] = [];
    const road = roadNotes.get(stop.id);
    // 路通了就能去的景点，开放月份只是粗算，定了日期就只按这条路说
    const byMonth = !road?.decides || stop.openMonths?.length === 0;
    if (byMonth && month !== null && stop.openMonths && !stop.openMonths.includes(month)) {
      notes.push({
        text:
          stop.openMonths.length === 0
            ? t.warnings.closedNow
            : fill(t.warnings.closed, { months: formatMonths(stop.openMonths, text.units) }),
        tone: "warn",
      });
    } else if (month !== null && stop.bestMonths && !stop.bestMonths.includes(month)) {
      notes.push({ text: fill(t.warnings.notBest, { months: formatMonths(stop.bestMonths, text.units) }), tone: "info" });
    }
    if (road?.note && roadNoteAt.get(road.road.id) === stop.id) {
      notes.push({ text: fill(t.roads.stop, { road: road.name, note: road.note }), tone: roadWarn(road) ? "warn" : "info" });
    }
    if (stop.permit) notes.push({ text: t.warnings.permit, tone: "warn" });
    const family = fitSummary(party, stop, text);
    if (family) {
      notes.push(
        family.serious
          ? { text: fill(t.warnings.familySerious, { reasons: family.text }), tone: "serious" }
          : { text: fill(t.warnings.family, { reasons: family.text }), tone: "warn" },
      );
    }
    // 有固定班次的游船、导览团：列出这天的班次（这天不开就说几号到几号才开），不是每天都开的提醒一下
    const schedule = tourScheduleOf(stop.id);
    const departures = departuresOn(stop.id, view.date);
    if (schedule && departures) {
      const year = schedule.scheduleYear;
      if (departures.times.length > 0) {
        const times = departures.times.map((time) => formatClock(time, text.units.clock)).join(text.units.listSep);
        notes.push({ text: fill(t.warnings.tourTimes, { times, checkIn: departures.checkIn, year }), tone: "info" });
        // 定了日期的：只在某几天开的（比如 Diablo 湖游船周一周二不开）按星期提醒
        if (dateLabel && !runsOn(stop.id, view.date, true)) notes.push({ text: t.warnings.tourWeekday, tone: "warn" });
      } else if (!datedSchedule(schedule)) {
        const season = tourSeason(schedule);
        const range = fill(t.warnings.tourSeason, { year, from: monthDay(season.from), to: monthDay(season.to) });
        notes.push({ text: range, tone: "info" });
      }
      if (schedule.daysZh) notes.push({ text: fill(t.warnings.tourDays, { days: schedule.daysZh }), tone: "warn" });
    }
    // 进去的时间有限制的（洞穴入场、公园大门）
    const window = entryWindow(stop, view.date);
    if (window) {
      const values = {
        open: formatClock(window.open, text.units.clock),
        last: window.lastEntry !== undefined ? formatClock(window.lastEntry, text.units.clock) : "",
        close: window.close !== undefined ? formatClock(window.close, text.units.clock) : "",
      };
      const template =
        window.lastEntry !== undefined && window.close !== undefined
          ? t.warnings.entryBoth
          : window.lastEntry !== undefined
            ? t.warnings.entryLast
            : t.warnings.entryClose;
      notes.push({ text: fill(template, values), tone: "info" });
    }
    return notes;
  };

  // 停车场旺季一早就满的：到得早说一下几点满、满了怎么办，到得晚提醒；同一个停车场的几个景点只在第一个下面说
  const parkedLots = new Set<string>();
  const parkingAt = new Map<string, NonNullable<ReturnType<typeof parkingOn>>>();
  for (const { stop } of rows) {
    const lot = parkingOn(stop, view.date);
    if (lot && !parkedLots.has(lot.lot)) {
      parkedLots.add(lot.lot);
      parkingAt.set(stop.id, lot);
    }
  }
  const parkingNote = (stop: AttractionWithPhoto, entry: TimelineEntry): { text: string; tone: Tone } | null => {
    const lot = parkingAt.get(stop.id);
    if (!lot || !stop.parking) return null;
    const values = {
      time: formatClock(lot.full, text.units.clock),
      free: formatClock(lot.free, text.units.clock),
      note: stop.parking.noteZh,
      weekends: stop.parking.weekends ? t.warnings.parkingWeekends : "",
    };
    const window = lot.freeStated;
    return entry.warnings.includes("parkingFull")
      ? {
          text: fill(window ? t.warnings.parkingLateWindow : t.warnings.parkingLate, {
            ...values,
            arrive: formatClock(entry.start, text.units.clock),
          }),
          tone: "warn",
        }
      : { text: fill(window ? t.warnings.parkingEarlyWindow : t.warnings.parkingEarly, values), tone: "info" };
  };
  // 晚上看星空：定了日期就说这晚月亮在不在天上、有多亮（满月前后整晚都亮，星星少很多）
  const moonNote = (stop: AttractionWithPhoto, entry: TimelineEntry): { text: string; tone: Tone } | null => {
    if (entry.slot !== "night" || !exactDate || !view.timeZone) return null;
    const night = moonNight(exactDate, entry.start, entry.end, stop.lat, stop.lon, view.timeZone);
    const pct = Math.round(night.fraction * 100);
    if (night.fraction < 0.15) return { text: fill(t.warnings.moonDark, { pct }), tone: "info" };
    if (night.upMin === 0 && night.set !== null && night.set <= entry.start) {
      return { text: fill(t.warnings.moonSet, { pct, time: formatClock(night.set, text.units.clock) }), tone: "info" };
    }
    if (night.upMin === 0 && night.rise !== null && night.rise >= entry.end) {
      return { text: fill(t.warnings.moonRise, { pct, time: formatClock(night.rise, text.units.clock) }), tone: "info" };
    }
    if (night.upMin === 0) return { text: fill(t.warnings.moonDark, { pct }), tone: "info" };
    const until = night.set !== null && night.set > entry.start && night.set < entry.start + 6 * 60 ? night.set : null;
    return {
      text: fill(t.warnings.moonUp, { pct, until: until !== null ? fill(t.warnings.moonUntil, { time: formatClock(until, text.units.clock) }) : "" }),
      tone: night.fraction >= 0.5 ? "warn" : "info",
    };
  };
  // 这天第一次开到班车换乘点、坐车进去的地方：说一下换乘点怎么停车
  const hubParkingAt = new Map<number, string>();
  timeline.entries.forEach((entry, k) => {
    const line = entry.shuttle?.mode === "in" ? entry.shuttle.line : undefined;
    const note = line ? text.shuttleParking[line] : undefined;
    if (line && note && ![...hubParkingAt.values()].includes(note)) hubParkingAt.set(k, note);
  });

  // 拖拽：放在某一行上 = 插到这一行前面；放在列表末尾的空白 = 加到最后
  const dropHere = (spot: DragSpot) => ({
    onDragOver: (event: DragEvent) => {
      if (!drag.source) return;
      event.preventDefault();
      event.stopPropagation();
      drag.over(spot);
    },
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      drag.drop();
    },
  });

  // 时区：这天跨了时区的说一下按哪个时区写；第一次去的公园有时区的坑（羚羊峡谷按亚利桑那时间、手机会跳）也在这天说
  const zoneName = (zone: string | undefined) => (zone && text.units.zones[zone]) || zone || "";
  const crossZone = timeline.entries.some((entry) => entry.zoneShift);
  const inDst = view.date ? utcOffset("America/Denver", view.date) === -6 * 60 : undefined;
  const timeInfo = [
    ...(crossZone && view.timeZone ? [fill(t.dayZone, { zone: zoneName(view.timeZone) })] : []),
    ...text.timeNotes
      .filter((note) => firstVisits.includes(note.park))
      .filter((note) => inDst === undefined || !note.when || (note.when === "dst") === inDst)
      .map((note) => note.text),
  ];
  const zoneNote = (stop: AttractionWithPhoto, entry: TimelineEntry): { text: string; tone: Tone } | null => {
    if (!entry.zoneShift) return null;
    const h = Math.abs(entry.zoneShift) / 60;
    const diff = fill(entry.zoneShift > 0 ? text.units.zoneAhead : text.units.zoneBehind, { h });
    const local = text.timeNotes.find((note) => note.park === stop.park && note.zone)?.zone;
    return { text: fill(t.warnings.zoneShift, { zone: local ?? zoneName(zoneOf(stop)), diff }), tone: "info" };
  };

  const dayWarnings = [
    timeline.overloaded ? t.warnings.overloaded : null,
    timeline.lateReturn ? t.warnings.lateReturn : null,
    ...(weather ? weatherNotes(weather, text) : []),
  ].filter((warning): warning is string => warning !== null);

  return (
    <section id={`plan-day-${day}`} className="scroll-mt-32 border-t border-line">
      {/* 12-01：每天开头一条照片横幅（一大两小，中间一像素的缝），大号的天数压在大照片左下角 */}
      {photos.length > 0 && (
        <div
          className={`relative mt-8 grid h-56 gap-px sm:h-72 ${
            photos.length === 1 ? "" : photos.length === 2 ? "grid-cols-[3fr_2fr]" : "grid-cols-[2fr_1fr] grid-rows-2"
          }`}
        >
          {photos.map(({ photo, name }, index) => (
            <figure
              key={photo.url}
              className={`relative m-0 overflow-hidden bg-paper-deep ${photos.length === 3 && index === 0 ? "row-span-2" : ""}`}
            >
              <CommonsImage
                src={photo.large ?? photo.url}
                alt={name}
                fill
                sizes={index === 0 ? "(min-width: 1024px) 40vw, 66vw" : "(min-width: 1024px) 20vw, 33vw"}
                className="object-cover"
              />
              <figcaption className="absolute right-2 bottom-1.5 max-w-[90%] truncate text-[10px] text-white/55">
                <a href={photo.page} target="_blank" rel="noreferrer" className="hover:text-white">
                  {name} · {photo.author} · {photo.license}
                </a>
              </figcaption>
            </figure>
          ))}
          <div
            aria-hidden
            className={`pointer-events-none absolute inset-y-0 left-0 bg-[linear-gradient(to_top,rgb(0_8_21/0.82),transparent_55%)] ${
              photos.length === 1 ? "w-full" : photos.length === 2 ? "w-[60%]" : "w-[66.6%]"
            }`}
          />
          <p aria-hidden className="pointer-events-none absolute bottom-4 left-5 flex items-end gap-3 text-white">
            <span className="font-serif text-[clamp(3.6rem,7vw,6rem)] leading-[0.82] tabular-nums lining-nums">
              {String(day + 1).padStart(2, "0")}
            </span>
            <span className="mb-1.5 h-[3px] w-8" style={{ backgroundColor: color }} />
          </p>
        </div>
      )}
      {/* 12-01：标题一行（哪座公园、第几天、日期），右边几个数字（活动、开车、日出、日落）；天气、穿衣和这天的路线放在下面一行 */}
      <header className="grid gap-x-10 gap-y-5 pt-7 pb-5 sm:grid-cols-[1fr_auto] sm:items-end">
        <div className="flex items-end gap-4">
          {photos.length === 0 && (
            <span className="font-serif text-5xl leading-[0.85] text-clay-700 tabular-nums lining-nums">{String(day + 1).padStart(2, "0")}</span>
          )}
          <div className="min-w-0">
            {parkNames.length > 0 && <p className="eyebrow text-clay-600">{parkNames.join(" · ")}</p>}
            <h2 className="mt-2 flex flex-wrap items-baseline gap-x-3 font-serif text-[clamp(1.6rem,2.4vw,2.1rem)] leading-tight">
              <span className="inline-flex items-center gap-2.5">
                <span aria-hidden className="inline-block h-[3px] w-6" style={{ backgroundColor: color }} />
                {fill(t.day, { n: day + 1 })}
              </span>
              {dateLabel && <span className="font-sans text-sm text-mute">{dateLabel}</span>}
            </h2>
          </div>
        </div>
        {(rows.length > 0 || sun.kind === "normal") && (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-line pt-4 min-[440px]:grid-cols-4 sm:border-0 sm:pt-0">
            {[
              ...(rows.length > 0
                ? [
                    [t.stats.active, duration(timeline.activeMin)],
                    [t.stats.drive, duration(timeline.driveMin)],
                  ]
                : []),
              ...(sun.kind === "normal"
                ? [
                    [t.stats.sunrise, formatClock(sun.window.sunrise, text.units.clock)],
                    [t.stats.sunset, formatClock(sun.window.sunset, text.units.clock)],
                  ]
                : []),
            ].map(([label, value]) => (
              <div key={label} className="flex flex-col-reverse">
                <dt className="mt-1.5 text-[11px] tracking-[0.08em] text-mute">{label}</dt>
                <dd className="font-serif text-[19px] leading-none whitespace-nowrap text-ink lining-nums tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </header>

      {(weather || sun.kind !== "normal" || routeUrl) && (
        <div className="mb-5 flex flex-wrap items-start justify-between gap-x-8 gap-y-2 border-y border-line py-3 text-xs leading-6 text-ink-soft">
          <div className="min-w-0 space-y-0.5">
            {weather && (
              <p>
                <WeatherLine weather={weather} text={text} />
              </p>
            )}
            {/* 穿衣、雨具：按这天的天气，再看要不要徒步、赶日出、晚上在外面 */}
            {weather && rows.length > 0 && (
              <p>
                <GearLine gear={gearFor(weather, gearDayOf(view))} text={text} />
              </p>
            )}
            {sun.kind === "polar-day" && <p>{t.polarDay}</p>}
            {sun.kind === "polar-night" && <p>{t.polarNight}</p>}
          </div>
          {routeUrl && (
            <a href={routeUrl} target="_blank" rel="noreferrer" className="link-line shrink-0 text-ink-soft print:hidden">
              {t.dayRoute}
            </a>
          )}
        </div>
      )}

      {timeInfo.length > 0 && (
        <ul className="mb-4 space-y-1 border-l border-line pl-4 text-xs leading-5 text-ink-soft">
          {timeInfo.map((note) => (
            <li key={note} className="flex items-start gap-1.5">
              <IconClock className="mt-0.5 shrink-0" /> {note}
            </li>
          ))}
        </ul>
      )}

      {dayWarnings.length > 0 && (
        <ul className="mb-4 space-y-1 border-l border-clay-600 pl-4 text-xs text-clay-800">
          {dayWarnings.map((warning) => (
            <li key={warning} className="flex items-center gap-1.5">
              <IconAlert /> {warning}
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-4 pb-8">
        {header}
        <div className="relative">
        {/* 这天的路线：一条这天颜色的竖线，从早上出发串到晚上回住处 */}
        {rows.length > 0 && (
          <span aria-hidden className={`pointer-events-none absolute top-4 bottom-4 w-px ${spineLeft}`} style={{ backgroundColor: color, opacity: 0.45 }} />
        )}
        {from && timeline.departAt !== undefined && (
          <div className="flex items-center gap-3 px-1.5 pb-1">
            <span className={gripCol} aria-hidden />
            <span className={timeCol}>
              <span className={clock}><ClockText value={formatClock(timeline.departAt, text.units.clock)} /></span>
            </span>
            <span className={nodeCol} aria-hidden>
              <span className="relative block size-2.5 bg-paper ring-1 ring-current" style={{ color }} />
            </span>
            <span className="flex min-w-0 items-center gap-1.5 text-sm text-ink-soft">
              <IconBed className="shrink-0 text-base text-mute" />
              {fill(t.lodging.departFrom, { name: from.name })}
            </span>
          </div>
        )}

        {rows.length === 0 ? (
          <div
            {...dropHere({ day, index: 0 })}
            className={`border border-dashed py-6 text-center text-sm text-mute ${
              isTarget(0) ? "border-clay-600 bg-clay-50" : "border-line"
            }`}
          >
            {/* 换住处的一天（比如最后一天开回机场）：写清楚从哪到哪、要多久 */}
            {timeline.returnAt !== undefined && view.from && view.to
              ? fill(t.transferDay, {
                  from: view.from.name,
                  to: view.to.name,
                  leg: timeline.returnShuttle
                    ? fill(t.shuttleModes[timeline.returnShuttle.mode], {
                        d: duration(timeline.returnDriveMin),
                        line: text.shuttleNames[timeline.returnShuttle.line] ?? timeline.returnShuttle.line,
                      })
                    : fill(t.drive, { d: duration(timeline.returnDriveMin) }),
                })
              : t.empty_day}
          </div>
        ) : (
          <ol>
            {rows.map(({ item, index, stop }, k) => {
              const entry = timeline.entries[k];
              const finished = item.status !== "planned";
              const parking = parkingNote(stop, entry);
              const moon = moonNote(stop, entry);
              const zone = zoneNote(stop, entry);
              const hub = hubParkingAt.get(k);
              const notes = finished
                ? []
                : [
                    ...notesFor(stop),
                    ...(hub ? [{ text: fill(t.warnings.hubParking, { note: hub }), tone: "info" as Tone }] : []),
                    ...(parking ? [parking] : []),
                    ...(moon ? [moon] : []),
                    ...(zone ? [zone] : []),
                    ...entry.warnings
                      .filter((w) => w !== "parkingFull" || !parking)
                      .map((w) => ({
                        text:
                          w === "tempClosed" || w === "maybeClosed"
                            ? closureText(stop.id, w)
                            : w === "offTime" && onlyAt(stop) === "sunrise"
                              ? t.warnings.offTimeSunrise
                              : t.warnings[w],
                        tone: "warn" as Tone,
                      })),
                  ];
              const alerts = finished ? [] : alertsFor(stop);
              return (
                <li
                  key={item.id}
                  id={`plan-item-${item.id}`}
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", item.id);
                    drag.start({ day, index });
                  }}
                  onDragEnd={drag.end}
                  {...dropHere({ day, index })}
                  className={`group scroll-mt-32 border-t-2 ${isTarget(index) ? "border-clay-600" : "border-transparent"} ${
                    isSource(index) ? "opacity-40" : ""
                  }`}
                >
                  {entry.driveMin > 0 && (
                    <p className="flex items-center gap-3 px-1.5 py-1.5 text-xs text-mute">
                      <span className={gripCol} aria-hidden />
                      <span className={timeCol} aria-hidden />
                      <span className={nodeCol} aria-hidden />
                      <span className="inline-flex items-center gap-1.5">
                        <IconCar className="text-sm" />{" "}
                        {entry.shuttle
                          ? fill(t.shuttleModes[entry.shuttle.mode], {
                              d: duration(entry.driveMin),
                              line: text.shuttleNames[entry.shuttle.line] ?? entry.shuttle.line,
                            })
                          : fill(t.drive, { d: duration(entry.driveMin) })}
                      </span>
                    </p>
                  )}
                  {entry.waitMin >= 30 && (
                    <p className="flex items-center gap-3 px-1.5 py-1.5 text-xs text-mute">
                      <span className={gripCol} aria-hidden />
                      <span className={timeCol} aria-hidden />
                      <span className={nodeCol} aria-hidden />
                      <span className="inline-flex items-center gap-1.5">
                        <IconPause className="text-sm" />{" "}
                        {restBack(k) !== null && view.to
                          ? fill(t.freeRest, { d: duration(entry.waitMin), name: view.to.name, back: duration(restBack(k)!) })
                          : fill(t.free, { d: duration(entry.waitMin) })}
                      </span>
                    </p>
                  )}
                  <div
                    className={`flex items-start gap-3 px-1.5 py-3 transition-colors ${
                      stop.id === selectedId ? "bg-paper-deep" : "hover:bg-paper-deep/60"
                    }`}
                    onMouseEnter={() => onHover?.(stop.id)}
                    onMouseLeave={() => onHover?.(null)}
                  >
                    <span
                      aria-hidden
                      title={t.dragHint}
                      className={`${gripCol} cursor-grab pt-1 text-line select-none group-hover:text-mute active:cursor-grabbing`}
                    >
                      <IconGrip />
                    </span>
                    <span className={timeCol}>
                      <span className={`${clock} ${finished ? "text-mute" : ""}`}><ClockText value={formatClock(entry.start, text.units.clock)} /></span>
                      <span className="block text-[11px] leading-4 text-mute">{fill(t.until, { time: formatClock(entry.end, text.units.clock) })}</span>
                      {entry.zoneShift ? (
                        <span className="block text-[11px] leading-4 text-clay-700">
                          {fill(t.localTime, { time: formatClock(entry.start + entry.zoneShift, text.units.clock) })}
                        </span>
                      ) : null}
                    </span>
                    {/* 路线上的节点：第几站；去过了是实心的勾，跳过的淡下去 */}
                    <span className={`${nodeCol} pt-0.5`} aria-hidden>
                      <span
                        className={`relative flex size-[1.375rem] items-center justify-center rounded-full font-serif text-[12px] leading-none lining-nums ${
                          item.status === "done" ? "text-paper" : item.status === "skipped" ? "bg-paper text-mute" : "bg-paper text-ink"
                        }`}
                        style={
                          item.status === "done"
                            ? { backgroundColor: color }
                            : { boxShadow: `inset 0 0 0 1.5px ${item.status === "skipped" ? "var(--color-line)" : color}` }
                        }
                      >
                        {item.status === "done" ? <IconCheck className="text-[11px]" /> : k + 1}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelect(stop.id)}
                      aria-expanded={openId === stop.id}
                      className="group/stop flex min-w-0 flex-1 gap-4 text-left"
                    >
                      {(() => {
                        const photo = thumb?.(stop);
                        return photo ? (
                          <span className={`relative hidden h-[4.25rem] w-[5.75rem] shrink-0 overflow-hidden bg-paper-deep sm:block ${finished ? "opacity-50" : ""}`}>
                            <CommonsImage
                              src={photo.url}
                              alt=""
                              fill
                              sizes="92px"
                              className="object-cover transition-transform duration-700 ease-[cubic-bezier(0.2,0.7,0.2,1)] group-hover/stop:scale-[1.06]"
                            />
                          </span>
                        ) : null;
                      })()}
                      <span className="block min-w-0 flex-1">
                      <p className={`font-serif text-[19px] leading-7 ${finished ? "text-mute" : ""} ${item.status === "done" ? "line-through" : ""}`}>
                        <span
                          className="mr-2 inline-block size-1.5 rounded-full align-middle"
                          style={{ backgroundColor: KIND_COLORS[stop.kind] }}
                        />
                        {stop.nameZh} <span className="ml-1 font-sans text-[11px] tracking-[0.12em] text-mute uppercase">{otherName(stop.nameZh, stop.nameEn)}</span>
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-1 text-xs text-mute">
                        {text.kinds[stop.kind]} · {duration(entry.end - entry.start)}
                        {/* 按学到的配速调整过的停留时间，附上原来的估算 */}
                        {entry.end - entry.start !== stop.durationMin && !finished && (
                          <span>{fill(text.units.paren, { x: fill(t.pacedFrom, { d: duration(stop.durationMin) }) })}</span>
                        )}
                        {/* 徒步的名次和评分看 AllTrails，别的景点看 Google（lib/popularity.ts） */}
                        {popularRank(stop) !== undefined && (
                          <span className="text-clay-700">
                            {" · "}
                            {fill(stop.kind === "hike" ? text.attraction.hikeRank : text.attraction.hotRank, { n: popularRank(stop)! })}
                          </span>
                        )}
                        {(() => {
                          const rating = stop.kind === "hike" ? stop.alltrails?.rating : stop.google?.rating;
                          return rating ? <span> · ★{rating.toFixed(1)}</span> : null;
                        })()}
                        {stop.mustSee && <span className="text-clay-700"> · {text.attraction.mustSee}</span>}
                        {finished && ` · ${t.status[item.status as "done" | "skipped"]}`}
                        <span className="ml-2 inline-flex items-center gap-0.5 text-ink-soft group-hover/stop:text-clay-700">
                          {openId === stop.id ? t.hideDetails : t.showDetails}
                          <IconChevronRight
                            className={`text-[11px] transition-transform ${openId === stop.id ? "-rotate-90" : "rotate-90"}`}
                          />
                        </span>
                      </p>
                      {notes.length > 0 && (
                        <span className="mt-2.5 flex flex-wrap gap-1.5">
                          {notes.map((note) => (
                            <span
                              key={note.text}
                              className={`border-l-2 px-2 py-1 text-[11.5px] leading-5 ${
                                note.tone === "serious"
                                  ? "border-alert bg-alert font-medium text-white"
                                  : note.tone === "warn"
                                    ? "border-clay-600 bg-clay-50 text-clay-800"
                                    : "border-line bg-paper-deep/70 text-ink-soft"
                              }`}
                            >
                              {note.text}
                            </span>
                          ))}
                        </span>
                      )}
                      </span>
                    </button>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={item.status === "done"}
                      aria-label={t.status.done}
                      title={item.status === "planned" ? t.status.done : t.status.undo}
                      onClick={() =>
                        onEdit((trip) => setItemStatus(trip, day, index, item.status === "planned" ? "done" : "planned"))
                      }
                      className={`mt-1 flex size-6 shrink-0 items-center justify-center rounded-full border text-sm transition-colors ${
                        item.status === "done"
                          ? "border-pine-600 bg-pine-600 text-paper"
                          : item.status === "skipped"
                            ? "border-line bg-paper-deep text-mute"
                            : "border-ink/25 hover:border-pine-600 hover:text-pine-600"
                      }`}
                    >
                      {item.status === "done" ? <IconCheck /> : item.status === "skipped" ? "–" : ""}
                    </button>
                    <ActionMenu
                      label={t.more}
                      actions={[
                        {
                          label: t.actions.up,
                          disabled: index === 0,
                          onSelect: () => onEdit((trip) => moveItem(trip, day, index, day, index - 1), "move"),
                        },
                        {
                          label: t.actions.down,
                          disabled: index === itemCount - 1,
                          onSelect: () => onEdit((trip) => moveItem(trip, day, index, day, index + 2), "move"),
                        },
                        ...Array.from({ length: dayCount }, (_, target) => target)
                          .filter((target) => target !== day)
                          .map((target) => ({
                            label: fill(t.moveTo, { n: target + 1 }),
                            onSelect: () => onEdit((trip) => moveItem(trip, day, index, target, trip.days[target].length), "move"),
                          })),
                        {
                          label: item.status === "skipped" ? t.status.undo : t.status.skipped,
                          onSelect: () =>
                            onEdit(
                              (trip) => setItemStatus(trip, day, index, item.status === "skipped" ? "planned" : "skipped"),
                              item.status === "skipped" ? undefined : "skip",
                            ),
                        },
                        {
                          label: t.openGoogleMaps,
                          onSelect: () => window.open(mapsUrl(stop), "_blank", "noopener"),
                        },
                        {
                          label: t.actions.remove,
                          danger: true,
                          onSelect: () => onEdit((trip) => removeItem(trip, day, index), "remove"),
                        },
                      ]}
                    />
                  </div>
                  {alerts.length > 0 && (
                    <ul className={`space-y-1 pr-10 pb-2 text-xs leading-5 ${contentPad}`}>
                      {alerts.map((alert) => (
                        <li key={alert.id}>
                          <a
                            href={alert.url || undefined}
                            target="_blank"
                            rel="noreferrer"
                            title={alert.title}
                            className="inline-flex items-start gap-1.5 text-clay-700 hover:text-clay-800"
                          >
                            <IconAlert className="mt-0.5 shrink-0" />
                            <span>
                              {fill(t.alerts.stop, { category: t.alerts.categories[alert.category] ?? alert.category })}
                              <span className="ml-1 text-ink-soft">{alert.titleZh ?? alert.title}</span>
                              {alert.titleZh && <span className="ml-1.5 text-[11px] text-mute">{alert.title}</span>}
                            </span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                  {openId === stop.id && (
                    <div
                      className="pt-1 pb-4 pl-0 sm:pl-[9.625rem]"
                      draggable
                      onDragStart={(event) => {
                        // 详情里选文字、点照片时不要拖动整行
                        event.preventDefault();
                        event.stopPropagation();
                      }}
                    >
                      {details(stop)}
                    </div>
                  )}
                </li>
              );
            })}
            <li
              aria-hidden
              {...dropHere({ day, index: itemCount })}
              className={`h-3 border-t-2 ${isTarget(itemCount) ? "border-clay-600" : "border-transparent"}`}
            />
          </ol>
        )}
        {view.to && timeline.returnAt !== undefined && rows.length > 0 && (
          <div>
            {timeline.returnDriveMin > 0 && (
              <p className="flex items-center gap-3 px-1.5 py-1.5 text-xs text-mute">
                <span className={gripCol} aria-hidden />
                <span className={timeCol} aria-hidden />
                <span className={nodeCol} aria-hidden />
                <span className="inline-flex items-center gap-1.5">
                  <IconCar className="text-sm" />{" "}
                  {timeline.returnShuttle
                    ? fill(t.shuttleModes[timeline.returnShuttle.mode], {
                        d: duration(timeline.returnDriveMin),
                        line: text.shuttleNames[timeline.returnShuttle.line] ?? timeline.returnShuttle.line,
                      })
                    : fill(t.drive, { d: duration(timeline.returnDriveMin) })}
                </span>
              </p>
            )}
            <div className="flex items-center gap-3 px-1.5 pt-1">
              <span className={gripCol} aria-hidden />
              <span className={timeCol}>
                <span className={`${clock} ${timeline.lateReturn ? "text-clay-700" : ""}`}><ClockText value={formatClock(timeline.returnAt, text.units.clock)} /></span>
              </span>
              <span className={nodeCol} aria-hidden>
                <span className="relative block size-2.5" style={{ backgroundColor: color }} />
              </span>
              <span className="flex min-w-0 items-center gap-1.5 text-sm text-ink-soft">
                <IconBed className="shrink-0 text-base text-mute" />
                {fill(t.lodging.arriveAt, { name: view.to.name })}
              </span>
            </div>
          </div>
        )}
        </div>

        {footer}
      </div>
    </section>
  );
}
