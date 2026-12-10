import type { Metadata } from "next";
import { Jost, Noto_Serif_SC, Noto_Serif_TC, Spectral } from "next/font/google";
import { notFound } from "next/navigation";
import { BackToTop } from "@/components/site/back-to-top";
import { OfflineBanner, ServiceWorkerRegister } from "@/components/site/offline";
import { PageTransition } from "@/components/site/page-transition";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { attractions } from "@/data/attractions";
import { isSite, parks, regionOrder } from "@/data/parks";
import { hasLocale, locales } from "@/i18n/config";
import { localize } from "@/i18n/convert";
import { getDictionary } from "@/i18n/dictionaries";
import { parkPoint, parkStates, US_STATES } from "@/lib/us-map";
import "../globals.css";

// 标题和正文：英文 Spectral + 中文思源宋体（Wabunka 也是 Spectral）；导航、小标签：Jost + 系统黑体
const jost = Jost({ subsets: ["latin"], variable: "--font-jost" });
const spectral = Spectral({ subsets: ["latin"], weight: ["300", "400", "500"], variable: "--font-spectral" });
// 中文字体按字符分片，浏览器只下载页面用到的分片，所以不预加载
const serifSc = Noto_Serif_SC({ variable: "--font-serif-sc", preload: false });
const serifTc = Noto_Serif_TC({ variable: "--font-serif-tc", preload: false });

// 页面绘制前执行：标记 JS 可用（滚动渐显的元素、还没下载好的照片这时才先藏起来）
const bootScript = 'document.documentElement.classList.add("js")';

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: LayoutProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(locale)) return {};
  const { site } = getDictionary(locale);
  return {
    title: { default: `${site.name} · ${site.tagline}`, template: `%s · ${site.name}` },
    description: site.description,
    icons: { icon: "/icon.svg", apple: "/apple-touch-icon.png" },
    appleWebApp: { capable: true, title: site.name, statusBarStyle: "default" },
  };
}

export default async function LocaleLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(locale)) notFound();
  const dict = getDictionary(locale);
  // 页头“公园”菜单的美国地图：每座公园在哪几个州、圆点在哪（12-09 以前是按片区列出来）。顺序照片区排，地图上按位置编号
  const menu = {
    parks: regionOrder
      .flatMap((region) => parks.filter((park) => park.region === region))
      .map((park) => {
        const states = parkStates(park.code);
        return {
          code: park.code,
          nameZh: localize(park.nameZh, locale),
          nameEn: park.nameEn,
          bestMonths: park.bestMonths,
          states,
          at: parkPoint(park, states),
          site: isSite(park),
          // 全屏版地图卡片上的照片：代表景点的第一张，用 500px 宽的缩略图
          photo: attractions.find((attraction) => attraction.id === park.hero)?.photo?.url.replace("/960px-", "/500px-"),
        };
      }),
    stateNames: Object.fromEntries(
      Object.entries(US_STATES).map(([code, name]) => [code, locale === "en" ? name.en : localize(name.zh, locale)]),
    ),
    territories: Object.keys(US_STATES).filter((code) => US_STATES[code].territory),
  };

  return (
    <html
      lang={locale}
      // bootScript 会在水合前给 html 加 class
      suppressHydrationWarning
      // 页面内锚点平滑滚动，换页时直接跳到顶部（Next 16 默认不再在换页时关掉 smooth，长页面回首页会慢慢滚上去）
      data-scroll-behavior="smooth"
      className={`${jost.variable} ${spectral.variable} ${serifSc.variable} ${serifTc.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: bootScript }} />
      </head>
      <body className="flex min-h-screen flex-col overflow-x-clip bg-paper text-ink">
        <SiteHeader
          locale={locale}
          wordmark={dict.site.wordmark}
          menu={menu}
          text={{
            parks: dict.nav.parks,
            plan: dict.nav.plan,
            when: dict.nav.when,
            activities: dict.nav.activities,
            routes: dict.nav.routes,
            prices: dict.nav.prices,
            rankings: dict.nav.rankings,
            start: dict.nav.start,
            allParks: dict.nav.allParks,
            inSeason: dict.nav.inSeason,
            byState: dict.nav.byState,
            mapHint: dict.nav.mapHint,
            parkCount: dict.nav.parkCount,
            noParks: dict.nav.noParks,
            noParksNote: dict.nav.noParksNote,
            allStates: dict.nav.allStates,
            parksFull: dict.nav.parksFull,
            hoverHint: dict.nav.hoverHint,
            legendParks: dict.nav.legendParks,
            legendNone: dict.nav.legendNone,
            territory: dict.nav.territory,
            alsoIn: dict.nav.alsoIn,
            canada: dict.nav.canada,
            sites: dict.nav.sites,
            menu: dict.nav.menu,
            close: dict.nav.close,
            account: dict.nav.account,
          }}
        />
        <main className="flex-1">{children}</main>
        <PageTransition />
        <SiteFooter locale={locale} dict={dict} />
        <BackToTop label={dict.nav.backToTop} />
        <OfflineBanner label={dict.common.offline} />
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
