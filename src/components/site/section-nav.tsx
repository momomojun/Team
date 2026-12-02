"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";

export interface SectionLink {
  /** 页面上对应元素的 id；有 href 时只用来标记当前页 */
  id: string;
  label: string;
  /** 单独一页时的地址。不写就还是本页的 #id */
  href?: string;
  /** 小色条，比如每天的颜色 */
  color?: string;
  /** 只在窄屏显示（比如行程页的地图：宽屏时地图一直在右边） */
  mobileOnly?: boolean;
}

/** 和 Tailwind 的 lg 断点一致 */
const WIDE = 1024;

/** 区块顶部滚过这条线（页头 64px + 本导航条约 44px，再往下一点）就算“正在看这一块” */
const ACTIVE_LINE = 140;

/**
 * 滚动时最多每 120 毫秒看一次（最后一次一定会看）：每次都同步查十几个区块的位置（getBoundingClientRect）会逼浏览器重新排版，
 * 慢的手机上滚动一卡一卡的（12-02 在 4 倍慢的 CPU 上量：滚动事件和命中测试占了 4 秒）
 */
const THROTTLE_MS = 120;
function subscribe(callback: () => void) {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    last = performance.now();
    timer = undefined;
    callback();
  };
  const onScroll = () => {
    const wait = THROTTLE_MS - (performance.now() - last);
    if (wait <= 0) run();
    else if (!timer) timer = setTimeout(run, wait);
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", callback);
  return () => {
    clearTimeout(timer);
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("resize", callback);
  };
}

/**
 * 长页面上的吸顶导航：点一下跳到对应区块，滚动时高亮当前区块。
 * 区块要带 id，并留出 scroll-mt（页头 + 导航条的高度），跳过去时标题不被挡住。
 */
export function SectionNav({
  items,
  label,
  actions,
  inset = false,
  narrow = false,
}: {
  items: SectionLink[];
  /** 放在已经有左右内边距的容器里（行程页） */
  inset?: boolean;
  /** 和内页的版心对齐（内容最宽 1216px，榜单这些页面） */
  narrow?: boolean;
  /** 给读屏用的导航名称 */
  label: string;
  /** 右边的按钮，比如“生成这个公园的攻略” */
  actions?: ReactNode;
}) {
  const pathname = usePathname();
  const linked = items.some((item) => item.href);
  // 宽屏时只在窄屏显示的项不参与高亮
  const ids = items.map((item) => `${item.mobileOnly ? "~" : ""}${item.id}`).join("|");
  const scrolled = useSyncExternalStore(
    subscribe,
    () => {
      // 滚过那条线的区块里，离线最近（最靠下）的那个；吸顶的地图这种一直贴在上面的不算
      let current: string | null = null;
      let best = -Infinity;
      const wide = window.innerWidth >= WIDE;
      for (const entry of ids.split("|")) {
        const mobileOnly = entry.startsWith("~");
        if (mobileOnly && wide) continue;
        const id = mobileOnly ? entry.slice(1) : entry;
        const top = document.getElementById(id)?.getBoundingClientRect().top;
        if (top !== undefined && top <= ACTIVE_LINE && top >= best) {
          best = top;
          current = id;
        }
      }
      return current;
    },
    () => null,
  );
  const active = linked ? (items.find((item) => item.href === pathname)?.id ?? null) : scrolled;

  // 窄屏时导航条可以横向滚动：当前那一项滚到看得见的地方
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const list = listRef.current;
    const link = active ? list?.querySelector<HTMLElement>(`[data-section="${active}"]`) : null;
    if (!list || !link) return;
    const left = link.offsetLeft - list.clientWidth / 2 + link.clientWidth / 2;
    list.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
  }, [active]);

  return (
    <nav
      aria-label={label}
      className={`sticky top-16 z-40 border-b border-line bg-paper print:hidden ${inset ? "-mx-5 px-5 sm:-mx-10 sm:px-10" : ""}`}
    >
      <div className={`flex items-center gap-6 ${inset ? "" : `mx-auto px-5 sm:px-10 ${narrow ? "max-w-[1296px]" : "max-w-[1600px]"}`}`}>
        <ul ref={listRef} className="no-scrollbar flex min-w-0 flex-1 gap-x-7 overflow-x-auto font-serif text-[14px] tracking-[0.03em] whitespace-nowrap">
          {items.map((item) => {
            const current = item.id === active;
            return (
              <li key={item.id} className={item.mobileOnly ? "lg:hidden" : undefined}>
                {item.href ? (
                  <Link
                    href={item.href}
                    data-section={item.id}
                    aria-current={current ? "page" : undefined}
                    className={`flex items-center gap-1.5 border-b-2 py-3.5 transition-colors duration-300 ${
                      current ? "border-clay-500 text-ink" : "border-transparent text-mute hover:text-ink"
                    }`}
                  >
                    {item.color && <span aria-hidden className="inline-block h-[3px] w-3" style={{ backgroundColor: item.color }} />}
                    {item.label}
                  </Link>
                ) : (
                  <a
                    href={`#${item.id}`}
                    data-section={item.id}
                    aria-current={current ? "location" : undefined}
                    className={`flex items-center gap-1.5 border-b-2 py-3.5 transition-colors duration-300 ${
                      current ? "border-clay-500 text-ink" : "border-transparent text-mute hover:text-ink"
                    }`}
                  >
                    {item.color && <span aria-hidden className="inline-block h-[3px] w-3" style={{ backgroundColor: item.color }} />}
                    {item.label}
                  </a>
                )}
              </li>
            );
          })}
        </ul>
        {actions && <div className="hidden shrink-0 sm:block">{actions}</div>}
      </div>
    </nav>
  );
}
