import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { heightOf } from "../cards.ts";
import type { Theme } from "../types.ts";
import { BARS_IDS, MEAN, SERVERS, TOTAL, p99Of } from "./bars-scene.ts";
import { DIAGRAMS, DIAGRAM_IDS } from "./cards-scene.ts";
import { GRAPH_IDS, PAGE_AT, burnSeen, leftAfter } from "./graph-scene.ts";
import { ProdScene, type ProdState } from "./scene.ts";
import { STORY_IDS } from "./story-scene.ts";

const THEME: Theme = { ink: "#1a1c20", muted: "#767b84", line: "#e2e0d8", lane: "#efede6", surface: "#ffffff", accent: "#3451d1", accent2: "#c2410c", accentSoft: "#e9edfb", warn: "#c2410c", bad: "#b42318", ok: "#15803d" };

function inBounds(svg: string): void {
  assert.doesNotMatch(svg, /NaN|Infinity|undefined/);
  for (const [, name, raw] of svg.matchAll(/\b(x|x1|x2|cx|y|y1|y2|cy|width|height)="(-?[\d.]+)"/g)) {
    const max = name.startsWith("y") || name === "cy" || name === "height" ? 420 : 720;
    assert.ok(Number(raw) >= 0 && Number(raw) <= max, `${name}=${raw}`);
  }
}
const ALL: Array<Partial<ProdState>> = [...DIAGRAM_IDS.map((diagram) => ({ diagram })), ...STORY_IDS.map((story) => ({ story })), ...GRAPH_IDS.map((graph) => ({ graph })), ...BARS_IDS.map((bars) => ({ bars }))];

describe("prod scene", () => {
  for (const st of ALL)
    it(`${JSON.stringify(st)}: plays inside the frame, and no text is cut off`, () => {
      const e = new ProdScene();
      e.setState(st);
      for (let i = 0; i < 130; i++) {
        e.update(0.1);
        if (i % 3 === 0) inBounds(e.render(THEME));
      }
      const still = new ProdScene({ reducedMotion: true });
      still.setState(st);
      inBounds(still.render(THEME));
      assert.doesNotMatch(still.render(THEME), /…<\/text>/);
      assert.ok(still.describe().length > 40);
      assert.equal(still.story() !== null, "story" in st);
    });

  for (const id of DIAGRAM_IDS)
    it(`${id}: boxes stay apart, their text fits, and links lead somewhere`, () => {
      const d = DIAGRAMS[id];
      for (const b of d.boxes) {
        assert.ok(b.x >= 10 && b.x + b.w <= 710 && b.y >= 34 && b.y + heightOf(b) <= 350, `${b.id} is inside`);
        assert.ok(b.title.length * 6.5 <= b.w - 16, `${b.title} fits`);
        for (const l of b.lines ?? []) assert.ok(l.length * 5.7 <= b.w - 16, `${l} fits`);
        for (const o of d.boxes) if (o !== b) assert.ok(b.x + b.w <= o.x || o.x + o.w <= b.x || b.y + heightOf(b) <= o.y || o.y + heightOf(o) <= b.y, `${b.id} and ${o.id} overlap`);
      }
      for (const l of d.links ?? []) for (const end of [l.from, l.to]) assert.ok(d.boxes.some((b) => b.id === end), end);
    });
});

describe("the numbers that the text of the course repeats", () => {
  it("average 120 ms, and p99 over three servers", () => {
    assert.equal(Math.round(MEAN), 120);
    assert.deepEqual(TOTAL, [2690, 10, 300]);
    const mean = SERVERS.reduce((n, s) => n + p99Of(s.counts), 0) / 3000;
    assert.equal(mean.toFixed(1), "1.0");
    assert.equal((p99Of(TOTAL) / 1000).toFixed(1), "2.8");
  });
  it("a two-hour outage of 8% and 35 minutes of everything are more than the budget", () => {
    assert.ok(leftAfter([{ day: 5, share: 1, minutes: 15 }, { day: 11, share: 0.08, minutes: 120 }]) > 0);
    assert.ok(leftAfter([{ day: 5, share: 1, minutes: 15 }, { day: 11, share: 0.08, minutes: 120 }, { day: 19, share: 1, minutes: 20 }]) < 0);
  });
  it("the page rings from 20:17 to 20:44, and the long window alone would go on until 21:22", () => {
    const both = Array.from({ length: 1000 }, (_, i) => i / 10).filter((t) => burnSeen(t, 60) > PAGE_AT && burnSeen(t, 5) > PAGE_AT);
    assert.equal(Math.floor(both[0]), 17);
    assert.equal(Math.ceil(both.at(-1)!), 44);
    assert.ok(burnSeen(82, 60) > PAGE_AT && burnSeen(83, 60) < PAGE_AT);
  });
});
