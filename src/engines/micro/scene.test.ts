import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Theme } from "../types.ts";
import { LiveScene, type LiveSceneState } from "./live-scene.ts";
import { SagaScene, type SagaSceneState } from "./saga-scene.ts";
import { SAFE } from "./lab.ts";

const THEME: Theme = { ink: "#1a1c20", muted: "#767b84", line: "#e2e0d8", lane: "#efede6", surface: "#ffffff", accent: "#3451d1", accent2: "#c2410c", accentSoft: "#e9edfb", warn: "#c2410c", bad: "#b42318", ok: "#15803d" };

function inBounds(svg: string): void {
  assert.doesNotMatch(svg, /NaN|Infinity|undefined/);
  for (const [, name, raw] of svg.matchAll(/\b(x|x1|x2|cx|y|y1|y2|cy|width|height)="(-?[\d.]+)"/g)) {
    const max = name.startsWith("y") || name === "cy" || name === "height" ? 420 : 720;
    assert.ok(Number(raw) >= 0 && Number(raw) <= max, `${name}=${raw}`);
  }
}
function play(s: LiveScene | SagaScene, seconds: number): void {
  for (let i = 0; i < seconds * 10; i++) {
    s.update(0.1);
    if (i % 5 === 0) inBounds(s.render(THEME));
  }
}

describe("micro-live scene", () => {
  const states: Array<[string, Partial<LiveSceneState>]> = [
    ["monolith", { layout: "monolith", table: { head: ["", "One app", "Services"], rows: [["Deploy", "a", "b"]], on: 1 }, speed: 0.4, durationS: 8 }],
    ["shared db", { dbs: "shared", table: { head: ["", "a"], rows: [["x", "y"]] } }],
    ["cascade", { faults: { bankSlowMs: 8000 } }],
    ["breaker", { config: { timeout: 1000, breaker: "infra", retry: "immediate" }, faults: { paymentBrownout: 0.9 } }],
    ["email", { faults: { emailDown: true } }],
  ];
  for (const [name, st] of states)
    it(`${name}: stays inside the frame for a whole loop`, () => {
      const s = new LiveScene();
      s.setState(st);
      play(s, 25);
      assert.ok(s.describe().length > 20);
    });

  it("fills the threads during a cascade, and a timeout prevents it", () => {
    const at = (cfg: LiveSceneState["config"]) => {
      const s = new LiveScene();
      s.setState({ config: cfg, faults: { bankSlowMs: 8000 } });
      for (let i = 0; i < 80; i++) s.update(0.1);
      return s.metrics();
    };
    const bad = at({});
    assert.equal(bad.threads, 30);
    assert.ok(bad.viewsOk < 0.3);
    const good = at({ timeout: 1000 });
    assert.ok(good.threads < 20);
    assert.equal(good.viewsOk, 1);
  });

  it("stands still with reduced motion, at the height of the incident", () => {
    const s = new LiveScene({ reducedMotion: true });
    s.setState({ faults: { bankSlowMs: 8000 } });
    const a = s.render(THEME);
    s.update(1);
    assert.equal(s.render(THEME), a);
    assert.equal(s.metrics().threads, 30);
  });
});

describe("micro-saga scene", () => {
  const states: Array<[string, Partial<SagaSceneState>, string, string | null]> = [
    ["no saga", { config: { ...SAFE, saga: "none" }, faults: { shipRejects: 0.06 }, pick: ["shipRejects"] }, "FAILED", "charged"],
    ["orchestration", { config: SAFE, faults: { shipRejects: 0.06 }, pick: ["shipRejects"] }, "CANCELLED", null],
    ["choreography", { config: { ...SAFE, saga: "choreography" }, faults: { shipRejects: 0.06 }, pick: ["shipRejects"] }, "CANCELLED", null],
    ["crash, no outbox", { config: { ...SAFE, saga: "choreography", outbox: false }, faults: { crash: 0.05 }, pick: ["crash"] }, "PENDING", "stuck"],
    ["crash, outbox", { config: { ...SAFE, saga: "choreography" }, faults: { crash: 0.05 }, pick: ["crash"] }, "CONFIRMED", null],
    ["refund fails", { config: { ...SAFE, compRetry: false }, faults: { shipRejects: 0.08, refundFails: 0.5 }, pick: ["shipRejects", "refundFails"] }, "CANCELLED", "charged"],
    ["cancel", { config: { ...SAFE, pendingLock: false }, faults: { cancel: 0.08 }, pick: ["cancel"] }, "CANCELLED", "cancelled-shipped"],
    ["schema", { config: { ...SAFE, saga: "choreography", schema: "rename" }, faults: { schemaDeploy: true }, pick: ["schemaDeploy"] }, "PENDING", "stuck"],
  ];
  for (const [name, st, status, incident] of states)
    it(`${name}: ends ${status}`, () => {
      const s = new SagaScene();
      s.setState(st);
      assert.equal(s.metrics().status, status);
      assert.equal(s.metrics().incident, incident);
      play(s, 30);
      assert.ok(s.metrics().totalSteps <= 26, `${s.metrics().totalSteps} steps`);
    });
});
