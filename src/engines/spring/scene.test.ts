import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Theme } from "../types.ts";
import { LiveScene, type LiveSceneState } from "./live-scene.ts";
import { STORY_IDS, StoryScene } from "./story-scene.ts";

const THEME: Theme = { ink: "#1a1c20", muted: "#767b84", line: "#e2e0d8", lane: "#efede6", surface: "#ffffff", accent: "#3451d1", accent2: "#c2410c", accentSoft: "#e9edfb", warn: "#c2410c", bad: "#b42318", ok: "#15803d" };

function inBounds(svg: string): void {
  assert.doesNotMatch(svg, /NaN|Infinity|undefined/);
  for (const [, name, raw] of svg.matchAll(/\b(x|x1|x2|cx|y|y1|y2|cy|width|height)="(-?[\d.]+)"/g)) {
    const max = name.startsWith("y") || name === "cy" || name === "height" ? 420 : 720;
    assert.ok(Number(raw) >= 0 && Number(raw) <= max, `${name}=${raw}`);
  }
}

describe("spring-live scene", () => {
  const states: Array<[string, Partial<LiveSceneState>]> = [
    ["healthy", {}],
    ["threads", { faults: { checkouts: 75, paymentSlowMs: 3300 } }],
    ["virtual", { config: { threads: "virtual" }, faults: { checkouts: 75, paymentSlowMs: 3300 } }],
    ["pinned", { config: { threads: "virtual", jdk: 21 }, faults: { legacySdk: true } }],
    ["pool of 100", { config: { pool: 100 }, faults: { lists: 105, listMs: 16, burst: 1.4 } }],
    ["leak", { view: "memory", config: { cache: "unbounded", heap: 50 }, faults: { products: 50 }, durationS: 60, speed: 4 }],
    ["killed", { view: "memory", config: { heap: 100 }, durationS: 60, speed: 4 }],
  ];
  for (const [name, st] of states)
    it(`${name}: stays inside the frame for a whole loop`, () => {
      const s = new LiveScene();
      s.setState(st);
      for (let i = 0; i < 200; i++) {
        s.update(0.1);
        if (i % 5 === 0) inBounds(s.render(THEME));
      }
      assert.ok(s.describe().length > 20);
    });

  it("stands still with reduced motion, at the height of the rush", () => {
    const s = new LiveScene({ reducedMotion: true });
    s.setState({ faults: { checkouts: 75, paymentSlowMs: 3300 } });
    const a = s.render(THEME);
    s.update(1);
    assert.equal(s.render(THEME), a);
    assert.equal(s.metrics().threads, 200);
  });
});

describe("spring-story scene", () => {
  for (const id of STORY_IDS)
    it(`${id}: plays to its end inside the frame, with no label cut off`, () => {
      const s = new StoryScene();
      s.setState({ story: id });
      for (let i = 0; i < 190; i++) {
        s.update(0.1);
        if (i % 5 === 0) inBounds(s.render(THEME));
      }
      const still = new StoryScene({ reducedMotion: true });
      still.setState({ story: id });
      assert.doesNotMatch(still.render(THEME), /…/);
      assert.equal(still.metrics().stepIndex, still.metrics().totalSteps);
    });
});
