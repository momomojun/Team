"use client";

import type { ReactNode } from "react";
import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { IconArrowRight } from "@/components/icons";
import { buttonLarge } from "@/components/ui";
import type { Airport } from "@/data/airports";
import { fill, otherName } from "@/i18n/format";
import type { LodgingPref, Pace } from "@/lib/generate-trip";
import { searchPlaces, type PlaceResult } from "@/lib/geocode";
import type { Party } from "@/lib/suitability";
import { driveFromTrip, linked, MAX_TRIP_PARKS, reachable } from "@/lib/trip-parks";
import { MAX_DAYS } from "@/lib/trip-store";
import type { PlannerPark, PlannerText } from "./types";

/** 出发地 / 回程地：机场或搜到的地点 */
export interface WizardPlace {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

/** 出发前表单里列出来的去不了的景点 */
export interface UnavailableStop {
  id: string;
  name: string;
  reason: string;
  /** 必去或者园内热度前几名 */
  popular: boolean;
}

export interface WizardInput {
  /** 第一个是主要的公园，后面是顺路一起玩的 */
  parks: string[];
  month: number;
  startDate: string;
  days: number;
  origin: WizardPlace;
  destination: WizardPlace;
  pace: Pace;
  lodgingPref: LodgingPref;
  party?: Party;
}

const PACES: Pace[] = ["leisurely", "relaxed", "normal", "packed"];
/** 最小的孩子几岁：0 是不到 1 岁 */
const KID_AGES = Array.from({ length: 18 }, (_, age) => age);

const noSubscribe = () => () => {};
const useSearchParam = (name: string): string | null =>
  useSyncExternalStore(
    noSubscribe,
    () => new URLSearchParams(window.location.search).get(name),
    () => null,
  );

/** 从公园页的“用这个公园生成攻略”过来时，网址里带着 ?park=yell */
export const useRequestedPark = () => useSearchParam("park");
const LODGING_PREFS: LodgingPref[] = ["any", "hotel", "rental", "camp"];

const chip = (active: boolean) =>
  `border px-3 py-1.5 text-xs transition-colors ${
    active ? "border-gold bg-gold text-on-gold" : "border-ink/20 text-ink hover:border-ink"
  }`;

/** 机场当出发地：“盐湖城国际机场（SLC）”，括号按当前语言 */
const airportPlace = (airport: Airport, paren: string): WizardPlace => ({
  id: airport.code,
  name: `${airport.nameZh}${fill(paren, { x: airport.code })}`,
  lat: airport.lat,
  lon: airport.lon,
});

/** 选地点：公园常用机场一键选，或者搜任意城市、地址 */
function PlacePicker({
  label,
  value,
  onChange,
  quick,
  near,
  text,
}: {
  label: string;
  value: WizardPlace | null;
  onChange: (place: WizardPlace) => void;
  quick: WizardPlace[];
  near: { lat: number; lon: number };
  text: PlannerText["plan"]["wizard"];
}) {
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PlaceResult[] | null>(null);
  const [busy, setBusy] = useState(false);

  const search = async (event: FormEvent) => {
    event.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    try {
      setResults(await searchPlaces(query.trim(), near));
    } catch {
      setResults([]);
    } finally {
      setBusy(false);
    }
  };

  const customValue = value && !quick.some((place) => place.id === value.id) ? value : null;

  return (
    <div>
      <p className="eyebrow text-mute">{label}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {quick.map((place) => (
          <button
            key={place.id}
            type="button"
            aria-pressed={value?.id === place.id}
            className={chip(value?.id === place.id)}
            onClick={() => onChange(place)}
          >
            {place.name}
          </button>
        ))}
        {customValue && <span className={chip(true)}>{customValue.name}</span>}
        <button type="button" className={chip(false)} onClick={() => setSearching((open) => !open)}>
          {text.otherPlace}
        </button>
      </div>
      {searching && (
        <div className="mt-3 max-w-md">
          <form onSubmit={search} className="flex gap-3">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={text.searchPlaceholder}
              className="min-w-0 flex-1 border-b border-ink/30 bg-transparent py-1.5 text-sm focus:border-ink focus:outline-none"
            />
            <button type="submit" className="link-line text-xs tracking-[0.1em]" disabled={busy}>
              {busy ? text.searching : text.search}
            </button>
          </form>
          {results && results.length === 0 && <p className="mt-2 text-xs text-mute">{text.noResults}</p>}
          {results && results.length > 0 && (
            <ul className="mt-2 divide-y divide-line bg-paper">
              {results.map((place) => (
                <li key={place.id}>
                  <button
                    type="button"
                    className="block w-full px-3 py-2 text-left hover:bg-paper-deep"
                    onClick={() => {
                      onChange({ id: place.id, name: place.name, lat: place.lat, lon: place.lon });
                      setSearching(false);
                      setResults(null);
                      setQuery("");
                    }}
                  >
                    <span className="block text-sm">{place.name}</span>
                    <span className="block truncate text-xs text-mute">{place.detail}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** 自动生成攻略：公园、月份、天数、出发地和回程地、节奏 */
export function TripWizard({
  parks,
  airports,
  text,
  busy,
  error,
  onGenerate,
  unavailableOf,
  onSelection,
}: {
  parks: PlannerPark[];
  airports: Record<string, Airport>;
  text: PlannerText;
  busy: boolean;
  error: string | null;
  onGenerate: (input: WizardInput) => void;
  /** 这几座公园、这个月（或这几天）去不了的景点，热门的在前 */
  unavailableOf: (input: { parks: string[]; month: number; startDate: string; days: number }) => UnavailableStop[];
  /** 选的公园、出发日期变了（近期出发的话，行程页去读这几座公园的实时公告） */
  onSelection?: (selection: { parks: string[]; startDate: string }) => void;
}) {
  const t = text.plan.wizard;
  const nextMonth = (new Date().getMonth() + 1) % 12 + 1;
  const requestedPark = useRequestedPark();
  // 从“什么时候去”页面过来时还带着 ?date=2026-10-03
  const requestedDate = useSearchParam("date");
  const [parkCode, setParkCode] = useState<string | null>(null);
  const [extraParks, setExtraParks] = useState<string[]>([]);
  const [lodgingPref, setLodgingPref] = useState<LodgingPref>("any");
  const [month, setMonth] = useState(nextMonth);
  const [pickedDate, setStartDate] = useState<string | null>(null);
  const startDate = pickedDate ?? (requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ? requestedDate : "");
  const [days, setDays] = useState(3);
  const [pace, setPace] = useState<Pace>("normal");
  const [youngestKid, setYoungestKid] = useState<number | null>(null);
  const [stroller, setStroller] = useState(false);
  const [seniors, setSeniors] = useState(false);
  const [wheelchair, setWheelchair] = useState(false);
  const [origin, setOrigin] = useState<WizardPlace | null>(null);
  const [sameReturn, setSameReturn] = useState(true);
  const [destination, setDestination] = useState<WizardPlace | null>(null);

  const park = parks.find((p) => p.code === (parkCode ?? requestedPark)) ?? parks[0];
  const nearbyOf = (code: string) => parks.find((p) => p.code === code)?.nearby ?? [];
  // 选上的：主公园 + 顺路的；取消了中间那座、剩下的连不上主公园了，就不算
  const chosen = reachable([park.code, ...extraParks.filter((code) => code !== park.code)], nearbyOf);
  const selectedParks = chosen.flatMap((code) => parks.filter((p) => p.code === code));
  // 能加的：和已经选的任意一座连得上（常一起玩的，或者开车一天能到）；常一起玩的排前面，其余按开车多久排
  const companions = parks
    .filter((p) => p.code !== park.code && (chosen.includes(p.code) || chosen.some((code) => linked(code, p.code, nearbyOf))))
    .map((p) => {
      const others = chosen.filter((code) => code !== p.code);
      return { park: p, usual: others.some((code) => nearbyOf(code).includes(p.code) || p.nearby.includes(code)), minutes: driveFromTrip(p.code, others) };
    })
    .sort((a, b) => Number(b.usual) - Number(a.usual) || (a.minutes ?? Infinity) - (b.minutes ?? Infinity));
  const full = selectedParks.length >= MAX_TRIP_PARKS;
  // 几个公园的常用机场合在一起，主要公园的排前面
  const quick = [...new Set(selectedParks.flatMap((p) => p.airports))]
    .map((code) => airports[code])
    .filter(Boolean)
    .map((airport) => airportPlace(airport, text.units.paren));
  const toggleCompanion = (code: string) =>
    setExtraParks((current) => (current.includes(code) ? current.filter((c) => c !== code) : [...current, code]));
  // 换公园时，出发地默认成新公园的第一个常用机场
  const originValue = origin && (quick.some((place) => place.id === origin.id) || !origin.id.match(/^[A-Z]{3}$/)) ? origin : quick[0] ?? null;
  const destinationValue = sameReturn ? originValue : (destination ?? originValue);

  const field = "mt-3 block w-full border-b border-ink/30 bg-transparent py-1.5 text-sm focus:border-ink focus:outline-none";
  const tripMonth = startDate ? Number(startDate.slice(5, 7)) : month;
  const selectionKey = `${selectedParks.map((p) => p.code).join(",")}|${startDate}`;
  useEffect(() => {
    const [codes, date] = selectionKey.split("|");
    onSelection?.({ parks: codes.split(","), startDate: date });
    // 只在选的公园、日期变了的时候通知
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectionKey]);
  const unavailable = unavailableOf({ parks: selectedParks.map((p) => p.code), month: tripMonth, startDate, days });
  // 不多的话全列出来；多了只列热门的，其余收起来
  const showAll = unavailable.length <= 6;
  const popularUnavailable = unavailable.filter((stop) => showAll || stop.popular);
  const otherUnavailable = unavailable.filter((stop) => !showAll && !stop.popular);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!originValue || !destinationValue) return;
    onGenerate({
      parks: selectedParks.map((p) => p.code),
      month: startDate ? Number(startDate.slice(5, 7)) : month,
      startDate,
      days,
      origin: originValue,
      destination: destinationValue,
      pace,
      lodgingPref,
      party: {
        ...(youngestKid !== null ? { youngestKid } : {}),
        ...(stroller ? { stroller } : {}),
        ...(seniors ? { seniors } : {}),
        ...(wheelchair ? { wheelchair } : {}),
      },
    });
  };

  // 12-02 改版：表单按步骤排（左边“01 去哪、什么时候”，右边控件，一步一条细线隔开），不再是一长条同样大小的字
  const step = (n: number, title: string, body: ReactNode, hint?: string) => (
    <section className="grid gap-x-10 gap-y-4 border-t border-line py-8 md:grid-cols-[14rem_1fr]">
      <header>
        <p className="font-serif text-[13px] tracking-[0.12em] text-clay-600 tabular-nums lining-nums">{String(n).padStart(2, "0")}</p>
        <h3 className="mt-1.5 font-serif text-[22px] leading-tight text-ink">{title}</h3>
        {hint && <p className="mt-2 hidden text-xs leading-6 text-mute md:block">{hint}</p>}
      </header>
      <div className="min-w-0">{body}</div>
    </section>
  );

  return (
    <form onSubmit={submit}>
      {step(1, t.steps.where, <div className="space-y-8">
      <div className="grid gap-8 sm:grid-cols-2 xl:grid-cols-4">
        <label className="eyebrow text-mute">
          {t.park}
          <select
            value={park.code}
            onChange={(event) => {
              setParkCode(event.target.value);
              setExtraParks([]);
            }}
            className={`${field} tracking-normal normal-case text-ink`}
          >
            {parks
              .filter((p) => !p.site)
              .map((p) => (
                <option key={p.code} value={p.code}>
                  {p.nameZh} {otherName(p.nameZh, p.nameEn)}
                </option>
              ))}
            {parks.some((p) => p.site) && (
              <optgroup label={t.sitesGroup}>
                {parks
                  .filter((p) => p.site)
                  .map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.nameZh} {otherName(p.nameZh, p.nameEn)}
                    </option>
                  ))}
              </optgroup>
            )}
          </select>
        </label>
        <label className="eyebrow text-mute">
          {t.month}
          <select
            value={startDate ? Number(startDate.slice(5, 7)) : month}
            onChange={(event) => {
              setMonth(Number(event.target.value));
              setStartDate("");
            }}
            className={`${field} tracking-normal normal-case text-ink`}
          >
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>
                {fill(t.monthOption, { m })}
              </option>
            ))}
          </select>
        </label>
        <label className="eyebrow text-mute">
          {t.date}
          <input
            type="date"
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
            className={`${field} tracking-normal normal-case text-ink`}
          />
        </label>
        <label className="eyebrow text-mute">
          {t.days}
          <select value={days} onChange={(event) => setDays(Number(event.target.value))} className={`${field} tracking-normal normal-case text-ink`}>
            {Array.from({ length: MAX_DAYS }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {fill(t.dayOption, { n })}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* 先说这个月（这几天）去不了哪些热门景点：想去的地方去不了，就换个时间 */}
      {/* 11-20 改版：收成一行（数量和前几个名字），点开再看原因和替代，不再把“生成攻略”挤到很下面 */}
      {unavailable.length > 0 && (
        <details className="group border border-line bg-paper-deep/60 px-5 py-3.5">
          <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm text-ink-soft">
            <span>
              <span className="text-clay-700">
                {fill(startDate ? t.unavailableDated : t.unavailableMonth, { month: tripMonth, n: unavailable.length })}
              </span>{" "}
              {unavailable
                .slice(0, 3)
                .map((stop) => stop.name)
                .join(text.units.listSep)}
              {unavailable.length > 3 ? "……" : ""}
            </span>
            <span className="text-xs tracking-[0.1em] text-clay-600 group-open:hidden">{t.unavailableShow}</span>
            <span className="hidden text-xs tracking-[0.1em] text-clay-600 group-open:inline">{t.unavailableHide}</span>
          </summary>
          <div className="pb-1">
          {popularUnavailable.length > 0 && (
            <ul className="mt-3 space-y-2.5">
              {popularUnavailable.map((stop) => (
                <li key={stop.id} className="text-sm leading-6">
                  <span className="font-serif text-base">{stop.name}</span>
                  <span className="block text-xs leading-5 text-ink-soft">{stop.reason}</span>
                </li>
              ))}
            </ul>
          )}
          {otherUnavailable.length > 0 && (
            <details className="mt-3 text-xs leading-6 text-ink-soft">
              <summary className="cursor-pointer text-clay-800">{fill(t.unavailableOthers, { n: otherUnavailable.length })}</summary>
              <ul className="mt-2 space-y-2">
                {otherUnavailable.map((stop) => (
                  <li key={stop.id}>
                    <span className="text-ink">{stop.name}</span>
                {text.units.colon}
                {stop.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
          </div>
        </details>
      )}

      {companions.length > 0 && (
        <div>
          <p className="eyebrow text-mute">{t.together}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {companions.map(({ park: p, usual, minutes }) => {
              const picked = chosen.includes(p.code);
              return (
                <button
                  key={p.code}
                  type="button"
                  aria-pressed={picked}
                  disabled={!picked && full}
                  className={`${chip(picked)} disabled:opacity-40`}
                  onClick={() => toggleCompanion(p.code)}
                >
                  + {p.nameZh} {otherName(p.nameZh, p.nameEn)}
                  {!usual && minutes !== null && (
                    <span className={picked ? "ml-1.5 opacity-75" : "ml-1.5 text-mute"}>{fill(t.driveHours, { h: Math.max(1, Math.round(minutes / 30) / 2) })}</span>
                  )}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs leading-6 text-mute">{t.togetherHint}</p>
        </div>
      )}
      </div>)}

      {step(2, t.steps.from, <div className="grid gap-10 xl:grid-cols-2">
        <PlacePicker
          label={t.origin}
          value={originValue}
          onChange={setOrigin}
          quick={quick}
          near={{ lat: park.lat, lon: park.lon }}
          text={t}
        />
        <div>
          <label className="flex items-center gap-2 text-xs text-ink-soft">
            <input type="checkbox" checked={sameReturn} onChange={(event) => setSameReturn(event.target.checked)} className="accent-ink" />
            {t.destination} · {t.sameAsOrigin}
          </label>
          {!sameReturn && (
            <div className="mt-4">
              <PlacePicker
                label={t.destination}
                value={destinationValue}
                onChange={setDestination}
                quick={quick}
                near={{ lat: park.lat, lon: park.lon }}
                text={t}
              />
            </div>
          )}
        </div>
      </div>)}

      {step(3, t.pace, <div>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {PACES.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={pace === option}
              onClick={() => setPace(option)}
              className={`border p-4 text-left transition-colors ${
                pace === option ? "border-gold bg-gold text-on-gold" : "border-ink/20 hover:border-ink"
              }`}
            >
              <span className="block font-serif text-[20px]">{t.paces[option]}</span>
              <span className={`mt-1 block text-xs ${pace === option ? "text-on-gold/70" : "text-mute"}`}>{t.paceHints[option]}</span>
            </button>
          ))}
        </div>
      </div>)}

      {step(4, t.lodgingPref, <div>
        <div className="flex flex-wrap gap-2">
          {LODGING_PREFS.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={lodgingPref === option}
              className={chip(lodgingPref === option)}
              onClick={() => setLodgingPref(option)}
            >
              {t.lodgingPrefs[option]}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs leading-6 text-mute">{t.lodgingPrefHints[lodgingPref]}</p>
      </div>)}

      {step(5, t.party, <div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={youngestKid !== null}
            className={chip(youngestKid !== null)}
            onClick={() => setYoungestKid((current) => (current === null ? 6 : null))}
          >
            {t.partyKids}
          </button>
          {youngestKid !== null && (
            <label className="inline-flex items-center gap-2 text-xs text-ink-soft">
              {t.partyYoungest}
              <select
                value={youngestKid}
                onChange={(event) => setYoungestKid(Number(event.target.value))}
                className="border-b border-ink/30 bg-transparent py-1 text-xs focus:border-ink focus:outline-none"
              >
                {KID_AGES.map((age) => (
                  <option key={age} value={age}>
                    {age === 0 ? t.partyInfant : fill(t.partyAge, { n: age })}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="button" aria-pressed={stroller} className={chip(stroller)} onClick={() => setStroller(!stroller)}>
            {t.partyStroller}
          </button>
          <button type="button" aria-pressed={seniors} className={chip(seniors)} onClick={() => setSeniors(!seniors)}>
            {t.partySeniors}
          </button>
          <button type="button" aria-pressed={wheelchair} className={chip(wheelchair)} onClick={() => setWheelchair(!wheelchair)}>
            {t.partyWheelchair}
          </button>
        </div>
        <p className="mt-2 text-xs leading-6 text-mute">{t.partyHint}</p>
      </div>)}

      {/* 最后一行：按钮靠右边的控件列对齐 */}
      <div className="flex flex-wrap items-center gap-6 border-t border-line pt-8 md:pl-[calc(14rem+2.5rem)]">
        <button type="submit" disabled={busy || !originValue} className={`${buttonLarge} bg-gold text-on-gold hover:bg-gold-deep disabled:opacity-50`}>
          {busy ? t.generating : t.generate}
          {!busy && <IconArrowRight className="text-base" />}
        </button>
        {error && <p className="text-sm text-clay-700">{error}</p>}
      </div>
    </form>
  );
}
