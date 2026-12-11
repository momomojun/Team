"use client";

import { startTransition, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { seriousNote, unsuitableNote } from "@/components/attractions/family-fit";
import { KIND_COLORS } from "@/components/attractions/kinds";
import { IconBed, IconClose, IconGrip } from "@/components/icons";
import { ParkMap, type MapLeg, type MapPoint, type MapTrail, type TourRequest } from "@/components/map/park-map";
import { changedDays, type TourDay, type TourNarration } from "@/components/map/route-tour";
import { stopNarration } from "@/lib/narration";
import { SectionNav, type SectionLink } from "@/components/site/section-nav";
import { AddToTripButton } from "@/components/trip/add-to-trip-button";
import { buttonPrimary, buttonSecondary } from "@/components/ui";
import type { ParkActivity } from "@/data/activities";
import type { Airport } from "@/data/airports";
import type { AttractionWithPhoto } from "@/data/attractions";
import { googleMapsUrl } from "@/data/attractions/google";
import { customStopAttraction } from "@/lib/custom-stops";
import type { Photo } from "@/data/attractions/types";
import { climate } from "@/data/climate.generated";
import type { LodgingOption } from "@/data/lodging";
import type { ServicePoint } from "@/data/services.generated";
import { fill, formatBig, formatDuration, formatMonths, joinList } from "@/i18n/format";
import { crowdOf } from "@/lib/crowd";
import { addDays, monthOf, nominalDate } from "@/lib/dates";
import { airbnbUrl } from "@/lib/airbnb";
import { alertsForStop, closedByAlerts, LIVE_ALERT_DAYS, type AlertsResponse, type ParkAlert } from "@/lib/alert-match";
import { withExtracted } from "@/lib/copilot/live";
import type { BookingRule } from "@/data/bookings";
import { bookingsForTrip } from "@/lib/booking";
import { flightKey, useFlightStore } from "@/lib/flight-store";
import { closedKind, DAY_LIMIT, generateTrip, guideParks } from "@/lib/generate-trip";
import { moonNight } from "@/lib/moon";
import { byPopularity, popularRank } from "@/lib/popularity";
import { CommonsImage } from "@/components/commons-image";
import { noteTripEdit } from "@/lib/copilot/feedback";
import { drivingMinutesFrom, drivingRoute, type DrivingRoute } from "@/lib/osrm-client";
import { learnDrive, learnPace, NEUTRAL_PACE, paceAdjusts, pacedMinutes } from "@/lib/personal-pace";
import {
  buildLiveTimeline,
  buildTimeline,
  buildTransferTimeline,
  estimatedLeg,
  NOMINAL_SUN,
  onlyAt,
  rankLodging,
  type PlanStop,
} from "@/lib/planner";
import { formatClock, minutesOfDay, sunTimes } from "@/lib/sun";
import { closureOn, lodgingOpenOn, seasonOf } from "@/lib/lodging-season";
import { moveItem, setNight } from "@/lib/trip-edit";
import { bestRoadDay, ROAD_LIKELY, roadFor } from "@/lib/roads";
import { datedSchedule, runsOn, tourScheduleOf, tourSeason } from "@/lib/tours";
import { placePool, planTrip } from "@/lib/trip-plan";
import {
  MAX_DAYS,
  removeFromTrip,
  replaceTrip,
  resetTrip,
  resizeDays,
  tripIds,
  updateTrip,
  useTrip,
  type Trip,
  type TripLodging,
} from "@/lib/trip-store";
import { updatePrefs, useTripPrefs } from "@/lib/trip-prefs";
import { decodeTrip, type SharedTrip } from "@/lib/trip-share";
import { useJson, useJsonAll, useToday } from "@/lib/use-json";
import { useNow } from "@/lib/use-now";
import type { GasPrices } from "@/lib/prices/gas";
import type { WeatherResponse } from "@/lib/weather-types";
import { computeBudget, type BudgetNight } from "./budget";
import { DayCard } from "./day-card";
import { dayColor } from "./day-colors";
import { daysBetween, FlightsCar, tripFlight } from "./flights-car";
import { GuideSummary } from "./guide-summary";
import { LodgingSelector } from "./lodging-selector";
import { StopDetails } from "./stop-details";
import { TripAlerts } from "./trip-alerts";
import { TripBookings } from "./trip-bookings";
import { TripBudget } from "./trip-budget";
import { TripOverview } from "./trip-overview";
import { SERVICE_COLORS, SERVICE_KINDS, TripSupplies, type SupplyEntry, type SupplyStay } from "./trip-supplies";
import { clearShareCode, TripImportBanner, TripShare, useShareCode } from "./trip-share";
import { OfflineMaps } from "./offline-maps";
import { roadNoteFor } from "./road-note";
import { paceParts, TodayPanel } from "./today-panel";
import { TripTools } from "./trip-tools";
import { CloudSync } from "./cloud-sync";
import { CopilotChat } from "./copilot-chat";
import { TripWizard, useRequestedPark, type WizardInput, type WizardPlace } from "./trip-wizard";
import type { DayView, DragSpot, PlannerPark, PlannerText, ResolvedLodging, StargazingInfo, SunInfo } from "./types";
import { alertCovers, type DayWeather } from "./weather";
import { gearDayOf, gearFor } from "./clothing";
import { weatherNotes } from "./weather-line";
import { gearText, weatherSpeech, weatherSummary } from "./weather-text";
import { closedAllDays } from "@/lib/closures";

const LODGING_COLOR = "#2f4a5a";
const CAMP_COLOR = "#3f6b4e";
/** 地图显示整个行程（每天一种颜色） */
const ALL_DAYS = -1;
/** 自定义住处只查这个范围内公园的景点车程 */
const MEASURE_RADIUS_KM = 400;
/** NPS 公告说的是现在的情况：只对到今天起这么多天内的日子，更远的行程只在实时公告里列出来 */
const ALERT_DAYS = 30;

function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/**
 * 鼠标停在哪一站上：放在组件外面的小 store，只有地图订阅。原来是行程页的 state，滚动时鼠标停在列表上，
 * 每滚过一站就整页重画一遍（12-02 量的：20 秒的滚动重画了 48 次、长任务 7 秒多）。刚滚过的 200 毫秒里不算悬停
 */
const hoverStore = (() => {
  let value: string | null = null;
  let scrolledAt = -Infinity;
  const listeners = new Set<() => void>();
  if (typeof window !== "undefined") window.addEventListener("scroll", () => (scrolledAt = performance.now()), { passive: true });
  return {
    get: () => value,
    set(next: string | null) {
      if (next !== null && performance.now() - scrolledAt < 200) return;
      if (next === value) return;
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
})();

function HoverParkMap({
  selectedTrailId,
  ...props
}: Omit<ComponentProps<typeof ParkMap>, "hoverId" | "highlightTrailId"> & { selectedTrailId?: string | null }) {
  const hover = useSyncExternalStore(hoverStore.subscribe, hoverStore.get, () => null);
  return <ParkMap {...props} hoverId={hover} highlightTrailId={hover ?? selectedTrailId} />;
}

export function Planner({
  attractions,
  parks,
  lodgingOptions,
  airports,
  activities,
  bookingRules,
  servicesUpdated,
  text,
  locale,
}: {
  attractions: AttractionWithPhoto[];
  parks: PlannerPark[];
  lodgingOptions: LodgingOption[];
  airports: Record<string, Airport>;
  /** 各公园的特别活动，攻略说明里按月份列出 */
  activities: ParkActivity[];
  /** 要提前订的：各公园的预约、许可证和抽签规则 */
  bookingRules: BookingRule[];
  /** 补给点数据的日期 */
  servicesUpdated: string;
  text: PlannerText;
  locale: string;
}) {
  const t = text.plan;
  const trip = useTrip();
  const [mapDay, setMapDay] = useState(ALL_DAYS);
  // 路线动画：第一次排出行程、改了行程时请地图自动播一次（改了只播变了的那几天）
  const [tourRequest, setTourRequest] = useState<TourRequest | null>(null);
  const [campMap, setCampMap] = useState(false);
  const [campPick, setCampPick] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // 鼠标停在哪一站上（地图拉近过去）；触屏没有悬停，不记
  const hoverStop = (id: string | null) => {
    if (id === null || window.matchMedia("(hover: hover) and (pointer: fine)").matches) hoverStore.set(id);
  };
  // 行程里展开详情的景点；“添加景点”列表里展开的另算
  const [openId, setOpenId] = useState<string | null>(null);
  const [browseId, setBrowseId] = useState<string | null>(null);
  // 图集按公园懒加载：点开详情时才去取
  const [galleries, setGalleries] = useState<Record<string, Record<string, Photo[]>>>({});
  const requestedGalleries = useRef(new Set<string>());
  const [today, setToday] = useState(0);
  const [pickedPark, setPickedPark] = useState<string | null>(null);
  const [dragSource, setDragSource] = useState<DragSpot | null>(null);
  const [dragTarget, setDragTarget] = useState<DragSpot | null>(null);
  const [wizardOpen, setWizardOpen] = useState<boolean | null>(null);
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  // 真实开车路线，按途经点缓存；null 表示查失败，退回画虚线
  const [roadRoutes, setRoadRoutes] = useState<Record<string, DrivingRoute | null>>({});
  const [showSupplies, setShowSupplies] = useState(false);
  const prefs = useTripPrefs();
  // 收到的分享：网址 # 后面的分享码，或者“导入文件”选的文件
  const shareCode = useShareCode();
  const linkImport = useMemo(() => (shareCode ? decodeTrip(shareCode) : null), [shareCode]);
  const [fileImport, setFileImport] = useState<SharedTrip | null>(null);
  const flightStore = useFlightStore();
  const todayDate = useToday();
  const now = useNow();

  // 行程里从徒步页加进来的 AllTrails 步道（网站没收录）也当成景点排；做成景点时顺便登记借用的车程（custom-stops.ts）
  const customStops = trip.customStops;
  const byId = useMemo(() => {
    const map = new Map(attractions.map((a) => [a.id, a]));
    for (const stop of Object.values(customStops ?? {})) {
      if (!map.has(stop.id)) {
        map.set(
          stop.id,
          customStopAttraction(stop, { summary: text.attraction.customTrailSummary, tip: text.attraction.customTrailTip }, text.units),
        );
      }
    }
    return map;
  }, [attractions, customStops, text.attraction.customTrailSummary, text.attraction.customTrailTip, text.units]);
  const parkByCode = useMemo(() => new Map(parks.map((p) => [p.code, p])), [parks]);
  const optionById = useMemo(() => new Map(lodgingOptions.map((o) => [o.id, o])), [lodgingOptions]);
  const dateFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(locale === "zh-Hant" ? "zh-TW" : locale === "en" ? "en-US" : "zh-CN", {
        month: "numeric",
        day: "numeric",
        weekday: "short",
        timeZone: "UTC",
      }),
    [locale],
  );
  const fullDateFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(locale === "zh-Hant" ? "zh-TW" : locale === "en" ? "en-US" : "zh-CN", {
        year: "numeric",
        month: "long",
        day: "numeric",
        weekday: "short",
        timeZone: "UTC",
      }),
    [locale],
  );

  const duration = (minutes: number) => formatDuration(minutes, text.units);
  const formatDate = (date: string) => dateFormat.format(new Date(`${date}T00:00:00Z`));
  /** 显示用的日期：只有定了具体出发日期才有 */
  const dateOf = (day: number) => (trip.startDate ? addDays(trip.startDate, day) : null);
  /** 算日出日落、季节提示用的日期：只定了月份时按那个月的 15 号 */
  const refDateOf = (day: number) =>
    trip.startDate ? addDays(trip.startDate, day) : trip.month ? addDays(nominalDate(trip.month), day) : null;
  const tripMonth = trip.startDate ? monthOf(trip.startDate) : (trip.month ?? null);
  // 个人配速：按“今天”模式里的打卡学实际停留和开车的时间，还没去的景点、还没开的路按这个算（可以关掉）
  const learnedPace = useMemo(() => {
    const stays = learnPace(trip.days.flat(), (id) => byId.get(id));
    const drive = learnDrive(trip.days, (from, to, day) => {
      const [a, b] = [byId.get(from), byId.get(to)];
      return a && b ? estimatedLeg(a, b, trip.startDate ? addDays(trip.startDate, day) : null) : null;
    });
    return { ...stays, drive: drive.drive, samples: { ...stays.samples, drive: drive.samples } };
  }, [trip.days, trip.startDate, byId]);
  const pace = prefs.usePace ? learnedPace : NEUTRAL_PACE;
  const paced = <T extends PlanStop>(stop: T): T => {
    const minutes = pacedMinutes(stop, pace);
    return minutes === stop.durationMin ? stop : { ...stop, durationMin: minutes };
  };
  // 攻略说明里因为季节性道路没排进去的景点：说出发这几天里最有把握的一天往年通不通（自动生成攻略也按这一天挑）
  const roadClosedNote = (id: string) => {
    const stop = byId.get(id);
    const road = roadFor(id);
    const dates = Array.from({ length: trip.dayCount }, (_, day) => dateOf(day)!);
    const best = stop && road && trip.startDate ? bestRoadDay(road, dates) : null;
    const note = best ? roadNoteFor(id, best.date, text, true) : null;
    const byMonth = stop?.openMonths !== undefined && tripMonth !== null && !stop.openMonths.includes(tripMonth);
    if (!note?.note || stop?.openMonths?.length === 0 || (byMonth && !note.decides)) return undefined;
    return fill(text.plan.roads.stop, { road: note.name, note: note.note });
  };
  // 施工、山洪这类临时关闭（出发这几天都关着）：说原因和什么时候重开
  const closureNote = (id: string, dates = Array.from({ length: trip.dayCount }, (_, day) => dateOf(day))) => {
    const state = closedAllDays(id, dates);
    if (!state) return undefined;
    const reopen = state.closure.reopen;
    const until = reopen
      ? fill(t.warnings.reopenOn, { m: Number(reopen.slice(5, 7)), d: Number(reopen.slice(8, 10)) })
      : t.warnings.reopenUnknown;
    return `${until}${text.units.colon}${text.closureReasons[id] ?? state.closure.reasonZh}`;
  };
  // 实时公告管不管这趟：出发日期定了、而且在今天起两周内
  const liveWindow = (startDate: string) =>
    startDate && todayDate && startDate <= addDays(todayDate, LIVE_ALERT_DAYS) ? addDays(todayDate, LIVE_ALERT_DAYS) : null;
  const alertsUrlFor = (codes: string[]) => (codes.length ? `/api/alerts?parks=${[...codes].sort().join(",")}&locale=${locale}` : null);
  // 出发前的表单选了哪几座公园：近期出发的话读这几座公园的实时公告
  const [wizardParks, setWizardParks] = useState<string[]>([]);
  const wizardAlertsUrl = alertsUrlFor(wizardParks);
  const wizardAlerts = useJson<AlertsResponse>(wizardAlertsUrl);
  const alertNote = (alert: ParkAlert | undefined) =>
    alert ? fill(t.wizard.alertClosed, { title: alert.title }) : undefined;
  // 出发前表单里列的“去不了的景点”：和自动生成攻略用同一套判断，热门的（必去、园内热度前 8）排前面
  const unavailableOf = (input: { parks: string[]; month: number; startDate: string; days: number }) => {
    const tripDates = input.startDate ? Array.from({ length: input.days }, (_, day) => addDays(input.startDate, day)) : [];
    const closureDates = tripDates.length > 0 ? tripDates : [addDays(nominalDate(input.month), 0)];
    const stops = attractions.filter((a) => input.parks.includes(a.park));
    const until = liveWindow(input.startDate);
    const liveByStop =
      until && wizardAlerts && todayDate
        ? withExtracted(closedByAlerts(stops, wizardAlerts.alerts), wizardAlerts.extracted, input.startDate, input.days, todayDate, input.parks)
        : new Map<string, ParkAlert>();
    const live = until ? { ids: new Set(liveByStop.keys()), until } : undefined;
    return stops
      .flatMap((a) => {
        const kind = closedKind(a, input.month, tripDates, closureDates, live);
        if (!kind) return [];
        const road = roadFor(a.id);
        const reason =
          kind === "closure"
            ? closureNote(a.id, closureDates)
            : kind === "alert"
              ? alertNote(liveByStop.get(a.id))
            : kind === "road" && road
              ? fill(t.wizard.roadUnlikely, { road: text.roadNames[road.id] ?? road.id })
              : kind === "tour"
                ? t.wizard.tourOff
                : a.closedNote ?? fill(t.warnings.closed, { months: formatMonths(a.openMonths ?? [], text.units) });
        const rank = popularRank(a) ?? 99;
        return [{ id: a.id, name: a.nameZh, reason: reason ?? "", popular: Boolean(a.mustSee) || rank <= 8, rank }];
      })
      .sort((x, y) => Number(y.popular) - Number(x.popular) || x.rank - y.rank);
  };
  // 有固定班次、出发这几天都不开的游船和导览团：说哪几天才开
  const tourClosedNote = (id: string) => {
    const schedule = tourScheduleOf(id);
    // 按日期举行的（满月徒步），用景点自己的说明
    if (!schedule || !trip.startDate || datedSchedule(schedule)) return undefined;
    if (Array.from({ length: trip.dayCount }, (_, day) => dateOf(day)).some((date) => runsOn(id, date, true))) return undefined;
    const season = tourSeason(schedule);
    const monthDay = (md: string) => fill(t.roads.monthDay, { m: Number(md.slice(0, 2)), d: Number(md.slice(3, 5)) });
    return fill(t.warnings.tourSeason, { year: schedule.scheduleYear, from: monthDay(season.from), to: monthDay(season.to) });
  };

  const resolve = (lodging: TripLodging | null | undefined): ResolvedLodging | undefined => {
    if (!lodging) return undefined;
    if (lodging.kind === "custom") {
      // 出发 / 回程机场按当前语言显示名字（生成攻略时存下的是当时页面语言的名字）
      const airport = lodging.endpoint ? airports[lodging.id.replace(/^custom-(origin|destination)-/, "")] : undefined;
      return { ...lodging, name: airport ? `${airport.nameZh}${fill(text.units.paren, { x: airport.code })}` : lodging.name, custom: true };
    }
    const option = optionById.get(lodging.id);
    return option
      ? {
          id: option.id,
          lat: option.lat,
          lon: option.lon,
          name: option.nameZh,
          custom: false,
          inPark: option.inPark,
          note: option.note,
          rental: option.rental,
          airbnb: option.airbnb,
          camp: option.camp,
          bookUrl: option.bookUrl,
        }
      : undefined;
  };
  const nightAt = (night: number) => resolve(trip.nights[night]);

  // 日出日落按当天第一站所在的公园算，钟点按第一站的时区（一天的时间线都用这个时区，见 planner.ts 的 localShifts）
  const sunInfo = (day: number, stop: { park: string; timeZone?: string } | undefined): SunInfo => {
    const date = refDateOf(day);
    const park = stop ? parkByCode.get(stop.park) : undefined;
    const zone = stop?.timeZone ?? park?.timeZone;
    if (!date || !park || !zone) return { kind: "unknown" };
    const sun = sunTimes(date, park.lat, park.lon);
    if (sun.kind !== "normal") return { kind: sun.kind };
    return {
      kind: "normal",
      window: { sunrise: minutesOfDay(sun.sunrise, zone), sunset: minutesOfDay(sun.sunset, zone), zone },
    };
  };
  const sunWindow = (day: number, stop: PlanStop) => {
    const info = sunInfo(day, stop);
    return info.kind === "normal" ? info.window : NOMINAL_SUN;
  };

  // 逐天推算时间线：早上从前一晚住处出发，晚上回当晚住处
  const dayViews: DayView[] = [];
  let previous: PlanStop | undefined;
  for (let day = 0; day < trip.days.length; day++) {
    const rows = trip.days[day].flatMap((item, index) => {
      const stop = byId.get(item.id);
      return stop ? [{ item, index, stop }] : [];
    });
    const from = nightAt(day);
    const to = nightAt(day + 1);
    const sun = sunInfo(day, rows[0]?.stop ?? previous);
    const context = {
      sun: sun.kind === "normal" ? sun.window : NOMINAL_SUN,
      from,
      to,
      previous,
      date: refDateOf(day),
      drive: pace.drive,
    };
    // 没安排景点、但要换住处（比如最后一天开回机场）：按直接过去算，前后两天所在公园的景点用来估算车程
    const nextPark = trip.days
      .slice(day + 1)
      .flat()
      .map((item) => byId.get(item.id)?.park)
      .find(Boolean);
    const nearParks = new Set([previous?.park, nextPark].filter(Boolean));
    const timeline =
      (rows.length === 0 &&
        buildTransferTimeline(
          context,
          attractions.filter((a) => nearParks.has(a.park)),
        )) ||
      buildTimeline(
        rows.map((row) => (row.item.status === "planned" ? paced(row.stop) : row.stop)),
        context,
      );
    const first = rows[0]?.stop ?? previous;
    const timeZone = first && (first.timeZone ?? parkByCode.get(first.park)?.timeZone);
    dayViews.push({ day, date: refDateOf(day), rows, sun, timeline, from, to, timeZone });
    previous = rows.at(-1)?.stop ?? previous;
  }

  // 要提前订的：按每天去的景点、当晚住处和日期对规则（已经过去的日子不算）
  const bookingItems = bookingsForTrip(
    dayViews.flatMap((view) => {
      if (!view.date || (todayDate && view.date < todayDate)) return [];
      const rows = view.rows.filter((row) => row.item.status !== "skipped");
      return [
        {
          day: view.day,
          date: view.date,
          parks: [...new Set(rows.map((row) => row.stop.park))],
          stops: rows.map((row) => row.item.id),
          lodging: view.to?.custom ? undefined : view.to?.id,
        },
      ];
    }),
    bookingRules,
  );
  const coveredByRule = new Set(bookingItems.flatMap((item) => item.rule.targets));
  const bookingOthers = dayViews.flatMap((view) =>
    view.rows.flatMap((row) =>
      row.stop.permit && row.item.status !== "skipped" && !coveredByRule.has(row.item.id)
        ? [{ id: row.item.id, name: row.stop.nameZh, permit: row.stop.permit }]
        : [],
    ),
  );

  // 第 night 晚的推荐住处：当天最后一站所在公园和第二天第一站所在公园的住宿，按车程排序
  const rankedFor = (night: number) => {
    const lastStop = dayViews[night - 1]?.rows.at(-1)?.stop;
    const nextStop = dayViews[night]?.rows[0]?.stop;
    const parksNearby = new Set([lastStop?.park, nextStop?.park].filter(Boolean));
    const candidates = lodgingOptions
      .filter((option) => parksNearby.has(option.park))
      .map((option) => resolve({ kind: "option", id: option.id })!);
    // 这晚不营业的排到最后、标出来（只定了月份时按那个月的 15 号算）
    const checkIn = refDateOf(night - 1);
    return rankLodging(candidates, lastStop, nextStop, { back: checkIn, out: refDateOf(night) })
      .map((rank) => ({ ...rank, closed: !lodgingOpenOn(rank.lodging.id, checkIn) }))
      .sort((a, b) => Number(a.closed) - Number(b.closed));
  };
  /** 第 night 晚住的地方这晚不营业：说一句它什么时候营业 */
  const closedNoteFor = (night: number, lodging: ResolvedLodging | undefined) => {
    const season = seasonOf(lodging?.id);
    const date = refDateOf(night - 1);
    if (!lodging || !season || !date || lodgingOpenOn(lodging.id, date)) return undefined;
    const monthDay = (value: string) => {
      const [m, d] = value.slice(-5).split("-").map(Number);
      return fill(t.lodging.monthDay, { m, d });
    };
    const closure = closureOn(season, date);
    if (closure) return closure.to ? fill(t.lodging.closedUntil, { date: monthDay(closure.to) }) : t.lodging.closedNoDate;
    const ranges = (season.open ?? []).map(({ from, to }) => fill(t.lodging.seasonRange, { from: monthDay(from), to: monthDay(to) }));
    return fill(t.lodging.closedTonight, { ranges: joinList(ranges, text.units), year: season.year });
  };
  /** 第 night 晚住 lodging 的话，在 Airbnb 上按整段连住的日期搜 */
  const airbnbFor = (night: number) => (lodging: ResolvedLodging) => {
    if (!lodging.airbnb) return undefined;
    const same = (k: number) => trip.nights[k]?.id === lodging.id;
    let first = night;
    let last = night;
    while (first - 1 >= 1 && same(first - 1)) first--;
    while (last + 1 < trip.dayCount && same(last + 1)) last++;
    return airbnbUrl(lodging.airbnb, dateOf(first - 1), dateOf(last));
  };
  const searchNearFor = (night: number) => {
    const stop = dayViews[night - 1]?.rows.at(-1)?.stop ?? dayViews[night]?.rows[0]?.stop;
    const park = parks.find((p) => p.code === (stop?.park ?? pickerPark)) ?? parks[0];
    return stop ?? { lat: park.lat, lon: park.lon };
  };

  const measure = (place: { lat: number; lon: number }) => {
    const nearbyParks = new Set(
      parks.filter((park) => distanceKm(place, park) < MEASURE_RADIUS_KM).map((park) => park.code),
    );
    return drivingMinutesFrom(
      place,
      attractions.filter((a) => nearbyParks.has(a.park)).map((a) => ({ id: a.id, ...(a.start ?? a) })),
    );
  };

  const allIds = tripIds(trip);
  // “添加景点”默认显示行程里第一个景点所在的公园（景点 id 以公园代码开头）
  const pickerPark = pickedPark ?? allIds[0]?.split("-")[0] ?? parks[0]?.code ?? "";
  const plannedCount = trip.days.flat().filter((item) => item.status === "planned").length;

  const runPlan = (fromDay: number) => {
    // 还没去的景点按学到的配速算停留时间
    const stops = paceAdjusts(pace) ? new Map([...byId].map(([id, stop]) => [id, paced(stop)])) : byId;
    updateTrip((current: Trip) => ({
      ...current,
      days: planTrip(current, stops, sunWindow, nightAt, fromDay, refDateOf, pace.drive),
      pool: [],
    }));
  };
  /** “重排剩余行程”从哪天起（“按实际进度调整”里选的今天） */
  const replanFrom = Math.min(today, Math.max(trip.days.length - 1, 0));
  // 12-10：排好以后再加的景点放进最合适的那一天，已经排好的几天不打乱（见 trip-plan.ts 的 placePool）。
  // 按 target 自己的日期、住处算：Copilot 换上的新行程（天数、住处可能都变了）也用它把用户手动加的景点放进去
  const placeInto = (target: Trip, fromDay: number) => {
    const stops = paceAdjusts(pace) ? new Map([...byId].map(([id, stop]) => [id, paced(stop)])) : byId;
    const dateFor = (day: number) =>
      target.startDate ? addDays(target.startDate, day) : target.month ? addDays(nominalDate(target.month), day) : null;
    const sunFor = (day: number, stop: PlanStop) => {
      const date = dateFor(day);
      const park = parkByCode.get(stop.park);
      const zone = stop.timeZone ?? park?.timeZone;
      if (!date || !park || !zone) return NOMINAL_SUN;
      const sun = sunTimes(date, park.lat, park.lon);
      return sun.kind === "normal"
        ? { sunrise: minutesOfDay(sun.sunrise, zone), sunset: minutesOfDay(sun.sunset, zone), zone }
        : NOMINAL_SUN;
    };
    const limit = DAY_LIMIT[target.guide?.pace ?? "normal"];
    return placePool(target, stops, sunFor, (night) => resolve(target.nights[night]), fromDay, dateFor, pace.drive, limit);
  };
  const placeNew = () =>
    updateTrip((current: Trip) => ({ ...current, days: placeInto(current, replanFrom), pool: [] }));

  const autoPlan = () => {
    if (plannedCount > 0 && !window.confirm(t.autoPlanConfirm)) return;
    runPlan(0);
  };
  const clearTrip = () => {
    if (window.confirm(t.clearConfirm)) resetTrip();
  };
  // 给还没定的每晚（第 1 天到最后一天的晚上）选车程最短的推荐住处
  const fillLodging = () =>
    updateTrip((current) => {
      let next = current;
      for (let night = 1; night <= current.dayCount; night++) {
        const preferCamp = current.guide?.lodgingPref === "camp";
        const best = current.nights[night]
          ? undefined
          : rankedFor(night).find((rank) => !rank.closed && (preferCamp ? rank.lodging.camp : !rank.lodging.camp)) ??
            rankedFor(night).find((rank) => !rank.closed);
        if (best) next = setNight(next, night, { kind: "option", id: best.lodging.id });
      }
      return next;
    });
  const hasEmptyNight = trip.nights.slice(1).some((night) => night === null) && plannedCount > 0;

  const liveClosuresFor = async (input: { parks: string[]; startDate: string; days: number }, stops: AttractionWithPhoto[]) => {
    const until = liveWindow(input.startDate);
    if (!until) return undefined;
    try {
      const url = alertsUrlFor(input.parks)!;
      const data = url === wizardAlertsUrl && wizardAlerts ? wizardAlerts : ((await (await fetch(url)).json()) as AlertsResponse);
      // 公告标题对到的关闭，再按每晚模型读出的起止日期去掉这趟碰不到的、补上模型和规则都认的
      return { byStop: withExtracted(closedByAlerts(stops, data.alerts), data.extracted, input.startDate, input.days, todayDate!, input.parks), until };
    } catch {
      // 公告读不到就按临时关闭的数据排，行程页照样会显示读到的公告
      return undefined;
    }
  };

  // 每天的“景点 + 当晚住处”，比较改了行程以后哪几天变了
  const daySignatures = (value: Trip) =>
    value.days.map((items, day) => `${items.map((item) => item.id).join(",")}|${value.nights[day + 1]?.id ?? ""}`);
  // 每次要播都换一个 key（计数器，不用 Date.now：React 编译器的 lint 当它是在渲染时调用）
  const tourSeq = useRef(0);
  const requestTour = (before: Trip | null, after: Trip) => {
    const days = changedDays(before ? daySignatures(before) : null, daySignatures(after));
    if (days.length > 0) setTourRequest({ key: `tour-${++tourSeq.current}`, days });
  };

  // 对话框（Copilot）排出的行程：原样放进行程页。第一次换掉手里已有的行程前问一声，之后接着说改出来的直接换
  const copilotOwnsTrip = useRef(false);
  // Copilot 上一次排出来的景点：之后行程里多出来的就是用户在页面上自己加的
  const copilotIds = useRef<Set<string>>(new Set());
  const applyCopilotTrip = (incoming: Trip) => {
    if (!copilotOwnsTrip.current && allIds.length > 0 && !window.confirm(t.copilot.replaceConfirm)) return false;
    // 12-10：Copilot 不知道用户在页面上自己加了哪些景点，接着改（“改成 4 天”）时整份换掉，加的景点就没了。
    // 换上之前把它们带过去，放进新行程里最合适的那一天
    const incomingIds = new Set(tripIds(incoming));
    const kept = copilotOwnsTrip.current
      ? allIds.filter((id) => !copilotIds.current.has(id) && !incomingIds.has(id) && byId.has(id))
      : [];
    const customStops = { ...trip.customStops, ...incoming.customStops };
    const carried: Trip =
      kept.length > 0
        ? {
            ...incoming,
            pool: [...incoming.pool, ...kept],
            ...(Object.keys(customStops).length > 0 ? { customStops } : {}),
          }
        : incoming;
    const next = kept.length > 0 && carried.days.some((day) => day.length > 0)
      ? { ...carried, days: placeInto(carried, 0), pool: [] }
      : carried;
    copilotIds.current = incomingIds;
    // 接着改的（Copilot 上一次排的）只播变了的那几天；第一次放进来的整趟都播
    requestTour(copilotOwnsTrip.current ? trip : null, next);
    copilotOwnsTrip.current = true;
    updateTrip(() => next);
    setMapDay(ALL_DAYS);
    setOpenId(null);
    setWizardOpen(false);
    return true;
  };

  // 自动生成攻略：查出发地、回程地到各景点的车程，再挑景点、排每天、定住宿
  const generate = async (input: WizardInput) => {
    if (allIds.length > 0 && !window.confirm(t.wizard.replaceConfirm)) return;
    setGenerating(true);
    setGenerateError(null);
    try {
      const park = parkByCode.get(input.parks[0]);
      if (!park) return;
      const stops = attractions.filter((a) => input.parks.includes(a.park));
      const targets = stops.map((a) => ({ id: a.id, ...(a.start ?? a) }));
      const originMinutes = await drivingMinutesFrom(input.origin, targets);
      const destinationMinutes =
        input.destination.id === input.origin.id ? originMinutes : await drivingMinutesFrom(input.destination, targets);
      const endpoint = (place: WizardPlace, minutes: Record<string, number>, role: "origin" | "destination") => ({
        kind: "custom" as const,
        id: `custom-${role}-${place.id}`,
        name: place.name,
        lat: place.lat,
        lon: place.lon,
        minutes,
        endpoint: role,
      });
      const dateFor = (day: number) => addDays(input.startDate || nominalDate(input.month), day);
      // 和下面显示的时间线一样，按当天第一站的公园和时区算（几座公园跨时区时，按主公园算的钟点会差一小时）
      const sunFor = (day: number, stop?: { park: string; timeZone?: string }) => {
        const at = (stop && parkByCode.get(stop.park)) ?? park;
        const zone = stop?.timeZone ?? at.timeZone;
        const sun = sunTimes(dateFor(day), at.lat, at.lon);
        return sun.kind === "normal"
          ? { sunrise: minutesOfDay(sun.sunrise, zone), sunset: minutesOfDay(sun.sunset, zone), zone }
          : NOMINAL_SUN;
      };
      // 近期出发（两周内）：生成前读一次 NPS 实时公告，公告里说关了的景点先不排
      const live = await liveClosuresFor(input, stops);
      const { trip: generated } = generateTrip(
        {
          ...input,
          origin: endpoint(input.origin, originMinutes, "origin"),
          destination: endpoint(input.destination, destinationMinutes, "destination"),
        },
        {
          stops,
          lodging: lodgingOptions
            .filter((option) => input.parks.includes(option.park))
            .map((option) => ({
              id: option.id,
              lat: option.lat,
              lon: option.lon,
              inPark: option.inPark,
              rental: option.rental,
              airbnb: option.airbnb,
              camp: option.camp,
            })),
          sunFor,
          dateFor,
          zoneFor: (code) => parkByCode.get(code)?.timeZone,
          live: live && { ids: new Set(live.byStop.keys()), until: live.until },
        },
      );
      updateTrip(() => generated);
      requestTour(null, generated);
      setMapDay(ALL_DAYS);
      setOpenId(null);
      setWizardOpen(false);
    } catch {
      setGenerateError(t.wizard.error);
    } finally {
      setGenerating(false);
    }
  };
  // 从公园页“用这个公园生成攻略”过来，或者行程还是空的，就展开生成攻略
  const requestedPark = useRequestedPark();
  const showWizard = wizardOpen ?? (allIds.length === 0 || requestedPark !== null);
  const hasStops = trip.days.some((day) => day.length > 0);
  // 12-02：什么都还没加的空行程：只留 Copilot、表单和挑景点，不摆三张“这天没有安排”和一张空地图
  const emptyTrip = !hasStops && trip.pool.length === 0;
  const parkOfDay = (day: number) => {
    const code = trip.days[day]?.[0]?.id.split("-")[0] ?? allIds[0]?.split("-")[0];
    return code ? parkByCode.get(code) : undefined;
  };
  const dateIn = (timeZone: string | undefined, at = now) =>
    at === null ? null : new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  const dayIndexOn = (date: string | null) => {
    if (!date || !trip.startDate) return -1;
    const index = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${trip.startDate}T00:00:00Z`)) / 86400000);
    return index >= 0 && index < trip.dayCount ? index : -1;
  };
  const roughToday = dayIndexOn(dateIn(undefined));
  const todayIndex = roughToday >= 0 ? dayIndexOn(dateIn(parkOfDay(roughToday)?.timeZone)) : -1;
  const todayView = todayIndex >= 0 ? dayViews[todayIndex] : undefined;
  // “今天”的时间按这天行程用的时区（当天第一站的时区，和时间线一致）
  const todayZone = todayIndex >= 0 ? (todayView?.timeZone ?? parkOfDay(todayIndex)?.timeZone) : undefined;
  const nowMinutes = now !== null && todayZone ? minutesOfDay(new Date(now), todayZone) : null;

  const sectionLinks: SectionLink[] = [
    ...(todayView ? [{ id: "plan-today", label: t.nav.today }] : []),
    ...(hasStops ? [] : [{ id: "plan-wizard", label: t.nav.wizard }]),
    ...(hasStops ? [{ id: "plan-overview", label: t.nav.overview }] : []),
    ...(emptyTrip ? [] : trip.days).map((_, day) => ({ id: `plan-day-${day}`, label: fill(t.day, { n: day + 1 }), color: dayColor(day) })),
    // 12-10 改版：看行程 → 加景点 → 要提前订的、攻略说明 → 路上的准备（补给、机票租车、预算）→ 带走行程 → 从头来
    { id: "plan-add", label: t.nav.add },
    ...(bookingItems.length > 0 || bookingOthers.length > 0 ? [{ id: "plan-bookings", label: t.nav.bookings }] : []),
    ...(trip.guide && allIds.length > 0 ? [{ id: "plan-guide", label: t.nav.guide }] : []),
    ...(hasStops
      ? [
          { id: "plan-supplies", label: t.nav.supplies },
          { id: "plan-flights", label: t.nav.flights },
          { id: "plan-budget", label: t.nav.budget },
          { id: "plan-take", label: t.nav.take },
          { id: "plan-wizard", label: t.nav.wizard },
        ]
      : []),
    // 宽屏时地图一直在右边，只有手机上地图在最下面，才需要跳过去
    ...(emptyTrip ? [] : [{ id: "plan-map", label: t.nav.map, mobileOnly: true }]),
  ];
  const guideParkList = trip.guide
    ? guideParks(trip.guide).flatMap((code) => parks.filter((park) => park.code === code))
    : [];
  // 看星空：暗夜公园在这里的几个晚上，日落后一两个小时月亮在不在天上、有多亮（定了日期才算）
  const stargazing: StargazingInfo[] = guideParkList.flatMap((park) => {
    if (!park.darkSky) return [];
    const parkDays = dayViews.filter((view) => view.rows.some((row) => row.stop.park === park.code));
    const nights = trip.startDate
      ? parkDays.flatMap((view) => {
          if (!view.date || view.sun.kind !== "normal") return [];
          const sunset = view.sun.window.sunset;
          const night = moonNight(view.date, sunset + 60, sunset + 180, park.lat, park.lon, park.timeZone);
          return [{ day: view.day, fraction: night.fraction, up: night.upMin > 0 }];
        })
      : [];
    const lateDark = parkDays.some((view) => view.sun.kind === "normal" && view.sun.window.sunset >= 20 * 60);
    const stops = attractions
      .filter((a) => a.park === park.code && onlyAt(a) === "night")
      .map((a) => ({ id: a.id, nameZh: a.nameZh }));
    return [{ park, nights, lateDark, stops }];
  });

  const drag = {
    source: dragSource,
    target: dragTarget,
    start: (spot: DragSpot) => setDragSource(spot),
    over: (spot: DragSpot) => {
      if (dragTarget?.day !== spot.day || dragTarget.index !== spot.index) setDragTarget(spot);
    },
    drop: () => {
      if (dragSource && dragTarget) {
        updateTrip((current) => moveItem(current, dragSource.day, dragSource.index, dragTarget.day, dragTarget.index));
        noteTripEdit("move");
      }
      setDragSource(null);
      setDragTarget(null);
    },
    end: () => {
      setDragSource(null);
      setDragTarget(null);
    },
  };

  const loadGallery = (park: string) => {
    if (requestedGalleries.current.has(park)) return;
    requestedGalleries.current.add(park);
    fetch(`/api/gallery/${park}`)
      .then((res) => (res.ok ? (res.json() as Promise<Record<string, Photo[]>>) : {}))
      .catch(() => ({}))
      .then((photos) => setGalleries((current) => ({ ...current, [park]: photos })));
  };
  /** 还没取到时是 undefined */
  const photosOf = (stop: AttractionWithPhoto) => {
    const park = galleries[stop.park];
    return park ? (park[stop.id] ?? []) : undefined;
  };

  const selectOnMap = (id: string) => {
    setSelectedId(id);
    const stop = byId.get(id);
    if (!stop || !allIds.includes(id)) return;
    setOpenId(id);
    loadGallery(stop.park);
    // 等详情展开后再滚过去
    requestAnimationFrame(() =>
      document.getElementById(`plan-item-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };
  const selectInList = (day: number, id: string) => {
    setSelectedId(id);
    // 看整个行程时保持全程视图，只高亮这个景点
    if (mapDay !== ALL_DAYS) setMapDay(day);
    const opening = openId !== id;
    setOpenId(opening ? id : null);
    const stop = byId.get(id);
    if (opening && stop) loadGallery(stop.park);
  };
  const toggleBrowse = (id: string) => {
    const opening = browseId !== id;
    setBrowseId(opening ? id : null);
    const stop = byId.get(id);
    if (opening && stop) loadGallery(stop.park);
  };
  const parkHref = (stop: AttractionWithPhoto) =>
    trip.customStops?.[stop.id]
      ? `/${locale}/parks/${stop.park}/hikes`
      : `/${locale}/parks/${stop.park}/attractions#attraction-${stop.id}`;
  const detailsFor = (stop: AttractionWithPhoto, month: number | null, onClose: () => void, actions?: ReactNode) => (
    <StopDetails
      stop={stop}
      photos={photosOf(stop)}
      month={month}
      parkNameEn={parkNameEn(stop.park)}
      parkHref={parkHref(stop)}
      routesHref={`/${locale}/routes?park=${stop.park}`}
      party={trip.guide?.party}
      officialUrl={parkByCode.get(stop.park)?.officialUrl}
      text={text}
      actions={actions}
      onClose={onClose}
    />
  );

  // 地图：整个行程（每天一种颜色）或者某一天：前一晚住处 → 景点 → 当晚住处
  // 换住处的一天（没安排景点，比如最后一天开回机场）也画路线、算油费
  const scheduledDays = dayViews.filter((view) => view.rows.length > 0 || view.timeline.returnAt !== undefined);
  const showAll = !campMap && mapDay === ALL_DAYS && trip.days.length > 1;
  const routeAll = campMap || showAll;
  const mapIndex = Math.min(Math.max(mapDay, 0), trip.days.length - 1);
  const mapViews = routeAll ? scheduledDays : dayViews[mapIndex]?.rows.length ? [dayViews[mapIndex]] : [];
  const lodgingPoint = (lodging: ResolvedLodging): MapPoint => ({
    id: `lodging-${lodging.id}`,
    lat: lodging.lat,
    lon: lodging.lon,
    label: lodging.name,
    color: LODGING_COLOR,
    badge: text.map.badges[lodging.endpoint === "origin" ? "origin" : lodging.endpoint === "destination" ? "destination" : "lodging"],
  });
  const mapPoints: MapPoint[] = [];
  const mapTrails: MapTrail[] = [];
  // 每天的开车路线：前一晚住处 → 各景点的停车场 / 步道口（再沿步道走到景点）→ 当晚住处。地图和油费都用
  const allRoutes = scheduledDays
    .map((view) => ({
      day: view.day,
      points: [
        ...(view.from ? [view.from] : []),
        ...view.rows.map(({ stop }) => stop.start ?? stop),
        ...(view.to ? [view.to] : []),
      ],
    }))
    .filter((route) => route.points.length > 1);
  const pointIds = new Set<string>();
  const addPoint = (point: MapPoint) => {
    if (pointIds.has(point.id)) return;
    pointIds.add(point.id);
    mapPoints.push(point);
  };
  for (const view of mapViews) {
    if (view.from) addPoint(lodgingPoint(view.from));
    view.rows.forEach(({ stop }, k) => {
      if (stop.trailLine) {
        const [lon, lat] = stop.trailLine.path[0];
        addPoint({ id: `${stop.id}:trailhead`, lat, lon, label: "", color: "#ffffff", small: true });
        mapTrails.push({ id: stop.id, path: stop.trailLine.path });
      }
      addPoint({
        id: stop.id,
        lat: stop.lat,
        lon: stop.lon,
        label: stop.nameZh,
        sublabel: showAll ? fill(t.day, { n: view.day + 1 }) : stop.nameEn,
        color: showAll ? dayColor(view.day) : KIND_COLORS[stop.kind],
        badge: String(k + 1),
      });
    });
    if (view.to) addPoint(lodgingPoint(view.to));
  }
  const tripParks = new Set(dayViews.flatMap((view) => view.rows.map((row) => row.stop.park)));
  const campSites = lodgingOptions.filter((option) => option.camp && tripParks.has(option.park));
  if (campMap) {
    for (const camp of campSites) {
      addPoint({
        id: `camp-${camp.id}`,
        lat: camp.lat,
        lon: camp.lon,
        label: camp.nameZh,
        sublabel: camp.nameEn,
        color: CAMP_COLOR,
        shape: "camp",
        emphasis: trip.nights.some((night) => night?.kind === "option" && night.id === camp.id),
      });
    }
  }
  const pickedCamp = campSites.find((camp) => camp.id === campPick);
  if (mapViews.length === 0) {
    for (const id of allIds) {
      const stop = byId.get(id);
      if (stop) addPoint({ id, lat: stop.lat, lon: stop.lon, label: stop.nameZh, sublabel: stop.nameEn, color: KIND_COLORS[stop.kind] });
    }
  }

  const keyOf = (points: { lat: number; lon: number }[]) =>
    points.map((p) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`).join(";");
  const routeKeys = allRoutes.map((route) => keyOf(route.points));
  const routeKeyList = routeKeys.join("|");
  // 真实开车路线一段一段地查（OSRM 公共服务，别一下子并发太多）
  const pendingRoutes = useRef(new Set<string>());
  useEffect(() => {
    const missing = (routeKeyList ? routeKeyList.split("|") : []).filter(
      (key) => !(key in roadRoutes) && !pendingRoutes.current.has(key),
    );
    if (missing.length === 0) return;
    missing.forEach((key) => pendingRoutes.current.add(key));
    (async () => {
      for (const key of missing) {
        try {
          const route = await drivingRoute(key);
          setRoadRoutes((current) => ({ ...current, [key]: route }));
        } catch {
          setRoadRoutes((current) => ({ ...current, [key]: null }));
        } finally {
          pendingRoutes.current.delete(key);
        }
      }
    })();
  }, [routeKeyList, roadRoutes]);
  const mapDays = new Set(mapViews.map((view) => view.day));
  const shownRoutes = allRoutes.flatMap((route, k) => (mapDays.has(route.day) ? [{ ...route, key: routeKeys[k] }] : []));
  const mapLegs: MapLeg[] = shownRoutes.map((route) => {
    const road = roadRoutes[route.key];
    return {
      id: `day-${route.day}`,
      color: dayColor(route.day),
      path: road?.path ?? route.points.map((p) => [p.lon, p.lat] as [number, number]),
      straight: !road,
    };
  });
  const mapLegend = showAll
    ? shownRoutes.map((route) => ({ color: dayColor(route.day), label: fill(t.day, { n: route.day + 1 }) }))
    : undefined;
  // 路线动画的每一天：沿当天的开车路线，经过的每一站弹出“几点到、停多久”，最后停在当晚住处
  const clockOf = (minutes: number | undefined) => (minutes === undefined ? "" : formatClock(minutes, text.units.clock));
  // 讲解版（全屏、逐站讲解、朗读）：讲解词全按网站的数据拼（lib/narration.ts），不让模型现编
  const english = locale === "en";
  const say = t.tour.narration;
  const sentence = (text: string) => text.trim().replace(/[。.；;，,]+$/u, "") + say.period;
  // 要开一个小时以上的一段：念完上一站（或者这一天开头）顺便说一句
  const longLeg = (minutes: number | undefined, name: string) =>
    minutes !== undefined && minutes >= 60 ? { drive: duration(minutes), name } : undefined;
  const tourDays: TourDay[] = allRoutes.flatMap((route, k) => {
    const view = dayViews[route.day];
    if (!view) return [];
    const road = roadRoutes[routeKeys[k]];
    const stops: TourDay["stops"] = view.rows.map(({ stop }, i) => {
      const entry = view.timeline.entries[i];
      const at = stop.start ?? stop;
      const nextRow = view.rows[i + 1];
      const next = nextRow
        ? longLeg(view.timeline.entries[i + 1]?.driveMin, nextRow.stop.nameZh)
        : view.to
          ? longLeg(view.timeline.returnDriveMin, view.to.name)
          : undefined;
      const photo = photosOf(stop)?.[0];
      return {
        id: stop.id,
        lon: at.lon,
        lat: at.lat,
        label: stop.nameZh,
        caption: entry ? fill(t.tour.stop, { time: clockOf(entry.start), stay: duration(entry.end - entry.start) }) : "",
        narration: stopNarration(
          {
            index: i + 1,
            name: stop.nameZh,
            summary: stop.summary,
            tips: stop.tips,
            stayMin: entry ? entry.end - entry.start : stop.durationMin,
            hike: stop.hike,
            bestTime: stop.bestTime,
            permit: stop.permit,
            hazards: stop.family?.hazards,
            hazardText: text.attraction.family.hazards,
            arrive: entry ? clockOf(entry.start + (entry.zoneShift ?? 0)) : undefined,
            stay: duration(entry ? entry.end - entry.start : stop.durationMin),
            parkingFull: entry?.warnings.includes("parkingFull"),
            tempClosed: entry?.warnings.includes("tempClosed"),
            next,
          },
          say,
          english,
        ),
        ...(photo ? { photo: { url: photo.url, credit: `${photo.author} · ${photo.license}` } } : {}),
        // 讲解版到站时全屏轮流放的几张
        photos: (photosOf(stop) ?? []).map((item) => ({ url: item.url, credit: `${item.author} · ${item.license}` })),
      };
    });
    if (view.to) {
      const endpoint = view.to.endpoint === "destination" || view.to.endpoint === "origin";
      const words = fill(endpoint ? say.end : say.lodging, { name: view.to.name });
      stops.push({
        id: `lodging-${view.to.id}`,
        lon: view.to.lon,
        lat: view.to.lat,
        label: view.to.name,
        caption: fill(endpoint ? t.tour.end : t.tour.night, { time: clockOf(view.timeline.returnAt) }),
        narration: { title: view.to.name, lines: [{ label: t.tour.title.replace("{n}", String(route.day + 1)), text: words }], speech: [sentence(words)] },
        ...(endpoint ? {} : { lodging: true }),
      });
    }
    const firstLeg = view.rows[0] ? longLeg(view.timeline.entries[0]?.driveMin, view.rows[0].stop.nameZh) : undefined;
    // 没有景点、只是开车换住处的一天不说“今天去 0 个地方”
    const dayWords = fill(view.rows.length === 0 && view.to ? say.dayDrive : say.day, {
      n: route.day + 1,
      date: view.date ? (english ? `, ${formatDate(view.date)}` : `，${formatDate(view.date)}`) : "",
      k: view.rows.length,
      drive: duration(view.timeline.driveMin),
      to: view.to?.name ?? "",
    });
    const last = view.timeline.entries.at(-1);
    return [
      {
        day: route.day,
        color: dayColor(route.day),
        title: view.date ? fill(t.tour.titleDate, { n: route.day + 1, date: formatDate(view.date) }) : fill(t.tour.title, { n: route.day + 1 }),
        heading: fill(t.tour.title, { n: route.day + 1 }),
        ...(view.date ? { date: formatDate(view.date) } : {}),
        // 只开车换住处的一天不写“0 个景点”
        subtitle: fill(view.rows.length === 0 && view.to ? t.tour.subtitleDrive : t.tour.subtitle, {
          n: view.rows.length,
          drive: duration(view.timeline.driveMin),
          to: view.to?.name ?? "",
        }),
        path: road?.path ?? route.points.map((point) => [point.lon, point.lat] as [number, number]),
        straight: !road,
        stops,
        dusk: last?.slot === "sunset" || last?.slot === "night",
        narration: [
          ...dayWords.split(/(?<=[。.])\s*/u).filter(Boolean).map(sentence),
          ...(firstLeg ? [sentence(fill(say.next, firstLeg))] : []),
        ],
      },
    ];
  });
  // 全程公里数：有真实路线用路线长度，还没查到的按车程估（平均时速 65 公里）
  let totalKm = 0;
  let distanceEstimated = false;
  allRoutes.forEach((route, k) => {
    const road = roadRoutes[routeKeys[k]];
    if (road) totalKm += road.km;
    else {
      totalKm += (dayViews[route.day].timeline.driveMin * 65) / 60;
      distanceEstimated = true;
    }
  });
  const parkNameEn = (code: string) => parkByCode.get(code)?.nameEn ?? "";
  const parkName = (code: string) => parkByCode.get(code)?.nameZh ?? code;
  const formatFullDate = (date: string) => fullDateFormat.format(new Date(`${date}T00:00:00Z`));
  /** 一个行程的简介：去哪几个公园、几天、什么时候、几个景点 */
  const summarizeTrip = (other: Trip) => {
    const ids = tripIds(other);
    const names = [...new Set(ids.map((id) => id.split("-")[0]))].map(parkName).join(" · ");
    const start = other.startDate;
    return {
      title: fill(t.overview.title, { parks: names || "…", days: other.dayCount }),
      dates: start
        ? fill(t.overview.dateRange, { from: formatDate(start), to: formatDate(addDays(start, other.dayCount - 1)) })
        : other.month
          ? fill(t.overview.monthOnly, { m: other.month })
          : null,
      stops: ids.length,
      done: other.days.flat().filter((item) => item.status === "done").length,
    };
  };
  const incoming = fileImport ?? linkImport;
  const finishImport = () => {
    setFileImport(null);
    if (shareCode) clearShareCode();
  };
  const importShared = (withPrefs: boolean) => {
    if (!incoming) return;
    replaceTrip(incoming.trip);
    if (withPrefs && incoming.prefs) updatePrefs(incoming.prefs);
    finishImport();
  };

  // 行程里的公园，按第一次去的顺序
  const stopParks = [...new Set(dayViews.flatMap((view) => view.rows.map((row) => row.stop.park)))];
  // 12-01：总览的照片卡、每天开头的照片横幅要用照片，行程里的公园的图集都取回来（每座公园一个静态 JSON，浏览器和 service worker 会缓存）
  const stopParkList = [...new Set([...stopParks, ...(emptyTrip && pickerPark ? [pickerPark] : [])])].join(",");
  useEffect(() => {
    for (const park of stopParkList ? stopParkList.split(",") : []) {
      if (requestedGalleries.current.has(park)) continue;
      requestedGalleries.current.add(park);
      fetch(`/api/gallery/${park}`)
        .then((res) => (res.ok ? (res.json() as Promise<Record<string, Photo[]>>) : {}))
        .catch(() => ({}))
        .then((photos) => setGalleries((current) => ({ ...current, [park]: photos })));
    }
  }, [stopParkList]);
  /** 这天最重要的几站（必去在前，再按热度）里有照片的，各取第一张 */
  const weight = (stop: AttractionWithPhoto) => (stop.mustSee ? 0 : 1000) + (popularRank(stop) ?? 500);
  const dayPhotos = (view: DayView, count: number) =>
    [...view.rows]
      .sort((a, b) => weight(a.stop) - weight(b.stop))
      .flatMap((row) => {
        const photo = galleries[row.stop.park]?.[row.stop.id]?.[0];
        return photo ? [{ photo, name: row.stop.nameZh }] : [];
      })
      .slice(0, count);
  // 封面：这趟去的公园的首图（最多三张拼在一起）
  const coverPhotos = stopParks
    .flatMap((code) => {
      const photo = parks.find((park) => park.code === code)?.photo;
      return photo ? [photo] : [];
    })
    .slice(0, 3);

  // 12-01 滚动叙事：宽屏时地图钉在右边，往下读到第几天，地图就换到第几天（只在换了一天时才换：点了“全程”会一直保持到滚进另一天）
  const campMapRef = useRef(campMap);
  useEffect(() => {
    campMapRef.current = campMap;
  }, [campMap]);
  const dayTotal = trip.days.length;
  useEffect(() => {
    if (!hasStops || dayTotal < 2) return;
    const wide = window.matchMedia("(min-width: 1024px)");
    let current = -1;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!wide.matches) return;
        const hit = entries.filter((entry) => entry.isIntersecting).at(-1);
        if (!hit) return;
        const day = Number(hit.target.id.slice("plan-day-".length));
        if (day === current) return;
        current = day;
        clearTimeout(timer);
        // 滚得快时不一天一天地飞，停下来再换（300 毫秒：快速滑过几天只飞最后一次）
        timer = setTimeout(() => {
          if (!campMapRef.current) startTransition(() => setMapDay(day));
        }, 300);
      },
      // 屏幕上方三分之一处的一条线：哪一天压在这条线上就是在读哪一天
      { rootMargin: "-33% 0px -62% 0px" },
    );
    for (let day = 0; day < dayTotal; day++) {
      const element = document.getElementById(`plan-day-${day}`);
      if (element) observer.observe(element);
    }
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [hasStops, dayTotal]);
  // 讲解版的开头（怎么看这张地图）和结尾（总结、要提前订的）
  const narrationParks = stopParks.map(parkName).join(text.units.listSep);
  const origin = dayViews[0]?.from?.name;
  const needBooking = [...new Set(dayViews.flatMap((view) => view.rows.filter((row) => row.stop.permit).map((row) => row.stop.nameZh)))];
  const tripDrive = duration(dayViews.reduce((sum, view) => sum + view.timeline.driveMin, 0));
  const tripStops = dayViews.reduce((sum, view) => sum + view.rows.length, 0);
  const tourNarration: TourNarration & { onStart: () => void } = {
    lang: locale === "en" ? "en-US" : locale === "zh-Hant" ? "zh-TW" : "zh-CN",
    intro: {
      title: say.introTitle,
      lines: [
        { label: "", text: fill(origin ? say.intro : say.introNoOrigin, { days: dayViews.length, parks: narrationParks, origin: origin ?? "" }) },
        ...Object.values(say.introLines).map((line) => ({ label: "", text: line })),
      ],
      speech: [
        sentence(fill(origin ? say.intro : say.introNoOrigin, { days: dayViews.length, parks: narrationParks, origin: origin ?? "" })),
        sentence(say.introSpeech),
      ],
    },
    outro: {
      lines: needBooking.length ? [{ label: say.bookingsLabel, text: needBooking.join(text.units.listSep) }] : [],
      speech: [
        sentence(fill(say.outro, { days: dayViews.length, n: tripStops, drive: tripDrive })),
        ...(needBooking.length ? [sentence(fill(say.bookings, { names: needBooking.join(text.units.listSep) }))] : []),
        sentence(say.bye),
      ],
    },
    // 卡片上要照片：讲解开始时把这几座公园的图集都取回来
    onStart: () => stopParks.forEach(loadGallery),
  };
  const lastStop = dayViews.flatMap((view) => view.rows).at(-1)?.stop;

  // NPS 实时公告：按景点英文名、片区名对到行程里的景点
  const alertsUrl = stopParks.length ? `/api/alerts?parks=${[...stopParks].sort().join(",")}&locale=${locale}` : null;
  const alertsData = useJson<AlertsResponse>(alertsUrl);
  const parkAlerts = alertsData?.alerts ?? [];
  const alertsOf = (stop: AttractionWithPhoto) => alertsForStop(stop, parkAlerts);
  const alertsSoon = (date: string | null) =>
    date !== null && todayDate !== null && date >= todayDate && date <= addDays(todayDate, ALERT_DAYS);
  // 公告提到的行程景点（哪天的都算，实时公告里列出来）；其中 30 天内的才对到那天的景点下面
  const affected = new Map<string, string[]>();
  const affectedSoon = new Set<string>();
  for (const view of dayViews) {
    for (const { stop } of view.rows) {
      for (const alert of alertsOf(stop)) {
        affected.set(alert.id, [...(affected.get(alert.id) ?? []), stop.nameZh]);
        if (alertsSoon(view.date)) affectedSoon.add(stop.nameZh);
      }
    }
  }
  const alertsLater = affected.size > 0 && affectedSoon.size === 0;
  // 攻略说明里因为实时公告没排进去的：说是哪条公告
  const liveClosed =
    trip.startDate && liveWindow(trip.startDate)
      ? closedByAlerts(attractions.filter((a) => stopParks.includes(a.park)), parkAlerts)
      : new Map<string, ParkAlert>();
  // 往年这几天本来就多半没通的季节性山路，说往年的情况（和自动生成攻略的判断顺序一样）
  const roadUnlikely = (id: string) => {
    const road = roadFor(id);
    const dates = Array.from({ length: trip.dayCount }, (_, day) => dateOf(day)!);
    const best = road && trip.startDate ? bestRoadDay(road, dates) : null;
    return Boolean(best && best.chance < ROAD_LIKELY);
  };
  const liveNote = (id: string) => (roadUnlikely(id) ? undefined : alertNote(liveClosed.get(id)));

  // 天气：定了具体日期、16 天以内的用预报（每天一个地点：第一站，没有就用住处），其他用往年同期
  const weatherPlace = (view: DayView) => view.rows[0]?.stop ?? view.to ?? view.from;
  const forecastEnd = todayDate ? addDays(todayDate, 15) : null;
  const pointKey = (place: { lat: number; lon: number }) => `${place.lat.toFixed(2)},${place.lon.toFixed(2)}`;
  const forecastKeys =
    trip.startDate && todayDate && forecastEnd
      ? [
          ...new Set(
            dayViews.flatMap((view) => {
              const date = dateOf(view.day)!;
              const place = weatherPlace(view);
              return date >= todayDate && date <= forecastEnd && place ? [pointKey(place)] : [];
            }),
          ),
        ]
      : [];
  const weatherUrl = forecastKeys.length ? `/api/weather?points=${forecastKeys.join("|")}` : null;
  const weatherData = useJson<WeatherResponse>(weatherUrl);
  /** 算往年同期用哪个景点的片区：这天的第一站，没有就往前找 */
  const climateStop = (day: number) => {
    for (let d = day; d >= 0; d--) {
      const stop = dayViews[d].rows[0]?.stop;
      if (stop) return stop;
    }
    return dayViews.find((view) => view.rows.length > 0)?.rows[0]?.stop;
  };
  const dayWeather: (DayWeather | undefined)[] = dayViews.map((view) => {
    const date = dateOf(view.day);
    const place = weatherPlace(view);
    if (date && place && todayDate && weatherData) {
      const i = forecastKeys.indexOf(pointKey(place));
      const entry = i >= 0 ? weatherData.forecasts[i]?.find((forecast) => forecast.date === date) : undefined;
      if (entry) {
        const alerts = (weatherData.alerts[i] ?? []).filter((alert) => alertCovers(alert, date, todayDate));
        const air = weatherData.air?.[i]?.find((day) => day.date === date);
        return { kind: "forecast", day: entry, alerts, ...(air ? { air } : {}) };
      }
    }
    const stop = climateStop(view.day);
    if (!view.date || !stop) return undefined;
    const areas = climate[stop.park];
    const area = areas?.[stop.area] ?? (areas ? Object.values(areas)[0] : undefined);
    const month = monthOf(view.date);
    return area ? { kind: "climate", month, climate: area.months[month - 1] } : undefined;
  });

  // 路线动画旁边的天气卡片、讲解版每天开头念的天气和穿衣：和每天卡片上写的一样（天气数据还没回来的天没有）
  const tourWithWeather: TourDay[] = tourDays.map((tourDay) => {
    const weather = dayWeather[tourDay.day];
    const view = dayViews[tourDay.day];
    if (!weather || !view) return tourDay;
    const gear = gearFor(weather, gearDayOf(view));
    return {
      ...tourDay,
      weather: { summary: weatherSummary(weather, text), ...gearText(gear, text) },
      narration: [...(tourDay.narration ?? []), ...weatherSpeech(weather, gear, text).map(sentence)],
    };
  });

  // 总览里“要注意”：预报按天说，往年同期按公园说一次，再加上提到行程景点的公告
  const liveNotes: string[] = [];
  if (prefs.usePace && paceAdjusts(learnedPace)) liveNotes.push(fill(t.overview.pace, { parts: paceParts(learnedPace, text) }));
  const climateSeen = new Set<string>();
  dayViews.forEach((view, day) => {
    const weather = dayWeather[day];
    if (!weather || view.rows.length === 0) return;
    for (const note of weatherNotes(weather, text)) {
      if (weather.kind === "forecast") {
        liveNotes.push(fill(t.overview.weatherDay, { day: day + 1, note }));
        continue;
      }
      const park = view.rows[0].stop.park;
      if (climateSeen.has(park + note)) continue;
      climateSeen.add(park + note);
      liveNotes.push(fill(t.overview.weatherPark, { park: parkName(park), note }));
    }
  });
  // 人多：这几天是这个公园一年里最挤的时候（和它最挤的月份比，按在这个公园的日子算）
  for (const code of stopParks) {
    const daily = parkByCode.get(code)?.daily;
    const weights = new Map<number, number>();
    for (const view of dayViews) {
      if (!view.rows.some((row) => row.stop.park === code)) continue;
      const month = view.date ? monthOf(view.date) : tripMonth;
      if (month !== null) weights.set(month, (weights.get(month) ?? 0) + 1);
    }
    const crowd = weights.size ? crowdOf(daily, weights) : null;
    if (crowd?.level === "peak") {
      liveNotes.push(fill(t.overview.crowdPeak, { park: parkName(code), n: formatBig(crowd.perDay, text.units) }));
    }
  }
  const alertStops = [...new Set([...affected.values()].flat())];
  if (affectedSoon.size) liveNotes.push(fill(t.overview.alertStops, { names: [...affectedSoon].join(text.units.listSep) }));
  else if (alertStops.length) liveNotes.push(fill(t.overview.alertStopsLater, { names: alertStops.join(text.units.listSep) }));

  // 补给点：按公园取，住处附近的超市、加油、快充、亚洲超市和餐厅
  const serviceUrls = stopParks.map((code) => `/api/services/${code}`);
  const serviceResults = useJsonAll<ServicePoint[]>(serviceUrls);
  const supplyPoints = serviceUrls.every((url) => url in serviceResults)
    ? serviceUrls.flatMap((url) => serviceResults[url] ?? [])
    : undefined;
  const originStay = nightAt(0);
  const supplyOrigin = originStay?.endpoint === "origin" ? originStay : undefined;
  const supplyStays: SupplyStay[] = [];
  for (let night = 1; night <= trip.dayCount; night++) {
    const lodging = nightAt(night);
    if (!lodging || lodging.endpoint) continue;
    const last = supplyStays.at(-1);
    if (last && last.id === lodging.id && last.nights.at(-1) === night - 1) last.nights.push(night);
    else supplyStays.push({ id: lodging.id, nights: [night], name: lodging.name, lat: lodging.lat, lon: lodging.lon });
  }
  const supplyEntries: SupplyEntry[] = stopParks.flatMap((code) => {
    const stop = dayViews.flatMap((view) => view.rows).find((row) => row.stop.park === code)?.stop;
    if (!stop) return [];
    const at = stop.start ?? stop;
    return [{ park: code, parkName: parkName(code), stop: { nameZh: stop.nameZh, lat: at.lat, lon: at.lon } }];
  });
  // 地图上显示补给点：只画行程上各点附近的
  const supplyExtras: MapPoint[] =
    showSupplies && supplyPoints
      ? supplyPoints
          .filter((point) => mapPoints.some((shown) => !shown.small && distanceKm(shown, point) < 20))
          .slice(0, 600)
          .map((point, i) => ({
            id: `supply-${i}`,
            lat: point.lat,
            lon: point.lon,
            label: point.name,
            color: SERVICE_COLORS[point.kind],
          }))
      : [];
  const supplyLegend = SERVICE_KINDS.map((kind) => ({ color: SERVICE_COLORS[kind], label: t.supplies.kinds[kind] }));

  // 机票和租车：第 1 天一早从机场出发，去程按前一天到；最后一天 17 点前回到机场就坐当晚的航班，否则第二天
  const firstDate = trip.startDate || (trip.month ? nominalDate(trip.month) : "");
  const lastReturn = dayViews.at(-1)?.timeline.returnAt;
  const sameDayReturn = lastReturn !== undefined && lastReturn <= 17 * 60;
  const outDate = firstDate ? addDays(firstDate, -1) : null;
  const lastDate = firstDate ? addDays(firstDate, trip.dayCount - 1) : null;
  const backDate = lastDate ? (sameDayReturn ? lastDate : addDays(lastDate, 1)) : null;
  const endpointAirport = (lodging: TripLodging | null | undefined, role: "origin" | "destination") =>
    lodging?.kind === "custom" && lodging.endpoint === role
      ? airports[lodging.id.slice(`custom-${role}-`.length)]
      : undefined;
  const tripArrive = endpointAirport(trip.nights[0], "origin");
  const tripLeave = endpointAirport(trip.nights[trip.dayCount], "destination");
  const firstPark = parkByCode.get(stopParks[0] ?? "");
  const lastPark = parkByCode.get(lastStop?.park ?? "");
  const arriveAirport = tripArrive ?? (firstPark ? airports[firstPark.airports[0]] : undefined);
  const leaveAirport = tripLeave ?? tripArrive ?? (lastPark ? airports[lastPark.airports[0]] : undefined);
  const home = prefs.homeAirport;
  const mainFlight =
    home && arriveAirport && leaveAirport && outDate && backDate
      ? tripFlight(home, arriveAirport.code, leaveAirport.code, outDate, backDate, prefs.travelers)
      : null;
  const mainFlightPrice = mainFlight ? flightStore[flightKey(mainFlight)]?.quotes[0]?.price : undefined;
  const flightRoute =
    mainFlight && arriveAirport && leaveAirport
      ? arriveAirport.code === leaveAirport.code
        ? `${home} ⇄ ${arriveAirport.code}`
        : `${home} → ${arriveAirport.code} · ${leaveAirport.code} → ${home}`
      : undefined;
  const rentalDays = outDate && backDate ? daysBetween(outDate, backDate) : trip.dayCount;

  // 实时油价（价格页同一个接口），读不到就用快照
  const gasData = useJson<GasPrices>(hasStops ? "/api/prices/gas" : null);
  // 预算：没定住处的晚上也算一晚（按其他几晚的平均）；最后一晚是回程机场就不算
  const budgetNights: BudgetNight[] = [];
  for (let night = 1; night <= trip.dayCount; night++) {
    const lodging = trip.nights[night];
    const endpoint = lodging?.kind === "custom" && lodging.endpoint;
    if (endpoint || (night === trip.dayCount && !lodging)) continue;
    const date = refDateOf(night - 1);
    budgetNights.push({
      lodgingId: lodging?.kind === "option" ? lodging.id : undefined,
      month: date ? monthOf(date) : todayDate ? monthOf(todayDate) : 7,
    });
  }
  const budget = computeBudget({
    prefs,
    parks: stopParks.flatMap((code) => {
      const park = parkByCode.get(code);
      const days = dayViews.filter((view) => view.rows.some((row) => row.stop.park === code)).length;
      return park ? [{ code, nonresidentSurcharge: park.nonresidentSurcharge, days }] : [];
    }),
    nights: budgetNights,
    dayCount: trip.dayCount,
    km: totalKm,
    rentalDays,
    pickup: prefs.flyAndRent ? arriveAirport?.code : undefined,
    flights: mainFlightPrice,
    gas: gasData ? Object.fromEntries(Object.entries(gasData.states).map(([state, fuel]) => [state, fuel.regular])) : undefined,
  });

  // 离线保存时一起存的数据
  const offlineUrls = [
    ...(alertsUrl ? [alertsUrl] : []),
    ...(weatherUrl ? [weatherUrl] : []),
    ...serviceUrls,
    ...stopParks.map((code) => `/api/gallery/${code}`),
  ];

  const chip = (active: boolean) =>
    `pb-1 text-[13px] transition-colors ${
      active ? "border-b border-clay-500 text-ink" : "border-b border-transparent text-mute hover:text-ink"
    }`;
  const card = "bg-paper-deep/70";
  // 下划线式输入框
  const field =
    "mt-2 block border-b border-ink/30 bg-transparent py-1.5 text-sm text-ink focus:border-ink focus:outline-none";
  const select = "border-b border-ink/30 bg-transparent py-1 text-sm focus:border-ink focus:outline-none";

  const wizardBlock = (
    <>
      <section id="plan-wizard" className="scroll-mt-32 print:hidden">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <div className="max-w-3xl">
            <p className="eyebrow text-clay-600">{t.wizard.eyebrow}</p>
            <h2 className="mt-3 font-serif text-[clamp(1.7rem,3vw,2.5rem)] leading-[1.2] text-balance [word-break:keep-all]">{t.wizard.title}</h2>
            {showWizard && <p className="mt-4 max-w-2xl text-sm leading-7 text-ink-soft">{t.wizard.intro}</p>}
          </div>
          <button type="button" className="link-line text-xs tracking-[0.1em]" onClick={() => setWizardOpen(!showWizard)}>
            {showWizard ? t.wizard.collapse : t.wizard.open}
          </button>
        </div>
        {showWizard && (
          <div className="mt-10">
            <TripWizard
              parks={parks}
              airports={airports}
              text={text}
              busy={generating}
              error={generateError}
              onGenerate={generate}
              unavailableOf={unavailableOf}
              // 近期出发才读实时公告
              onSelection={({ parks: codes, startDate }) => {
                const wanted = liveWindow(startDate) ? [...codes].sort() : [];
                if (wanted.join() !== wizardParks.join()) setWizardParks(wanted);
              }}
            />
          </div>
        )}
      </section>

    </>
  );
  const shareBlock = (
    <TripShare
      trip={trip}
      prefs={prefs}
      locale={locale}
      title={summarizeTrip(trip).title}
      shareable={hasStops}
      onImportFile={setFileImport}
      text={text}
    />
  );
  const toolbarBlock = emptyTrip ? (
    // 空行程只留“导入文件”（电脑上排好的行程拿到手机上）
    <div className="print:hidden">{shareBlock}</div>
  ) : (
    <>
      <div className={`${card} flex flex-wrap items-end gap-x-8 gap-y-5 p-6 print:hidden`}>
        <label className="eyebrow text-mute">
          {t.startDate}
          <input
            type="date"
            value={trip.startDate}
            onChange={(event) =>
              updateTrip((current) => ({
                ...current,
                startDate: event.target.value,
                month: event.target.value ? undefined : current.month,
              }))
            }
            className={field}
          />
        </label>
        <label className="eyebrow text-mute">
          {t.month}
          <select
            value={trip.startDate ? "" : (trip.month ?? "")}
            onChange={(event) =>
              updateTrip((current) => ({
                ...current,
                startDate: "",
                month: event.target.value ? Number(event.target.value) : undefined,
              }))
            }
            className={field}
          >
            <option value="">{t.monthUnset}</option>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>
                {fill(t.monthOption, { m })}
              </option>
            ))}
          </select>
        </label>
        <label className="eyebrow text-mute">
          {t.days}
          <select
            value={trip.dayCount}
            onChange={(event) => updateTrip((current) => resizeDays(current, Number(event.target.value)))}
            className={field}
          >
            {Array.from({ length: MAX_DAYS }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {fill(t.dayOption, { n })}
              </option>
            ))}
          </select>
        </label>
        {/* 12-10 改版：这一条只放改行程的（日期、天数、加景点、住宿）；“全部重排”“清空”挪到页面最后的“从头来”，打印、离线、分享挪到“带走行程” */}
        {hasStops ? (
          <a href="#plan-add" className={buttonPrimary}>
            {t.nav.add}
          </a>
        ) : (
          <button type="button" className={buttonPrimary} onClick={() => runPlan(0)} disabled={allIds.length === 0}>
            {t.poolPlace}
          </button>
        )}
        <button type="button" className={buttonSecondary} onClick={fillLodging} disabled={!hasEmptyNight} title={t.lodging.fillHint}>
          <IconBed className="text-sm" />
          {t.lodging.fillAll}
        </button>
        {!trip.startDate && !trip.month && <p className="basis-full text-xs text-clay-700">{t.noDate}</p>}
        {plannedCount > 0 && <p className="basis-full text-xs text-mute">{t.lodging.fillHint}</p>}
        {!hasStops && shareBlock}
      </div>
    </>
  );

  const takeAlongBlock = hasStops ? (
    <section id="plan-take" className={`${card} scroll-mt-32 space-y-5 p-6 print:hidden`}>
      <div>
        <h2 className="font-serif text-xl">{t.take}</h2>
        <p className="mt-1 text-xs leading-6 text-mute">{t.takeIntro}</p>
      </div>
      <TripTools dataUrls={offlineUrls} text={text} />
      <OfflineMaps
        areas={dayViews.map((view) => ({
          points: [
            ...view.rows.map((row) => row.stop.start ?? row.stop),
            ...[view.from, view.to].filter((lodging) => lodging !== undefined),
          ].map((place) => ({ lat: place.lat, lon: place.lon })),
        }))}
        stopIds={dayViews.flatMap((view) => view.rows.map((row) => row.item.id))}
        tripKey={dayViews.map((view) => [view.from?.id, ...view.rows.map((row) => row.item.id), view.to?.id].join(",")).join("|")}
        text={text}
      />
      {shareBlock}
    </section>
  ) : null;

  const restartBlock = hasStops ? (
    <section className="border-t border-line pt-6 print:hidden">
      <h2 className="font-serif text-xl">{t.restart}</h2>
      <p className="mt-1 max-w-3xl text-xs leading-6 text-mute">{t.restartNote}</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" className={buttonSecondary} onClick={autoPlan} disabled={allIds.length === 0}>
          {t.autoPlan}
        </button>
        <button
          type="button"
          className={buttonSecondary}
          onClick={() => {
            setWizardOpen(true);
            requestAnimationFrame(() => document.getElementById("plan-wizard")?.scrollIntoView({ behavior: "smooth", block: "start" }));
          }}
        >
          {t.wizard.open}
        </button>
        <button type="button" className={buttonSecondary} onClick={clearTrip} disabled={allIds.length === 0}>
          {t.clear}
        </button>
      </div>
    </section>
  ) : null;

  return (
    <div className="space-y-10">
      {/* 出发后：“今天”放在最上面，从主屏幕打开一眼就能看到 */}
      {todayView && nowMinutes !== null && (() => {
        const remaining = todayView.rows.filter((row) => row.item.status === "planned");
        const lastDone = [...todayView.rows].reverse().find((row) => row.item.status === "done")?.stop;
        // 今天点了“到了”、还没走的一站
        const here = remaining[0]?.item.arrivedAt;
        const arrivedAt =
          here !== undefined && todayZone && dateIn(todayZone, here) === dateIn(todayZone)
            ? minutesOfDay(new Date(here), todayZone)
            : undefined;
        const live = buildLiveTimeline(
          remaining.map((row) => paced(row.stop)),
          {
            now: nowMinutes,
            sun: todayView.sun.kind === "normal" ? todayView.sun.window : NOMINAL_SUN,
            from: lastDone,
            lodging: lastDone ? undefined : todayView.from,
            to: todayView.to,
            date: todayView.date,
            arrivedAt,
            drive: pace.drive,
          },
        );
        const nextView = dayViews[todayIndex + 1];
        const firstTomorrow = nextView?.rows.find((row) => row.item.status === "planned");
        return (
          <TodayPanel
            view={todayView}
            dateLabel={todayView.date ? formatDate(todayView.date) : null}
            now={nowMinutes}
            live={live}
            arrivedAt={arrivedAt}
            pace={learnedPace}
            usePace={prefs.usePace}
            onUsePace={(usePace) => updatePrefs({ usePace })}
            weather={dayWeather[todayIndex]}
            tomorrow={firstTomorrow ? { name: firstTomorrow.stop.nameZh, departAt: nextView.timeline.departAt } : undefined}
            alertsFor={alertsOf}
            onEdit={updateTrip}
            onReplanLater={todayIndex < trip.days.length - 1 ? () => runPlan(todayIndex + 1) : undefined}
            text={text}
          />
        );
      })()}

      {/* 11-20 改版：行程页的首屏就是 Copilot（大照片做底、一直显示），原来的页头标题不要了；
          照片用行程里第一座公园的首图，还没排行程时用优胜美地 */}
      <CloudSync />
      <CopilotChat
        text={text}
        english={locale === "en"}
        onTrip={applyCopilotTrip}
        photo={(parks.find((park) => park.code === allIds[0]?.split("-")[0]) ?? parks.find((park) => park.code === "yose"))?.photo}
      />

      <TripImportBanner
        incoming={incoming}
        invalid={!fileImport && shareCode !== null && linkImport === null}
        summary={incoming ? summarizeTrip(incoming.trip) : null}
        currentCount={allIds.length}
        onImport={importShared}
        onDismiss={finishImport}
        text={text}
      />

      <SectionNav label={t.nav.label} items={sectionLinks} inset />

      {/* 12-01：还没排行程时表单在前面；排好以后先看封面和每天的行程，表单挪到最后（“重新生成攻略”） */}
      {!hasStops && wizardBlock}
      {!hasStops && toolbarBlock}

      {allIds.length === 0 && !emptyTrip && (
        <p className="border-l border-clay-600 pl-5 text-sm leading-7 text-ink-soft">{t.empty}</p>
      )}

      {hasStops && (
        <TripOverview
          views={dayViews}
          dateLabels={dayViews.map((view) =>
            trip.startDate ? dateFormat.format(new Date(`${dateOf(view.day)}T00:00:00Z`)) : null,
          )}
          parkName={parkName}
          month={tripMonth}
          startDate={trip.startDate}
          dayCount={trip.dayCount}
          text={text}
          onJump={(day) => document.getElementById(`plan-day-${day}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
          extraNotes={liveNotes}
          seriousNote={(() => {
            const names = allIds.flatMap((id) => {
              const stop = byId.get(id);
              return stop && seriousNote(trip.guide?.party, stop, text) ? [stop.nameZh] : [];
            });
            return names.length > 0 ? fill(t.overview.serious, { names: names.join(text.units.listSep) }) : undefined;
          })()}
          budget={{ total: budget.total, perPerson: budget.perPerson }}
          covers={coverPhotos}
          dayPhotos={dayViews.map((view) => dayPhotos(view, 1)[0]?.photo)}
        >
          <TripAlerts
            alerts={parkAlerts}
            affected={affected}
            later={alertsLater}
            failed={alertsData?.failed ?? []}
            loading={alertsData === undefined}
            parkName={parkName}
            text={text}
          />
        </TripOverview>
      )}

      {hasStops && toolbarBlock}

      <div className="grid gap-10 lg:grid-cols-12 lg:gap-14">
        <div className={`space-y-6 ${emptyTrip ? "lg:col-span-12" : "lg:col-span-7"}`}>
          {trip.pool.length > 0 && (
            <section
              id="plan-pool"
              className={`scroll-mt-32 p-6 print:hidden ${hasStops ? "border border-gold-deep bg-gold/10" : "border border-dashed border-ink/30"}`}
            >
              {/* 12-10 仓库主人：排好以后再加的景点放在这里，要点“重排剩余行程”才进每一天，原来不够显眼。排好了就醒目些、按钮直接放这里 */}
              <h2 className="font-serif text-xl">{fill(hasStops ? t.poolNew : t.pool, { n: trip.pool.length })}</h2>
              <p className="mt-1 text-xs leading-6 text-ink-soft">
                {hasStops ? fill(t.poolNewHint, { day: replanFrom + 1 }) : t.poolHint}
              </p>
              {hasStops && (
                <button type="button" className={`${buttonPrimary} mt-4`} onClick={placeNew}>
                  {t.poolPlace}
                </button>
              )}
              <ul className="mt-4 flex flex-wrap gap-2">
                {trip.pool.map((id) => (
                  <li key={id} className="flex items-center gap-1 border border-line bg-paper py-1 pr-1 pl-3 text-xs">
                    {byId.get(id)?.nameZh ?? id}
                    <button
                      type="button"
                      aria-label={t.actions.remove}
                      title={t.actions.remove}
                      className="p-1 text-mute hover:text-ink"
                      onClick={() => removeFromTrip(id)}
                    >
                      <IconClose />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* 排好以后再加了景点：屏幕底下一直有一条提醒，在页面哪里加的都看得到 */}
          {hasStops && trip.pool.length > 0 && (
            <div
              role="status"
              // 底下有 Copilot 的输入条时垫在它上面（--copilot-dock 是 copilot-chat.tsx 写的输入条高度）
              style={{ bottom: "calc(var(--copilot-dock, 0px) + 1.25rem)" }}
              className="fixed left-1/2 z-40 transition-[bottom] duration-300 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 border border-gold-deep bg-paper py-2 pr-2 pl-4 text-sm shadow-[0_16px_36px_-18px_rgb(0_0_0/0.55)] print:hidden"
            >
              <span className="size-2 shrink-0 animate-pulse rounded-full bg-gold" aria-hidden />
              <span className="truncate">{fill(t.poolBar, { n: trip.pool.length })}</span>
              <button
                type="button"
                className="shrink-0 text-xs text-mute underline-offset-2 hover:text-ink hover:underline"
                onClick={() => document.getElementById("plan-pool")?.scrollIntoView({ behavior: "smooth", block: "start" })}
              >
                {t.poolSee}
              </button>
              <button type="button" className={`${buttonPrimary} shrink-0`} onClick={placeNew}>
                {t.poolPlace}
              </button>
            </div>
          )}

          {plannedCount > 0 && (
            <p className="flex items-center gap-1.5 text-xs text-mute print:hidden">
              <IconGrip /> {t.dragHint}
            </p>
          )}

          {(emptyTrip ? [] : dayViews).map((view) => {
            const night = view.day + 1;
            const dayParks = [...new Set(view.rows.map((row) => row.stop.park))];
            const parkNames = dayParks.map((code) => parkByCode.get(code)?.nameZh ?? code);
            // 时区的坑：只在第一次去这座公园的那天说
            const firstVisits = dayParks.filter(
              (code) => !dayViews.some((other) => other.day < view.day && other.rows.some((row) => row.stop.park === code)),
            );
            return (
              <DayCard
                key={view.day}
                view={view}
                color={dayColor(view.day)}
                dayCount={trip.days.length}
                itemCount={trip.days[view.day].length}
                dateLabel={trip.startDate ? dateFormat.format(new Date(`${dateOf(view.day)}T00:00:00Z`)) : null}
                exactDate={dateOf(view.day)}
                parkNames={parkNames}
                firstVisits={firstVisits}
                party={trip.guide?.party}
                text={text}
                selectedId={selectedId}
                openId={openId}
                details={(stop) => detailsFor(stop, view.date ? monthOf(view.date) : tripMonth, () => setOpenId(null))}
                onSelect={(id) => selectInList(view.day, id)}
                onHover={hoverStop}
                onEdit={(change, kind) => {
                  updateTrip(change);
                  if (kind) noteTripEdit(kind);
                }}
                mapsUrl={(stop) => googleMapsUrl(stop, parkNameEn(stop.park))}
                drag={drag}
                weather={dayWeather[view.day]}
                alertsFor={(stop) => (alertsSoon(view.date) ? alertsOf(stop) : [])}
                photos={dayPhotos(view, 3)}
                thumb={(stop) => galleries[stop.park]?.[stop.id]?.[0]}
                header={
                  view.day === 0 && view.rows.length > 0 ? (
                    <LodgingSelector
                      label={t.lodging.start}
                      hint={t.lodging.startHint}
                      current={view.from}
                      ranked={rankedFor(0)}
                      searchNear={searchNearFor(0)}
                      text={text}
                      onChange={(lodging) => {
                        updateTrip((current) => setNight(current, 0, lodging));
                        noteTripEdit("lodging");
                      }}
                      measure={measure}
                      airbnbHref={airbnbFor(0)}
                      preferCamp={trip.guide?.lodgingPref === "camp"}
                    />
                  ) : undefined
                }
                footer={
                  <LodgingSelector
                    label={(() => {
                      const lodging = trip.nights[night];
                      return lodging?.kind === "custom" && lodging.endpoint === "destination"
                        ? t.lodging.end
                        : t.lodging.tonight;
                    })()}
                    current={view.to}
                    closedNote={closedNoteFor(night, view.to)}
                    ranked={rankedFor(night)}
                    previous={trip.nights[night - 1]}
                    searchNear={searchNearFor(night)}
                    text={text}
                    onChange={(lodging) => {
                      updateTrip((current) => setNight(current, night, lodging));
                      noteTripEdit("lodging");
                    }}
                    measure={measure}
                    airbnbHref={night < trip.dayCount ? airbnbFor(night) : undefined}
                    preferCamp={trip.guide?.lodgingPref === "camp"}
                  />
                }
              />
            );
          })}

          <section id="plan-add" className={`scroll-mt-32 border-t border-line print:hidden ${emptyTrip ? "pt-10" : "pt-5"}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className={`font-serif ${emptyTrip ? "text-[clamp(1.5rem,2.4vw,2rem)]" : "text-xl"}`}>{t.add}</h2>
              <select
                value={pickerPark}
                aria-label={t.addPlaceholder}
                onChange={(event) => setPickedPark(event.target.value)}
                className={select}
              >
                {parks.map((park) => (
                  <option key={park.code} value={park.code}>
                    {park.nameZh}
                  </option>
                ))}
              </select>
            </div>
            <p className="mt-1 text-xs text-mute">{t.addHint}</p>
            {emptyTrip && (
              <ul className="mt-6 grid grid-cols-2 gap-px border border-line bg-line sm:grid-cols-3 lg:grid-cols-4">
                {[...attractions.filter((a) => a.park === pickerPark)].sort(byPopularity)
                  .slice(0, 12)
                  .map((a) => {
                    const photo = galleries[a.park]?.[a.id]?.[0];
                    return (
                      <li key={a.id} className="group flex flex-col bg-paper">
                        <button type="button" onClick={() => toggleBrowse(a.id)} className="relative block aspect-[4/3] overflow-hidden bg-paper-deep text-left">
                          {photo && (
                            <CommonsImage
                              src={photo.url}
                              alt=""
                              fill
                              sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
                              className="object-cover transition-transform duration-[1200ms] ease-[cubic-bezier(0.2,0.7,0.2,1)] group-hover:scale-[1.05]"
                            />
                          )}
                        </button>
                        <div className="flex flex-1 flex-col p-4">
                          <p className="font-serif text-[17px] leading-6">
                            {a.nameZh}
                            {a.mustSee && <span className="ml-1.5 text-[11px] text-clay-600">★</span>}
                          </p>
                          <p className="mt-1 text-xs text-mute">
                            {text.kinds[a.kind]} · {duration(a.durationMin)}
                            {popularRank(a) !== undefined && (
                              <span className="ml-1.5 text-clay-700">
                                {fill(a.kind === "hike" ? text.attraction.hikeRank : text.attraction.hotRank, { n: popularRank(a)! })}
                              </span>
                            )}
                          </p>
                          <div className="mt-auto pt-3">
                            <AddToTripButton id={a.id} text={text.trip} quiet />
                          </div>
                        </div>
                      </li>
                    );
                  })}
              </ul>
            )}
            {emptyTrip && browseId && byId.get(browseId) && (
              <div className="mt-6 border border-line p-5">{detailsFor(byId.get(browseId)!, tripMonth, () => setBrowseId(null))}</div>
            )}
            <ul className={`mt-4 divide-y divide-line ${emptyTrip ? "hidden" : ""}`}>
              {attractions
                .filter((a) => a.park === pickerPark)
                .map((a) => (
                  <li key={a.id} className="py-3 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        className="group/stop min-w-0 text-left"
                        aria-expanded={browseId === a.id}
                        onClick={() => toggleBrowse(a.id)}
                      >
                        <span className="mr-2 inline-block size-1.5 rounded-full align-middle" style={{ backgroundColor: KIND_COLORS[a.kind] }} />
                        <span className="font-serif text-base group-hover/stop:text-clay-700">{a.nameZh}</span>
                        {a.mustSee && <span className="ml-1.5 text-[11px] text-clay-600">★</span>}
                        <span className="ml-2 text-xs text-mute">{duration(a.durationMin)}</span>
                        {popularRank(a) !== undefined && (
                          <span className="ml-2 text-xs text-clay-700">
                            {fill(a.kind === "hike" ? text.attraction.hikeRank : text.attraction.hotRank, { n: popularRank(a)! })}
                          </span>
                        )}
                        <span className="ml-2 text-xs text-ink-soft group-hover/stop:text-clay-700">
                          {browseId === a.id ? t.hideDetails : t.showDetails}
                        </span>
                      </button>
                      <AddToTripButton id={a.id} text={text.trip} quiet />
                    </div>
                    {browseId === a.id && <div className="mt-3">{detailsFor(a, tripMonth, () => setBrowseId(null))}</div>}
                  </li>
                ))}
            </ul>
          </section>

          {plannedCount > 0 && trip.days.length > 1 && (todayView || trip.days.some((day) => day.some((item) => item.status !== "planned"))) && (
            <section className={`${card} p-6 print:hidden`}>
              <h2 className="font-serif text-xl">{t.replan}</h2>
              <p className="mt-1 text-xs leading-6 text-mute">{t.replanHint}</p>
              <div className="mt-4 flex flex-wrap items-center gap-4 text-sm">
                <label className="flex items-center gap-2">
                  {t.replanToday}
                  <select
                    value={Math.min(today, trip.days.length - 1)}
                    onChange={(event) => setToday(Number(event.target.value))}
                    className={select}
                  >
                    {trip.days.map((_, day) => (
                      <option key={day} value={day}>
                        {fill(t.day, { n: day + 1 })}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" className={buttonPrimary} onClick={() => runPlan(replanFrom)}>
                  {t.replanButton}
                </button>
              </div>
            </section>
          )}

        </div>

        <div className={`lg:col-span-5 print:hidden ${emptyTrip ? "hidden" : ""}`}>
          <div id="plan-map" className="scroll-mt-32 space-y-4 lg:sticky lg:top-32">
            {(trip.days.length > 1 || campSites.length > 0) && (
              <div className="flex flex-wrap gap-x-5 gap-y-2" role="group" aria-label={t.showOnMap}>
                {trip.days.length > 1 && (
                  <button type="button" className={chip(showAll)} aria-pressed={showAll} onClick={() => {
                      setCampMap(false);
                      setCampPick(null);
                      setMapDay(ALL_DAYS);
                      setSelectedId(null);
                    }}
                  >
                    {t.wholeTrip}
                  </button>
                )}
                {trip.days.length > 1 &&
                  trip.days.map((_, day) => (
                    <button
                      key={day}
                      type="button"
                      className={chip(!campMap && !showAll && day === mapIndex)}
                      aria-pressed={!campMap && !showAll && day === mapIndex}
                      onClick={() => {
                        setCampMap(false);
                        setCampPick(null);
                        setMapDay(day);
                        setSelectedId(null);
                        // 地图和左边的行程一起走：滚到那天（滚动叙事会再把地图设成同一天）
                        document.getElementById(`plan-day-${day}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }}
                    >
                      {fill(t.day, { n: day + 1 })}
                    </button>
                  ))}
                {campSites.length > 0 && (
                  <button
                    type="button"
                    className={chip(campMap)}
                    aria-pressed={campMap}
                    onClick={() => {
                      setCampMap(true);
                      setCampPick(null);
                      setSelectedId(null);
                    }}
                  >
                    {t.lodging.map}
                  </button>
                )}
              </div>
            )}
            {campMap && <p className="text-xs leading-6 text-mute">{t.lodging.mapHint}</p>}
            <HoverParkMap
              tone="dark"
              imagery={stopParks.some((code) => parks.find((park) => park.code === code)?.country === "CA") ? "eox" : "usgs"}
              points={mapPoints}
              trails={mapTrails}
              selectedTrailId={selectedId}
              legs={mapLegs}
              legend={mapLegend}
              tour={campMap ? undefined : tourWithWeather}
              narration={campMap || tourDays.length === 0 ? undefined : tourNarration}
              tourSummary={fill(t.tour.summary, {
                days: dayViews.length,
                n: dayViews.reduce((sum, view) => sum + view.rows.length, 0),
                drive: duration(dayViews.reduce((sum, view) => sum + view.timeline.driveMin, 0)),
              })}
              tourRequest={campMap ? null : tourRequest}
              fitKey={campMap ? "camps" : showAll ? "all" : String(mapIndex)}
              extras={supplyExtras}
              extrasLegend={supplyLegend}
              selectedId={selectedId}
              onSelect={(id) => {
                if (id.startsWith("camp-")) {
                  const campId = id.slice("camp-".length);
                  setCampPick((current) => (current === campId ? null : campId));
                  setSelectedId(id);
                  return;
                }
                if (!id.startsWith("lodging-")) selectOnMap(id);
              }}
              text={text.map}
              className="h-96 lg:h-[calc(100vh-12rem)]"
            >
              {campMap && pickedCamp && (
                <div className="absolute bottom-3 left-3 z-10 max-w-xs bg-paper/95 px-4 py-3 text-sm shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-serif text-base">{pickedCamp.nameZh}</p>
                    <button
                      type="button"
                      className="text-mute hover:text-ink"
                      aria-label={t.lodging.mapClose}
                      onClick={() => setCampPick(null)}
                    >
                      <IconClose />
                    </button>
                  </div>
                  {pickedCamp.note && <p className="mt-1 text-xs leading-5 text-mute">{pickedCamp.note}</p>}
                  {pickedCamp.bookUrl && (
                    <a href={pickedCamp.bookUrl} target="_blank" rel="noreferrer" className="link-line mt-1 inline-block text-xs text-clay-700">
                      {t.lodging.book}
                    </a>
                  )}
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {Array.from({ length: trip.dayCount }, (_, index) => index + 1).map((night) => (
                      <button
                        key={night}
                        type="button"
                        className={buttonPrimary}
                        onClick={() => updateTrip((current) => setNight(current, night, { kind: "option", id: pickedCamp.id }))}
                      >
                        {fill(t.lodging.mapNight, { n: night })}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </HoverParkMap>
          </div>
        </div>
      </div>

      {/* 要提前订的、攻略说明（住宿建议、这个月不开放的、没排进去的）：读完每天的行程再看 */}
      <TripBookings
        items={bookingItems}
        others={bookingOthers}
        today={todayDate}
        approximate={!trip.startDate}
        formatDate={formatFullDate}
        text={text}
      />

      {trip.guide && guideParkList.length > 0 && allIds.length > 0 && (
        <GuideSummary
          guide={trip.guide}
          parks={guideParkList}
          month={tripMonth}
          origin={nightAt(0)}
          destination={nightAt(trip.dayCount)}
          outboundMin={dayViews[0]?.timeline.entries[0]?.driveMin}
          inboundMin={dayViews.at(-1)?.timeline.returnDriveMin || undefined}
          nights={Array.from({ length: Math.max(trip.dayCount - 1, 0) }, (_, i) => ({
            night: i + 1,
            lodging: nightAt(i + 1),
            ranked: rankedFor(i + 1),
            airbnbHref: airbnbFor(i + 1),
          }))}
          nameOf={(id) => byId.get(id)?.nameZh ?? id}
          tripIds={allIds}
          dated={Boolean(trip.startDate)}
          closedNoteOf={(id) =>
            closureNote(id) ?? liveNote(id) ?? roadClosedNote(id) ?? tourClosedNote(id) ?? byId.get(id)?.closedNote
          }
          unsuitableNoteOf={(id) => {
            const stop = byId.get(id);
            return stop && unsuitableNote(trip.guide?.party, stop, text);
          }}
          serious={allIds.flatMap((id) => {
            const stop = byId.get(id);
            const note = stop && seriousNote(trip.guide?.party, stop, text);
            return note ? [{ id, note }] : [];
          })}
          activities={activities.filter((activity) => guideParkList.some((p) => p.code === activity.park))}
          attractionExists={(id) => byId.has(id)}
          stargazing={stargazing}
          text={text}
        />
      )}

      {/* 12-10 改版：路上的准备（补给、机票租车、预算）是出发前最后才看的，放在要提前订的和攻略说明后面 */}
      {hasStops && (
        <div className="space-y-6 lg:w-7/12">
          {hasStops && (
            <TripSupplies
              origin={supplyOrigin}
              stays={supplyStays}
              entries={supplyEntries}
              points={supplyPoints}
              showOnMap={showSupplies}
              onToggleMap={setShowSupplies}
              updated={servicesUpdated}
              text={text}
            />
          )}
          {hasStops && (
            <FlightsCar
              prefs={prefs}
              arrive={arriveAirport}
              leave={leaveAirport}
              fromTrip={Boolean(tripArrive)}
              firstPark={firstPark}
              lastPark={lastPark}
              airports={airports}
              outDate={outDate}
              backDate={backDate}
              sameDayReturn={sameDayReturn}
              returnTime={lastReturn !== undefined ? formatClock(lastReturn, text.units.clock) : undefined}
              monthOnly={trip.startDate ? null : (trip.month ?? null)}
              formatDate={formatDate}
              store={flightStore}
              text={text}
              locale={locale}
            />
          )}
          {hasStops && (
            <TripBudget
              budget={budget}
              prefs={prefs}
              parkName={parkName}
              stateName={(code) => t.budget.states[code] ?? code}
              pickup={arriveAirport?.code}
              rentalDays={rentalDays}
              flightRoute={flightRoute}
              distanceEstimated={distanceEstimated}
              dayCount={trip.dayCount}
              fuelDate={gasData?.date}
              text={text}
            />
          )}

        </div>
      )}

      {takeAlongBlock}
      {restartBlock}
      {hasStops && wizardBlock}

      <p className="text-xs text-mute">{t.credit}</p>
    </div>
  );
}
