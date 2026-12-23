import assert from "node:assert/strict";
import { test } from "node:test";
import { CHALLENGES, LlmLab, challengeSetup } from "./lab.ts";
import { DEFAULT_CONFIG, DEFAULT_FAULTS, MODELS, NO_FAULTS, QUESTIONS, SAFE, callCost, diagnose, simulate, type Faults, type LlmConfig, type LlmMetrics } from "./sim.ts";

const run = (cfg: Partial<LlmConfig> = {}, faults: Partial<Faults> = {}) => simulate({ ...SAFE, ...cfg }, { ...NO_FAULTS, ...faults });

test("the same settings give the same ten minutes", () => {
  assert.deepEqual(run({}, DEFAULT_FAULTS), run({}, DEFAULT_FAULTS));
  assert.equal(run().questions.length, QUESTIONS);
});

test("with every protection on, nothing goes wrong on a calm day, and little on a bad one", () => {
  assert.equal(run().metrics.good, QUESTIONS);
  const m = run({}, DEFAULT_FAULTS).metrics;
  assert.ok(m.rightPct >= 97 && m.leaks + m.cards + m.failed === 0 && m.costPer1000 < 9 && m.p95First < 3, JSON.stringify(m));
});

test("the first version fails in every way the challenges teach", () => {
  const m = simulate(DEFAULT_CONFIG, DEFAULT_FAULTS).metrics;
  assert.ok(m.failed > 0 && m.slow > 0 && m.cards > 0 && m.wrongRelease > 0 && m.costPer1000 > 25, JSON.stringify(m));
});

test("switching one protection off brings back its own problem", () => {
  const cases: Array<[Partial<LlmConfig>, Partial<Faults>, (m: LlmMetrics) => number]> = [
    [{ redact: false }, { cards: 0.3 }, (m) => m.cards],
    [{ cache: "loose" }, { lookalikes: 0.35 }, (m) => m.wrongCached],
    [{ cacheScope: "everything" }, {}, (m) => m.leaks],
    [{ model: "small" }, {}, (m) => m.wrong - m.wrongValues],
    [{ version: "latest" }, { silentUpgrade: 0.3 }, (m) => m.wrongUpgrade],
    [{ length: "cap" }, {}, (m) => m.cutOffs],
    [{ stream: false, timeout: "none" }, {}, (m) => m.slow],
    [{ retry: "none", fallback: "none" }, { errors: 0.05 }, (m) => m.failed],
    [{ timeout: "total" }, {}, (m) => m.cutOffs],
    [{ fallback: "untested" }, { outage: 0.6 }, (m) => m.wrongBackup],
    [{ format: "text", check: false }, {}, (m) => m.broken],
    [{ check: false }, { misreads: 0.3 }, (m) => m.wrongValues],
    [{ background: "live", fallback: "none" }, { nightJob: 1 }, (m) => m.failed],
    [{ gate: "none" }, { badRelease: 0.35 }, (m) => m.wrongRelease],
    [{ gate: "canary" }, { badRelease: 0.35 }, (m) => m.wrongRelease],
    [{ userLimit: false }, { script: 1 }, (m) => m.rejected],
  ];
  for (const [patch, faults, pick] of cases) {
    assert.equal(pick(run({}, faults).metrics), 0, `protected: ${JSON.stringify(patch)}`);
    assert.ok(pick(run(patch, faults).metrics) > 0, `without: ${JSON.stringify(patch)}`);
  }
});

test("fixed text first: cheaper, faster, and room under the limit", () => {
  const spike = { spike: 0.33 };
  const mixed = run({ prompt: "mixed", retry: "none", fallback: "none" }, spike).metrics;
  const stable = run({ prompt: "stable", retry: "none", fallback: "none" }, spike).metrics;
  assert.equal(mixed.promptCachedPct, 0);
  assert.ok(stable.promptCachedPct > 80);
  assert.ok(stable.costPer1000 < mixed.costPer1000 / 2);
  assert.ok(mixed.rejected > 20 && stable.rejected === 0);
});

test("a call costs and takes what its tokens say", () => {
  const c = callCost("large", { fresh: 6000, out: 700 });
  assert.equal(c.firstS, MODELS.large.baseS + 1);
  assert.ok(Math.abs(c.totalS - (c.firstS + 10)) < 1e-9);
  assert.ok(Math.abs(c.dollars - 0.038) < 1e-9);
  assert.ok(callCost("large", { fresh: 0, cached: 6000, out: 0 }).dollars < callCost("large", { fresh: 6000, out: 0 }).dollars / 9);
});

test("every incident has a diagnosis in plain words, and its fix is a real setting", () => {
  for (const patch of [{}, { gate: "hand" }, { gate: "canary" }, { retry: "now" }, { retry: "backoff" }, { timeout: "total" }, { timeout: "first" }, { stream: true }, { length: "cap" }, { cache: "loose" }, { fallback: "untested" }] as Array<Partial<LlmConfig>>) {
    const cfg = { ...DEFAULT_CONFIG, ...patch };
    for (const q of simulate(cfg, DEFAULT_FAULTS).questions) {
      assert.ok(q.steps.length > 1, "has a trace");
      assert.ok(q.steps.every((s, i) => !i || s.t >= q.steps[i - 1].t), "in order");
      for (const i of q.incidents) {
        const d = diagnose(i, cfg);
        assert.ok(d.problem && d.fix, i.cause);
        if (d.key) assert.notDeepEqual(cfg[d.key], SAFE[d.key], `${i.cause}: ${d.key} is already at its best (${JSON.stringify(patch)})`);
      }
    }
  }
});

test("following the diagnosis from the first version ends in a service that works", () => {
  const lab = new LlmLab();
  lab.startChallenge("ship-it");
  for (let n = 0; n < 40 && !lab.snapshot().challenge?.won; n++) {
    const s = lab.snapshot();
    let key: keyof LlmConfig | undefined;
    for (const p of s.problems) {
      lab.select(p.examples[0]);
      key = lab.snapshot().diagnosis?.key;
      if (key) break;
    }
    if (!key) break;
    assert.equal(lab.configure({ [key]: SAFE[key] }), null);
  }
  const { metrics: m, config } = lab.snapshot();
  assert.ok(m.rightPct >= 97 && m.failed === 0, JSON.stringify({ m, config }));
});

test("challenges start unsolved, and the safe settings solve them", () => {
  for (const { id } of CHALLENGES) {
    const c = challengeSetup(id);
    assert.ok(c);
    assert.ok(!c.passes(simulate(c.config, c.faults).metrics, c.config), `${id} starts unsolved`);
    const best = { ...SAFE, ...Object.fromEntries(c.locked.map((k) => [k, c.config[k]])) } as LlmConfig;
    assert.ok(c.passes(simulate(best, c.faults).metrics, best), `${id} can be solved: ${JSON.stringify(simulate(best, c.faults).metrics)}`);
  }
});
