// 页头“公园”菜单的美国地图（12-09）：50 个州加华盛顿特区一张图，本土 48 州是大图，阿拉斯加、夏威夷放在左下角，
// 美属维尔京群岛、美属萨摩亚放在右下角的小框里。州界来自 Natural Earth（公共领域），每一块按自己的 Albers 等积圆锥投影、
// 缩放进给它的框里，化简后输出 SVG 路径。
//
// 公园的圆点不在这里算：输出每一块的投影参数和缩放（pieces），网站按同样的公式现算（src/lib/us-map.ts），
// 以后加了公园不用重新跑这个脚本。输出 src/data/us-map.generated.ts。重新跑：npm run data:us-map
import { writeFile } from "node:fs/promises";

const SOURCE =
  "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_1_states_provinces.geojson";
// 两块海外领地在州界数据里没有，用 1:10m 的国界数据（1:50m 画不出圣约翰岛、塔乌岛这样的小岛）
const SOURCE_ADMIN0 =
  "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson";
const OUTPUT = new URL("../src/data/us-map.generated.ts", import.meta.url);
const PIECES_OUTPUT = new URL("../src/data/us-map-pieces.generated.ts", import.meta.url);
const USER_AGENT = "nps-guide/0.1 (trip planner; https://github.com/momomojun/Team)";
const WIDTH = 1000;
// 本土的框只有 612 高（按州界算缩放），下面多留一条海面：干龟在佛罗里达群岛西南的海上，比州界还往南，圆点要能完整画出来
const HEIGHT = 636;

const meanLon = (ring) => ring.reduce((sum, [lon]) => sum + lon, 0) / ring.length;
const meanLat = (ring) => ring.reduce((sum, [, lat]) => sum + lat, 0) / ring.length;

/**
 * 每一块：投影、放进哪个框（x, y, w, h，等比缩放、居中）、化简的容差。
 * 本土的框是整张图；阿拉斯加放在加州、亚利桑那南边（墨西哥那块空着的地方），夏威夷在它右边，两块领地在佛罗里达东边的大西洋上
 */
const PIECES = {
  lower48: {
    projection: { lon0: -96, lat0: 37.5, lat1: 29.5, lat2: 45.5 },
    box: [4, 4, WIDTH - 8, 612],
    tolerance: 0.45,
  },
  alaska: {
    projection: { lon0: -152, lat0: 63, lat1: 55, lat2: 65 },
    box: [6, 462, 196, 138],
    tolerance: 0.35,
    // 只画本土：阿留申群岛跨过了 180° 经线，按平均经度筛掉；东南狭长地带的小岛太碎也不要
    keep: (ring) => meanLon(ring) > -166 && meanLon(ring) < -129 && ring.length > 20,
  },
  hawaii: {
    projection: { lon0: -157.5, lat0: 20.5, lat1: 19, lat2: 22 },
    box: [214, 528, 140, 72],
    tolerance: 0.3,
    // 西北夏威夷群岛（-161° 以西）不画
    keep: (ring) => meanLon(ring) > -161,
  },
  vi: {
    projection: { lon0: -64.85, lat0: 18.33, lat1: 18.2, lat2: 18.5 },
    box: [900, 452, 92, 40],
    tolerance: 0.25,
    source: "admin0",
    // 圣托马斯岛和圣约翰岛；南边的圣克罗伊岛没有公园、离得远，不画
    keep: (ring) => meanLat(ring) > 18.1,
  },
  as: {
    projection: { lon0: -170.1, lat0: -14.25, lat1: -14.4, lat2: -14.1 },
    box: [900, 530, 92, 40],
    tolerance: 0.25,
    source: "admin0",
    // 图图伊拉岛和马努阿群岛；更远的斯温斯岛、罗斯环礁不画
    keep: (ring) => meanLon(ring) < -169 && meanLat(ring) < -14,
  },
};

/** 州（领地）：两个字母的代码 → Natural Earth 里的名字、画在哪一块 */
const STATES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut",
  DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
  NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  VI: "United States Virgin Islands", AS: "American Samoa",
};
const pieceOf = (code) => ({ AK: "alaska", HI: "hawaii", VI: "vi", AS: "as" })[code] ?? "lower48";

/** 州的代码默认写在最大那一块的中心；中心不好看的（佛罗里达偏到墨西哥湾、密歇根、路易斯安那……）写经纬度 */
const LABEL_AT = {
  FL: [-81.6, 28.4],
  MI: [-84.7, 43.4],
  LA: [-92.4, 31.0],
  ID: [-114.6, 44.0],
  CA: [-119.6, 37.0],
  KY: [-85.3, 37.5],
  WV: [-80.7, 38.6],
  VA: [-78.7, 37.6],
  NC: [-79.2, 35.6],
  TN: [-86.4, 35.8],
  MN: [-94.4, 46.0],
  ME: [-69.2, 45.3],
  NY: [-75.4, 42.9],
  MD: [-76.9, 39.2],
};

const rad = Math.PI / 180;

/** Albers 等积圆锥投影，SVG 的 y 轴向下。src/lib/us-map.ts 有一模一样的一份 */
function albers({ lon0, lat0, lat1, lat2 }) {
  const n = (Math.sin(lat1 * rad) + Math.sin(lat2 * rad)) / 2;
  const c = Math.cos(lat1 * rad) ** 2 + 2 * n * Math.sin(lat1 * rad);
  const rho0 = Math.sqrt(c - 2 * n * Math.sin(lat0 * rad)) / n;
  return (lon, lat) => {
    const theta = n * (lon - lon0) * rad;
    const rho = Math.sqrt(c - 2 * n * Math.sin(lat * rad)) / n;
    return [rho * Math.sin(theta), -(rho0 - rho * Math.cos(theta))];
  };
}

function simplify(points, tolerance) {
  if (points.length <= 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [start, end] = stack.pop();
    const [ax, ay] = points[start];
    const [bx, by] = points[end];
    const length = Math.hypot(bx - ax, by - ay);
    let worst = -1;
    let worstDistance = 0;
    for (let i = start + 1; i < end; i++) {
      const [px, py] = points[i];
      const distance =
        length === 0 ? Math.hypot(px - ax, py - ay) : Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / length;
      if (distance > worstDistance) {
        worst = i;
        worstDistance = distance;
      }
    }
    if (worstDistance > tolerance) {
      keep[worst] = 1;
      stack.push([start, worst], [worst, end]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

function ringsOf(geometry) {
  if (geometry.type === "Polygon") return geometry.coordinates;
  if (geometry.type === "MultiPolygon") return geometry.coordinates.flat();
  return [];
}

/** 面积加权的中心 */
function centroid(ring) {
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x0, y0] = ring[i];
    const [x1, y1] = ring[i + 1];
    const cross = x0 * y1 - x1 * y0;
    area += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  return [cx / (3 * area), cy / (3 * area)];
}

const ringArea = (ring) => Math.abs(ring.reduce((sum, [x0, y0], i) => {
  const [x1, y1] = ring[(i + 1) % ring.length];
  return sum + x0 * y1 - x1 * y0;
}, 0)) / 2;

const round = (value) => Math.round(value * 10) / 10;

async function download(url, label) {
  console.log(`下载 ${label}…`);
  const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!response.ok) throw new Error(`下载失败：HTTP ${response.status}`);
  return response.json();
}

const admin1 = await download(SOURCE, "Natural Earth 州界（1:50m）");
const shapes = {
  admin1: new Map(
    admin1.features
      .filter((feature) => feature.properties.admin === "United States of America")
      .map((feature) => [feature.properties.name, feature.geometry]),
  ),
  admin0: new Map(
    (await download(SOURCE_ADMIN0, "Natural Earth 国界（1:10m，给两块海外领地用）")).features.map((feature) => [
      feature.properties.ADMIN ?? feature.properties.admin,
      feature.geometry,
    ]),
  ),
};

// 先投影，每一块按它所有州的范围算出缩放和平移，放进自己的框
const projectedByPiece = {};
for (const [code, name] of Object.entries(STATES)) {
  const pieceId = pieceOf(code);
  const piece = PIECES[pieceId];
  const geometry = shapes[piece.source ?? "admin1"].get(name);
  if (!geometry) throw new Error(`找不到：${name}`);
  const project = albers(piece.projection);
  const rings = ringsOf(geometry).filter((ring) => (piece.keep ? piece.keep(ring) : true));
  (projectedByPiece[pieceId] ??= []).push({ code, name, rings: rings.map((ring) => ring.map(([lon, lat]) => project(lon, lat))) });
}

const pieces = {};
const states = [];
for (const [pieceId, items] of Object.entries(projectedByPiece)) {
  const piece = PIECES[pieceId];
  const points = items.flatMap((item) => item.rings.flat());
  const minX = Math.min(...points.map(([x]) => x));
  const maxX = Math.max(...points.map(([x]) => x));
  const minY = Math.min(...points.map(([, y]) => y));
  const maxY = Math.max(...points.map(([, y]) => y));
  const [bx, by, bw, bh] = piece.box;
  const scale = Math.min(bw / (maxX - minX), bh / (maxY - minY));
  // 等比缩放后在框里居中
  const dx = bx + (bw - (maxX - minX) * scale) / 2 - minX * scale;
  const dy = by + (bh - (maxY - minY) * scale) / 2 - minY * scale;
  pieces[pieceId] = { ...piece.projection, scale: Number(scale.toFixed(4)), dx: Number(dx.toFixed(3)), dy: Number(dy.toFixed(3)), box: piece.box };
  const toView = ([x, y]) => [x * scale + dx, y * scale + dy];
  const project = albers(piece.projection);

  for (const item of items) {
    const rings = item.rings.map((ring) => simplify(ring.map(toView), piece.tolerance)).filter((ring) => ring.length > 3);
    const d = rings.map((ring) => `M${ring.map(([x, y]) => `${round(x)},${round(y)}`).join("L")}Z`).join("");
    const at = LABEL_AT[item.code];
    const largest = rings.reduce((a, b) => (ringArea(b) > ringArea(a) ? b : a));
    const [lx, ly] = at ? toView(project(at[0], at[1])) : centroid(largest);
    states.push({ code: item.code, name: item.name, piece: pieceId, d, label: [round(lx), round(ly)] });
  }
}

// 两个文件：州界路径（四十多 KB，浏览器打开菜单时才下载）和每一块的投影参数（服务端算公园位置用，很小）
await writeFile(
  PIECES_OUTPUT,
  `// 由 scripts/build-us-map.mjs 生成，请勿手改。页头美国地图每一块的投影（Albers）和缩放进图里的参数：x = 投影x × scale + dx

export interface UsMapPiece {
  lon0: number;
  lat0: number;
  lat1: number;
  lat2: number;
  scale: number;
  dx: number;
  dy: number;
  /** 这一块的框（x, y, w, h）；阿拉斯加、夏威夷和两块领地画框线 */
  box: [number, number, number, number];
}

export const US_MAP_WIDTH = ${WIDTH};
export const US_MAP_HEIGHT = ${HEIGHT};

export const usMapPieces: Record<string, UsMapPiece> = ${JSON.stringify(pieces)};
`,
);
await writeFile(
  OUTPUT,
  `// 由 scripts/build-us-map.mjs 生成，请勿手改。州界：Natural Earth（公共领域）

export interface UsMapState {
  /** 两个字母的代码（VI、AS 是两块海外领地） */
  code: string;
  name: string;
  /** 画在哪一块：lower48、alaska、hawaii、vi、as */
  piece: string;
  d: string;
  /** 州代码写在哪 */
  label: [number, number];
}

export const usMapStates: UsMapState[] = ${JSON.stringify(states)};
`,
);
console.log(`已写入：${states.length} 个州和领地，路径 ${states.reduce((n, s) => n + s.d.length, 0)} 字符`);
