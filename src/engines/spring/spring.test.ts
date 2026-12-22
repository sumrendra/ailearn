import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CHALLENGES, SAFE, SpringLab } from "./lab.ts";
import { DEFAULT_CONFIG, DEFAULT_FAULTS, NO_FAULTS, simulate, type Faults, type SpringConfig } from "./sim.ts";

const run = (c: Partial<SpringConfig>, f: Partial<Faults> = {}, seed = 7) => simulate({ ...SAFE, ...c }, { ...NO_FAULTS, ...f }, { seed });
/** What "Fix it here" would set each option to. */
const FIX: SpringConfig = { ...SAFE, threads: "virtual" };

describe("Spring Boot service", () => {
  it("is deterministic, and healthy when built well", () => {
    const a = run({});
    assert.deepEqual(a.metrics, run({}).metrics);
    assert.equal(a.metrics.ok, 1);
    assert.equal(a.requests.filter((r) => r.incidents.length).length, 0);
    for (const r of a.requests) if (r.kind === "checkout") assert.deepEqual([r.row, r.charged, r.http], ["PAID", true, 200]);
  });

  it("holds every invariant under all faults at once, on several seeds", () => {
    for (const seed of [7, 11, 23]) {
      const r = simulate({ ...SAFE, threads: "virtual" }, { ...DEFAULT_FAULTS, legacySdk: true }, { seed });
      assert.equal(r.metrics.wrongData, 0);
      assert.equal(r.metrics.restarts, 0);
      assert.equal(r.metrics.ok, 1);
    }
  });

  it("never has more threads or connections than the pools allow", () => {
    for (const s of simulate(DEFAULT_CONFIG, DEFAULT_FAULTS).samples) assert.ok(s.threads <= 200 && s.conns <= 10);
  });

  it("a Payment call in the transaction, or open-in-view, starves the pool; only fixing both frees it", () => {
    const f = { checkouts: 40 };
    assert.ok(run({ txScope: "whole", osiv: true }, f).metrics.ok < 0.6);
    assert.ok(run({ txScope: "short", osiv: true }, f).metrics.ok < 0.6);
    assert.ok(run({ txScope: "whole", osiv: false }, f).metrics.ok < 0.6);
    assert.equal(run({}, f).metrics.ok, 1);
  });

  it("REQUIRES_NEW deadlocks the pool, and takes pages down that don't use the database", () => {
    const bad = run({ txScope: "whole", audit: "requires-new" }, { checkouts: 18 });
    assert.ok(bad.metrics.productOk < 0.3);
    assert.ok(bad.metrics.connWaitMax >= 30000);
    assert.ok(bad.metrics.charged > 0, "charged, then rolled back");
    assert.equal(run({ txScope: "whole" }, { checkouts: 18 }).metrics.ok, 1);
  });

  it("a bigger pool is slower on a busy database", () => {
    const f = { lists: 105, listMs: 16, burst: 1.4 };
    const p = ([10, 20, 100] as const).map((pool) => run({ pool }, f).metrics);
    assert.ok(p[0].p99 < p[1].p99 && p[1].ok > p[2].ok);
    assert.ok(p[2].ok < 0.6);
  });

  it("virtual threads help when requests wait; 800 platform threads don't fit in the pod", () => {
    const f = { checkouts: 75, paymentSlowMs: 3300 };
    assert.ok(run({ threads: 200 }, f).metrics.productOk < 0.95);
    assert.ok(run({ threads: 800 }, f).crashes.some((c) => c.why === "killed"));
    assert.equal(run({ threads: "virtual" }, f).metrics.ok, 1);
  });

  it("synchronized pins virtual threads on Java 21, not on 25, and never platform threads", () => {
    const f = { legacySdk: true };
    assert.ok(run({ threads: "virtual", jdk: 21 }, f).metrics.ok < 0.6);
    assert.equal(run({ threads: "virtual", jdk: 25 }, f).metrics.ok, 1);
    assert.equal(run({ threads: 200, jdk: 21 }, f).metrics.ok, 1);
  });

  it("a checked exception commits and a runtime exception rolls back, unless the proxy is bypassed", () => {
    const ghosts = (c: Partial<SpringConfig>, f: Partial<Faults>) => run(c, f).metrics.ghosts;
    assert.ok(ghosts({ rollback: "runtime" }, { soldOut: 0.05 }) > 20);
    assert.equal(ghosts({ rollback: "runtime", txScope: "whole" }, { declines: 0.05 }), 0);
    assert.equal(ghosts({ rollback: "all" }, { soldOut: 0.05 }), 0);
    assert.ok(ghosts({ txCall: "self", txScope: "whole" }, { declines: 0.05 }) > 20);
  });

  it("read-then-write oversells, one UPDATE doesn't, and synchronized isn't the answer", () => {
    for (const seed of [7, 11, 23]) {
      const f = { sale: 0.6, saleStock: 250, secondPod: true };
      assert.ok(run({ stock: "read-write" }, f, seed).metrics.oversold > 0);
      const m = run({}, f, seed).metrics;
      assert.deepEqual([m.oversold, m.ok], [0, 1]);
      const sync = run({ stock: "synchronized" }, f, seed).metrics;
      assert.ok(sync.oversold > 0 || sync.ok < 0.99);
    }
  });

  it("opposite lock order deadlocks, sorted order can't", () => {
    for (const seed of [7, 11, 23]) {
      assert.ok(run({ lockOrder: "as-is" }, { sale: 0.6, checkouts: 25 }, seed).metrics.deadlocks > 0);
      assert.equal(run({}, { sale: 0.6, checkouts: 25 }, seed).metrics.deadlocks, 0);
    }
  });

  it("a bigger heap only delays a leak", () => {
    const first = (heap: 25 | 50 | 75) => run({ cache: "unbounded", heap }, { products: 50 }).crashes[0]?.t ?? Infinity;
    assert.ok(first(25) < first(50) && first(50) < first(75));
    assert.ok(first(75) < 60000);
    assert.equal(run({ heap: 25 }, { products: 50 }).crashes.length, 0);
  });

  it("a heap as big as the container gets the pod killed, not an OutOfMemoryError", () => {
    const r = run({ heap: 100 });
    assert.ok(r.crashes.length > 0 && r.crashes.every((c) => c.why === "killed"));
  });

  it("every span lies inside its request and queries are counted", () => {
    const r = run({ fetch: "lazy" }, { soldOut: 0.03, declines: 0.03 });
    assert.equal(r.metrics.queriesPerList, 51);
    for (const q of r.requests) for (const s of q.spans) assert.ok(s.start >= 0 && s.end >= s.start);
  });
});

describe("Spring Lab challenges", () => {
  for (const c of CHALLENGES) {
    it(`${c.id}: not won at the start, won by following the diagnosis`, () => {
      const lab = new SpringLab();
      lab.startChallenge(c.id);
      assert.equal(lab.snapshot().challenge?.won, false);
      assert.ok(lab.snapshot().incidents.length > 0, "shows an incident");
      const path: string[] = [];
      for (let i = 0; i < 20 && !lab.snapshot().challenge?.won; i++) {
        let d = lab.snapshot().diagnosis;
        for (let tries = 0; !d?.key; tries++) {
          const n = lab.nextIncident();
          assert.ok(n != null && tries < 30, `${c.id}: no advice left after ${path.join(", ")}: ${JSON.stringify(lab.snapshot().challenge?.checks)}`);
          lab.select(n);
          d = lab.snapshot().diagnosis;
        }
        path.push(d.key);
        assert.equal(lab.configure({ [d.key]: FIX[d.key] }), null);
      }
      assert.equal(lab.snapshot().challenge?.won, true, `${path.join(", ")}: ${JSON.stringify(lab.snapshot().challenge?.checks)}`);
      assert.deepEqual(lab.snapshot().completed, [c.id]);
    });
  }

  it("the tempting wrong fixes don't win", () => {
    const tries: Array<[string, Partial<SpringConfig>]> = [
      ["payment-in-tx", { txScope: "short" }],
      ["payment-in-tx", { threads: "virtual" }],
      ["bigger-pool", { threads: "virtual" }],
      ["bigger-pool", { pool: 20 }],
      ["waiting-threads", { threads: 800 }],
      ["waiting-threads", { pool: 100 }],
      ["oversold", { stock: "synchronized" }],
      ["leak", { heap: 75 }],
      ["small-heap", { heap: 100 }],
      ["n-plus-one", { pool: 100 }],
    ];
    for (const [id, patch] of tries) {
      const lab = new SpringLab();
      lab.startChallenge(id);
      lab.configure(patch);
      assert.equal(lab.snapshot().challenge?.won, false, `${id} ${JSON.stringify(patch)}`);
    }
  });

  it("keeps locked settings fixed", () => {
    const lab = new SpringLab();
    lab.startChallenge("payment-in-tx");
    assert.match(lab.configure({ pool: 100 }) ?? "", /fixed/);
  });
});
