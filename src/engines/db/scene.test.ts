import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Engine, Theme } from "../types.ts";
import { DbLiveScene, type DbLiveState } from "./live-scene.ts";
import { LookupScene } from "./lookup-scene.ts";
import type { MainIndex, ReadKind, ShopSize } from "./plan.ts";
import { DbStoryScene, STORY_IDS } from "./story-scene.ts";

const THEME: Theme = { ink: "#1a1c20", muted: "#767b84", line: "#e2e0d8", lane: "#efede6", surface: "#ffffff", accent: "#3451d1", accent2: "#c2410c", accentSoft: "#e9edfb", warn: "#c2410c", bad: "#b42318", ok: "#15803d" };

function inBounds(svg: string): void {
  assert.doesNotMatch(svg, /NaN|Infinity|undefined/);
  for (const [, name, raw] of svg.matchAll(/\b(x|x1|x2|cx|y|y1|y2|cy|width|height)="(-?[\d.]+)"/g)) {
    const max = name.startsWith("y") || name === "cy" || name === "height" ? 420 : 720;
    assert.ok(Number(raw) >= 0 && Number(raw) <= max, `${name}=${raw}`);
  }
}
function wholeLoop<S>(e: Engine<S>, frames: number): void {
  for (let i = 0; i < frames; i++) {
    e.update(0.1);
    if (i % 6 === 0) inBounds(e.render(THEME));
  }
  assert.ok(e.describe().length > 20);
}

describe("db-lookup scene", () => {
  for (const query of ["list", "total", "page", "find", "settle"] as ReadKind[])
    it(`${query}: stays inside the frame with every index and shop`, () => {
      for (const main of ["none", "shop", "date-shop", "shop-date", "covering"] as MainIndex[])
        for (const shop of ["small", "medium", "big"] as ShopSize[]) {
          const e = new LookupScene();
          e.setState({ query, main, shop, page: 200, paging: "offset", stats: shop === "small" ? "stale" : "fresh", email: shop === "big" ? "lower" : "plain" });
          wholeLoop(e, 80);
          const still = new LookupScene({ reducedMotion: true });
          still.setState({ query, main, shop });
          assert.doesNotMatch(still.render(THEME), /running/);
        }
    });
});

describe("db-live scene", () => {
  const states: Array<[string, Partial<DbLiveState>]> = [
    ["healthy", {}],
    ["indexes", { config: { extra: true }, faults: { imports: 17 }, line: "cpu" }],
    ["bloat", { config: { idleTimeout: false }, faults: { jobs: 60, churn: 1500, idleTx: true }, line: "dead" }],
    ["release", { config: { lockTimeout: false, concurrently: false }, faults: { release: true }, line: "lock" }],
    ["queue", { config: { queue: "for-update" }, faults: { jobs: 100 }, line: "backlog" }],
  ];
  for (const [name, st] of states)
    it(`${name}: stays inside the frame for a whole loop`, () => {
      const e = new DbLiveScene();
      e.setState(st);
      wholeLoop(e, 240);
    });
});

describe("db-story scene", () => {
  for (const id of STORY_IDS)
    it(`${id}: plays to its end inside the frame, with no label cut off`, () => {
      const e = new DbStoryScene();
      e.setState({ story: id });
      wholeLoop(e, 170);
      const still = new DbStoryScene({ reducedMotion: true });
      still.setState({ story: id });
      // the renderer ends a label it had to cut with "…"; our own SQL uses it only before a space, a colon or a tag
      assert.doesNotMatch(still.render(THEME), /[^\s(>]…<\/text>/);
      assert.equal(still.metrics().stepIndex, still.metrics().totalSteps);
    });
});
