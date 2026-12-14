import { test } from "node:test";
import assert from "node:assert/strict";
import { ChallengeRun, SCALING_CHALLENGES, ScalingEngine, latencyAt, type ScalingState } from "./scaling.ts";

const run = (state: Partial<ScalingState>, seconds: number, act?: (e: ScalingEngine, t: number) => void) => {
  const e = new ScalingEngine();
  e.setState(state);
  for (let f = 0; f < seconds * 60; f++) {
    act?.(e, f / 60);
    e.update(1 / 60);
  }
  return e;
};

test("latency stays flat at low load and rises sharply near capacity (the knee)", () => {
  assert.ok(latencyAt(20, 0.3) < 24);
  assert.ok(latencyAt(20, 0.9) > 5 * latencyAt(20, 0.5));
  assert.equal(latencyAt(20, 1.5), 20 * 50);
});

test("one server is fine at 100 req/s, slow near capacity, failing beyond it", () => {
  const easy = run({ rps: 100 }, 6).metrics();
  const knee = run({ rps: 170 }, 6).metrics();
  const over = run({ rps: 300 }, 8).metrics();
  assert.ok(easy.p99 < 150 && easy.errorRate === 0);
  assert.ok(knee.p99 > 2 * easy.p99);
  assert.ok(over.errorRate > 0.3);
  assert.equal(over.bottleneck, "app");
});

test("a bigger server fixes the app tier but costs more per unit of capacity", () => {
  const e = run({ rps: 300, appSize: "large" }, 8);
  assert.ok(e.metrics().errorRate < 0.01);
  assert.ok(e.cost() > run({ rps: 100 }, 1).cost());
});

test("scaling the app tier out moves the bottleneck to the database; a cache fixes it", () => {
  const out = run({ rps: 600, appServers: 4 }, 8).metrics();
  assert.equal(out.bottleneck, "db");
  assert.ok(out.errorRate > 0.2);
  const cached = run({ rps: 600, appServers: 4, cache: true, hitRatio: 0.8 }, 8).metrics();
  assert.ok(cached.errorRate < 0.01);
  assert.notEqual(cached.bottleneck, "db");
});

test("raising the hit ratio from 80% to 90% halves the reads that reach the database", () => {
  const dbLoad = (hit: number) => {
    const e = run({ rps: 1200, appServers: 8, cache: true, hitRatio: hit, writeRatio: 0 }, 2);
    return e.view().components.filter((c) => c.kind.startsWith("db")).reduce((n, c) => n + c.load, 0);
  };
  assert.ok(Math.abs(dbLoad(0.9) / dbLoad(0.8) - 0.5) < 0.01);
});

test("replicas take reads but never writes; sharding splits writes", () => {
  const rep = run({ rps: 1200, appServers: 8, cache: true, hitRatio: 0.5, replicas: 2 }, 6);
  const primary = rep.view().components.find((c) => c.id === "db-0-p");
  assert.ok(primary && Math.abs(primary.load - 1200 * 0.1 * 2) < 1e-6, "primary only takes writes");
  const heavy = { rps: 1200, writeRatio: 0.3, appServers: 8, cache: true, hitRatio: 0.9 };
  assert.ok(run({ ...heavy, replicas: 2 }, 8).metrics().errorRate > 0.1, "replicas don't fix a write bottleneck");
  assert.ok(run({ ...heavy, shards: 3 }, 8).metrics().errorRate < 0.01, "shards do");
});

test("a hot shard overloads one shard while the others are fine", () => {
  const e = run({ rps: 1200, writeRatio: 0.3, appServers: 8, cache: true, hitRatio: 0.9, shards: 3, hotShard: true }, 6);
  const prim = e.view().components.filter((c) => c.kind === "db-primary").map((c) => c.util);
  assert.ok(prim[0] > 1 && prim[1] < 0.6 && prim[2] < 0.6);
});

test("slow work inline makes writes slow; a queue with enough workers fixes it; too few workers grow a backlog", () => {
  const base = { rps: 600, appServers: 4, cache: true, hitRatio: 0.8, slowWork: true };
  assert.ok(run(base, 8).metrics().writeP50 > 300);
  const fast = run({ ...base, queue: true, workers: 7 }, 8).metrics();
  assert.ok(fast.writeP50 < 100 && fast.queueDelayS < 1);
  const slow = run({ ...base, queue: true, workers: 2 }, 8).metrics();
  assert.ok(slow.queueBacklog > 200 && slow.writeP50 < 100);
});

test("a crashed server causes errors until the health check removes it; with no headroom errors continue", () => {
  const blip = run({ rps: 600, appServers: 5, cache: true, killApp: 1 }, 3).metrics();
  assert.ok(blip.errorRate > 0.03, "errors while the load balancer still routes to the dead server");
  const healed = run({ rps: 600, appServers: 5, cache: true, killApp: 1 }, 12).metrics();
  assert.ok(healed.errorRate < 0.01 && healed.appsDown === 1);
  const tight = run({ rps: 600, appServers: 4, cache: true, killApp: 1 }, 12).metrics();
  assert.ok(tight.errorRate > 0.2, "4 servers at 75% can't lose one");
});

test("a cold cache sends every read to the database until it warms up", () => {
  const cold = run({ rps: 600, appServers: 4, cache: true, coldCache: true }, 3).metrics();
  assert.ok(cold.cacheWarming && cold.effectiveHitRatio < 0.3 && cold.bottleneck === "db");
  const warm = run({ rps: 600, appServers: 4, cache: true, coldCache: true }, 20).metrics();
  assert.ok(!warm.cacheWarming && warm.errorRate < 0.01);
});

test("every lab challenge fails as given and is solvable within its budget", () => {
  const solutions: Record<string, (e: ScalingEngine, t: number) => void> = {
    "ten-x": (e, t) => { if (t === 0) e.configure({ appServers: 7, appSize: "large", cache: true, hitRatio: 0.9, replicas: 1 }); },
    "lose-one": (e, t) => { if (t === 0) e.configure({ appServers: 6 }); if (Math.abs(t - 2) < 1e-9) e.killServer(2); },
    "cold-start": (e, t) => { if (t === 0) e.configure({ replicas: 3 }); if (Math.abs(t - 3) < 1e-9) e.flushCache(); },
    "no-wait": (e, t) => { if (t === 0) e.configure({ queue: true, workers: 7 }); },
    "write-heavy": (e, t) => { if (t === 0) e.configure({ shards: 3 }); },
  };
  const asGiven: Record<string, (e: ScalingEngine, t: number) => void> = {
    "lose-one": (e, t) => { if (Math.abs(t - 2) < 1e-9) e.killServer(2); },
    "cold-start": (e, t) => { if (Math.abs(t - 3) < 1e-9) e.flushCache(); },
  };
  for (const def of SCALING_CHALLENGES) {
    for (const [label, act] of [["solved", solutions[def.id]], ["as given", asGiven[def.id] ?? (() => {})]] as const) {
      const e = new ScalingEngine();
      e.setState(def.setup);
      const r = new ChallengeRun(def);
      for (let f = 0; f < 40 * 60 && !r.won; f++) {
        act(e, f / 60);
        e.update(1 / 60);
        r.tick(e, 1 / 60);
      }
      assert.equal(r.won, label === "solved", `${def.id} ${label}`);
      if (label === "solved" && def.budget != null) assert.ok(e.cost() <= def.budget, `${def.id} within budget`);
    }
  }
});

test("deterministic with the default seed; render and describe don't change state", () => {
  const a = run({ rps: 800, appServers: 4, cache: true }, 4);
  const b = run({ rps: 800, appServers: 4, cache: true }, 4);
  assert.deepEqual(a.metrics(), b.metrics());
  const before = JSON.stringify(a.metrics());
  a.describe();
  a.view();
  assert.equal(JSON.stringify(a.metrics()), before);
});

test("changing only the server size updates capacity immediately", () => {
  const e = new ScalingEngine();
  e.setState({ rps: 300 });
  e.configure({ appSize: "large" });
  const app = e.view().components.find((c) => c.id === "app-0");
  assert.equal(app?.capacity, 400);
});
