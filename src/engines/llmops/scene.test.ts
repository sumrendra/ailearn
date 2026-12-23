import assert from "node:assert/strict";
import { describe, it, test } from "node:test";
import type { Engine, Theme } from "../types.ts";
import { CacheScene, type CacheState } from "./cache-scene.ts";
import { CallScene, type CallSpec } from "./call-scene.ts";
import { EvalScene, RELEASE_WRONG, SCORE_1, SCORE_2, type EvalState } from "./eval-scene.ts";
import { challengeSetup } from "./lab.ts";
import { LimitScene, playLimit, type LimitState } from "./limit-scene.ts";
import { simulate } from "./sim.ts";
import { LlmStoryScene, STORY_IDS } from "./story-scene.ts";

const THEME: Theme = { ink: "#1a1c20", muted: "#767b84", line: "#e2e0d8", lane: "#efede6", surface: "#ffffff", accent: "#3451d1", accent2: "#c2410c", accentSoft: "#e9edfb", warn: "#c2410c", bad: "#b42318", ok: "#15803d" };

function inBounds(svg: string): void {
  assert.doesNotMatch(svg, /NaN|Infinity|undefined/);
  for (const [, name, raw] of svg.matchAll(/\b(x|x1|x2|cx|y|y1|y2|cy|width|height)="(-?[\d.]+)"/g)) {
    const max = name.startsWith("y") || name === "cy" || name === "height" ? 420 : 720;
    assert.ok(Number(raw) >= 0 && Number(raw) <= max, `${name}=${raw}`);
  }
}
function plays<S>(make: (o?: { reducedMotion: boolean }) => Engine<S>, state: Partial<S>): void {
  const e = make();
  e.setState(state);
  for (let i = 0; i < 260; i++) {
    e.update(0.1);
    if (i % 4 === 0) inBounds(e.render(THEME));
  }
  const still = make({ reducedMotion: true });
  still.setState(state);
  const a = still.render(THEME);
  inBounds(a);
  assert.doesNotMatch(a, /[^\s(>]…<\/text>/, "nothing cut off");
  still.update(1);
  assert.equal(still.render(THEME), a, "stands still");
  assert.ok(still.describe().length > 20);
}

describe("llm-call scene", () => {
  const base: CallSpec = { title: "Large model", model: "large", fresh: 6800, out: 550, stream: false };
  for (const calls of [[base], [base, { ...base, stream: true }], [base, { ...base, out: 250 }], [base, { ...base, model: "small" as const }]])
    it(`plays ${calls.length} calls`, () => plays((o) => new CallScene(o), { calls }));
  it("streaming changes what the customer sees first, not the end or the price", () => {
    const e = new CallScene();
    e.setState({ calls: [base] });
    const a = e.metrics();
    e.setState({ calls: [{ ...base, stream: true }] });
    const b = e.metrics();
    assert.ok(b.firstS < a.firstS / 3 && a.lastS === b.lastS && a.cents === b.cents);
  });
});

describe("llm-cache scene", () => {
  const states: Array<Partial<CacheState>> = [{ mode: "prompt", order: "stable" }, { mode: "prompt", order: "mixed" }];
  for (const ask of ["same", "alike", "balance", "balance-safe"] as const) for (const threshold of [0.85, 0.95]) states.push({ mode: "answers", ask, threshold });
  for (const st of states) it(JSON.stringify(st), () => plays((o) => new CacheScene(o), st));
  it("knows a right hit from a wrong one", () => {
    const at = (ask: CacheState["ask"], threshold: number) => {
      const e = new CacheScene({ reducedMotion: true });
      e.setState({ mode: "answers", ask, threshold });
      const { hit, ok } = e.metrics();
      return `${hit} ${ok}`;
    };
    assert.deepEqual([at("same", 0.95), at("alike", 0.85), at("alike", 0.95), at("balance", 0.95), at("balance-safe", 0.95)], ["true true", "true false", "false true", "true false", "false true"]);
  });
});

describe("llm-limit scene", () => {
  const count = (st: Partial<LimitState>) => {
    const { marks } = playLimit({ traffic: "burst", retry: "none", tokens: 7000, job: "none", ...st });
    return (["ok", "429", "error"] as const).map((k) => marks.filter((m) => m.kind === k).length);
  };
  for (const retry of ["none", "now", "backoff"] as const) for (const tokens of [7000, 1000]) for (const job of ["none", "live", "batch"] as const) it(`${retry}, ${tokens}, ${job}`, () => plays((o) => new LimitScene(o), { traffic: "burst", retry, tokens, job }));
  it("trying again at once saves almost nobody, waiting does, and cached tokens make it unnecessary", () => {
    const none = count({});
    const now = count({ retry: "now" });
    const wait = count({ retry: "backoff" });
    assert.ok(none[2] >= 5 && now[2] > none[2] * 0.6 && now[1] > none[1] * 2 && wait[2] === 0, JSON.stringify({ none, now, wait }));
    assert.deepEqual(count({ tokens: 1000 }), [67, 0, 0]);
  });
  it("a live job takes everything", () => assert.ok(count({ traffic: "calm", job: "live", tokens: 1000 })[2] > 10));
});

describe("llm-eval scene", () => {
  for (const view of ["set", "compare", "judge", "release", "latest"] as const) for (const by of ["total", "kind"] as const) it(`${view} by ${by}`, () => plays((o) => new EvalScene(o), { view, by } as Partial<EvalState>));
  it("the total goes up while refunds go down", () => assert.ok(SCORE_2 === SCORE_1 + 1));
});

describe("llm-story scene", () => {
  for (const story of STORY_IDS) it(story, () => plays((o) => new LlmStoryScene(o), { story }));
});

test("the release diagram shows the numbers of the lab", () => {
  const { config, faults } = challengeSetup("bad-release")!;
  for (const gate of ["none", "canary", "golden"] as const) assert.equal(simulate({ ...config, gate }, faults).metrics.wrongRelease, RELEASE_WRONG[gate], gate);
});

test("the course text quotes the lab correctly", () => {
  const hang = challengeSetup("hang")!;
  assert.equal(simulate({ ...hang.config, timeout: "total" }, hang.faults).metrics.cutOffs, 29);
  const outage = challengeSetup("outage")!;
  assert.equal(simulate({ ...outage.config, retry: "backoff", fallback: "untested" }, outage.faults).metrics.wrongBackup, 15);
});
