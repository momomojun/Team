"use client";

import type { ComponentType, SVGProps } from "react";
import { IconBolt, IconBowl, IconCart, IconFuel } from "@/components/icons";
import { PlaceCheckButtons } from "@/components/park/place-check";
import type { ServiceKind, ServicePoint } from "@/data/services.generated";
import { fill } from "@/i18n/format";
import { pointCheckKey } from "@/lib/place-check-keys";
import type { PlannerText } from "./types";

export const SERVICE_COLORS: Record<ServiceKind, string> = {
  grocery: "#3f6b4f",
  asianGrocery: "#b5452f",
  asianFood: "#c98a2b",
  fuel: "#6b6660",
  dcFast: "#2f5d8a",
};

export const SERVICE_KINDS: ServiceKind[] = ["grocery", "asianGrocery", "asianFood", "fuel", "dcFast"];

const ICONS: Record<ServiceKind, ComponentType<SVGProps<SVGSVGElement>>> = {
  grocery: IconCart,
  asianGrocery: IconCart,
  asianFood: IconBowl,
  fuel: IconFuel,
  dcFast: IconBolt,
};

/** 超过这个直线距离就不算“附近”，只说最近的在多远 */
const NEAR_KM: Record<ServiceKind, number> = { grocery: 40, asianGrocery: 120, asianFood: 50, fuel: 40, dcFast: 80 };

export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export function nearest(points: ServicePoint[], kind: ServiceKind, place: { lat: number; lon: number }) {
  let best: { point: ServicePoint; km: number } | undefined;
  for (const point of points) {
    if (point.kind !== kind) continue;
    const km = distanceKm(place, point);
    if (!best || km < best.km) best = { point, km };
  }
  return best;
}

const kmText = (km: number) => (km < 10 ? km.toFixed(1) : String(Math.round(km)));
const mapsUrl = (point: { lat: number; lon: number }) =>
  `https://www.google.com/maps/search/?api=1&query=${point.lat.toFixed(5)}%2C${point.lon.toFixed(5)}`;

export interface SupplyStay {
  id: string;
  /** 连着住同一个地方的几晚 */
  nights: number[];
  name: string;
  lat: number;
  lon: number;
}

export interface SupplyEntry {
  park: string;
  parkName: string;
  /** 进园后的第一站 */
  stop: { nameZh: string; lat: number; lon: number };
}

export function TripSupplies({
  origin,
  stays,
  entries,
  points,
  showOnMap,
  onToggleMap,
  updated,
  text,
}: {
  /** 从机场或城市出发：落地后先去最近的亚洲超市采购 */
  origin?: { name: string; lat: number; lon: number };
  stays: SupplyStay[];
  entries: SupplyEntry[];
  /** 还在加载时是 undefined */
  points: ServicePoint[] | undefined;
  showOnMap: boolean;
  onToggleMap: (show: boolean) => void;
  updated: string;
  text: PlannerText;
}) {
  const t = text.plan.supplies;

  // 12-01 改版：一行三列——类型（带颜色的图标）、店名、多远（右对齐，一眼扫下来比远近）
  const line = (kind: ServiceKind, place: { lat: number; lon: number }) => {
    const hit = points ? nearest(points, kind, place) : undefined;
    const Icon = ICONS[kind];
    const near = hit && hit.km <= NEAR_KM[kind];
    return (
      <div key={kind} className="grid grid-cols-[5.5rem_1fr_auto] items-baseline gap-x-3 border-t border-line py-2 first:border-t-0">
        <dt className="flex items-center gap-1.5 text-mute">
          <Icon className="shrink-0 text-sm" style={{ color: SERVICE_COLORS[kind] }} />
          {t.kinds[kind]}
        </dt>
        <dd className="min-w-0 text-ink-soft">
          {!hit ? (
            <span className="text-mute">{t.none}</span>
          ) : !near ? (
            <span className="text-mute">
              {fill(t.far, { km: Math.round(hit.km), mi: Math.round(hit.km / 1.609) })}
              {kind === "asianGrocery" && (
                <a href={mapsUrl(hit.point)} target="_blank" rel="noreferrer" className="link-line ml-1.5 text-ink-soft">
                  {hit.point.name}
                </a>
              )}
            </span>
          ) : (
            <>
              <a href={mapsUrl(hit.point)} target="_blank" rel="noreferrer" className="link-line text-ink">
                {hit.point.name}
              </a>
              {kind === "dcFast" && hit.point.tesla && <span className="ml-1.5 text-mute">{t.tesla}</span>}
              {kind === "dcFast" && hit.point.ports ? <span className="ml-1.5 text-mute">{fill(t.ports, { n: hit.point.ports })}</span> : null}
              {kind === "dcFast" && (
                <span className="mt-1 block">
                  <PlaceCheckButtons id={pointCheckKey(hit.point.lat, hit.point.lon)} text={t.check} />
                </span>
              )}
            </>
          )}
        </dd>
        <dd className="text-right whitespace-nowrap text-mute tabular-nums">
          {near ? fill(t.km, { km: kmText(hit.km), mi: kmText(hit.km / 1.609) }) : ""}
        </dd>
      </div>
    );
  };

  return (
    <section id="plan-supplies" className="scroll-mt-32">
      <h2 className="section-title">{t.title}</h2>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
        <p className="max-w-xl text-[13px] leading-6 text-ink-soft">{t.intro}</p>
        <label className="flex cursor-pointer items-center gap-2 border border-line px-3 py-1.5 text-xs text-ink-soft transition-colors hover:border-clay-600">
          <input type="checkbox" checked={showOnMap} onChange={(event) => onToggleMap(event.target.checked)} className="accent-[var(--color-clay-600)]" />
          {t.showOnMap}
        </label>
      </div>

      {points === undefined ? (
        <p className="mt-5 text-sm text-mute">{t.loading}</p>
      ) : (
        <>
          {(origin || entries.length > 0) && (
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              {origin && (
                <div className="border-l-2 border-clay-600 bg-paper-deep/70 px-5 py-4">
                  <p className="font-serif text-[18px] leading-7">{fill(t.origin, { name: origin.name })}</p>
                  <p className="mt-0.5 text-[11px] leading-5 text-mute">{t.originHint}</p>
                  <dl className="mt-3 text-xs">{line("asianGrocery", origin)}</dl>
                </div>
              )}
              {entries.map((entry) => (
                <div key={entry.park} className="border-l-2 border-clay-600 bg-paper-deep/70 px-5 py-4">
                  <p className="font-serif text-[18px] leading-7">{fill(t.lastStop, { park: entry.parkName })}</p>
                  <p className="mt-0.5 text-[11px] leading-5 text-mute">{fill(t.lastStopHint, { name: entry.stop.nameZh })}</p>
                  <dl className="mt-3 text-xs">{(["grocery", "fuel"] as ServiceKind[]).map((kind) => line(kind, entry.stop))}</dl>
                </div>
              ))}
            </div>
          )}
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {stays.map((stay) => (
              <div key={`${stay.id}-${stay.nights[0]}`} className="border border-line px-5 py-4">
                <p className="font-serif text-[17px] leading-7">
                  {stay.nights.length > 1
                    ? fill(t.nights, { a: stay.nights[0], b: stay.nights.at(-1)!, name: stay.name })
                    : fill(t.night, { n: stay.nights[0], name: stay.name })}
                </p>
                <dl className="mt-3 text-xs">{SERVICE_KINDS.map((kind) => line(kind, stay))}</dl>
              </div>
            ))}
          </div>
        </>
      )}
      <p className="mt-5 text-[11px] leading-5 text-mute">{fill(t.source, { date: updated })}</p>
    </section>
  );
}
