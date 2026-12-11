import assert from "node:assert/strict";
import { test } from "node:test";
import { attractions } from "../src/data/attractions";
import { NOMINAL_SUN } from "../src/lib/planner";
import { placePool } from "../src/lib/trip-plan";
import type { Trip } from "../src/lib/trip-store";

// 12-10 仓库主人发现：Copilot 排好的 Zion 三天，再加四个景点点“放进每天”，原来整趟从头重排，
// 第一天从东边绕到 Kolob 再回峡谷，The Narrows 和 Angels Landing 挤在同一天
const stops = new Map(attractions.map((a) => [a.id, a]));
const planned = (ids: string[]) => ids.map((id) => ({ id, status: "planned" as const }));
const zion: Trip = {
  version: 2,
  startDate: "2027-10-15",
  dayCount: 3,
  days: [
    planned(["zion-visitor-center", "zion-human-history-museum", "zion-kolob"]),
    planned(["zion-pa-rus", "zion-watchman-trail", "zion-canyon-junction"]),
    planned(["zion-riverside-walk", "zion-patriarchs"]),
  ],
  pool: ["zion-emerald-pools", "zion-angels-landing", "zion-narrows", "zion-canyon-overlook"],
  nights: [null, null, null, null],
};

test("新加的景点放进最合适的那天，排好的几天不打乱", () => {
  const days = placePool(zion, stops, () => NOMINAL_SUN, () => undefined, 0, (day) => `2027-10-${15 + day}`, 1, 510);
  const ids = days.map((day) => day.map((item) => item.id));

  // 一个都不少、不重复
  const all = ids.flat();
  assert.equal(all.length, 12);
  assert.equal(new Set(all).size, 12);

  // 原来每天的景点还在原来那天
  zion.days.forEach((day, index) => {
    for (const item of day) assert.ok(ids[index].includes(item.id), `${item.id} 不该挪出第 ${index + 1} 天`);
  });

  // 两条最长的步道不挤在同一天
  const dayOf = (id: string) => ids.findIndex((day) => day.includes(id));
  assert.notEqual(dayOf("zion-narrows"), dayOf("zion-angels-landing"));
});

test("“今天”以前的天不放新景点", () => {
  const days = placePool(zion, stops, () => NOMINAL_SUN, () => undefined, 1, () => null, 1, 510);
  assert.deepEqual(
    days[0].map((item) => item.id),
    zion.days[0].map((item) => item.id),
  );
});
