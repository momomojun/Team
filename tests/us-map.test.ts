import assert from "node:assert/strict";
import { test } from "node:test";
import { parks } from "@/data/parks";
import { usMapPieces } from "@/data/us-map-pieces.generated";
import { usMapStates } from "@/data/us-map.generated";
import { parkPoint, parkStates, pieceOfState, US_STATES } from "@/lib/us-map";

test("页头地图：每个州和领地都有州界，代码和名字表一一对应", () => {
  assert.deepEqual(usMapStates.map((state) => state.code).sort(), Object.keys(US_STATES).sort());
  for (const state of usMapStates) {
    assert.ok(state.d.length > 20, `${state.code} 没有州界`);
    assert.equal(state.piece, pieceOfState(state.code), `${state.code} 画错了块`);
  }
});

test("页头地图：网站上美国的每座公园都对上了州，圆点落在它那一块里", () => {
  for (const park of parks) {
    const states = parkStates(park.code);
    if (park.country === "CA") {
      assert.deepEqual(states, [], `${park.code} 是加拿大的，不该对上美国的州`);
      continue;
    }
    assert.ok(states.length > 0, `${park.code} 没对上州：national-parks.ts 的 page、statesZh 或 SITE_STATES`);
    for (const code of states) assert.ok(US_STATES[code], `${park.code} 的州 ${code} 不在表里`);
    const [x, y] = parkPoint(park, states)!;
    const [bx, by, bw, bh] = usMapPieces[pieceOfState(states[0])].box;
    assert.ok(x >= bx && x <= bx + bw && y >= by && y <= by + bh, `${park.code} 的圆点 (${x}, ${y}) 不在地图里`);
  }
});

test("页头地图：有国家公园的是 30 个州和 2 块海外领地，跨州的公园每个州都算", () => {
  const withParks = new Set(parks.flatMap((park) => parkStates(park.code)));
  assert.equal([...withParks].filter((code) => !US_STATES[code].territory).length, 30);
  assert.deepEqual([...withParks].filter((code) => US_STATES[code].territory).sort(), ["AS", "VI"]);
  assert.deepEqual(parkStates("yell").sort(), ["ID", "MT", "WY"]);
  assert.deepEqual(parkStates("grsm").sort(), ["NC", "TN"]);
  assert.deepEqual(parkStates("mova"), ["AZ", "UT"]);
});
