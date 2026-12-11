import {
  arrangeDay,
  buildTimeline,
  sequenceStops,
  splitIntoDays,
  type LodgingPoint,
  type PlanStop,
  type SunWindow,
} from "./planner";
import type { Trip, TripItem } from "./trip-store";

/** 第 day 天在 stop（当天第一站）的日出日落，按它的时区（窗口里的 zone） */
export type SunLookup = (day: number, stop: PlanStop) => SunWindow;

/** 第 night 晚住的地方（0 = 第 1 天出发前） */
export type NightLookup = (night: number) => LodgingPoint | undefined;

/** 第 day 天的日期（只定了月份时是那个月 15 号左右）；不知道就是 null */
export type DateLookup = (day: number) => string | null;

/**
 * 重新安排第 fromDay 天及之后的行程：之前没完成的、之后所有未完成的和待安排的景点一起重新分配。
 * 已完成、已跳过的保持原位；已设的住处会参与计算（早上从住处出发、晚上回住处）。
 * fromDay = 0 就是整个行程重排。drive 是按打卡学到的开车倍数（见 personal-pace.ts）。
 */
export function planTrip(
  trip: Trip,
  stops: Map<string, PlanStop>,
  sunFor: SunLookup,
  nightAt: NightLookup,
  fromDay = 0,
  dateAt: DateLookup = () => null,
  drive = 1,
): TripItem[][] {
  const from = Math.min(Math.max(fromDay, 0), trip.days.length - 1);
  const before = trip.days.slice(0, from);
  const after = trip.days.slice(from);
  const lodgingFor = (day: number) => ({ from: nightAt(day), to: nightAt(day + 1), date: dateAt(day), drive });

  const unfinished = trip.days
    .flat()
    .filter((item) => item.status === "planned")
    .map((item) => item.id);
  const toPlan = [...unfinished, ...trip.pool]
    .map((id) => stops.get(id))
    .filter((stop): stop is PlanStop => stop !== undefined);
  // 路线从这段行程开始前住的地方排到最后一晚住的地方（设了的话）
  const sequence = sequenceStops(toPlan, { start: nightAt(from), end: nightAt(trip.days.length) });
  const split = splitIntoDays(sequence, after.length, (d) => lodgingFor(from + d));

  const keep = (day: TripItem[]) => day.filter((item) => item.status !== "planned");
  // 重排后保留打卡时间（“今天”到了还没走的那一站）
  const existing = new Map(trip.days.flat().map((item) => [item.id, item]));
  // 从前一天最后去的地方接着排（没设住处时，跨公园要算来程）
  const lastBefore = before.flat().at(-1);
  let previous = lastBefore ? stops.get(lastBefore.id) : undefined;
  const planned = after.map((day, d) => {
    const dayStops = split[d];
    const arranged =
      dayStops.length > 0
        ? arrangeDay(dayStops, { sun: sunFor(from + d, dayStops[0]), ...lodgingFor(from + d), previous })
        : [];
    previous = arranged.at(-1) ?? previous;
    return [...keep(day), ...arranged.map((stop): TripItem => ({ ...existing.get(stop.id), id: stop.id, status: "planned" }))];
  });
  return [...before.map(keep), ...planned];
}

/** 一天排了这几站的情况：按网站的规则排好顺序，算出这天在外面多久（开车 + 停留 + 开回住处）、有几条提醒、回得晚不晚 */
interface DayLoad {
  arranged: PlanStop[];
  minutes: number;
  warnings: number;
  late: boolean;
}

/**
 * 12-10：排好以后再加的景点（待安排）放进最合适的那一天，已经排好的几天不打乱。
 * 原来点“放进每天”走的是 planTrip，整趟从头简单重排，不看节奏：Copilot 排好的 Zion 三天，
 * 加了四个景点以后第一天从东边绕到西北角的 Kolob 再回峡谷，The Narrows 和 Angels Landing 挤在同一天。
 * 现在一站一站放（长的先放）：每一天都试着加进去、按 arrangeDay 重排这一天，
 * 挑多花的时间最少的那天；超过节奏上限（limit 分钟）、多出提醒、回住处变晚都算进代价。
 * 只动放进新景点的那几天；fromDay 之前的天（“今天”以前）不放。
 */
export function placePool(
  trip: Trip,
  stops: Map<string, PlanStop>,
  sunFor: SunLookup,
  nightAt: NightLookup,
  fromDay = 0,
  dateAt: DateLookup = () => null,
  drive = 1,
  limit = 600,
): TripItem[][] {
  const from = Math.min(Math.max(fromDay, 0), trip.days.length - 1);
  const days = trip.days.map((day) => [...day]);
  const plannedStops = (day: number) =>
    days[day].flatMap((item) => {
      const stop = item.status === "planned" ? stops.get(item.id) : undefined;
      return stop ? [stop] : [];
    });
  const previousOf = (day: number) => {
    for (let d = day - 1; d >= 0; d--) {
      const last = days[d].at(-1);
      if (last) return stops.get(last.id);
    }
    return undefined;
  };
  const loadOf = (day: number, list: PlanStop[]): DayLoad => {
    if (list.length === 0) return { arranged: [], minutes: 0, warnings: 0, late: false };
    const context = (first: PlanStop) => ({
      sun: sunFor(day, first),
      from: nightAt(day),
      to: nightAt(day + 1),
      date: dateAt(day),
      drive,
      previous: previousOf(day),
    });
    const arranged = arrangeDay(list, context(list[0]));
    const timeline = buildTimeline(arranged, context(arranged[0]));
    return {
      arranged,
      minutes: timeline.activeMin + timeline.returnDriveMin,
      warnings: timeline.entries.reduce((sum, entry) => sum + entry.warnings.length, 0),
      late: timeline.lateReturn,
    };
  };
  const cost = (before: DayLoad, after: DayLoad) =>
    after.minutes -
    before.minutes +
    4 * (Math.max(0, after.minutes - limit) - Math.max(0, before.minutes - limit)) +
    60 * Math.max(0, after.warnings - before.warnings) +
    (after.late && !before.late ? 180 : 0);

  const placed = new Set(trip.days.flat().map((item) => item.id));
  const incoming = [...new Set(trip.pool)]
    .filter((id) => !placed.has(id))
    .flatMap((id) => {
      const stop = stops.get(id);
      return stop ? [stop] : [];
    })
    .sort((a, b) => b.durationMin - a.durationMin);
  const loads = new Map<number, DayLoad>();
  for (const stop of incoming) {
    let best: { day: number; load: DayLoad; cost: number } | null = null;
    for (let day = from; day < days.length; day++) {
      const current = loads.get(day) ?? loadOf(day, plannedStops(day));
      loads.set(day, current);
      const next = loadOf(day, [...plannedStops(day), stop]);
      const value = cost(current, next);
      if (!best || value < best.cost) best = { day, load: next, cost: value };
    }
    if (!best) continue;
    const existing = new Map(days[best.day].map((item) => [item.id, item]));
    days[best.day] = [
      ...days[best.day].filter((item) => item.status !== "planned"),
      ...best.load.arranged.map((s): TripItem => ({ ...existing.get(s.id), id: s.id, status: "planned" })),
    ];
    loads.set(best.day, best.load);
  }
  return days;
}
