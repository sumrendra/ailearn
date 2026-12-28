import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Theme } from "../types.ts";
import { ApiCardsScene, DIAGRAMS, DIAGRAM_IDS } from "./cards-scene.ts";
import { PagesScene, pageTwo } from "./pages-scene.ts";
import { ApiStoryScene, STORY_IDS } from "./story-scene.ts";

const THEME: Theme = { ink: "#1a1c20", muted: "#767b84", line: "#e2e0d8", lane: "#efede6", surface: "#ffffff", accent: "#3451d1", accent2: "#c2410c", accentSoft: "#e9edfb", warn: "#c2410c", bad: "#b42318", ok: "#15803d" };

function inBounds(svg: string): void {
  assert.doesNotMatch(svg, /NaN|Infinity|undefined/);
  for (const [, name, raw] of svg.matchAll(/\b(x|x1|x2|cx|y|y1|y2|cy|width|height)="(-?[\d.]+)"/g)) {
    const max = name.startsWith("y") || name === "cy" || name === "height" ? 420 : 720;
    assert.ok(Number(raw) >= 0 && Number(raw) <= max, `${name}=${raw}`);
  }
}
interface Box { id: string; x: number; y: number; w: number; title: string; kind?: string; lines?: readonly string[] }
const height = (b: Box): number => 30 + (b.kind ? 10 : 0) + (b.lines?.length ?? 0) * 15 + (b.lines?.length ? 5 : 0);

describe("api-cards scene", () => {
  for (const id of DIAGRAM_IDS)
    it(`${id}: boxes stay apart and inside, their text fits, and links lead somewhere`, () => {
      const d = DIAGRAMS[id] as { title: string; wish?: string; verdict: string; boxes: readonly Box[]; links?: ReadonlyArray<{ from: string; to: string }> };
      for (const b of d.boxes) {
        assert.ok(b.x >= 10 && b.x + b.w <= 710 && b.y >= (d.wish ? 58 : 34) && b.y + height(b) <= 350, `${b.id} is inside`);
        assert.ok(b.title.length * 6.5 <= b.w - 16, `${b.title} fits`);
        for (const l of b.lines ?? []) assert.ok(l.length * 5.7 <= b.w - 16, `${l} fits`);
        for (const o of d.boxes) if (o !== b) assert.ok(b.x + b.w <= o.x || o.x + o.w <= b.x || b.y + height(b) <= o.y || o.y + height(o) <= b.y, `${b.id} and ${o.id} overlap`);
      }
      for (const l of d.links ?? []) for (const end of [l.from, l.to]) assert.ok(d.boxes.some((b) => b.id === end), end);
      const e = new ApiCardsScene();
      e.setState({ diagram: id });
      for (let i = 0; i < 60; i++) {
        e.update(0.1);
        inBounds(e.render(THEME));
      }
      const still = new ApiCardsScene({ reducedMotion: true });
      still.setState({ diagram: id });
      assert.ok(still.render(THEME).includes(`fill="${THEME.ink}">`));
      assert.doesNotMatch(still.render(THEME).split('y="356"')[1], /…<\/text>/, "the last sentence isn't cut");
    });
});

describe("api-pages scene", () => {
  for (const way of ["offset", "cursor"] as const)
    for (const stop of [true, false])
      it(`${way}${stop ? ", first page only" : ""}: stays inside the frame`, () => {
        const e = new PagesScene();
        e.setState({ way, stop });
        for (let i = 0; i < 100; i++) {
          e.update(0.1);
          inBounds(e.render(THEME));
          assert.doesNotMatch(e.render(THEME), /…<\/text>/);
        }
      });
  it("offset shows an order twice, a cursor doesn't", () => {
    assert.deepEqual(pageTwo("offset"), [7711, 7710, 7709, 7708]);
    assert.deepEqual(pageTwo("cursor"), [7710, 7709, 7708, 7707]);
    for (const [way, twice, read] of [["offset", 1, 8], ["cursor", 0, 4]] as const) {
      const e = new PagesScene({ reducedMotion: true });
      e.setState({ way });
      assert.equal(e.metrics().twice, twice);
      assert.equal(e.metrics().read, read);
    }
  });
});

describe("api-story scene", () => {
  for (const id of STORY_IDS)
    it(`${id}: plays to its end inside the frame, with no label cut off`, () => {
      const e = new ApiStoryScene();
      e.setState({ story: id });
      for (let i = 0; i < 170; i++) {
        e.update(0.1);
        if (i % 5 === 0) inBounds(e.render(THEME));
      }
      const still = new ApiStoryScene({ reducedMotion: true });
      still.setState({ story: id });
      assert.doesNotMatch(still.render(THEME), /…<\/text>/);
      assert.equal(still.metrics().stepIndex, still.metrics().totalSteps);
    });
});
