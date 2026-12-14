import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { Theme } from "../types.ts";
import { FlowEngine, KEYS } from "./flow.ts";

const THEME: Theme = {
  ink: "#1c1c1e",
  muted: "#6e6e73",
  line: "#d2d2d7",
  lane: "#f2f2f7",
  surface: "#ffffff",
  accent: "#2563eb",
  accent2: "#ea580c",
  accentSoft: "#dbeafe",
  warn: "#d97706",
  bad: "#dc2626",
  ok: "#16a34a",
};

function makeSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function run(engine: FlowEngine, seconds: number, dt = 1 / 60): void {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    engine.update(dt);
  }
}

test("1. steady state {partitions:1, consumers:1, rate:1.2}: lag never exceeds 4 over 20s", () => {
  const engine = new FlowEngine({ random: makeSeededRandom(7) });
  engine.setState({ partitions: 1, consumers: 1, rate: 1.2 });

  let maxLag = 0;
  const steps = Math.round(20 / (1 / 60));
  for (let i = 0; i < steps; i++) {
    engine.update(1 / 60);
    maxLag = Math.max(maxLag, engine.lag());
  }

  assert.ok(maxLag <= 4, `expected maxLag <= 4, got ${maxLag}`);
});

test("2. overloaded {partitions:1, consumers:1, rate:5}: after 10s lag >= 20 and trend is up", () => {
  const engine = new FlowEngine({ random: makeSeededRandom(7) });
  engine.setState({ partitions: 1, consumers: 1, rate: 5 });

  run(engine, 10);
  const m = engine.metrics();

  assert.ok(m.lag >= 20, `expected lag >= 20, got ${m.lag}`);
  assert.equal(m.trend, "up");
  assert.match(engine.describe(), /and rising/);
});

test("3. {partitions:3, consumers:3, rate:5} after 10s backlog at 1 consumer: lag falls over next 15s", () => {
  const engine = new FlowEngine({ random: makeSeededRandom(7) });
  engine.setState({ partitions: 3, consumers: 1, rate: 5 });
  run(engine, 10);
  const lagBefore = engine.lag();

  engine.setState({ partitions: 3, consumers: 3, rate: 5 });
  assert.equal(engine.metrics().rebalancing, true);
  run(engine, 15);
  const lagAfter = engine.lag();

  assert.ok(lagAfter < lagBefore, `expected lagAfter (${lagAfter}) < lagBefore (${lagBefore})`);
  assert.equal(engine.metrics().trend, "down");
});

test("4. highlight:'alice' on 3 partitions: caption says alice's events land in P0", () => {
  const engine = new FlowEngine({ random: makeSeededRandom(7) });
  engine.setState({ partitions: 3, consumers: 3, highlight: "alice" });

  const caption = engine.describe();
  assert.match(caption, /alice/i);
  assert.match(caption, /P0/);
  assert.equal(caption.includes("Every event keyed alice lands in P0, in order."), true);
});

test("5. ghost:true mentions fourth consumer joining; then {consumers:4} on 3 partitions marks C4 idle", () => {
  const engine = new FlowEngine({ random: makeSeededRandom(7) });
  engine.setState({ partitions: 3, consumers: 3, ghost: true });
  assert.match(engine.describe(), /fourth consumer is about to join/i);

  engine.setState({ partitions: 3, consumers: 4 });
  run(engine, 2);

  const caption = engine.describe();
  assert.match(caption, /C4/);
  assert.match(caption, /idle/);
  const svg = engine.render(THEME);
  assert.match(svg, />idle</);
});

test("6. {partitions:3, consumers:3, rate:5, crash:1, commitEvery:2}: within 10s redelivered >= 1 and caption mentions crash", () => {
  const engine = new FlowEngine({ random: makeSeededRandom(7) });
  engine.setState({ partitions: 3, consumers: 3, rate: 5, crash: 1, commitEvery: 2 });

  run(engine, 10);
  const m = engine.metrics();
  const caption = engine.describe();

  assert.ok(m.redelivered >= 1, `expected redelivered >= 1, got ${m.redelivered}`);
  assert.match(caption, /crash/i);
  assert.match(caption, /processed a second time after the crash/);
});

test("7. group2:1: lag(1) is defined and caption mentions analytics", () => {
  const engine = new FlowEngine({ random: makeSeededRandom(7) });
  engine.setState({ partitions: 3, consumers: 3, group2: 1 });

  const initialLag1 = engine.lag(1);
  assert.equal(typeof initialLag1, "number");
  assert.equal(Number.isFinite(initialLag1), true);
  assert.ok(initialLag1 > 0, `expected analytics initial lag > 0, got ${initialLag1}`);
  assert.match(engine.describe(), /analytics/);

  const svg = engine.render(THEME);
  assert.match(svg, /group: analytics/);
});

test("8. diagnose(): rate 6 with 4/4 ok; 3/3 not ok; 1/1 message mentions P0", () => {
  const engine = new FlowEngine({ random: makeSeededRandom(7) });

  engine.setState({ partitions: 4, consumers: 4, rate: 6 });
  assert.deepEqual(engine.diagnose(), { ok: true });

  engine.setState({ partitions: 3, consumers: 3, rate: 6 });
  const diag33 = engine.diagnose();
  assert.equal(diag33.ok, false);
  assert.ok(diag33.msg);

  engine.setState({ partitions: 1, consumers: 1, rate: 6 });
  const diag11 = engine.diagnose();
  assert.equal(diag11.ok, false);
  assert.match(diag11.msg ?? "", /P0/);
});

test("9. determinism: same seed and calls produce identical render() after 5s; render() is idempotent", () => {
  const a = new FlowEngine({ random: makeSeededRandom(12345) });
  const b = new FlowEngine({ random: makeSeededRandom(12345) });

  const state = { partitions: 3, consumers: 2, rate: 4, group2: 1 };
  a.setState(state);
  b.setState(state);

  run(a, 5);
  run(b, 5);

  const svgA1 = a.render(THEME);
  const svgA2 = a.render(THEME);
  const svgB = b.render(THEME);

  assert.equal(svgA1, svgA2);
  assert.notEqual(svgA1, svgB);
  assert.equal(svgA1.replace(/clip-\d+-/g, "clip-UID-"), svgB.replace(/clip-\d+-/g, "clip-UID-"));
  assert.deepEqual(a.metrics(), b.metrics());
  assert.equal(a.describe(), b.describe());

  // Default seeded PRNG (no options.random passed) is also deterministic.
  const def1 = new FlowEngine();
  const def2 = new FlowEngine();
  run(def1, 3);
  run(def2, 3);
  assert.equal(
    def1.render(THEME).replace(/clip-\d+-/g, "clip-UID-"),
    def2.render(THEME).replace(/clip-\d+-/g, "clip-UID-"),
  );
});

test("10. no Math.random anywhere in flow.ts", () => {
  const source = readFileSync(new URL("./flow.ts", import.meta.url), "utf8");
  assert.equal(/Math\.random/.test(source), false);
  assert.equal(/performance\.now/.test(source), false);
});

test("sample fix: lag() returns 0 when group2 is inactive or group index is out of range", () => {
  const engine = new FlowEngine({ random: makeSeededRandom(7) });
  engine.setState({ partitions: 2, consumers: 2, group2: 0, rate: 4 });
  run(engine, 3);

  assert.equal(engine.lag(1), 0);
  assert.equal(engine.lag(2), 0);
  assert.equal(engine.lag(-1), 0);
});

test("sample fix: graceful scale-down with commitEvery > 0 commits departing consumers' offsets", () => {
  const engine = new FlowEngine({ random: makeSeededRandom(99) });
  engine.setState({ partitions: 3, consumers: 3, rate: 6, commitEvery: 10 });
  run(engine, 1.2);

  // Gracefully scale down from 3 consumers to 1 before the commit timer fires.
  engine.setState({ partitions: 3, consumers: 1, rate: 6, commitEvery: 10 });
  // Wait for rebalance to finish.
  run(engine, 1.6);

  // Now crash the sole remaining consumer before commitEvery=10 fires, and check that
  // events already processed by C2/C3 before graceful scale-down were committed, not rolled back.
  engine.setState({ partitions: 3, consumers: 1, rate: 0, dead: [0], commitEvery: 10 });
  // Bring a replacement consumer online; previously committed offsets must not be redelivered.
  engine.setState({ partitions: 3, consumers: 2, rate: 0, dead: [0], commitEvery: 10 });
  run(engine, 3);

  assert.equal(engine.metrics().redelivered, 0);
});

test("sample fix: invalid partition/consumer bounds and unknown highlight key do not break simulation", () => {
  const engine = new FlowEngine({ random: makeSeededRandom(5) });
  engine.setState({ partitions: 0, consumers: -2, group2: -1, highlight: "nonexistent" });
  run(engine, 1);

  assert.equal(engine.lag(1), 0);
  assert.doesNotMatch(engine.describe(), /P-1/);
  assert.doesNotMatch(engine.render(THEME), /NaN|undefined/);
});

test("reducedMotion skips fly-in animation and clipPath ids are unique per instance", () => {
  const normal = new FlowEngine({ random: makeSeededRandom(1), reducedMotion: false });
  const reduced = new FlowEngine({ random: makeSeededRandom(1), reducedMotion: true });

  normal.setState({ partitions: 2, consumers: 2, rate: 10 });
  reduced.setState({ partitions: 2, consumers: 2, rate: 10 });
  run(normal, 0.25);
  run(reduced, 0.25);

  const svgNormal = normal.render(THEME);
  const svgReduced = reduced.render(THEME);

  assert.notEqual(svgNormal, svgReduced);

  const normalClipIds = [...svgNormal.matchAll(/id="(clip-[^"]+)"/g)].map(m => m[1]);
  const reducedClipIds = [...svgReduced.matchAll(/id="(clip-[^"]+)"/g)].map(m => m[1]);
  assert.equal(normalClipIds.length, 2);
  assert.equal(reducedClipIds.length, 2);
  assert.notEqual(normalClipIds[0], reducedClipIds[0]);
  assert.notEqual(normalClipIds[1], reducedClipIds[1]);
  assert.equal(KEYS.length, 12);
});
