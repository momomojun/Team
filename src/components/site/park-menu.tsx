"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconChevronRight, IconClose, IconMenu } from "@/components/icons";
import { type MenuPark, StateMap, type StateMapText } from "@/components/site/state-map";

/** 菜单里的公园和地图要用的：公园在哪几个州、圆点在哪，州名，哪几块是海外领地 */
export interface MenuParks {
  parks: MenuPark[];
  stateNames: Record<string, string>;
  territories: string[];
}

export interface MenuText extends StateMapText {
  /** 全屏版地图（state-map-full.tsx，12-10 和下拉版并排对比） */
  parksFull: string;
  hoverHint: string;
  parks: string;
  plan: string;
  when: string;
  activities: string;
  routes: string;
  prices: string;
  rankings: string;
  start: string;
  allParks: string;
  inSeason: string;
  menu: string;
  close: string;
  account: string;
}

/** 宽屏页头的“公园”：悬停或点击展开一张美国地图，点州看州里的公园（12-09 以前是按片区列出所有公园） */
export function ParksMenu({
  locale,
  menu,
  text,
  onOpenChange,
}: {
  locale: string;
  menu: MenuParks;
  text: MenuText;
  /** 展开时页头改成实色，免得透明页头压在大图上看不清 */
  onOpenChange: (open: boolean) => void;
}) {
  const [open, setOpenState] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const setOpen = (value: boolean) => {
    clearTimeout(closeTimer.current);
    setOpenState(value);
    onOpenChange(value);
  };

  // 按 Esc 关掉
  const closeOnEscape = useEffectEvent(() => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeOnEscape();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div
      className="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => {
        // 鼠标从按钮移到面板中间有段空隙，稍等一下再关
        closeTimer.current = setTimeout(() => setOpen(false), 180);
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen(!open)}
        className="nav-line inline-flex items-center gap-1.5"
      >
        {text.parks}
        <IconChevronRight className={`text-[10px] transition-transform ${open ? "-rotate-90" : "rotate-90"}`} />
      </button>
      {open && (
        <div className="fixed inset-x-0 top-16 z-50 border-b border-line bg-paper text-ink shadow-[0_18px_40px_-24px_rgb(28_27_24/0.45)]">
          <div className="mx-auto max-w-[1600px] px-10 pt-7 pb-7 tracking-normal whitespace-normal">
            <StateMap locale={locale} {...menu} text={text} onNavigate={() => setOpen(false)} />
          </div>
        </div>
      )}
    </div>
  );
}

/** 手机和平板页头的菜单：全屏展开，行程、开始规划、各个页面和所有公园 */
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
            <StateMap locale={locale} {...menu} text={text} onNavigate={close} compact />
          </nav>
        </div>,
          document.body,
        )}
    </>
  );
}
