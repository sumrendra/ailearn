import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Theme } from "../types.ts";
import { PoolScene, PoolSim, type PoolConfig } from "./pool-scene.ts";
import { SCENARIOS, startCfg } from "./programs.ts";
import { RunScene } from "./run-scene.ts";
import { STORY_IDS, ThreadStoryScene } from "./story-scene.ts";

const THEME: Theme = { ink: "#1a1c20", muted: "#767b84", line: "#e2e0d8", lane: "#efede6", surface: "#ffffff", accent: "#3451d1", accent2: "#c2410c", accentSoft: "#e9edfb", warn: "#c2410c", bad: "#b42318", ok: "#15803d" };

function inBounds(svg: string): void {
  assert.doesNotMatch(svg, /NaN|Infinity|undefined/);
  for (const [, name, raw] of svg.matchAll(/\b(x|x1|x2|cx|y|y1|y2|cy|width|height)="(-?[\d.]+)"/g)) {
    const max = name.startsWith("y") || name === "cy" || name === "height" ? 420 : 720;
    assert.ok(Number(raw) >= 0 && Number(raw) <= max, `${name}=${raw}`);
  }
}

describe("threads-run scene", () => {
  // the last program is too long for a diagram; it is only in the lab
  for (const s of SCENARIOS.filter((x) => x.id !== "ship-it"))
    it(`${s.id}: every variant plays to its end inside the frame, with nothing cut off`, () => {
      for (const x of s.settings)
        for (const [value] of x.options) {
          const st = { program: s.id, cfg: { ...startCfg(s), [x.key]: value } };
          const e = new RunScene();
          e.setState(st);
          for (let i = 0; i < 330; i++) {
            e.update(0.1);
            if (i % 5 === 0) {
              const svg = e.render(THEME);
              inBounds(svg);
              assert.doesNotMatch(svg, /[^\s(>]…<\/text>/, `${value}, step ${e.metrics().step}`);
            }
          }
          const still = new RunScene({ reducedMotion: true });
          still.setState(st);
          assert.equal(still.metrics().done, true);
          const a = still.render(THEME);
          still.update(1);
          assert.equal(still.render(THEME), a);
          assert.equal(still.metrics().ok, still.metrics().broken === 0, "shows an order that goes wrong, if there is one");
        }
    });
});

describe("threads-pool scene", () => {
  const after = (c: Partial<PoolConfig>, s = 20): PoolSim => {
    const p = new PoolSim(c);
    while (p.t < s) p.tick();
    return p;
  };
  it("never starts an extra thread while the queue has room", () => {
    const p = after({ queue: null });
    assert.equal(p.threads, 5);
    assert.ok(p.queue.length > 500, `${p.queue.length}`);
  });
  it("starts extra threads once the queue is full", () => {
    const p = after({ queue: 100 });
    assert.ok(p.threads >= 20 && p.threads <= 24, `${p.threads}`);
    assert.ok(p.queue.length > 60, `${p.queue.length}`);
    assert.equal(p.rejected, 0);
  });
  it("has no wait with a direct handoff", () => {
    const p = after({ queue: 0 });
    assert.ok(p.threads >= 20 && p.threads <= 22, `${p.threads}`);
    assert.equal(p.queue.length, 0);
  });
  it("refuses, or slows the caller down, when everything is full", () => {
    assert.ok(after({ queue: 100, rate: 130 }).rejected > 100);
    const p = after({ queue: 100, rate: 130, policy: "caller" });
    assert.ok(p.byCaller > 5 && p.rejected === 0, `${p.byCaller}`);
  });
  for (const c of [{}, { queue: 100 }, { queue: 0 }, { queue: 100, rate: 130 }, { queue: 100, rate: 130, policy: "caller" }] as Array<Partial<PoolConfig>>)
    it(`stays inside the frame: ${JSON.stringify(c)}`, () => {
      const e = new PoolScene();
      e.setState(c);
      for (let i = 0; i < 250; i++) {
        e.update(0.1);
        if (i % 5 === 0) {
          inBounds(e.render(THEME));
          assert.doesNotMatch(e.render(THEME), /…<\/text>/);
        }
      }
      const still = new PoolScene({ reducedMotion: true });
      still.setState(c);
      assert.ok(still.metrics().threads >= 5);
    });
});

describe("threads-story scene", () => {
  for (const id of STORY_IDS)
    it(`${id}: plays to its end inside the frame, with no label cut off`, () => {
      const e = new ThreadStoryScene();
      e.setState({ story: id });
      for (let i = 0; i < 170; i++) {
        e.update(0.1);
        if (i % 5 === 0) inBounds(e.render(THEME));
      }
      const still = new ThreadStoryScene({ reducedMotion: true });
      still.setState({ story: id });
      assert.doesNotMatch(still.render(THEME), /[^\s(>]…<\/text>/);
      assert.equal(still.metrics().stepIndex, still.metrics().totalSteps);
    });
});
