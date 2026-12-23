import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DbLab, SAFE } from "./lab.ts";
import { fmtMs, planFor, type PlanConfig } from "./plan.ts";
import { DEFAULT_CONFIG, DEFAULT_FAULTS, NO_FAULTS, diagnose, simulate, type DbConfig, type Faults } from "./sim.ts";

const BASE: PlanConfig = { main: "none", email: "plain", stats: "fresh", paging: "keyset" };
const run = (c: Partial<DbConfig> = {}, f: Partial<Faults> = {}) => simulate({ ...SAFE, ...c }, { ...NO_FAULTS, ...f });

describe("db planner", () => {
  it("gives the numbers the Explain steps quote", () => {
    const list = (main: PlanConfig["main"], shop: "small" | "medium" | "big" = "medium") => planFor("list", { ...BASE, main }, { shop });
    assert.deepEqual([fmtMs(list("none").ms), list("none").pages], ["800 ms", 200_000]);
    assert.deepEqual([fmtMs(list("shop-date").ms), list("shop-date").pages], ["0.65 ms", 24]);
    assert.deepEqual([fmtMs(list("shop").ms), list("shop").looked], ["303 ms", 10_000]);
    assert.equal(fmtMs(list("date-shop", "big").ms), "0.76 ms");
    assert.deepEqual([fmtMs(list("date-shop", "small").ms), list("date-shop", "small").looked], ["117 ms", 1_000_000]);
    const total = (main: PlanConfig["main"]) => planFor("total", { ...BASE, main });
    assert.deepEqual([fmtMs(total("shop-date").ms), total("shop-date").pages], ["90 ms", 3016]);
    assert.deepEqual([fmtMs(total("covering").ms), total("covering").pages], ["0.39 ms", 16]);
    assert.deepEqual([fmtMs(planFor("find", BASE).ms), fmtMs(planFor("find", { ...BASE, email: "lower" }).ms)], ["80 ms", "0.07 ms"]);
    assert.deepEqual([fmtMs(planFor("settle", { ...BASE, stats: "stale" }).ms), fmtMs(planFor("settle", BASE).ms)], ["2.4 s", "204 ms"]);
    const page = (paging: "offset" | "keyset", n: number) => planFor("page", { ...BASE, main: "shop-date", paging }, { shop: "big", page: n });
    assert.deepEqual([fmtMs(page("offset", 1).ms), fmtMs(page("offset", 200).ms), page("offset", 200).looked], ["3.1 ms", "602 ms", 20_000]);
    assert.equal(page("offset", 900).name, "full scan");
    assert.equal(page("keyset", 900).ms, page("keyset", 1).ms);
  });

  it("picks by estimate, so stale statistics pick the wrong join", () => {
    const stale = planFor("settle", { ...BASE, stats: "stale" });
    assert.equal(stale.name, "nested loop");
    assert.ok(stale.estMs < 1 && stale.ms > 1000);
    assert.equal(planFor("settle", BASE).name, "hash join");
  });
});

describe("db simulation", () => {
  it("is repeatable, and a well-kept database has no problems", () => {
    assert.deepEqual(run().metrics, run().metrics);
    const m = run({}, DEFAULT_FAULTS).metrics;
    assert.ok(m.ok > 0.999 && m.wrongData === 0 && m.slow === 0);
  });

  it("matches PostgreSQL’s isolation levels for a lost update", () => {
    const f = { payments: 40, doubleTaps: 0.2 };
    assert.ok(run({ write: "read-write", retry: false }, f).metrics.lost > 100);
    for (const isolation of ["repeatable read", "serializable"] as const) {
      const m = run({ write: "read-write", retry: false, isolation }, f).metrics;
      assert.ok(m.lost === 0 && m.failed > 100, isolation);
      const again = run({ write: "read-write", retry: true, isolation }, f).metrics;
      assert.ok(again.wrongData === 0 && again.failed === 0 && again.retries > 100, `${isolation}, with a retry`);
    }
    for (const write of ["atomic", "for-update"] as const) assert.equal(run({ write }, f).metrics.wrongData, 0, write);
  });

  it("lets write skew through unless rows are locked or the level is serializable", () => {
    const f = { withdrawals: 20, pairs: 0.3 };
    for (const isolation of ["read committed", "repeatable read"] as const) {
      for (const write of ["read-write", "atomic"] as const) assert.ok(run({ isolation, write }, f).metrics.broken > 50, `${isolation}, ${write}`);
      assert.equal(run({ isolation, write: "for-update" }, f).metrics.broken, 0, `${isolation}, for update`);
    }
    const m = run({ isolation: "serializable", write: "read-write" }, f).metrics;
    assert.ok(m.broken === 0 && m.failed === 0 && m.retries > 50);
  });

  it("never takes money out of nowhere: every wallet matches its payments when writes are safe", () => {
    assert.equal(run({ write: "atomic" }, { payments: 60, doubleTaps: 0.5 }).metrics.moneyLost, 0);
  });

  it("keeps dead rows while a transaction is open, however often vacuum runs", () => {
    const f = { jobs: 60, churn: 1500, idleTx: true };
    const held = run({ idleTimeout: false, vacuumEvery: 2 }, f).metrics;
    const freed = run({ idleTimeout: true }, f).metrics;
    assert.ok(held.deadMax > 80_000 && held.deadEnd > 80_000);
    assert.ok(freed.deadMax < 30_000 && freed.late === 0);
  });

  it("gives each job to one worker only, with either way of taking it", () => {
    for (const queue of ["for-update", "skip-locked"] as const)
      for (const r of run({ queue }, { jobs: 100 }).requests) assert.ok(r.spans.filter((s) => s.name === "the worker does the job").length <= 1, `${queue}: job #${r.id}`);
  });

  it("makes everyone wait behind ALTER TABLE, unless it gives up in time", () => {
    const f = { release: true };
    const plain = run({ lockTimeout: false }, f);
    assert.ok(plain.requests.some((r) => r.kind === "list" && r.outcome === "timeout"), "plain reads wait too");
    assert.ok(run({}, f).metrics.lockMax <= 301);
    const build = run({ concurrently: false }, f);
    assert.ok(build.requests.filter((r) => r.outcome === "timeout").every((r) => r.kind === "pay"), "CREATE INDEX only blocks writes");
  });

  it("limits a hot row to about 50 payments a second", () => {
    const res = run({ hotRow: "early" }, { payments: 90, hot: 1 });
    const mid = res.requests.filter((r) => r.kind === "pay" && r.outcome === "ok" && r.at + r.latencyMs > 10_000 && r.at + r.latencyMs < 40_000).length / 30;
    assert.ok(mid > 40 && mid < 60, `${mid}`);
  });

  it("explains every problem, and points to a setting that is still wrong", () => {
    for (const r of simulate(DEFAULT_CONFIG, DEFAULT_FAULTS).requests)
      for (const i of r.incidents) {
        const d = diagnose(i, DEFAULT_CONFIG);
        assert.ok(d.problem && d.fix, i.cause);
        if (d.key) assert.notEqual(DEFAULT_CONFIG[d.key], SAFE[d.key], `${i.cause} → ${d.key}`);
      }
  });

  it("times add up: no part of a request lies outside it", () => {
    for (const r of simulate(DEFAULT_CONFIG, DEFAULT_FAULTS).requests) {
      assert.ok(Number.isFinite(r.latencyMs) && r.latencyMs >= 0);
      for (const s of r.spans) assert.ok(s.start >= -0.01 && s.end <= r.latencyMs + 0.01 && s.end >= s.start, `${r.kind} #${r.id}: ${s.name}`);
    }
  });
});

describe("db lab", () => {
  it("refuses a locked setting and resets with the preset", () => {
    const lab = new DbLab();
    assert.ok(lab.snapshot().problems.length > 5);
    lab.loadPreset("safe");
    assert.equal(lab.snapshot().problems.length, 0);
    lab.startChallenge("missing-index");
    assert.equal(lab.snapshot().request.kind, "list");
    assert.equal(lab.configure({ main: "shop-date" }), null);
    assert.ok(lab.snapshot().challenge?.won);
  });
});
