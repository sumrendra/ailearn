import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ArchitectureLab,
  CHALLENGES,
  TEMPLATES,
  decodeDesign,
  encodeDesign,
  type ArchitectureLab as Lab,
} from "./architecture.ts";

function seeded(seed = 42): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const lab = (tpl: (typeof TEMPLATES)[number]["id"] = "monolith") => {
  const l = new ArchitectureLab({ random: seeded() });
  l.loadTemplate(tpl);
  return l;
};
const run = (l: Lab, seconds: number) => {
  for (let i = 0; i < seconds * 20; i++) l.update(0.05);
};
const edges = (l: Lab) => l.snapshot().edges.map((e) => `${e.from}>${e.to}`).sort();
const nodeOf = (l: Lab, id: string) => {
  const n = l.snapshot().nodes.find((x) => x.id === id);
  assert.ok(n, `node ${id}`);
  return n;
};

test("every template loads and runs", () => {
  for (const t of TEMPLATES) {
    const l = lab(t.id);
    run(l, 5);
    const m = l.metrics();
    assert.ok(Number.isFinite(m.p50) && Number.isFinite(m.p99), t.id);
    if (t.id !== "blank") assert.ok(m.errorRate < 0.05, `${t.id} starts healthy (errors ${m.errorRate})`);
  }
});

test("blank design: requests with nowhere to go fail, and the warning says why", () => {
  const l = lab("blank");
  run(l, 4);
  assert.equal(l.metrics().errorRate, 1);
  assert.ok(l.warnings().some((w) => /nowhere to go/.test(w.text)));
});

test("adding components wires them in sensibly", () => {
  const l = lab("monolith");
  const r = l.addNode("lb");
  assert.ok(r.ok);
  const lb = r.ok ? r.id : "";
  assert.deepEqual(edges(l), ["api>db", `${lb}>api`, `users>${lb}`].sort());
  const c = l.addNode("cache");
  assert.ok(c.ok);
  assert.ok(edges(l).includes(`api>${c.ok ? c.id : ""}`));
  // removing the load balancer reconnects users straight to the service
  l.removeNode(lb);
  assert.ok(edges(l).includes("users>api"));
});

test("invalid links are refused with an explanation", () => {
  const l = lab("monolith");
  assert.match(l.canConnect("users", "db") ?? "", /Users only call/);
  assert.match(l.connect("db", "api") ?? "", /database doesn't call/);
  assert.equal(l.canConnect("users", "api"), null);
  assert.ok(l.removeNode("users"));
});

test("limits on how many of a kind", () => {
  const l = lab("monolith");
  assert.ok(l.addNode("cdn").ok);
  const again = l.addNode("cdn");
  assert.equal(again.ok, false);
});

test("more instances lower utilisation; cost follows", () => {
  const l = lab("monolith");
  l.configure("users", { rps: 300 });
  run(l, 4);
  assert.ok(l.metrics().errorRate > 0.2, "one small server can't take 300 req/s");
  l.addNode("lb");
  l.configure("api", { instances: 3 });
  run(l, 6);
  assert.ok(l.metrics().errorRate < 0.01);
  assert.equal(l.metrics().costPerMonth, 20 + 3 * 40 + 150);
});

test("a crashed instance fails requests until the load balancer's health check removes it", () => {
  const l = lab("three-tier");
  l.configure("api", { instances: 4 });
  run(l, 5);
  l.kill("api", 1);
  run(l, 1);
  assert.ok(l.metrics().errorRate > 0.05, "requests to the dead instance fail");
  assert.match(l.snapshot().banner ?? "", /hasn't noticed/);
  run(l, 6);
  assert.ok(l.metrics().errorRate < 0.01, "after the health check, traffic avoids it");
  assert.equal(l.serviceInstancesDown(), 1);
});

test("without a load balancer, a dead instance keeps getting traffic", () => {
  const l = lab("monolith");
  l.configure("api", { instances: 2 });
  run(l, 3);
  l.kill("api", 0);
  run(l, 8);
  assert.ok(l.metrics().errorRate > 0.3);
  assert.ok(l.warnings().some((w) => /no load balancer/.test(w.text)));
});

test("database failover: a replica is promoted after a few seconds; without one, it stays down", () => {
  const withReplica = lab("three-tier");
  run(withReplica, 4);
  withReplica.failPrimary("db");
  run(withReplica, 2);
  assert.ok(withReplica.metrics().errorRate > 0, "writes fail during failover");
  run(withReplica, 8);
  assert.ok(withReplica.metrics().errorRate < 0.01, "promoted replica takes writes");

  const none = lab("monolith");
  run(none, 4);
  none.failPrimary("db");
  run(none, 10);
  assert.ok(none.metrics().errorRate > 0.9);
  assert.ok(nodeOf(none, "db").down);
});

test("a cache cuts database load; killing it sends every read to the database", () => {
  const l = lab("three-tier");
  run(l, 5);
  const before = nodeOf(l, "db").util;
  l.kill("cache");
  run(l, 3);
  const after = nodeOf(l, "db").util;
  assert.ok(after > before * 2, `db util ${before} → ${after}`);
  l.restart("cache");
  assert.match(nodeOf(l, "cache").detail, /warming/);
});

test("a CDN takes static files off the app servers", () => {
  const l = lab("three-tier");
  l.configure("users", { rps: 1000, staticRatio: 0.6 });
  run(l, 4);
  const busy = nodeOf(l, "api").util;
  l.addNode("cdn");
  l.addNode("storage");
  run(l, 6);
  assert.ok(nodeOf(l, "api").util < busy * 0.6, "service load drops");
  assert.ok(l.metrics().staticP50 < 20);
});

test("slow work inline makes writes slow; a queue fixes it if workers keep up", () => {
  const l = lab("three-tier");
  l.configure("users", { rps: 400, writeRatio: 0.2 });
  l.configure("api", { slowWork: true });
  run(l, 5);
  assert.ok(l.metrics().writeP50 > 300);
  assert.ok(l.warnings().some((w) => /inside the request/.test(w.text)));
  l.addNode("queue");
  const w = l.addNode("workers");
  assert.ok(w.ok);
  if (w.ok) l.configure(w.id, { instances: 4 });
  run(l, 8);
  assert.ok(l.metrics().writeP50 < 100);
  assert.ok(l.metrics().queueDelayS < 2);
  // too few workers: the backlog grows
  if (w.ok) l.configure(w.id, { instances: 1 });
  run(l, 10);
  assert.ok(l.metrics().queueBacklog > 100);
});

test("the gateway's rate limit sheds excess traffic instead of melting the servers", () => {
  const l = lab("three-tier");
  l.configure("users", { rps: 900 });
  const g = l.addNode("gateway");
  assert.ok(g.ok);
  run(l, 6);
  assert.ok(l.metrics().p99 >= 900, "overloaded without a limit");
  if (g.ok) l.configure(g.id, { rateLimit: 450 });
  run(l, 6);
  const m = l.metrics();
  assert.ok(m.shedRate > 0.3 && m.shedRate < 0.7);
  assert.ok(m.p99 < 600, `p99 ${m.p99}`);
});

test("sharding splits writes; a hot shard concentrates them", () => {
  const l = lab("three-tier");
  l.configure("users", { rps: 450, writeRatio: 0.5 });
  l.configure("db", { replicas: 0 });
  run(l, 4);
  const one = nodeOf(l, "db").util;
  l.configure("db", { shards: 2 });
  run(l, 20); // the keys have to move first
  const two = nodeOf(l, "db").util;
  assert.ok(two < one * 0.7);
  l.configure("db", { hotShard: true });
  run(l, 4);
  assert.ok(nodeOf(l, "db").util > two * 1.3);
});

test("single points of failure are detected and cleared", () => {
  const l = lab("monolith");
  const names = l.spofs().map((w) => w.node);
  assert.ok(names.includes("api") && names.includes("db"));
  const lb = l.addNode("lb");
  assert.ok(lb.ok);
  if (lb.ok) l.configure(lb.id, { instances: 2 });
  l.configure("api", { instances: 2 });
  l.configure("db", { replicas: 1 });
  assert.deepEqual(l.spofs(), []);
});

test("share links round-trip and reject junk", () => {
  const l = lab("media");
  l.configure("api", { instances: 6, size: "large" });
  const code = encodeDesign(l.exportDesign());
  assert.match(code, /^[A-Za-z0-9_-]+$/);
  const d = decodeDesign(code);
  assert.ok(d);
  const l2 = new ArchitectureLab({ random: seeded() });
  assert.equal(l2.loadDesign(d), null);
  assert.deepEqual(l2.exportDesign(), l.exportDesign());
  assert.equal(decodeDesign("not-a-design"), null);
  // invalid links and unknown kinds are dropped
  const bad = encodeDesign({
    nodes: [
      { id: "users", kind: "client", name: "U", settings: { rps: 10 } },
      { id: "x", kind: "rocket", name: "?", settings: {} },
      { id: "db", kind: "db", name: "DB", settings: { replicas: 99 } },
    ],
    edges: [["users", "db"], ["users", "x"]],
  } as never);
  const cleaned = decodeDesign(bad);
  assert.ok(cleaned);
  assert.equal(cleaned.nodes.length, 2);
  assert.equal(cleaned.edges.length, 0);
  assert.equal(cleaned.nodes[1].settings.replicas, 3);
});

test("deterministic with the same seed", () => {
  const a = lab("three-tier");
  const b = lab("three-tier");
  for (const l of [a, b]) {
    run(l, 5);
    l.kill("api", 0);
    run(l, 5);
  }
  assert.deepEqual(a.metrics(), b.metrics());
  assert.deepEqual(a.drainEvents(), b.drainEvents());
});

test("flows only travel along links that exist", () => {
  const l = lab("media");
  run(l, 3);
  const links = new Set(edges(l));
  const flows = l.drainFlows();
  assert.ok(flows.length > 0);
  for (const f of flows) assert.ok(links.has(`${f.from}>${f.to}`), `${f.from}>${f.to}`);
});

test("structure key changes on layout changes only", () => {
  const l = lab("three-tier");
  const k = l.structureKey();
  run(l, 2);
  l.configure("users", { rps: 300 });
  assert.equal(l.structureKey(), k);
  l.configure("api", { instances: 4 });
  assert.notEqual(l.structureKey(), k);
});

/* ---------------- challenges ---------------- */
/** Do what the diagnosis says, every four seconds, the way a stuck player would. */
function followDiagnosis(l: Lab): void {
  for (let i = 0; i < 100 && !l.snapshot().challenge?.won; i++) {
    run(l, 4);
    const f = l.snapshot().diagnosis.fix;
    if (!f) continue;
    if (f.add) l.addNode(f.add);
    else if (f.node && f.field && f.to != null) l.configure(f.node, { [f.field]: f.to });
    else if (f.action === "kill" && f.node) l.kill(f.node, 0);
    else if (f.action === "fail-primary" && f.node) l.failPrimary(f.node);
    else if (f.action === "lose-zone") l.loseZone();
    if (l.snapshot().challenge?.id === "morning-rush") run(l, 50);
  }
}
const SOLUTIONS: Record<string, (l: Lab) => void> = {
  "ten-x": (l) => {
    l.addNode("lb");
    l.configure("api", { instances: 5, size: "large" });
    const c = l.addNode("cache");
    if (c.ok) l.configure(c.id, { hitRatio: 0.9 });
    l.configure("db", { replicas: 1 });
  },
  "lose-one": (l) => {
    l.configure("api", { instances: 4 });
    run(l, 3);
    l.kill("api", 2);
  },
  "db-failover": (l) => {
    l.configure("db", { replicas: 1 });
    run(l, 3);
    l.failPrimary("db");
  },
  images: (l) => {
    l.addNode("cdn");
    l.addNode("storage");
    l.configure("api", { size: "large" });
  },
  "no-wait": (l) => {
    l.addNode("queue");
    const w = l.addNode("workers");
    if (w.ok) l.configure(w.id, { instances: 6 });
  },
  "write-heavy": (l) => {
    l.configure("db", { shards: 2 });
  },
  "no-spof": (l) => {
    const lb = l.addNode("lb");
    if (lb.ok) l.configure(lb.id, { instances: 2 });
    l.configure("api", { instances: 3 });
    l.configure("db", { replicas: 2 });
  },
  "one-slow": (l) => {
    l.configure("lb", { algo: "least" });
  },
  noisy: (l) => {
    const g = l.addNode("gateway");
    if (g.ok) l.configure(g.id, { perClient: 100 });
  },
  "missing-comment": (l) => {
    l.configure("db", { readOwn: true });
  },
  "add-shard": (l) => {
    l.configure("db", { placement: "ring" });
    run(l, 3);
    l.configure("db", { shards: 4 });
  },
  "lose-zone": (l) => {
    l.configure("lb", { instances: 2 });
    l.configure("cache", { instances: 2 });
    l.configure("api", { instances: 5, zones: 3 });
    l.configure("db", { zones: 2 });
    run(l, 3);
    l.loseZone();
  },
  "morning-rush": (l) => {
    l.configure("api", { target: 0.6 });
  },
  "url-shortener": followDiagnosis,
  "news-feed": followDiagnosis,
  notifications: followDiagnosis,
};

const NAIVE: Record<string, (l: Lab) => void> = {
  // only a site-wide limit: customers are turned away too
  noisy: (l) => {
    const g = l.addNode("gateway");
    if (g.ok) l.configure(g.id, { rateLimit: 500 });
  },
  // no replicas to be late, but the primary can't take all the reads
  "missing-comment": (l) => {
    l.configure("db", { replicas: 0 });
  },
  "add-shard": (l) => {
    run(l, 3);
    l.configure("db", { shards: 4 });
  },
  "lose-zone": (l) => {
    run(l, 3);
    l.loseZone();
  },
  // enough servers for the peak, all day
  "morning-rush": (l) => {
    l.configure("api", { instances: 7 });
  },
  "lose-one": (l) => {
    run(l, 3);
    l.kill("api", 2);
  },
  "db-failover": (l) => {
    run(l, 3);
    l.failPrimary("db");
  },
  "ten-x": (l) => {
    l.addNode("lb");
    l.configure("api", { instances: 8, size: "large" });
    l.configure("db", { replicas: 3, shards: 4 });
  },
};

for (const c of CHALLENGES) {
  test(`challenge ${c.id}: winnable by its solution`, () => {
    const l = new ArchitectureLab({ random: seeded() });
    l.startChallenge(c.id);
    const solve = SOLUTIONS[c.id];
    assert.ok(solve, "has a scripted solution");
    solve(l);
    let won = false;
    for (let i = 0; i < 60 * 20 && !won; i++) {
      l.update(0.05);
      won = l.snapshot().challenge?.won ?? false;
    }
    const m = l.metrics();
    assert.ok(won, `${c.id} not won: p99 ${m.p99} err ${m.errorRate} $${m.costPerMonth} ${l.snapshot().challenge?.failMsg ?? ""}`);
    assert.ok(l.snapshot().completed.includes(c.id));
  });

  test(`challenge ${c.id}: not won by doing nothing`, () => {
    const l = new ArchitectureLab({ random: seeded() });
    l.startChallenge(c.id);
    run(l, 60);
    assert.equal(l.snapshot().challenge?.won, false);
  });

  test(`challenge ${c.id}: following the diagnosis wins it`, () => {
    const l = new ArchitectureLab({ random: seeded() });
    l.startChallenge(c.id);
    followDiagnosis(l);
    const s = l.snapshot();
    assert.equal(s.challenge?.won, true, `${s.diagnosis.title} · $${s.metrics.costPerMonth}`);
  });

  if (NAIVE[c.id]) {
    test(`challenge ${c.id}: the naive move doesn't win`, () => {
      const l = new ArchitectureLab({ random: seeded() });
      l.startChallenge(c.id);
      NAIVE[c.id](l);
      run(l, 40);
      assert.equal(l.snapshot().challenge?.won, false);
    });
  }
}
