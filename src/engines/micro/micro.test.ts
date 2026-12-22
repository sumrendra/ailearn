import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Kernel, Pool, Signal, wait, type Proc } from "./kernel.ts";
import { CHALLENGES, SAFE, ServicesLab } from "./lab.ts";
import { DEFAULT_CONFIG, DEFAULT_FAULTS, NO_FAULTS, THREADS, diagnose, simulate, type Faults, type MicroConfig } from "./sim.ts";

const run = (c: Partial<MicroConfig>, f: Partial<Faults> = {}) => simulate({ ...DEFAULT_CONFIG, ...c }, { ...NO_FAULTS, ...f });
const SYNC: Partial<MicroConfig> = { ...SAFE, saga: "none" };
/** What "Fix it here" would set each option to. */
const FIX: MicroConfig = { ...DEFAULT_CONFIG, ...SAFE, retry: "off" };

describe("micro kernel", () => {
  it("runs events in time order and lets the first resolve win", () => {
    const k = new Kernel();
    const log: string[] = [];
    k.at(20, () => log.push("b"));
    k.at(10, () => log.push("a"));
    k.at(20, () => log.push("c"));
    const s = new Signal<string>();
    k.at(5, () => s.resolve("timeout"));
    k.at(30, () => s.resolve("reply"));
    k.spawn((function* (): Proc<void> { log.push(yield* wait(s)); })());
    k.run(100);
    assert.deepEqual(log, ["timeout", "a", "b", "c"]);
  });

  it("hands workers out first come, first served, and refuses when the queue is full", () => {
    const p = new Pool(1, 1);
    const a = p.acquire();
    const b = p.acquire();
    const c = p.acquire();
    assert.equal(a.value, true);
    assert.equal(b.done, false);
    assert.equal(c.value, false);
    p.release();
    assert.equal(b.value, true);
    assert.equal(p.busy, 1);
  });
});

describe("order system", () => {
  it("is deterministic, and healthy without faults", () => {
    const a = run({});
    assert.deepEqual(a.metrics, run({}).metrics);
    assert.equal(a.metrics.checkoutOk, 1);
    assert.equal(a.metrics.viewsOk, 1);
    assert.equal(a.orders.filter((o) => o.incidents.length).length, 0);
    for (const o of a.orders) assert.deepEqual([o.status, o.charges, o.shipments, o.emails], ["CONFIRMED", 1, 1, 1]);
  });

  it("never uses more threads than it has", () => {
    for (const s of run({}, DEFAULT_FAULTS).samples) assert.ok(s.threads <= THREADS);
  });

  it("a slow dependency without a timeout takes unrelated pages down; a timeout saves them", () => {
    const base = { ...SYNC, retry: "off", breaker: "off", bulkhead: false } as const;
    const bad = run({ ...base, timeout: 0 }, { bankSlowMs: 8000 });
    assert.ok(bad.metrics.viewsOk < 0.6);
    assert.equal(bad.metrics.maxThreads, THREADS);
    const good = run({ ...base, timeout: 1000 }, { bankSlowMs: 8000 });
    assert.equal(good.metrics.viewsOk, 1);
    assert.ok(good.metrics.maxThreads < 20);
  });

  it("a timeout shorter than the normal response time fails healthy calls", () => {
    assert.ok(run({ ...SYNC, timeout: 300 }).metrics.checkoutOk < 0.5);
  });

  it("retries keep an overloaded service down after the fault ends; a breaker or no retries lets it recover", () => {
    const f = { paymentBrownout: 0.9 };
    const base = { ...SYNC, bulkhead: false, breaker: "off" } as const;
    assert.equal(run({ ...base, gatewayRetry: true, retry: "immediate" }, f).metrics.recoveryS, 25);
    assert.equal(run({ ...base, retry: "backoff" }, f).metrics.recoveryS, 25, "backoff alone isn’t enough");
    assert.ok(run({ ...base, retry: "off" }, f).metrics.recoveryS <= 8);
    assert.ok(run({ ...base, gatewayRetry: true, retry: "immediate", breaker: "infra" }, f).metrics.recoveryS <= 8);
  });

  it("a breaker that counts declines refuses good customers", () => {
    assert.ok(run({ ...SYNC, breaker: "all" }, { declineWave: 0.6 }).metrics.checkoutOk < 0.8);
    assert.equal(run({ ...SYNC, breaker: "infra" }, { declineWave: 0.6 }).metrics.checkoutOk, 1);
  });

  it("a timed-out call can still charge, and its retry charges again unless steps are idempotent", () => {
    const f = { paymentBrownout: 0.7 };
    const base = { ...SYNC, breaker: "off", bulkhead: false, retry: "immediate", timeout: 1000 } as const;
    assert.ok(run({ ...base, idempotent: false }, f).metrics.duplicates > 0);
    assert.equal(run({ ...base, idempotent: true }, f).metrics.duplicates, 0);
  });

  for (const saga of ["choreography", "orchestration"] as const) {
    it(`${saga}: refunds what it can't ship, once`, () => {
      const r = run({ ...SAFE, saga }, { shipRejects: 0.08 });
      assert.equal(r.metrics.halfDone, 0);
      const undone = r.orders.filter((o) => o.faults.shipRejects);
      assert.ok(undone.length > 20);
      for (const o of undone) assert.deepEqual([o.status, o.charges, o.refunds, o.stock, o.shipments], ["CANCELLED", 1, 1, 0, 0]);
    });
    it(`${saga}: every protection holds under all faults at once`, () => {
      const m = run({ ...SAFE, saga }, { ...DEFAULT_FAULTS, loyaltySlowMs: 1600, emailDown: true, schemaDeploy: true }).metrics;
      assert.equal(m.halfDone, 0);
      assert.equal(m.duplicates, 0);
      assert.ok(m.checkoutOk >= 0.97);
    });
  }

  it("a crash loses the event in choreography; an outbox or an orchestrator recovers it", () => {
    const f = { crash: 0.05 };
    assert.ok(run({ ...SAFE, saga: "choreography", outbox: false }, f).metrics.stuck > 20);
    assert.equal(run({ ...SAFE, saga: "choreography" }, f).metrics.stuck, 0);
    assert.equal(run({ ...SAFE, saga: "orchestration", outbox: false }, f).metrics.stuck, 0);
    assert.ok(run({ ...SAFE, saga: "orchestration", outbox: false, idempotent: false }, f).metrics.duplicates > 20, "asking again charges twice without idempotent steps");
  });

  it("every span and step is inside its order's life and in order", () => {
    for (const o of run({}, DEFAULT_FAULTS).orders) {
      for (const s of o.spans) assert.ok(s.start >= 0 && s.end >= s.start);
      for (let i = 1; i < o.steps.length; i++) assert.ok(o.steps[i].t >= o.steps[i - 1].t);
    }
  });
});

describe("Services Lab challenges", () => {
  for (const c of CHALLENGES) {
    it(`${c.id}: not won at the start, won by following the diagnosis`, () => {
      const lab = new ServicesLab();
      lab.startChallenge(c.id);
      assert.equal(lab.snapshot().challenge?.won, false);
      assert.ok(lab.snapshot().incidents.length > 0);
      for (let i = 0; i < 20 && !lab.snapshot().challenge?.won; i++) {
        let d = lab.snapshot().diagnosis;
        for (let tries = 0; !d?.key; tries++) {
          const n = lab.nextIncident();
          assert.ok(n != null && tries < 30, `${c.id}: no advice left`);
          lab.select(n);
          d = lab.snapshot().diagnosis;
        }
        assert.equal(lab.configure({ [d.key]: FIX[d.key] }), null);
      }
      assert.equal(lab.snapshot().challenge?.won, true);
      assert.deepEqual(lab.snapshot().completed, [c.id]);
    });
  }

  it("the last challenge can be won in another order too: rarest problem first", () => {
    const lab = new ServicesLab();
    lab.startChallenge("ship-it");
    for (let i = 0; i < 25 && !lab.snapshot().challenge?.won; i++) {
      const key = [...lab.snapshot().problems].reverse().map((p) => {
        lab.select(p.examples[0]);
        return lab.snapshot().diagnosis?.key;
      }).find((k) => k);
      assert.ok(key, "no advice left");
      lab.configure({ [key]: FIX[key] });
    }
    assert.equal(lab.snapshot().challenge?.won, true);
  });

  it("says why Loyalty is still slow when it has a timeout and a fallback", () => {
    const slow = { type: "slow", cause: "loyalty-slow", dep: "loyalty", detail: "" } as const;
    assert.equal(diagnose(slow, { ...DEFAULT_CONFIG, ...SAFE, retry: "immediate", breaker: "off" }).key, "retry");
    assert.equal(diagnose(slow, { ...DEFAULT_CONFIG, ...SAFE, retry: "off", breaker: "off" }).key, "breaker");
  });

  it("the storm isn't won by backoff or one retry layer alone", () => {
    for (const patch of [{ retry: "backoff" }, { gatewayRetry: false }, { gatewayRetry: false, retry: "backoff" }] as Array<Partial<MicroConfig>>) {
      const lab = new ServicesLab();
      lab.startChallenge("storm");
      lab.configure(patch);
      assert.equal(lab.snapshot().challenge?.won, false, JSON.stringify(patch));
    }
  });

  it("keeps locked settings fixed", () => {
    const lab = new ServicesLab();
    lab.startChallenge("cascade");
    assert.match(lab.configure({ saga: "orchestration" }) ?? "", /fixed/);
  });
});
