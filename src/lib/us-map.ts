/**
 * 页头“公园”菜单的美国地图（12-09 仓库主人：公园菜单按片区列着太繁琐，也看不出在哪个州，做成一张美国地图，点州看州里的公园）：
 * 州名、每座公园在哪几个州、公园圆点在图上的位置。州界和每一块的投影参数在 src/data/us-map.generated.ts（scripts/build-us-map.mjs），
 * 这里的投影公式和脚本里的一模一样（tests/us-map.test.ts 检查），公园的位置在这里现算，加了公园不用重新生成地图。
 * 只引用很小的 us-map-pieces.generated.ts（投影参数）：州界路径（us-map.generated.ts）留给浏览器打开菜单时再下载
 */
import { nationalParks } from "@/data/national-parks";
import type { Park } from "@/data/parks";
import { type UsMapPiece, usMapPieces } from "@/data/us-map-pieces.generated";

/** 州和两块海外领地：代码 → 中文名（和 national-parks.ts 的 statesZh 写法一样）、英文名 */
export const US_STATES: Record<string, { zh: string; en: string; territory?: boolean }> = {
  AL: { zh: "阿拉巴马", en: "Alabama" },
  AK: { zh: "阿拉斯加", en: "Alaska" },
  AZ: { zh: "亚利桑那", en: "Arizona" },
  AR: { zh: "阿肯色", en: "Arkansas" },
  CA: { zh: "加州", en: "California" },
  CO: { zh: "科罗拉多", en: "Colorado" },
  CT: { zh: "康涅狄格", en: "Connecticut" },
  DE: { zh: "特拉华", en: "Delaware" },
  DC: { zh: "华盛顿特区", en: "Washington, D.C." },
  FL: { zh: "佛罗里达", en: "Florida" },
  GA: { zh: "佐治亚", en: "Georgia" },
  HI: { zh: "夏威夷", en: "Hawaii" },
  ID: { zh: "爱达荷", en: "Idaho" },
  IL: { zh: "伊利诺伊", en: "Illinois" },
  IN: { zh: "印第安纳", en: "Indiana" },
  IA: { zh: "艾奥瓦", en: "Iowa" },
  KS: { zh: "堪萨斯", en: "Kansas" },
  KY: { zh: "肯塔基", en: "Kentucky" },
  LA: { zh: "路易斯安那", en: "Louisiana" },
  ME: { zh: "缅因", en: "Maine" },
  MD: { zh: "马里兰", en: "Maryland" },
  MA: { zh: "马萨诸塞", en: "Massachusetts" },
  MI: { zh: "密歇根", en: "Michigan" },
  MN: { zh: "明尼苏达", en: "Minnesota" },
  MS: { zh: "密西西比", en: "Mississippi" },
  MO: { zh: "密苏里", en: "Missouri" },
  MT: { zh: "蒙大拿", en: "Montana" },
  NE: { zh: "内布拉斯加", en: "Nebraska" },
  NV: { zh: "内华达", en: "Nevada" },
  NH: { zh: "新罕布什尔", en: "New Hampshire" },
  NJ: { zh: "新泽西", en: "New Jersey" },
  NM: { zh: "新墨西哥", en: "New Mexico" },
  NY: { zh: "纽约州", en: "New York" },
  NC: { zh: "北卡罗来纳", en: "North Carolina" },
  ND: { zh: "北达科他", en: "North Dakota" },
  OH: { zh: "俄亥俄", en: "Ohio" },
  OK: { zh: "俄克拉何马", en: "Oklahoma" },
  OR: { zh: "俄勒冈", en: "Oregon" },
  PA: { zh: "宾夕法尼亚", en: "Pennsylvania" },
  RI: { zh: "罗得岛", en: "Rhode Island" },
  SC: { zh: "南卡罗来纳", en: "South Carolina" },
  SD: { zh: "南达科他", en: "South Dakota" },
  TN: { zh: "田纳西", en: "Tennessee" },
  TX: { zh: "得克萨斯", en: "Texas" },
  UT: { zh: "犹他", en: "Utah" },
  VT: { zh: "佛蒙特", en: "Vermont" },
  VA: { zh: "弗吉尼亚", en: "Virginia" },
  WA: { zh: "华盛顿州", en: "Washington" },
  WV: { zh: "西弗吉尼亚", en: "West Virginia" },
  WI: { zh: "威斯康星", en: "Wisconsin" },
  WY: { zh: "怀俄明", en: "Wyoming" },
  VI: { zh: "美属维尔京群岛", en: "U.S. Virgin Islands", territory: true },
  AS: { zh: "美属萨摩亚", en: "American Samoa", territory: true },
};

const CODE_OF_ZH = new Map(Object.entries(US_STATES).map(([code, { zh }]) => [zh, code]));

/** 园外名胜不在 national-parks.ts 里，手写：纪念碑谷、波浪谷跨亚利桑那和犹他的州界 */
const SITE_STATES: Record<string, string[]> = {
  ante: ["AZ"],
  hsbd: ["AZ"],
  mova: ["AZ", "UT"],
  wave: ["AZ", "UT"],
};

/** 网站上的一座公园在哪几个州（按官方的所在州，跨州的都列出来）；加拿大的是空的 */
export function parkStates(code: string): string[] {
  if (SITE_STATES[code]) return SITE_STATES[code];
  const codes = nationalParks
    .filter((park) => park.page === code)
    .flatMap((park) => park.statesZh.split("、"))
    .map((name) => CODE_OF_ZH.get(name));
  return [...new Set(codes.filter((value): value is string => Boolean(value)))];
}

export const pieceOfState = (code: string) => ({ AK: "alaska", HI: "hawaii", VI: "vi", AS: "as" })[code] ?? "lower48";

const rad = Math.PI / 180;

/** Albers 等积圆锥投影再缩放进图里（和 scripts/build-us-map.mjs 一样） */
export function projectTo(piece: UsMapPiece, lon: number, lat: number): [number, number] {
  const n = (Math.sin(piece.lat1 * rad) + Math.sin(piece.lat2 * rad)) / 2;
  const c = Math.cos(piece.lat1 * rad) ** 2 + 2 * n * Math.sin(piece.lat1 * rad);
  const rho0 = Math.sqrt(c - 2 * n * Math.sin(piece.lat0 * rad)) / n;
  const theta = n * (lon - piece.lon0) * rad;
  const rho = Math.sqrt(c - 2 * n * Math.sin(lat * rad)) / n;
  const x = rho * Math.sin(theta);
  const y = -(rho0 - rho * Math.cos(theta));
  return [Math.round((x * piece.scale + piece.dx) * 10) / 10, Math.round((y * piece.scale + piece.dy) * 10) / 10];
}

/** 公园的圆点画在哪：和首页地图一样用 mapAt（只能飞进去的公园）或 gateway，按它第一个州所在的那一块投影 */
export function parkPoint(park: Pick<Park, "code" | "gateway" | "mapAt">, states: string[]): [number, number] | null {
  if (!states.length) return null;
  const at = park.mapAt ?? park.gateway;
  return projectTo(usMapPieces[pieceOfState(states[0])], at.lon, at.lat);
}
