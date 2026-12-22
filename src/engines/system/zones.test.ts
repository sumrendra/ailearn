/** Tests for zones, autoscaling, limits and resharding: the lab's settings and the numbers the Explain steps quote. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { ArchitectureLab, decodeDesign, encodeDesign, movedOnReshard } from "./architecture.ts";
import { DataScene, movedShare } from "./data-scene.ts";
import { EdgeScene } from "./edge-scene.ts";
import { ZonesScene } from "./zones-scene.ts";

const run = (l: ArchitectureLab, s: number) => {
  for (let i = 0; i < s * 20; i++) l.update(0.05);
};
const api = (l: ArchitectureLab) => l.snapshot().nodes.find((n) => n.id === "api");

test("a zone takes its share of servers with it, and only its share", () => {
  const l = new ArchitectureLab();
  l.loadTemplate("three-tier");
  l.configure("api", { instances: 6, zones: 3 });
  l.loseZone();
  assert.equal(api(l)?.units.filter((u) => !u.up).length, 2);
  l.restoreZone();
  assert.equal(api(l)?.units.filter((u) => !u.up).length, 0);
});

test("a replica in the dark zone can't take over; one in another zone can", () => {
  for (const zones of [1, 2]) {
    const l = new ArchitectureLab();
    l.loadTemplate("three-tier");
    l.configure("lb", { instances: 2 });
    l.configure("api", { instances: 6, zones: 3 });
    l.configure("cache", { instances: 2 });
    l.configure("db", { replicas: 1, zones });
    run(l, 3);
    l.loseZone();
    run(l, 12);
    const e = l.metrics().errorRate;
    if (zones === 1) assert.ok(e > 0.05, `one zone: ${e}`);
    else assert.ok(e < 0.01, `two zones: ${e}`);
  }
});

test("the zone challenge must be prepared beforehand, not repaired in the dark", () => {
  const l = new ArchitectureLab();
  l.startChallenge("lose-zone");
  l.loseZone();
  l.restart("db");
  l.configure("lb", { instances: 2 });
  l.configure("cache", { instances: 2 });
  l.configure("api", { instances: 6, zones: 3 });
  l.configure("db", { zones: 2 });
  run(l, 40);
  assert.equal(l.snapshot().challenge?.won, false);
  assert.equal(l.snapshot().diagnosis.fix?.action, "restore-zone");
});

test("autoscaling adds servers under load and removes them afterwards", () => {
  const l = new ArchitectureLab();
  l.loadTemplate("three-tier");
  l.configure("users", { rps: 300 });
  l.configure("api", { instances: 2, target: 0.6 });
  run(l, 20);
  const quiet = api(l)?.units.length ?? 0;
  l.configure("users", { rps: 900 });
  run(l, 4);
  assert.equal(api(l)?.units.length, quiet, "new servers need time to start");
  run(l, 25);
  assert.ok((api(l)?.units.length ?? 0) >= 7);
  l.configure("users", { rps: 100 });
  run(l, 60);
  assert.equal(api(l)?.units.length, 2, "never below the configured number");
});

test("a per-client limit stops only the noisy client", () => {
  const l = new ArchitectureLab();
  l.loadTemplate("three-tier");
  l.configure("users", { rps: 300, noisy: 2000 });
  run(l, 6);
  assert.ok(l.metrics().errorRate > 0.3, "customers suffer without a limit");
  const g = l.addNode("gateway");
  assert.ok(g.ok);
  l.configure(g.id, { perClient: 50 });
  run(l, 10);
  const m = l.metrics();
  assert.ok(m.errorRate < 0.01, `customers: ${m.errorRate}`);
  assert.ok(m.noisyShed > 0.95);
});

test("resharding: hash % N moves most keys, a ring moves the new shard's share", () => {
  assert.equal(movedOnReshard("mod", 3, 4), 0.75);
  assert.equal(movedOnReshard("ring", 3, 4), 0.25);
  assert.ok(Math.abs(movedShare("mod", 3, 4, 10000) - 0.75) < 0.06);
  assert.ok(Math.abs(movedShare("ring", 3, 4, 10000) - 0.25) < 0.06);
});

test("the new settings survive a share link", () => {
  const l = new ArchitectureLab();
  l.loadTemplate("three-tier");
  l.configure("api", { zones: 3, target: 0.6 });
  l.configure("lb", { algo: "least" });
  l.configure("db", { readOwn: true, placement: "ring", zones: 2 });
  const d = decodeDesign(encodeDesign(l.exportDesign()));
  const get = (id: string) => d?.nodes.find((n) => n.id === id)?.settings;
  assert.equal(get("api")?.zones, 3);
  assert.equal(get("api")?.target, 0.6);
  assert.equal(get("lb")?.algo, "least");
  assert.equal(get("db")?.readOwn, true);
  assert.equal(get("db")?.placement, "ring");
});

/* ---------------- the Explain diagrams: numbers quoted in the steps ---------------- */
const edge = (s: Parameters<EdgeScene["setState"]>[0]) => {
  const e = new EdgeScene({ reducedMotion: true });
  e.setState(s);
  return e.incident().ok;
};
const zones = (s: Parameters<ZonesScene["setState"]>[0]) => {
  const e = new ZonesScene({ reducedMotion: true });
  e.setState(s);
  return e.summary();
};
const data = (s: Parameters<DataScene["setState"]>[0]) => {
  const e = new DataScene({ reducedMotion: true });
  e.setState(s);
  return e.describe();
};

test("front door steps: round robin loses a quarter, least connections almost nothing", () => {
  assert.ok(Math.abs(edge({ slow: 2 }) - 0.75) < 0.02);
  assert.ok(edge({ slow: 2, algo: "least" }) > 0.96);
  assert.ok(edge({ noisy: 300 }) < 0.08, "a noisy client without a limit");
  assert.ok(edge({ noisy: 300, limit: 20, burst: 40 }) > 0.99, "and with one");
  assert.ok(edge({ kill: 2, checkS: 2, checks: 2 }) > edge({ kill: 2, checkS: 10, checks: 2 }), "faster checks lose less");
});

test("copies steps: W + R > N reads the new value; resharding counts match the text", () => {
  assert.match(data({ mode: "quorum", w: 2, r: 2 }), /sees 20/);
  assert.match(data({ mode: "quorum", w: 1, r: 1 }), /sees 10/);
  assert.match(data({ mode: "quorum", w: 3, r: 1 }), /refused/);
  assert.match(data({ mode: "keys" }), /47 of 60/);
  assert.match(data({ mode: "keys", method: "ring" }), /15 of 60/);
});

test("zones steps: minutes of errors as the steps say", () => {
  const two = zones({ event: "zone", zones: 2, perZone: 3, target: 0.7 });
  assert.equal(two.badMinutes, 3);
  const three = zones({ event: "zone", zones: 3, perZone: 3 });
  assert.equal(three.badMinutes, 1);
  assert.ok(three.worst <= 0.101, "only the writes");
  assert.equal(zones({ event: "rush", zones: 3, perZone: 1, rps: 400, scheduled: true, target: 0.7 }).badMinutes, 0);
  const warm = zones({ view: "two-regions", event: "region", perZone: 6, rps: 800 });
  const active = zones({ view: "two-regions", event: "region", perZone: 6, rps: 800, standby: "active" });
  assert.equal(warm.badMinutes, 4);
  assert.equal(active.badMinutes, 1);
  assert.ok(active.worst < 0.6);
});

test("every scene draws at every moment without broken numbers", () => {
  const theme = { ink: "#000", muted: "#777", line: "#ddd", lane: "#eee", surface: "#fff", accent: "#00f", accent2: "#f80", accentSoft: "#eef", warn: "#fa0", bad: "#f00", ok: "#0a0" };
  const all: Array<{ setState(s: object): void; update(dt: number): void; render(t: typeof theme): string }> = [new EdgeScene(), new DataScene(), new ZonesScene()];
  const states: object[][] = [
    [{ slow: 2 }, { kill: 2 }, { noisy: 300, limit: 20, burst: 40 }],
    [{ mode: "lag" }, { mode: "quorum" }, { mode: "keys" }],
    [{ layout: true }, { event: "zone" }, { event: "rush" }, { view: "two-regions", event: "region" }],
  ];
  all.forEach((e, i) => {
    for (const s of states[i]) {
      e.setState(s);
      for (let k = 0; k < 200; k++) {
        e.update(0.1);
        assert.doesNotMatch(e.render(theme), /NaN|undefined|Infinity/);
      }
    }
  });
});

test("traces name every stage a request passes", () => {
  const l = new ArchitectureLab();
  l.loadTemplate("three-tier");
  run(l, 2);
  const t = l.snapshot().traces;
  assert.deepEqual(t.read.map((x) => x.node), ["lb", "api", "cache", "db"]);
  assert.deepEqual(t.write.map((x) => x.node), ["lb", "api", "db"]);
});
