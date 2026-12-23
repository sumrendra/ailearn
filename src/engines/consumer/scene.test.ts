import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Engine, Theme } from "../types.ts";
import { GroupScene, type GroupState } from "./group-scene.ts";
import { DEFAULT_CONFIG, DEFAULT_FAULTS } from "./sim.ts";
import { ConsumerStoryScene, STORY_IDS } from "./story-scene.ts";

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

describe("kafka-group scene", () => {
  const states: Array<[string, Partial<GroupState>]> = [
    ["quiet", {}],
    ["poll limit", { config: { pollRecords: 500, staticId: false }, faults: { rate: 3, partnerMs: 800, backlog: 2700 } }],
    ["release, zoomed in", { config: { assign: "eager", staticId: false }, faults: { rate: 10, dbMs: 400, release: true }, from: 270, to: 570 }],
    ["24 in a share group", { config: { mode: "share", consumers: 24 }, faults: { rate: 12, dbMs: 0, partnerMs: 1500, job: "mail" } }],
    ["everything", { config: DEFAULT_CONFIG, faults: DEFAULT_FAULTS }],
  ];
  for (const [name, st] of states)
    it(`${name}: stays inside the frame for a whole loop`, () => {
      const e = new GroupScene();
      e.setState(st);
      wholeLoop(e, 210);
      const still = new GroupScene({ reducedMotion: true });
      still.setState(st);
      assert.equal(still.metrics().t, st.to ?? 1200);
    });
});

describe("kafka-story scene", () => {
  for (const id of STORY_IDS)
    it(`${id}: plays to its end inside the frame, with no label cut off`, () => {
      const e = new ConsumerStoryScene();
      e.setState({ story: id });
      wholeLoop(e, 170);
      const still = new ConsumerStoryScene({ reducedMotion: true });
      still.setState({ story: id });
      // the renderer ends a label it had to cut with "…"; our own texts use it only after a space
      assert.doesNotMatch(still.render(THEME), /[^\s(>]…<\/text>/);
      assert.equal(still.metrics().stepIndex, still.metrics().totalSteps);
    });
});
