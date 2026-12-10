"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { IconArrowRight, IconClose, IconMenu } from "@/components/icons";
import { type MenuPark, ParksMapMenu, type ParksMapText } from "@/components/site/state-map";

/** 菜单里的公园和地图要用的：公园在哪几个州、圆点在哪，州名，哪几块是海外领地 */
export interface MenuParks {
  parks: MenuPark[];
  stateNames: Record<string, string>;
  territories: string[];
}

export interface MenuText extends ParksMapText {
  parks: string;
  plan: string;
  when: string;
  activities: string;
  routes: string;
  prices: string;
  rankings: string;
  start: string;
  /** 手机菜单里“按州找国家公园”下面的一行说明 */
  byStateNote: string;
  menu: string;
  account: string;
}

/** 手机和平板页头的菜单：全屏展开，行程、开始规划、各个页面；公园按州找，点了打开和电脑上同一张全屏地图 */
export function MobileMenu({
  locale,
  wordmark,
  menu,
  text,
}: {
  locale: string;
  wordmark: string;
  menu: MenuParks;
  text: MenuText;
}) {
  const [open, setOpen] = useState(false);

  // 菜单打开时后面的页面不跟着滚
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  const close = () => setOpen(false);

  return (
    <>
      <button type="button" aria-label={text.menu} aria-expanded={open} onClick={() => setOpen(true)} className="text-xl lg:hidden">
        <IconMenu />
      </button>
      {/* 页头有 backdrop-filter，会把 fixed 的子元素限制在页头里，所以菜单挂到 body 上 */}
      {open &&
        createPortal(
        <div className="fixed inset-0 z-[60] overflow-y-auto bg-paper text-ink tracking-normal whitespace-normal lg:hidden">
          <div className="flex h-16 items-center justify-between border-b border-line px-5 sm:px-10">
            <Link href={`/${locale}`} onClick={close} className="font-serif text-xl tracking-[0.12em]">
              {wordmark}
            </Link>
            <button type="button" aria-label={text.close} onClick={close} className="text-xl">
              <IconClose />
            </button>
          </div>
          <nav className="space-y-9 px-5 pt-7 pb-16 sm:px-10">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Link href={`/${locale}/plan`} onClick={close} className="bg-gold px-4 py-3 text-center text-sm tracking-[0.12em] text-on-gold">
                {text.start}
              </Link>
              <Link href={`/${locale}/plan`} onClick={close} className="border border-ink/25 px-4 py-3 text-center text-sm tracking-[0.12em]">
                {text.plan}
              </Link>
              <Link href={`/${locale}/when`} onClick={close} className="border border-ink/25 px-4 py-3 text-center text-sm tracking-[0.12em]">
                {text.when}
              </Link>
              <Link href={`/${locale}/activities`} onClick={close} className="border border-ink/25 px-4 py-3 text-center text-sm tracking-[0.12em]">
                {text.activities}
              </Link>
              <Link href={`/${locale}/routes`} onClick={close} className="border border-ink/25 px-4 py-3 text-center text-sm tracking-[0.12em]">
                {text.routes}
              </Link>
              <Link href={`/${locale}/prices`} onClick={close} className="border border-ink/25 px-4 py-3 text-center text-sm tracking-[0.12em]">
                {text.prices}
              </Link>
              <Link href={`/${locale}/rankings`} onClick={close} className="border border-ink/25 px-4 py-3 text-center text-sm tracking-[0.12em]">
                {text.rankings}
              </Link>
              <Link href={`/${locale}/account`} onClick={close} className="border border-ink/25 px-4 py-3 text-center text-sm tracking-[0.12em]">
                {text.account}
              </Link>
            </div>
            <ParksMapMenu
              locale={locale}
              menu={menu}
              text={text}
              onNavigate={close}
              className="flex w-full items-center justify-between border border-ink/25 px-4 py-4 text-left transition-colors hover:border-gold-deep"
            >
              <span>
                <span className="block font-serif text-lg">{text.byState}</span>
                <span className="mt-1 block text-[12px] text-ink-soft">{text.byStateNote}</span>
              </span>
              <IconArrowRight className="shrink-0 text-gold-deep" />
            </ParksMapMenu>
          </nav>
        </div>,
          document.body,
        )}
    </>
  );
}
