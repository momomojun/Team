// 由 scripts/build-us-map.mjs 生成，请勿手改。页头美国地图每一块的投影（Albers）和缩放进图里的参数：x = 投影x × scale + dx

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

export const US_MAP_WIDTH = 1000;
export const US_MAP_HEIGHT = 620;

export const usMapPieces: Record<string, UsMapPiece> = {"lower48":{"lon0":-96,"lat0":37.5,"lat1":29.5,"lat2":45.5,"scale":1344.7378,"dx":510.396,"dy":334.331,"box":[4,4,992,612]},"alaska":{"lon0":-152,"lat0":63,"lat1":55,"lat2":65,"scale":484.4706,"dx":83.581,"dy":532.992,"box":[6,462,196,138]},"hawaii":{"lon0":-157.5,"lat0":20.5,"lat1":19,"lat2":22,"scale":1264.6617,"dx":284.066,"dy":566.311,"box":[214,528,140,72]},"vi":{"lon0":-64.85,"lat0":18.33,"lat1":18.2,"lat2":18.5,"scale":14572.1058,"dx":946.225,"dy":475.814,"box":[900,452,92,40]},"as":{"lon0":-170.1,"lat0":-14.25,"lat1":-14.4,"lat2":-14.1,"scale":3910.1065,"dx":948.353,"dy":548.47,"box":[900,530,92,40]}};
