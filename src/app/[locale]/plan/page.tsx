import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Planner } from "@/components/plan/planner";
import { activities } from "@/data/activities";
import { airports } from "@/data/airports";
import { attractions } from "@/data/attractions";
import { bookingRules } from "@/data/bookings";
import { darkSky } from "@/data/honors";
import { campgrounds } from "@/data/campgrounds";
import { lodgingOptions } from "@/data/lodging";
import { isSite, npsCodeOf, parks } from "@/data/parks";
import { seasonalRoads } from "@/data/roads";
import { timeNotes } from "@/data/time-notes";
import { servicesUpdated } from "@/data/services.generated";
import { shuttleSystems } from "@/data/shuttles";
import { hasLocale } from "@/i18n/config";
import { localizeActivity, localizeAttraction, localizeLodging, localizePark } from "@/i18n/content";
import { localize } from "@/i18n/convert";
import { getDictionary } from "@/i18n/dictionaries";
import { parkVisits } from "@/lib/visits";
import { headerPhoto } from "@/components/site/header-photo";
import { tempClosures } from "@/data/closures";

export async function generateMetadata({ params }: PageProps<"/[locale]/plan">): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(locale)) return {};
  return { title: getDictionary(locale).plan.title };
}

// 行程存在浏览器里，页面本身只提供景点、公园、住宿和机场数据
/** 公园官网：写了 officialUrl 的（加拿大、部落公园、BLM……）用它，NPS 管的用 nps.gov 上的公园首页 */
const officialUrlOf = (park: (typeof parks)[number]) => {
  const nps = npsCodeOf(park);
  return park.officialUrl ?? (nps ? `https://www.nps.gov/${nps}/index.htm` : undefined);
};

export default async function PlanPage({ params }: PageProps<"/[locale]/plan">) {
  const { locale } = await params;
  if (!hasLocale(locale)) notFound();
  const dict = getDictionary(locale);

  return (
    // 12-01 改版：整页和首页一样是深藏青（.theme-dark），颜色名不变、值换掉，组件不用分两套；打印时换回浅色
    <div className="theme-dark">
    <div className="mx-auto max-w-[1600px] px-5 pb-28 sm:px-10">
      <Planner
        locale={locale}
        // 行程页不显示照片，不把图集传给浏览器
        attractions={attractions.map((a) => ({ ...localizeAttraction(a, locale), photo: undefined, gallery: [] }))}
        lodgingOptions={[...lodgingOptions, ...campgrounds].map((option) => localizeLodging(option, locale))}
        activities={activities.map((activity) => localizeActivity(activity, locale))}
        bookingRules={bookingRules.map((rule) => ({
          ...rule,
          titleZh: localize(rule.titleZh, locale),
          noteZh: localize(rule.noteZh, locale),
        }))}
        servicesUpdated={servicesUpdated}
        airports={Object.fromEntries(
          Object.entries(airports).map(([code, airport]) => [
            code,
            { ...airport, nameZh: localize(airport.nameZh, locale), city: localize(airport.city, locale) },
          ]),
        )}
        parks={parks.map((source) => {
          const park = localizePark(source, locale);
          const daily = parkVisits(park.code)?.daily;
          // 红杉与国王峡谷是两座公园（都不是暗夜公园）
          const sky = darkSky[park.code];
          return {
            code: park.code,
            nameZh: park.nameZh,
            nameEn: park.nameEn,
            lat: park.gateway.lat,
            lon: park.gateway.lon,
            timeZone: park.timeZone,
            airports: park.airports,
            nearby: (park.nearby ?? []).filter((code) => parks.some((other) => other.code === code)),
            lodgingTip: park.lodgingTip,
            nonresidentSurcharge: park.nonresidentSurcharge,
            site: isSite(park),
            country: park.country ?? "US",
            ...(officialUrlOf(park) ? { officialUrl: officialUrlOf(park) } : {}),
            ...(daily ? { daily } : {}),
            ...(sky ? { darkSky: { year: sky.year, rasc: sky.program === "rasc" } } : {}),
            photo: headerPhoto(park.hero, locale),
          };
        })}
        text={{
          plan: dict.plan,
          kinds: dict.kinds,
          units: dict.units,
          map: dict.map,
          trip: dict.trip,
          attraction: dict.attraction,
          difficulty: dict.difficulty,
          timeOfDay: dict.timeOfDay,
          shuttleNames: Object.fromEntries(shuttleSystems.map((system) => [system.id, localize(system.nameZh, locale)])),
          closureReasons: Object.fromEntries(
            tempClosures.flatMap((closure) => closure.attractions.map((id) => [id, localize(closure.reasonZh, locale)])),
          ),
          shuttleParking: Object.fromEntries(
            shuttleSystems.flatMap((system) =>
              system.hub.parkingZh ? [[system.id, localize(system.hub.parkingZh, locale)]] : [],
            ),
          ),
          roadNames: Object.fromEntries(seasonalRoads.map((road) => [road.id, localize(road.nameZh, locale)])),
          timeNotes: timeNotes.map((note) => ({
            park: note.park,
            when: note.when,
            text: localize(note.noteZh, locale),
            ...(note.zoneZh ? { zone: localize(note.zoneZh, locale) } : {}),
          })),
        }}
      />
    </div>
    </div>
  );
}
