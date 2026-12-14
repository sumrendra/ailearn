/**
 * Architecture Lab: build-your-own system simulator for the "How systems scale" topic.
 *
 * The learner adds components (CDN, gateway, load balancer, services, cache, database, object storage,
 * queue, workers), wires them, sets traffic, and breaks things. Three request classes flow through the
 * graph (dynamic reads, writes, static files), each routed by simple, real-world preferences.
 *
 * Same fluid queueing model as scaling.ts (and labelled as approximate on the page):
 * - every unit (a service instance, a database node…) has a capacity (ops/s) and a base latency
 * - latency rises like base × (1 + ρ²/(1−ρ)); past capacity a backlog builds, and once requests would wait
 *   longer than the timeout the excess fails
 * - p50/p99 and error rate come from a fixed-rate stream of sampled requests
 * Numbers are round, made-up but plausible orders of magnitude. They teach shape, not benchmarks.
 */
import { latencyAt } from "./scaling.ts";

/* ------------------------------------------------------------------ catalogue */
export type NodeKind = "client" | "cdn" | "gateway" | "lb" | "service" | "cache" | "db" | "storage" | "queue" | "workers";
export type Lane = "edge" | "compute" | "data" | "async";
export type RequestClass = "read" | "write" | "static";

export interface NodeSettings {
  /** client: requests per second */
  rps: number;
  /** client: share of dynamic requests that are writes (0–0.6) */
  writeRatio: number;
  /** client: share of all requests that are static files (0–0.9) */
  staticRatio: number;
  /** service: instances (1–8); lb/gateway/cache/queue: 1 or 2 (a standby pair); workers: 1–8 */
  instances: number;
  /** service: instance size */
  size: "small" | "large";
  /** service: each write also sends an email (300 ms) */
  slowWork: boolean;
  /** cache: hit ratio for reads; cdn: hit ratio for static files (0–0.99) */
  hitRatio: number;
  /** db: read replicas per shard (0–3) */
  replicas: number;
  /** db: shards (1–4) */
  shards: number;
  /** db: one shard owns a hot key range */
  hotShard: boolean;
  /** gateway: max requests/s let through (0 = no limit) */
  rateLimit: number;
}

export interface KindInfo {
  kind: NodeKind;
  label: string;
  lane: Lane;
  blurb: string;
  /** The most of this kind in one design. */
  max: number;
  /** Instances allowed (min, max). */
  instances: [number, number];
}

export const KINDS: Readonly<Record<NodeKind, KindInfo>> = {
  client: { kind: "client", label: "Users", lane: "edge", blurb: "Where traffic comes from.", max: 1, instances: [1, 1] },
  cdn: { kind: "cdn", label: "CDN", lane: "edge", blurb: "Caches static files close to users; passes everything else to the origin.", max: 1, instances: [1, 1] },
  gateway: { kind: "gateway", label: "API gateway", lane: "edge", blurb: "One front door: auth, routing and rate limiting.", max: 1, instances: [1, 2] },
  lb: { kind: "lb", label: "Load balancer", lane: "compute", blurb: "Spreads requests over healthy service instances.", max: 2, instances: [1, 2] },
  service: { kind: "service", label: "Service", lane: "compute", blurb: "Stateless app servers running your code.", max: 3, instances: [1, 8] },
  cache: { kind: "cache", label: "Cache", lane: "data", blurb: "In-memory copies of hot data; reads that hit skip the database.", max: 2, instances: [1, 2] },
  db: { kind: "db", label: "Database", lane: "data", blurb: "The source of truth: a primary per shard, plus read replicas.", max: 2, instances: [1, 1] },
  storage: { kind: "storage", label: "Object storage", lane: "data", blurb: "Cheap, huge storage for files and images.", max: 1, instances: [1, 1] },
  queue: { kind: "queue", label: "Queue", lane: "async", blurb: "Holds jobs so slow work happens outside the request.", max: 1, instances: [1, 2] },
  workers: { kind: "workers", label: "Workers", lane: "async", blurb: "Background processes that take jobs off the queue.", max: 1, instances: [1, 8] },
};

export const LANES: ReadonlyArray<{ id: Lane; title: string }> = [
  { id: "edge", title: "Edge" },
  { id: "compute", title: "Compute" },
  { id: "data", title: "Data" },
  { id: "async", title: "Async" },
];

export const SPEC = {
  service: { small: { capacity: 200, cost: 40 }, large: { capacity: 400, cost: 100 }, baseMs: 20, staticMs: 8 },
  lb: { capacity: 20000, baseMs: 1, cost: 20, healthCheckS: 3 },
  gateway: { capacity: 15000, baseMs: 2, cost: 30 },
  cdn: { capacity: 100000, baseMs: 5, cost: 30 },
  cache: { capacity: 20000, baseMs: 1, cost: 50, warmupS: 15 },
  db: { capacity: 500, readMs: 10, writeMs: 15, cost: 150, writeCostPrimary: 2, writeCostReplica: 1, failoverS: 5, rebuildS: 20 },
  storage: { capacity: 5000, baseMs: 40, cost: 25 },
  queue: { cost: 10 },
  /** Jobs per second per worker (each runs several 300 ms emails at once). */
  workers: { rate: 25, cost: 30 },
  slowWorkMs: 300,
  timeoutMs: 1000,
  /** A failed standby pair member is replaced by its partner after this long. */
  standbyS: 1,
} as const;

const DEFAULT_SETTINGS: NodeSettings = {
  rps: 100, writeRatio: 0.1, staticRatio: 0, instances: 1, size: "small", slowWork: false,
  hitRatio: 0.8, replicas: 0, shards: 1, hotShard: false, rateLimit: 0,
};

/** Which kinds a component may send requests to. Order = routing preference. */
const ALLOWED: Readonly<Record<NodeKind, readonly NodeKind[]>> = {
  client: ["cdn", "gateway", "lb", "service"],
  cdn: ["storage", "gateway", "lb", "service"],
  gateway: ["lb", "service"],
  lb: ["service"],
  service: ["cache", "db", "queue", "storage"],
  cache: [],
  db: [],
  storage: [],
  queue: ["workers"],
  workers: ["db", "storage"],
};

const WHY_NOT: Partial<Record<NodeKind, string>> = {
  client: "Users only call the edge: a CDN, gateway, load balancer or a service.",
  cache: "A cache doesn't call anything; services read from it and fall back to the database themselves (cache-aside).",
  db: "The database doesn't call other components; services and workers call it.",
  storage: "Object storage doesn't call other components.",
  workers: "Workers take jobs from a queue and may write to the database or storage.",
  queue: "A queue only feeds workers.",
  lb: "A load balancer forwards to service instances.",
  gateway: "A gateway forwards to a load balancer or a service.",
  cdn: "A CDN forwards cache misses to an origin: storage, a gateway, a load balancer or a service.",
  service: "Services call data stores (cache, database, storage) or put jobs on a queue.",
};

/* ------------------------------------------------------------------ public types */
export interface DesignNode {
  id: string;
  kind: NodeKind;
  name: string;
  settings: NodeSettings;
}

export interface Design {
  nodes: DesignNode[];
  edges: Array<[string, string]>;
}

export interface LabEvent {
  t: number;
  msg: string;
  level: "" | "info" | "ok" | "warn" | "bad";
}

export interface LabFlow {
  from: string;
  to: string;
  color: string;
}

export interface UnitView {
  id: string;
  label: string;
  util: number;
  up: boolean;
  /** e.g. "primary", "replica", "promoting" */
  role: string;
}

export interface NodeView {
  id: string;
  kind: NodeKind;
  name: string;
  lane: Lane;
  settings: NodeSettings;
  /** Busiest unit's load ÷ capacity. */
  util: number;
  /** Requests (or ops) per second arriving. */
  load: number;
  latencyMs: number;
  units: UnitView[];
  detail: string;
  cost: number;
  down: boolean;
  slow: boolean;
  bottleneck: boolean;
}

export interface Warning {
  node: string | null;
  level: "warn" | "bad";
  text: string;
}

export interface ArchMetrics {
  rps: number;
  p50: number;
  p99: number;
  /** Failed or timed-out requests (including rate-limited ones), 0–1 over the last 3 s. */
  errorRate: number;
  /** Requests rejected by the gateway's rate limit, 0–1. */
  shedRate: number;
  costPerMonth: number;
  bottleneck: string | null;
  bottleneckUtil: number;
  writeP50: number;
  staticP50: number;
  queueBacklog: number;
  queueDelayS: number;
  spike: boolean;
}

export interface ChallengeDef {
  id: string;
  title: string;
  goal: string;
  hint: string;
  win: string;
  instant: boolean;
  holdS: number;
  budget: number | null;
}

export interface ChallengeStatus extends ChallengeDef {
  won: boolean;
  hold: number;
  failMsg: string | null;
}

export interface ArchSnapshot {
  t: number;
  nodes: NodeView[];
  edges: Array<{ from: string; to: string }>;
  metrics: ArchMetrics;
  warnings: Warning[];
  banner: string | null;
  template: TemplateId;
  challenge: ChallengeStatus | null;
  completed: string[];
}

export type AddResult = { ok: true; id: string } | { ok: false; error: string };

/* ------------------------------------------------------------------ helpers */
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}
const money = (n: number) => `$${n.toLocaleString("en-US")}`;

export const COLORS: Readonly<Record<RequestClass | "job" | "error", string>> = {
  read: "var(--accent)",
  write: "var(--accent-2)",
  static: "var(--ok)",
  job: "var(--warn)",
  error: "var(--bad)",
};

function normaliseSettings(kind: NodeKind, s: NodeSettings): NodeSettings {
  const [lo, hi] = KINDS[kind].instances;
  return {
    ...s,
    rps: clamp(Math.round(s.rps), 0, 50000),
    writeRatio: clamp(s.writeRatio, 0, 0.6),
    staticRatio: clamp(s.staticRatio, 0, 0.9),
    instances: clamp(Math.round(s.instances), lo, hi),
    hitRatio: clamp(s.hitRatio, 0, 0.99),
    replicas: clamp(Math.round(s.replicas), 0, 3),
    shards: clamp(Math.round(s.shards), 1, 4),
    rateLimit: clamp(Math.round(s.rateLimit), 0, 50000),
  };
}

/* ------------------------------------------------------------------ templates */
export type TemplateId = "monolith" | "three-tier" | "read-heavy" | "media" | "async" | "blank";

interface NodeSeed {
  id: string;
  kind: NodeKind;
  name?: string;
  s?: Partial<NodeSettings>;
}

function seedDesign(nodes: NodeSeed[], edges: Array<[string, string]>): Design {
  return {
    nodes: nodes.map((n) => ({
      id: n.id,
      kind: n.kind,
      name: n.name ?? KINDS[n.kind].label,
      settings: normaliseSettings(n.kind, { ...DEFAULT_SETTINGS, ...defaultsFor(n.kind), ...n.s }),
    })),
    edges,
  };
}

function defaultsFor(kind: NodeKind): Partial<NodeSettings> {
  if (kind === "cdn") return { hitRatio: 0.95 };
  if (kind === "workers") return { instances: 2 };
  return {};
}

export const TEMPLATES: ReadonlyArray<{ id: TemplateId; title: string; blurb: string; design: () => Design }> = [
  {
    id: "monolith",
    title: "Single server",
    blurb: "One app server and one database. Where most systems start.",
    design: () => seedDesign(
      [{ id: "users", kind: "client", s: { rps: 150 } }, { id: "api", kind: "service", name: "App" }, { id: "db", kind: "db" }],
      [["users", "api"], ["api", "db"]],
    ),
  },
  {
    id: "three-tier",
    title: "Classic three-tier",
    blurb: "Load balancer, three app servers, a cache and a database with a replica.",
    design: () => seedDesign(
      [
        { id: "users", kind: "client", s: { rps: 450 } },
        { id: "lb", kind: "lb" },
        { id: "api", kind: "service", name: "App", s: { instances: 3 } },
        { id: "cache", kind: "cache", s: { hitRatio: 0.8 } },
        { id: "db", kind: "db", s: { replicas: 1 } },
      ],
      [["users", "lb"], ["lb", "api"], ["api", "cache"], ["api", "db"]],
    ),
  },
  {
    id: "read-heavy",
    title: "Read-heavy feed",
    blurb: "A busy feed: 2,400 requests a second, 5% writes. Something is struggling: find it.",
    design: () => seedDesign(
      [
        { id: "users", kind: "client", s: { rps: 2400, writeRatio: 0.05 } },
        { id: "lb", kind: "lb" },
        { id: "api", kind: "service", name: "Feed", s: { instances: 8, size: "large" } },
        { id: "cache", kind: "cache", s: { hitRatio: 0.7 } },
        { id: "db", kind: "db", s: { replicas: 2 } },
      ],
      [["users", "lb"], ["lb", "api"], ["api", "cache"], ["api", "db"]],
    ),
  },
  {
    id: "media",
    title: "Images and video",
    blurb: "Most requests are files. A CDN and object storage take them off your servers.",
    design: () => seedDesign(
      [
        { id: "users", kind: "client", s: { rps: 2000, staticRatio: 0.7 } },
        { id: "cdn", kind: "cdn" },
        { id: "lb", kind: "lb" },
        { id: "api", kind: "service", name: "App", s: { instances: 4 } },
        { id: "cache", kind: "cache" },
        { id: "db", kind: "db", s: { replicas: 1 } },
        { id: "files", kind: "storage" },
      ],
      [["users", "cdn"], ["users", "lb"], ["cdn", "files"], ["lb", "api"], ["api", "cache"], ["api", "db"], ["api", "files"]],
    ),
  },
  {
    id: "async",
    title: "Background jobs",
    blurb: "Every write sends an email. A queue and workers keep it out of the request.",
    design: () => seedDesign(
      [
        { id: "users", kind: "client", s: { rps: 600, writeRatio: 0.2 } },
        { id: "lb", kind: "lb" },
        { id: "api", kind: "service", name: "App", s: { instances: 4, slowWork: true } },
        { id: "cache", kind: "cache" },
        { id: "db", kind: "db", s: { replicas: 1 } },
        { id: "queue", kind: "queue" },
        { id: "workers", kind: "workers", s: { instances: 4 } },
      ],
      [["users", "lb"], ["lb", "api"], ["api", "cache"], ["api", "db"], ["api", "queue"], ["queue", "workers"]],
    ),
  },
  {
    id: "blank",
    title: "Blank",
    blurb: "Just users. Build it yourself.",
    design: () => seedDesign([{ id: "users", kind: "client", s: { rps: 200 } }], []),
  },
];

/* ------------------------------------------------------------------ challenges */
interface ChallengeSpec extends ChallengeDef {
  template: TemplateId;
  tweak?: (d: Design) => void;
  /** Checked every tick; true while the goal holds. */
  check: (lab: ArchitectureLab, m: ArchMetrics) => boolean;
}

function setOn(d: Design, id: string, s: Partial<NodeSettings>): void {
  const n = d.nodes.find((x) => x.id === id);
  if (n) n.settings = normaliseSettings(n.kind, { ...n.settings, ...s });
}

const CHALLENGE_SPECS: readonly ChallengeSpec[] = [
  {
    id: "ten-x",
    title: "Ten times the traffic",
    goal: "Launch day: 1,500 requests a second hit the single server. Keep p99 under 300 ms and errors under 1% for 10 seconds, for at most $1,200 a month.",
    hint: "Find the bottleneck, fix it, then find the next one. More app servers need a load balancer; a cache and a replica protect the database.",
    win: "That's the core loop: find the bottleneck, move work away from it, repeat, and stop once the numbers meet the goal at the lowest cost.",
    instant: false, holdS: 10, budget: 1200,
    template: "monolith",
    tweak: (d) => setOn(d, "users", { rps: 1500 }),
    check: (_lab, m) => m.p99 < 300 && m.errorRate < 0.01,
  },
  {
    id: "lose-one",
    title: "Lose a server, keep serving",
    goal: "Kill any one app server. Once the load balancer has noticed, keep errors under 1% for 10 seconds.",
    hint: "Three servers at 90% have no headroom: when one dies, the other two get 135%. Plan for N+1.",
    win: "Headroom is what makes failures boring. Size for the load with one machine missing.",
    instant: false, holdS: 10, budget: null,
    template: "three-tier",
    tweak: (d) => setOn(d, "users", { rps: 540 }),
    check: (lab, m) => lab.serviceInstancesDown() >= 1 && m.errorRate < 0.01,
  },
  {
    id: "db-failover",
    title: "Survive a database failure",
    goal: "Fail the database primary. Within 20 seconds, the system must be serving again with errors under 1% for 5 seconds, without restarting the primary.",
    hint: "With no replica, nothing can take over. Add a replica first: it gets promoted to primary.",
    win: "Replicas aren't just for reads: they're the standby that gets promoted when the primary dies. Writes still fail for the few seconds failover takes.",
    instant: false, holdS: 5, budget: null,
    template: "monolith",
    check: (lab, m) => {
      const s = lab.sincePrimaryFailure();
      return s != null && s < 20 && m.errorRate < 0.01;
    },
  },
  {
    id: "images",
    title: "Serve the images cheaply",
    goal: "3,000 requests a second, 70% of them images. Keep p99 under 250 ms and errors under 1% for 10 seconds, for at most $900 a month.",
    hint: "Image requests don't need your app servers. Put a CDN in front for the files, with object storage as its origin.",
    win: "The cheapest request is one your servers never see. A CDN absorbs static traffic at the edge, close to users.",
    instant: false, holdS: 10, budget: 900,
    template: "three-tier",
    tweak: (d) => setOn(d, "users", { rps: 3000, staticRatio: 0.7 }),
    check: (_lab, m) => m.p99 < 250 && m.errorRate < 0.01,
  },
  {
    id: "no-wait",
    title: "Don't make users wait for email",
    goal: "Every write sends a 300 ms email. Get the median write under 100 ms, with emails going out within 5 seconds, for 10 seconds.",
    hint: "Add a queue and workers, and connect the service to the queue. Then give the workers enough capacity to keep up.",
    win: "Deferring slow work makes requests fast, but only if the workers keep up. Otherwise the queue just grows.",
    instant: false, holdS: 10, budget: null,
    template: "three-tier",
    tweak: (d) => {
      setOn(d, "users", { rps: 600, writeRatio: 0.2 });
      setOn(d, "api", { instances: 4, slowWork: true });
    },
    check: (lab, m) => lab.hasQueue() && m.writeP50 < 100 && m.queueDelayS < 5 && m.errorRate < 0.01,
  },
  {
    id: "write-heavy",
    title: "When writes are the problem",
    goal: "1,200 requests a second, 30% writes. Keep errors under 1% and p99 under 500 ms for 10 seconds, for at most $1,400 a month.",
    hint: "Caches and replicas only help reads. Every write lands on a primary, so split the data over more primaries (shards).",
    win: "Sharding is how you scale writes: each primary owns part of the data. It's powerful and complicated, so it usually comes last.",
    instant: false, holdS: 10, budget: 1400,
    template: "three-tier",
    tweak: (d) => {
      setOn(d, "users", { rps: 1200, writeRatio: 0.3 });
      setOn(d, "api", { instances: 8 });
      setOn(d, "cache", { hitRatio: 0.9 });
    },
    check: (_lab, m) => m.errorRate < 0.01 && m.p99 < 500,
  },
  {
    id: "no-spof",
    title: "No single point of failure",
    goal: "Remove every single point of failure on the request path while serving 500 requests a second with errors under 1%, for at most $900 a month.",
    hint: "Open the warnings: any component whose failure takes the site down needs a partner. Load balancers come in pairs, services need 2+ instances, databases need a replica.",
    win: "Redundancy everywhere on the request path: any one machine can fail and the site stays up. Next, practise failing them.",
    instant: false, holdS: 5, budget: 900,
    template: "monolith",
    tweak: (d) => setOn(d, "users", { rps: 500 }),
    check: (lab, m) => lab.spofs().length === 0 && m.errorRate < 0.01,
  },
];

export const CHALLENGES: ReadonlyArray<ChallengeDef> = CHALLENGE_SPECS.map(
  ({ id, title, goal, hint, win, instant, holdS, budget }) => ({ id, title, goal, hint, win, instant, holdS, budget }),
);

/* ------------------------------------------------------------------ internal runtime */
interface Unit {
  id: string;
  node: string;
  label: string;
  role: string;
  capacity: number;
  baseMs: number;
  up: boolean;
  load: number;
  backlog: number;
  latencyMs: number;
  dropFrac: number;
}

interface PathStep {
  node: string;
  op?: "read" | "write" | "static";
}

interface Path {
  cls: RequestClass;
  prob: number;
  steps: PathStep[];
  /** No component could take the request. */
  unrouted: boolean;
  /** Slow work runs inside the request. */
  inlineSlow: boolean;
  /** A job is enqueued at this service. */
  enqueueAt: string | null;
  /** Ended at a cache/CDN hit. */
  hit: boolean;
}

interface Sample {
  t: number;
  ms: number;
  error: boolean;
  shed: boolean;
  cls: RequestClass;
}

interface NodeRuntime {
  /** Service instance index → time it crashed. */
  crashed: Map<number, number>;
  /** Whole-node failure (non-service kinds), time it failed. */
  downAt: number | null;
  slow: boolean;
  /** Cache/CDN refilling since. */
  warmFrom: number | null;
  /** db: shard → time its primary failed. */
  primaryDown: Map<number, number>;
  /** db: shard → time a replica was promoted (it runs one replica short until rebuilt). */
  promoted: Map<number, number>;
}

/* ------------------------------------------------------------------ engine */
export interface ArchOptions {
  random?: () => number;
}

export class ArchitectureLab {
  private readonly random: () => number;
  private t = 0;
  private design: Design = { nodes: [], edges: [] };
  private rt = new Map<string, NodeRuntime>();
  private units = new Map<string, Unit>();
  private paths: Path[] = [];
  private jobPaths: Array<{ prob: number; steps: string[]; rate: number }> = [];
  private samples: Sample[] = [];
  private sampleAcc = 0;
  private flowAcc = new Map<string, number>();
  private events: LabEvent[] = [];
  private flows: LabFlow[] = [];
  private queueBacklog = 0;
  private spikeFrom: number | null = null;
  private nextNum = 1;
  private templateId: TemplateId = "monolith";
  private challenge: ChallengeSpec | null = null;
  private hold = 0;
  private won = false;
  private failMsg: string | null = null;
  private done = new Set<string>();
  private lastBottleneck: string | null = null;
  private primaryFailAt: number | null = null;
  private primaryRestarted = false;
  private lastWarnAt = new Map<string, number>();

  constructor(options?: ArchOptions) {
    this.random = options?.random ?? mulberry32(11);
    this.loadTemplate("monolith");
  }

  /* ---------------- loading ---------------- */
  loadTemplate(id: TemplateId): void {
    const tpl = TEMPLATES.find((x) => x.id === id) ?? TEMPLATES[0];
    this.templateId = tpl.id;
    this.challenge = null;
    this.loadDesignInternal(tpl.design(), `Loaded: ${tpl.title}`);
  }

  /** Load a design (e.g. from a share link). Invalid parts are dropped. Returns an error if nothing usable. */
  loadDesign(d: Design): string | null {
    const clean = sanitizeDesign(d);
    if (!clean) return "That design link is broken or from an older version.";
    this.challenge = null;
    this.templateId = "blank";
    this.loadDesignInternal(clean, "Loaded a shared design");
    return null;
  }

  exportDesign(): Design {
    return {
      nodes: this.design.nodes.map((n) => ({ ...n, settings: { ...n.settings } })),
      edges: this.design.edges.map(([a, b]) => [a, b] as [string, string]),
    };
  }

  private loadDesignInternal(d: Design, msg: string): void {
    this.design = d;
    this.t = 0;
    this.rt.clear();
    this.units.clear();
    this.samples = [];
    this.sampleAcc = 0;
    this.flowAcc.clear();
    this.flows = [];
    this.events = [];
    this.queueBacklog = 0;
    this.spikeFrom = null;
    this.hold = 0;
    this.won = false;
    this.failMsg = null;
    this.lastBottleneck = null;
    this.primaryFailAt = null;
    this.primaryRestarted = false;
    this.lastWarnAt.clear();
    this.nextNum = 1;
    for (const n of d.nodes) {
      this.rt.set(n.id, freshRuntime());
      const m = /(\d+)$/.exec(n.id);
      if (m) this.nextNum = Math.max(this.nextNum, Number(m[1]) + 1);
    }
    this.rebuild();
    this.log(msg, "info");
  }

  startChallenge(id: string): void {
    const spec = CHALLENGE_SPECS.find((c) => c.id === id);
    if (!spec) return;
    const tpl = TEMPLATES.find((x) => x.id === spec.template) ?? TEMPLATES[0];
    const d = tpl.design();
    spec.tweak?.(d);
    this.templateId = tpl.id;
    this.loadDesignInternal(d, `Challenge: ${spec.title}`);
    this.challenge = spec;
  }

  restartChallenge(): void {
    if (this.challenge) this.startChallenge(this.challenge.id);
  }

  stopChallenge(): void {
    this.challenge = null;
    this.hold = 0;
    this.won = false;
    this.failMsg = null;
  }

  /* ---------------- editing ---------------- */
  node(id: string): DesignNode | undefined {
    return this.design.nodes.find((n) => n.id === id);
  }

  addNode(kind: NodeKind): AddResult {
    const info = KINDS[kind];
    const count = this.design.nodes.filter((n) => n.kind === kind).length;
    if (count >= info.max) return { ok: false, error: `This lab allows ${info.max === 1 ? "one" : `up to ${info.max}`} ${info.label.toLowerCase()}${info.max === 1 ? "" : "s"}.` };
    if (this.design.nodes.length >= 14) return { ok: false, error: "That's as many components as the board can show." };
    const id = `${kind}${this.nextNum++}`;
    const name = kind === "service" ? ["App", "API", "Feed"][count] ?? `Service ${count + 1}` : count ? `${info.label} ${count + 1}` : info.label;
    const n: DesignNode = { id, kind, name, settings: normaliseSettings(kind, { ...DEFAULT_SETTINGS, ...defaultsFor(kind) }) };
    this.design.nodes.push(n);
    this.rt.set(id, freshRuntime());
    this.autoWire(n);
    this.rebuild();
    this.log(`Added ${n.name}`, "ok");
    return { ok: true, id };
  }

  removeNode(id: string): string | null {
    const n = this.node(id);
    if (!n) return null;
    if (n.kind === "client") return "Users can't be removed: something has to send traffic.";
    // keep the path intact when removing a pass-through component (lb, gateway, cdn)
    const ins = this.design.edges.filter(([, b]) => b === id).map(([a]) => a);
    const outs = this.design.edges.filter(([a]) => a === id).map(([, b]) => b);
    this.design.edges = this.design.edges.filter(([a, b]) => a !== id && b !== id);
    if (n.kind === "lb" || n.kind === "gateway" || n.kind === "cdn") {
      for (const a of ins) for (const b of outs) if (this.canConnect(a, b) === null) this.design.edges.push([a, b]);
    }
    this.design.nodes = this.design.nodes.filter((x) => x.id !== id);
    this.rt.delete(id);
    this.rebuild();
    this.log(`Removed ${n.name}`, "info");
    return null;
  }

  rename(id: string, name: string): void {
    const n = this.node(id);
    const v = name.trim().slice(0, 18);
    if (n && v) {
      n.name = v;
      this.rebuild();
    }
  }

  /** Why a link from → to is not allowed, or null if it is. */
  canConnect(from: string, to: string): string | null {
    const a = this.node(from);
    const b = this.node(to);
    if (!a || !b) return "Unknown component.";
    if (from === to) return "A component can't call itself.";
    if (!ALLOWED[a.kind].includes(b.kind)) return WHY_NOT[a.kind] ?? "Not a valid link.";
    return null;
  }

  connect(from: string, to: string): string | null {
    const err = this.canConnect(from, to);
    if (err) return err;
    if (this.hasEdge(from, to)) return null;
    this.design.edges.push([from, to]);
    this.rebuild();
    this.log(`${this.name(from)} → ${this.name(to)}`, "info");
    return null;
  }

  disconnect(from: string, to: string): void {
    const before = this.design.edges.length;
    this.design.edges = this.design.edges.filter(([a, b]) => !(a === from && b === to));
    if (this.design.edges.length !== before) {
      this.rebuild();
      this.log(`Removed link ${this.name(from)} → ${this.name(to)}`, "info");
    }
  }

  /** Components this one may link to (excluding ones already linked), for the inspector. */
  connectOptions(from: string): Array<{ id: string; name: string; linked: boolean }> {
    const a = this.node(from);
    if (!a) return [];
    return this.design.nodes
      .filter((b) => ALLOWED[a.kind].includes(b.kind) && b.id !== from)
      .map((b) => ({ id: b.id, name: b.name, linked: this.hasEdge(from, b.id) }));
  }

  configure(id: string, patch: Partial<NodeSettings>): void {
    const n = this.node(id);
    if (!n) return;
    const before = n.settings;
    n.settings = normaliseSettings(n.kind, { ...n.settings, ...patch });
    // a cache that gets a new hit ratio target doesn't need to warm up; resizing does nothing special
    if (n.kind === "service" && n.settings.instances < before.instances) {
      const r = this.rtOf(id);
      for (const i of [...r.crashed.keys()]) if (i >= n.settings.instances) r.crashed.delete(i);
    }
    if (n.kind === "db" && n.settings.shards < before.shards) {
      const r = this.rtOf(id);
      for (const sh of [...r.primaryDown.keys()]) if (sh >= n.settings.shards) r.primaryDown.delete(sh);
    }
    this.rebuild();
  }

  /* ---------------- failures ---------------- */
  /** Service: crash instance i. Other kinds: fail the component (one of a standby pair if it has two). */
  kill(id: string, instance = 0): void {
    const n = this.node(id);
    if (!n || n.kind === "client") return;
    const r = this.rtOf(id);
    if (n.kind === "service" || n.kind === "workers") {
      if (instance < n.settings.instances && !r.crashed.has(instance)) {
        r.crashed.set(instance, this.t);
        this.log(
          n.kind === "service"
            ? `${n.name} #${instance + 1} crashed${this.inbound(id).some((x) => this.node(x)?.kind === "lb") ? " · the load balancer notices in 3 s" : ""}`
            : `A worker crashed`,
          "bad",
        );
      }
    } else if (n.kind === "db") {
      this.failPrimary(id, 0);
    } else if (r.downAt == null) {
      r.downAt = this.t;
      const pair = n.settings.instances > 1;
      this.log(
        pair
          ? `${n.name}: one of the pair failed · its standby takes over`
          : n.kind === "cache"
            ? `${n.name} failed · every read now goes to the database`
            : `${n.name} failed`,
        pair ? "warn" : "bad",
      );
      if (n.kind === "cache" || n.kind === "cdn") r.warmFrom = null;
    }
    this.rebuild();
  }

  restart(id: string, instance?: number): void {
    const n = this.node(id);
    if (!n) return;
    const r = this.rtOf(id);
    if (n.kind === "service" || n.kind === "workers") {
      if (instance == null) r.crashed.clear();
      else r.crashed.delete(instance);
      this.log(`${n.name}${instance != null && n.kind === "service" ? ` #${instance + 1}` : ""} restarted`, "ok");
    } else if (n.kind === "db") {
      if (r.primaryDown.size) {
        this.log(`${n.name}: primary restarted`, "ok");
        this.primaryRestarted = true;
      }
      r.primaryDown.clear();
    } else if (r.downAt != null) {
      r.downAt = null;
      if ((n.kind === "cache" || n.kind === "cdn") && n.settings.instances === 1) {
        r.warmFrom = this.t;
        this.log(`${n.name} restarted empty · it warms up over ${SPEC.cache.warmupS} s`, "warn");
      } else {
        this.log(`${n.name} restarted`, "ok");
      }
    }
    this.rebuild();
  }

  failPrimary(id: string, shard = 0): void {
    const n = this.node(id);
    if (!n || n.kind !== "db") return;
    const r = this.rtOf(id);
    if (r.primaryDown.has(shard)) return;
    r.primaryDown.set(shard, this.t);
    r.promoted.delete(shard);
    this.primaryFailAt = this.t;
    this.primaryRestarted = false;
    const sh = n.settings.shards > 1 ? ` (shard ${shard + 1})` : "";
    this.log(
      n.settings.replicas > 0
        ? `${n.name} primary${sh} failed · writes fail until a replica is promoted (${SPEC.db.failoverS} s)`
        : `${n.name} primary${sh} failed · no replica to promote: reads and writes fail`,
      "bad",
    );
    this.rebuild();
  }

  toggleSlow(id: string): void {
    const n = this.node(id);
    if (!n || n.kind === "client") return;
    const r = this.rtOf(id);
    r.slow = !r.slow;
    this.log(r.slow ? `${n.name} is slow (5× latency, a fifth of its capacity)` : `${n.name} is healthy again`, r.slow ? "warn" : "ok");
    this.rebuild();
  }

  flushCache(id: string): void {
    const n = this.node(id);
    if (!n || (n.kind !== "cache" && n.kind !== "cdn")) return;
    this.rtOf(id).warmFrom = this.t;
    this.log(`${n.name} flushed · it warms up over ${SPEC.cache.warmupS} s`, "warn");
  }

  startSpike(): void {
    this.spikeFrom = this.t;
    this.log("Traffic spike: 3× for 15 s", "warn");
  }

  /* ---------------- queries used by challenges ---------------- */
  serviceInstancesDown(): number {
    let n = 0;
    for (const node of this.design.nodes) {
      if (node.kind !== "service") continue;
      for (const at of this.rtOf(node.id).crashed.values()) if (this.t - at >= SPEC.lb.healthCheckS) n++;
    }
    return n;
  }

  /** Seconds since a database primary last failed, or null if none failed or it was restarted by hand. */
  sincePrimaryFailure(): number | null {
    if (this.primaryFailAt == null || this.primaryRestarted) return null;
    return this.t - this.primaryFailAt;
  }

  hasQueue(): boolean {
    return this.design.nodes.some((n) => n.kind === "service" && n.settings.slowWork && this.outbound(n.id).some((x) => this.node(x)?.kind === "queue"));
  }

  /** Components whose single failure stops (part of) the request path. */
  spofs(): Warning[] {
    const out: Warning[] = [];
    const onPath = new Set<string>();
    for (const p of this.paths) if (p.prob > 0) for (const s of p.steps) onPath.add(s.node);
    for (const n of this.design.nodes) {
      if (!onPath.has(n.id) || n.kind === "client") continue;
      const s = n.settings;
      if (n.kind === "service" && s.instances < 2) out.push({ node: n.id, level: "bad", text: `${n.name} runs on one server: if it dies, its requests fail. Run 2 or more.` });
      if ((n.kind === "lb" || n.kind === "gateway") && s.instances < 2) out.push({ node: n.id, level: "bad", text: `${n.name} is a single machine in front of everything. Run a standby pair.` });
      if (n.kind === "db" && s.replicas < 1) out.push({ node: n.id, level: "bad", text: `${n.name} has no replica: if the primary dies there's nothing to promote.` });
      if (n.kind === "cache" && s.instances < 2 && this.cacheIsCritical(n.id)) out.push({ node: n.id, level: "warn", text: `If ${n.name} fails, the database can't take the extra reads. Run a standby pair or add database read capacity.` });
    }
    for (const n of this.design.nodes) {
      if (n.kind === "queue" && n.settings.instances < 2 && this.outbound(n.id).length) out.push({ node: n.id, level: "warn", text: `${n.name} is a single machine: if it dies, jobs are lost. Run a standby pair.` });
    }
    return out;
  }

  /* ---------------- frame ---------------- */
  update(dt: number): void {
    this.t += dt;
    this.advanceFailures();
    this.buildPaths();
    this.computeLoads(dt);

    // latency samples at a fixed rate so percentiles stay stable
    this.sampleAcc += dt * 360;
    while (this.sampleAcc >= 1) {
      this.sampleAcc -= 1;
      this.samples.push(this.sampleRequest());
    }
    while (this.samples.length && this.samples[0].t < this.t - 3) this.samples.shift();

    this.emitFlows(dt);
    this.watch();
    this.checkChallenge(dt);
  }

  private advanceFailures(): void {
    for (const n of this.design.nodes) {
      if (n.kind !== "db") continue;
      const r = this.rtOf(n.id);
      for (const [sh, at] of [...r.primaryDown]) {
        if (n.settings.replicas > 0 && this.t - at >= SPEC.db.failoverS) {
          r.primaryDown.delete(sh);
          r.promoted.set(sh, this.t);
          this.log(`${n.name}: a replica was promoted to primary${n.settings.shards > 1 ? ` (shard ${sh + 1})` : ""} · writes work again`, "ok");
          this.rebuild();
        }
      }
      for (const [sh, at] of [...r.promoted]) {
        if (this.t - at >= SPEC.db.rebuildS) {
          r.promoted.delete(sh);
          this.log(`${n.name}: the lost replica has been rebuilt`, "info");
          this.rebuild();
        }
      }
    }
    for (const n of this.design.nodes) {
      const r = this.rtOf(n.id);
      if (r.warmFrom != null && this.t - r.warmFrom >= SPEC.cache.warmupS) {
        r.warmFrom = null;
        this.log(`${n.name} is warm again`, "ok");
      }
    }
  }

  /* ---------------- topology → units and paths ---------------- */
  private rebuild(): void {
    const prev = this.units;
    const units = new Map<string, Unit>();
    const add = (u: Omit<Unit, "load" | "backlog" | "latencyMs" | "dropFrac">) => {
      const old = prev.get(u.id);
      units.set(u.id, { ...u, load: 0, backlog: old?.backlog ?? 0, latencyMs: u.baseMs, dropFrac: 0 });
    };
    for (const n of this.design.nodes) {
      const r = this.rtOf(n.id);
      const s = n.settings;
      const slow = r.slow ? 5 : 1;
      const nodeUp = r.downAt == null || s.instances > 1;
      switch (n.kind) {
        case "client":
          break;
        case "service": {
          const spec = SPEC.service[s.size];
          for (let i = 0; i < s.instances; i++) {
            add({ id: `${n.id}#${i}`, node: n.id, label: `#${i + 1}`, role: "instance", capacity: spec.capacity / slow, baseMs: SPEC.service.baseMs * slow, up: !r.crashed.has(i) });
          }
          break;
        }
        case "workers": {
          const up = s.instances - [...r.crashed.keys()].filter((i) => i < s.instances).length;
          add({ id: n.id, node: n.id, label: n.name, role: "pool", capacity: (Math.max(0, up) * SPEC.workers.rate) / slow, baseMs: SPEC.slowWorkMs * slow, up: up > 0 });
          break;
        }
        case "db": {
          for (let sh = 0; sh < s.shards; sh++) {
            const pDown = r.primaryDown.has(sh);
            const promoted = r.promoted.has(sh);
            const reps = Math.max(0, s.replicas - (promoted ? 1 : 0));
            add({ id: `${n.id}/${sh}/p`, node: n.id, label: s.shards > 1 ? `S${sh + 1} primary` : "Primary", role: pDown ? "failed" : "primary", capacity: SPEC.db.capacity / slow, baseMs: SPEC.db.writeMs * slow, up: !pDown });
            for (let k = 0; k < reps; k++) {
              add({ id: `${n.id}/${sh}/r${k}`, node: n.id, label: s.shards > 1 ? `S${sh + 1} replica ${k + 1}` : `Replica ${k + 1}`, role: "replica", capacity: SPEC.db.capacity / slow, baseMs: SPEC.db.readMs * slow, up: true });
            }
          }
          break;
        }
        default: {
          const spec = n.kind === "lb" ? SPEC.lb : n.kind === "gateway" ? SPEC.gateway : n.kind === "cdn" ? SPEC.cdn : n.kind === "cache" ? SPEC.cache : n.kind === "storage" ? SPEC.storage : null;
          const cap = spec ? spec.capacity : Infinity;
          const base = spec ? spec.baseMs : 0;
          add({ id: n.id, node: n.id, label: n.name, role: s.instances > 1 ? "pair" : "single", capacity: cap / slow, baseMs: base * slow, up: nodeUp });
        }
      }
    }
    this.units = units;
    this.buildPaths();
    this.computeLoads(0);
  }

  private buildPaths(): void {
    const client = this.design.nodes.find((n) => n.kind === "client");
    this.paths = [];
    this.jobPaths = [];
    if (!client) return;
    const s = client.settings;
    const shares: Record<RequestClass, number> = {
      static: s.staticRatio,
      read: (1 - s.staticRatio) * (1 - s.writeRatio),
      write: (1 - s.staticRatio) * s.writeRatio,
    };
    for (const cls of ["read", "write", "static"] as const) {
      if (shares[cls] <= 0) continue;
      this.walk(client.id, cls, shares[cls], [], false);
    }
    // jobs: services that enqueue slow work
    for (const p of this.paths) {
      if (!p.enqueueAt) continue;
      const q = this.outbound(p.enqueueAt).find((x) => this.node(x)?.kind === "queue");
      if (!q) continue;
      const w = this.outbound(q).find((x) => this.node(x)?.kind === "workers");
      const steps = [p.enqueueAt, q];
      if (w) {
        steps.push(w);
        const store = this.outbound(w).find((x) => this.node(x)?.kind === "db");
        if (store) steps.push(store);
      }
      this.jobPaths.push({ prob: p.prob, steps, rate: 0 });
    }
  }

  private walk(at: string, cls: RequestClass, prob: number, steps: PathStep[], viaCdn: boolean): void {
    const n = this.node(at);
    if (!n || prob <= 1e-9) return;
    const here: PathStep[] = [...steps, { node: at }];
    const outs = this.outbound(at).map((id) => this.node(id)).filter((x): x is DesignNode => Boolean(x));
    const pick = (kinds: NodeKind[]) => outs.filter((o) => kinds.includes(o.kind));
    const finish = (extra: Partial<Path> = {}) =>
      this.paths.push({ cls, prob, steps: here, unrouted: false, inlineSlow: false, enqueueAt: null, hit: false, ...extra });
    const forward = (kinds: NodeKind[][], onNone: () => void) => {
      for (const group of kinds) {
        const targets = pick(group);
        if (targets.length) {
          for (const t of targets) this.walk(t.id, cls, prob / targets.length, here, viaCdn || n.kind === "cdn");
          return;
        }
      }
      onNone();
    };
    const unrouted = () => finish({ unrouted: true });

    switch (n.kind) {
      case "client":
        if (cls === "static") forward([["cdn"], ["gateway"], ["lb"], ["service"]], unrouted);
        else forward([["gateway"], ["lb"], ["service"], ["cdn"]], unrouted);
        return;
      case "cdn": {
        if (cls === "static") {
          const hit = this.hitRatio(n);
          const missProb = prob * (1 - hit);
          this.paths.push({ cls, prob: prob * hit, steps: here, unrouted: false, inlineSlow: false, enqueueAt: null, hit: true });
          if (missProb > 1e-9) {
            const saved = prob;
            prob = missProb;
            forward([["storage"], ["gateway"], ["lb"], ["service"]], unrouted);
            prob = saved;
          }
          return;
        }
        forward([["gateway"], ["lb"], ["service"]], unrouted);
        return;
      }
      case "gateway":
        forward([["lb"], ["service"]], unrouted);
        return;
      case "lb":
        forward([["service"]], unrouted);
        return;
      case "service": {
        if (cls === "static") {
          const st = pick(["storage"])[0];
          if (st) this.paths.push({ cls, prob, steps: [...here, { node: st.id, op: "static" }], unrouted: false, inlineSlow: false, enqueueAt: null, hit: false });
          else finish();
          return;
        }
        const db = pick(["db"])[0];
        if (cls === "read") {
          const cache = pick(["cache"])[0];
          if (cache) {
            const hit = this.hitRatio(cache);
            const withCache: PathStep[] = [...here, { node: cache.id }];
            this.paths.push({ cls, prob: prob * hit, steps: withCache, unrouted: false, inlineSlow: false, enqueueAt: null, hit: true });
            const miss = prob * (1 - hit);
            if (miss > 1e-9) {
              this.paths.push({ cls, prob: miss, steps: db ? [...withCache, { node: db.id, op: "read" }] : withCache, unrouted: false, inlineSlow: false, enqueueAt: null, hit: false });
            }
            return;
          }
          if (db) this.paths.push({ cls, prob, steps: [...here, { node: db.id, op: "read" }], unrouted: false, inlineSlow: false, enqueueAt: null, hit: false });
          else finish();
          return;
        }
        // write
        const queue = pick(["queue"])[0];
        const slow = n.settings.slowWork;
        const base: PathStep[] = db ? [...here, { node: db.id, op: "write" }] : here;
        this.paths.push({ cls, prob, steps: base, unrouted: false, inlineSlow: slow && !queue, enqueueAt: slow && queue ? at : null, hit: false });
        return;
      }
      default:
        finish();
    }
  }

  private hitRatio(n: DesignNode): number {
    const r = this.rtOf(n.id);
    if (r.downAt != null && n.settings.instances < 2) return 0;
    if (r.warmFrom == null) return n.settings.hitRatio;
    return n.settings.hitRatio * clamp((this.t - r.warmFrom) / SPEC.cache.warmupS, 0, 1);
  }

  /* ---------------- loads, latency, drops ---------------- */
  private effectiveRps(): number {
    const c = this.design.nodes.find((n) => n.kind === "client");
    if (!c) return 0;
    const spike = this.spikeFrom != null && this.t - this.spikeFrom < 15;
    return c.settings.rps * (spike ? 3 : 1);
  }

  /** Units a service sends traffic to: crashed ones count until a load balancer's health check notices. */
  private routedInstances(serviceId: string): Unit[] {
    const n = this.node(serviceId);
    if (!n) return [];
    const r = this.rtOf(serviceId);
    const behindLb = this.inbound(serviceId).some((x) => this.node(x)?.kind === "lb");
    const out: Unit[] = [];
    for (let i = 0; i < n.settings.instances; i++) {
      const u = this.units.get(`${serviceId}#${i}`);
      if (!u) continue;
      const at = r.crashed.get(i);
      // without a load balancer, clients keep hitting a dead instance (DNS round robin): it never leaves the pool
      if (at == null || !behindLb || this.t - at < SPEC.lb.healthCheckS) out.push(u);
    }
    return out;
  }

  private shardShares(db: DesignNode): number[] {
    const n = db.settings.shards;
    if (n === 1) return [1];
    if (!db.settings.hotShard) return Array.from({ length: n }, () => 1 / n);
    const hot = 0.5 + 0.5 / n;
    return Array.from({ length: n }, (_, i) => (i === 0 ? hot : (1 - hot) / (n - 1)));
  }

  private dbUnits(dbId: string, shard: number): { primary: Unit | undefined; replicas: Unit[] } {
    const replicas: Unit[] = [];
    for (let k = 0; k < 3; k++) {
      const u = this.units.get(`${dbId}/${shard}/r${k}`);
      if (u) replicas.push(u);
    }
    return { primary: this.units.get(`${dbId}/${shard}/p`), replicas };
  }

  private rateLimitPass(): number {
    const gw = this.design.nodes.find((n) => n.kind === "gateway");
    const rps = this.effectiveRps();
    if (!gw || gw.settings.rateLimit <= 0 || rps <= 0) return 1;
    const onPath = this.paths.some((p) => p.steps.some((s) => s.node === gw.id));
    return onPath ? Math.min(1, gw.settings.rateLimit / rps) : 1;
  }

  private computeLoads(dt: number): void {
    const rps = this.effectiveRps();
    const pass = this.rateLimitPass();
    for (const u of this.units.values()) u.load = 0;
    const addLoad = (u: Unit | undefined, x: number) => {
      if (u) u.load += x;
    };
    for (const p of this.paths) {
      if (p.unrouted) continue;
      const gwIdx = p.steps.findIndex((s) => this.node(s.node)?.kind === "gateway");
      p.steps.forEach((step, i) => {
        const rate = rps * p.prob * (gwIdx >= 0 && i > gwIdx ? pass : 1);
        const n = this.node(step.node);
        if (!n) return;
        if (n.kind === "service") {
          const inst = this.routedInstances(n.id);
          for (const u of inst) addLoad(u, rate / Math.max(1, inst.length));
        } else if (n.kind === "db") {
          this.shardShares(n).forEach((share, sh) => {
            const { primary, replicas } = this.dbUnits(n.id, sh);
            const r = rate * share;
            if (step.op === "write") {
              addLoad(primary, r * SPEC.db.writeCostPrimary);
              for (const rep of replicas) addLoad(rep, r * SPEC.db.writeCostReplica);
            } else if (replicas.length) {
              for (const rep of replicas) addLoad(rep, r / replicas.length);
            } else {
              addLoad(primary, r);
            }
          });
        } else if (n.kind !== "client" && n.kind !== "queue") {
          addLoad(this.units.get(n.id), rate);
        }
      });
    }
    // async jobs
    let jobRate = 0;
    for (const j of this.jobPaths) {
      j.rate = rps * j.prob * pass;
      jobRate += j.rate;
      const w = j.steps[2];
      if (w) addLoad(this.units.get(w), j.rate);
      const store = j.steps[3];
      const dbNode = store ? this.node(store) : undefined;
      if (dbNode) {
        this.shardShares(dbNode).forEach((share, sh) => {
          const { primary, replicas } = this.dbUnits(dbNode.id, sh);
          addLoad(primary, j.rate * share * SPEC.db.writeCostPrimary * 0.5);
          for (const rep of replicas) addLoad(rep, j.rate * share * SPEC.db.writeCostReplica * 0.5);
        });
      }
    }
    const workers = this.design.nodes.find((n) => n.kind === "workers");
    const wUnit = workers ? this.units.get(workers.id) : undefined;
    const wCap = wUnit && wUnit.up ? wUnit.capacity : 0;
    const hasJobs = this.jobPaths.length > 0;
    this.queueBacklog = hasJobs ? Math.max(0, this.queueBacklog + (jobRate - (this.jobPaths.some((j) => j.steps[2]) ? wCap : 0)) * dt) : 0;

    for (const u of this.units.values()) {
      const n = this.node(u.node);
      if (!n) continue;
      if (n.kind === "workers") {
        u.latencyMs = u.baseMs;
        u.dropFrac = 0;
        continue;
      }
      if (!u.up) {
        u.latencyMs = 0;
        u.dropFrac = 1;
        u.backlog = 0;
        continue;
      }
      if (!Number.isFinite(u.capacity)) {
        u.latencyMs = u.baseMs;
        u.dropFrac = 0;
        continue;
      }
      const rho = u.load / u.capacity;
      u.backlog = Math.max(0, u.backlog + (u.load - u.capacity) * dt);
      const maxBacklog = u.capacity * (SPEC.timeoutMs / 1000);
      u.dropFrac = 0;
      if (u.backlog > maxBacklog) {
        u.backlog = maxBacklog;
        u.dropFrac = u.load > 0 ? clamp((u.load - u.capacity) / u.load, 0, 1) : 0;
      }
      u.latencyMs = latencyAt(u.baseMs, Math.min(rho, 0.98)) + (u.backlog / u.capacity) * 1000;
    }
  }

  private workerCapacity(): number {
    const w = this.design.nodes.find((n) => n.kind === "workers");
    const u = w ? this.units.get(w.id) : undefined;
    return u && u.up ? u.capacity : 0;
  }

  /* ---------------- sampling ---------------- */
  private pickPath(): Path | null {
    let x = this.random();
    for (const p of this.paths) {
      if (x < p.prob) return p;
      x -= p.prob;
    }
    return this.paths.at(-1) ?? null;
  }

  /** Picks the unit a request uses at a step. */
  private unitFor(step: PathStep): Unit | undefined {
    const n = this.node(step.node);
    if (!n) return undefined;
    const r = this.random;
    if (n.kind === "service") {
      const inst = this.routedInstances(n.id);
      return inst.length ? inst[Math.floor(r() * inst.length)] : this.units.get(`${n.id}#0`);
    }
    if (n.kind === "db") {
      const shares = this.shardShares(n);
      let x = r();
      let sh = 0;
      while (sh < shares.length - 1 && x > shares[sh]) {
        x -= shares[sh];
        sh++;
      }
      const { primary, replicas } = this.dbUnits(n.id, sh);
      if (step.op === "read" && replicas.length) return replicas[Math.floor(r() * replicas.length)];
      return primary;
    }
    return this.units.get(n.id);
  }

  private sampleRequest(): Sample {
    const p = this.pickPath();
    const base = { t: this.t, shed: false };
    if (!p) return { ...base, ms: SPEC.timeoutMs, error: true, cls: "read" };
    if (p.unrouted) return { ...base, ms: SPEC.timeoutMs, error: true, cls: p.cls };
    const r = this.random;
    let ms = 0;
    let failed = false;
    for (const step of p.steps) {
      const n = this.node(step.node);
      if (!n || n.kind === "client" || n.kind === "queue") continue;
      if (n.kind === "gateway" && r() > this.rateLimitPass()) {
        return { ...base, shed: true, ms: 5, error: true, cls: p.cls };
      }
      const u = this.unitFor(step);
      if (!u) continue;
      if (u.dropFrac > 0 && r() < u.dropFrac) {
        failed = true;
        break;
      }
      const baseMs = n.kind === "service" && p.cls === "static" ? SPEC.service.staticMs : u.baseMs;
      const queueing = Math.max(0, u.latencyMs - u.baseMs);
      ms += baseMs + queueing * -Math.log(1 - r() * 0.999);
    }
    if (p.inlineSlow) ms += SPEC.slowWorkMs * (0.8 + 0.4 * r());
    if (p.enqueueAt && !failed) {
      const q = this.outbound(p.enqueueAt).find((x) => this.node(x)?.kind === "queue");
      const qu = q ? this.units.get(q) : undefined;
      if (qu && !qu.up) failed = true;
      else ms += 2;
    }
    const error = failed || ms > SPEC.timeoutMs;
    return { ...base, ms: Math.min(ms, SPEC.timeoutMs), error, cls: p.cls };
  }

  /* ---------------- dots ---------------- */
  private emitFlows(dt: number): void {
    const rps = this.effectiveRps();
    if (rps <= 0) return;
    const edgeRate = new Map<string, { from: string; to: string; rate: number; cls: RequestClass | "job"; bad: number }>();
    const addEdge = (from: string, to: string, rate: number, cls: RequestClass | "job", bad: number) => {
      const key = `${from}>${to}>${cls}`;
      const e = edgeRate.get(key);
      if (e) {
        e.rate += rate;
        e.bad = Math.max(e.bad, bad);
      } else edgeRate.set(key, { from, to, rate, cls, bad });
    };
    for (const p of this.paths) {
      if (p.unrouted) continue;
      for (let i = 0; i + 1 < p.steps.length; i++) {
        const to = p.steps[i + 1].node;
        // cache-aside: on a miss the service itself goes on to the database
        const from = this.node(p.steps[i].node)?.kind === "cache" && i > 0 ? p.steps[i - 1].node : p.steps[i].node;
        const unit = this.units.get(to) ?? this.units.get(`${to}#0`) ?? this.units.get(`${to}/0/p`);
        addEdge(from, to, rps * p.prob, p.cls, unit ? this.nodeDrop(to) : 0);
      }
    }
    for (const j of this.jobPaths) for (let i = 0; i + 1 < j.steps.length; i++) addEdge(j.steps[i], j.steps[i + 1], j.rate, "job", 0);
    for (const [key, e] of edgeRate) {
      // dots per second grow with traffic but stay readable
      const perS = clamp(Math.sqrt(e.rate) / 4, e.rate > 0 ? 0.4 : 0, 7);
      const acc = (this.flowAcc.get(key) ?? this.random()) + perS * dt;
      const whole = Math.floor(acc);
      this.flowAcc.set(key, acc - whole);
      for (let i = 0; i < whole && this.flows.length < 60; i++) {
        const err = this.random() < e.bad;
        this.flows.push({ from: e.from, to: e.to, color: err ? COLORS.error : COLORS[e.cls] });
      }
    }
  }

  private nodeDrop(id: string): number {
    let worst = 0;
    for (const u of this.units.values()) if (u.node === id) worst = Math.max(worst, u.dropFrac);
    return worst;
  }

  /* ---------------- narration ---------------- */
  private watch(): void {
    const m = this.metrics();
    const b = m.bottleneck && m.bottleneckUtil >= 1 ? m.bottleneck : null;
    if (b !== this.lastBottleneck) {
      if (b) this.log(`${this.name(b)} is overloaded (${Math.round(m.bottleneckUtil * 100)}%): requests queue up and time out`, "bad");
      else if (this.lastBottleneck) this.log(`${this.name(this.lastBottleneck)} is keeping up again`, "ok");
      this.lastBottleneck = b;
    }
    const unrouted = this.paths.filter((p) => p.unrouted && p.prob > 0);
    if (unrouted.length && this.throttle("unrouted", 8)) {
      this.log(`Some requests have nowhere to go: connect Users to a service`, "bad");
    }
    if (m.queueDelayS > 5 && this.throttle("queue", 8)) this.log(`Queue backlog growing: jobs ${Math.round(m.queueDelayS)} s behind`, "warn");
  }

  private throttle(key: string, s: number): boolean {
    const last = this.lastWarnAt.get(key);
    if (last != null && this.t - last < s) return false;
    this.lastWarnAt.set(key, this.t);
    return true;
  }

  private checkChallenge(dt: number): void {
    const c = this.challenge;
    if (!c || this.won) return;
    const m = this.metrics();
    const over = c.budget != null && m.costPerMonth > c.budget;
    this.failMsg = over ? `Over budget: ${money(m.costPerMonth)} a month (limit ${money(c.budget ?? 0)}).` : null;
    if (!over && this.t > 2 && c.check(this, m)) this.hold += dt;
    else this.hold = 0;
    if (this.hold >= c.holdS) {
      this.won = true;
      this.done.add(c.id);
      this.log(`Challenge complete: ${c.title}`, "ok");
    }
  }

  /* ---------------- outputs ---------------- */
  metrics(): ArchMetrics {
    // rate-limited requests fail fast (a 429), so they count at their real latency, not the timeout
    const all = this.samples.map((x) => (x.error && !x.shed ? SPEC.timeoutMs : x.ms)).sort((a, b) => a - b);
    const ok = this.samples.filter((x) => !x.error).map((x) => x.ms).sort((a, b) => a - b);
    const errors = this.samples.filter((x) => x.error).length;
    const shed = this.samples.filter((x) => x.shed).length;
    const writes = this.samples.filter((x) => x.cls === "write" && !x.error).map((x) => x.ms).sort((a, b) => a - b);
    const stat = this.samples.filter((x) => x.cls === "static" && !x.error).map((x) => x.ms).sort((a, b) => a - b);
    let bName: string | null = null;
    let bUtil = 0;
    for (const u of this.units.values()) {
      if (!u.up || !Number.isFinite(u.capacity) || u.capacity <= 0) continue;
      const util = u.load / u.capacity;
      if (util > bUtil) {
        bUtil = util;
        bName = u.node;
      }
    }
    const cap = this.workerCapacity();
    const hasJobs = this.jobPaths.length > 0;
    const n = this.samples.length;
    return {
      rps: this.effectiveRps(),
      p50: Math.round(percentile(ok.length ? ok : all, 0.5)),
      p99: Math.round(percentile(all, 0.99)),
      errorRate: n ? errors / n : 0,
      shedRate: n ? shed / n : 0,
      costPerMonth: this.cost(),
      bottleneck: bUtil >= 0.7 ? bName : null,
      bottleneckUtil: bUtil,
      writeP50: Math.round(percentile(writes, 0.5)),
      staticP50: Math.round(percentile(stat, 0.5)),
      queueBacklog: Math.round(this.queueBacklog),
      queueDelayS: hasJobs ? (cap > 0 ? this.queueBacklog / cap : this.queueBacklog > 0 ? Infinity : 0) : 0,
      spike: this.spikeFrom != null && this.t - this.spikeFrom < 15,
    };
  }

  nodeCost(n: DesignNode): number {
    const s = n.settings;
    switch (n.kind) {
      case "client": return 0;
      case "cdn": return SPEC.cdn.cost;
      case "gateway": return SPEC.gateway.cost * s.instances;
      case "lb": return SPEC.lb.cost * s.instances;
      case "service": return SPEC.service[s.size].cost * s.instances;
      case "cache": return SPEC.cache.cost * s.instances;
      case "db": return SPEC.db.cost * s.shards * (1 + s.replicas);
      case "storage": return SPEC.storage.cost;
      case "queue": return SPEC.queue.cost * s.instances;
      case "workers": return SPEC.workers.cost * s.instances;
    }
  }

  cost(): number {
    return this.design.nodes.reduce((sum, n) => sum + this.nodeCost(n), 0);
  }

  snapshot(): ArchSnapshot {
    const m = this.metrics();
    const nodes: NodeView[] = this.design.nodes.map((n) => this.nodeView(n, m));
    const c = this.challenge;
    return {
      t: this.t,
      nodes,
      edges: this.design.edges.map(([from, to]) => ({ from, to })),
      metrics: m,
      warnings: this.warnings(),
      banner: this.banner(m),
      template: this.templateId,
      challenge: c
        ? { id: c.id, title: c.title, goal: c.goal, hint: c.hint, win: c.win, instant: c.instant, holdS: c.holdS, budget: c.budget, won: this.won, hold: this.hold, failMsg: this.failMsg }
        : null,
      completed: [...this.done],
    };
  }

  private nodeView(n: DesignNode, m: ArchMetrics): NodeView {
    const r = this.rtOf(n.id);
    const mine = [...this.units.values()].filter((u) => u.node === n.id);
    let util = 0;
    let load = 0;
    let lat = 0;
    for (const u of mine) {
      if (u.up && Number.isFinite(u.capacity) && u.capacity > 0) util = Math.max(util, u.load / u.capacity);
      load += u.load;
      lat = Math.max(lat, u.up ? u.latencyMs : 0);
    }
    if (n.kind === "client") load = m.rps;
    const s = n.settings;
    const hit = n.kind === "cache" || n.kind === "cdn" ? this.hitRatio(n) : 0;
    const detail =
      n.kind === "client" ? `${Math.round(m.rps).toLocaleString("en-US")} req/s${s.staticRatio ? ` · ${Math.round(s.staticRatio * 100)}% files` : ""}` :
      n.kind === "service" ? `${s.instances} × ${s.size}${s.slowWork ? " · emails" : ""}` :
      n.kind === "cache" || n.kind === "cdn" ? `hit ${Math.round(hit * 100)}%${r.warmFrom != null ? " · warming" : ""}` :
      n.kind === "db" ? `${s.shards > 1 ? `${s.shards} shards · ` : ""}${s.replicas} replica${s.replicas === 1 ? "" : "s"}${r.promoted.size ? " · rebuilding one" : ""}` :
      n.kind === "queue" ? `backlog ${Math.round(this.queueBacklog)}` :
      n.kind === "workers" ? `${s.instances} × ${SPEC.workers.rate}/s` :
      n.kind === "gateway" && s.rateLimit > 0 ? `limit ${s.rateLimit.toLocaleString("en-US")}/s` :
      (n.kind === "lb" || n.kind === "gateway") && s.instances > 1 ? "standby pair" : "";
    const units: UnitView[] =
      n.kind === "service" || n.kind === "db"
        ? mine.map((u) => ({ id: u.id, label: u.label, util: u.up && u.capacity > 0 ? u.load / u.capacity : 0, up: u.up, role: u.role }))
        : [];
    if (n.kind === "db") {
      for (const [sh] of r.primaryDown) {
        const pu = units.find((u) => u.id === `${n.id}/${sh}/p`);
        if (pu) pu.role = s.replicas > 0 ? "promoting" : "failed";
      }
    }
    return {
      id: n.id,
      kind: n.kind,
      name: n.name,
      lane: KINDS[n.kind].lane,
      settings: { ...s },
      util,
      load,
      latencyMs: lat,
      units,
      detail,
      cost: this.nodeCost(n),
      down: n.kind === "service" ? mine.every((u) => !u.up) : n.kind === "db" ? r.primaryDown.size > 0 && s.replicas === 0 : r.downAt != null && s.instances < 2,
      slow: r.slow,
      bottleneck: m.bottleneck === n.id,
    };
  }

  warnings(): Warning[] {
    const out = this.spofs();
    if (this.paths.some((p) => p.unrouted && p.prob > 0)) out.unshift({ node: null, level: "bad", text: "Some requests have nowhere to go. Connect Users to a load balancer or a service." });
    for (const n of this.design.nodes) {
      if (n.kind === "service" && n.settings.slowWork && !this.outbound(n.id).some((x) => this.node(x)?.kind === "queue")) {
        out.push({ node: n.id, level: "warn", text: `${n.name} sends emails inside the request: every write waits 300 ms. Add a queue and workers.` });
      }
      if (n.kind === "queue" && !this.outbound(n.id).length) out.push({ node: n.id, level: "bad", text: `${n.name} has no workers: jobs pile up forever.` });
      if (n.kind !== "client" && !this.inbound(n.id).length) out.push({ node: n.id, level: "warn", text: `Nothing sends traffic to ${n.name}. Link it from the inspector.` });
    }
    const svc = this.design.nodes.filter((n) => n.kind === "service" && n.settings.instances > 1);
    for (const s of svc) {
      if (!this.inbound(s.id).some((x) => this.node(x)?.kind === "lb")) out.push({ node: s.id, level: "warn", text: `${s.name} has ${s.settings.instances} servers but no load balancer: a crashed one keeps getting traffic.` });
    }
    return out;
  }

  private banner(m: ArchMetrics): string | null {
    for (const n of this.design.nodes) {
      const r = this.rtOf(n.id);
      if (n.kind === "db" && r.primaryDown.size) return n.settings.replicas > 0 ? `${n.name} primary failed · promoting a replica` : `${n.name} primary is down`;
      if (n.kind === "service") {
        for (const [i, at] of r.crashed) {
          if (this.t - at < SPEC.lb.healthCheckS && this.inbound(n.id).some((x) => this.node(x)?.kind === "lb")) return `${n.name} #${i + 1} crashed · the load balancer hasn't noticed yet`;
        }
      }
      if ((n.kind === "cache" || n.kind === "cdn") && r.warmFrom != null) return `${n.name} is cold · misses go to the origin`;
    }
    if (m.spike) return "Traffic spike · 3× normal load";
    return null;
  }

  structureKey(): string {
    const nodes = this.design.nodes.map((n) => {
      const r = this.rtOf(n.id);
      return `${n.id}:${n.kind}:${n.name}:${n.settings.instances}:${n.settings.replicas}:${n.settings.shards}:${r.promoted.size}`;
    });
    return `${nodes.join("|")}#${this.design.edges.map(([a, b]) => `${a}>${b}`).join(",")}#${this.challenge?.id ?? ""}`;
  }

  drainEvents(): LabEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  drainFlows(): LabFlow[] {
    const f = this.flows;
    this.flows = [];
    return f;
  }

  describe(): string {
    const m = this.metrics();
    const parts = [`${Math.round(m.rps).toLocaleString("en-US")} requests a second through ${this.design.nodes.length - 1} component${this.design.nodes.length === 2 ? "" : "s"}`];
    parts.push(`p50 ${m.p50} ms, p99 ${m.p99} ms, ${(m.errorRate * 100).toFixed(m.errorRate > 0 && m.errorRate < 0.1 ? 1 : 0)}% errors, ${money(m.costPerMonth)} a month`);
    if (m.bottleneck) parts.push(`busiest: ${this.name(m.bottleneck)} at ${Math.round(m.bottleneckUtil * 100)}%`);
    const sp = this.spofs().filter((w) => w.level === "bad").length;
    if (sp) parts.push(`${sp} single point${sp === 1 ? "" : "s"} of failure`);
    return parts.join("; ") + ".";
  }

  /* ---------------- small helpers ---------------- */
  private rtOf(id: string): NodeRuntime {
    let r = this.rt.get(id);
    if (!r) {
      r = freshRuntime();
      this.rt.set(id, r);
    }
    return r;
  }

  private name(id: string): string {
    return this.node(id)?.name ?? id;
  }

  private hasEdge(a: string, b: string): boolean {
    return this.design.edges.some(([x, y]) => x === a && y === b);
  }

  outbound(id: string): string[] {
    return this.design.edges.filter(([a]) => a === id).map(([, b]) => b);
  }

  inbound(id: string): string[] {
    return this.design.edges.filter(([, b]) => b === id).map(([a]) => a);
  }

  private ofKind(kind: NodeKind): DesignNode[] {
    return this.design.nodes.filter((n) => n.kind === kind);
  }

  /** Sensible default links for a freshly added component, so "+ Cache" just works. */
  private autoWire(n: DesignNode): void {
    const link = (a: string, b: string) => {
      if (this.canConnect(a, b) === null && !this.hasEdge(a, b)) this.design.edges.push([a, b]);
    };
    const unlink = (a: string, b: string) => {
      this.design.edges = this.design.edges.filter(([x, y]) => !(x === a && y === b));
    };
    const services = this.ofKind("service").filter((s) => s.id !== n.id);
    switch (n.kind) {
      case "lb":
      case "gateway": {
        // insert in front of whatever the upstream callers currently reach
        const targets = n.kind === "lb" ? services : [...this.ofKind("lb"), ...services].filter((x) => x.id !== n.id);
        const upstreamKinds: NodeKind[] = n.kind === "lb" ? ["client", "cdn", "gateway"] : ["client", "cdn"];
        const callers = this.design.nodes.filter((x) => upstreamKinds.includes(x.kind) && x.id !== n.id);
        const direct = targets.filter((t) => n.kind === "lb" || !this.inbound(t.id).some((x) => this.node(x)?.kind === "lb"));
        for (const c of callers) {
          const reached = direct.filter((t) => this.hasEdge(c.id, t.id));
          if (!reached.length) continue;
          for (const t of reached) unlink(c.id, t.id);
          link(c.id, n.id);
        }
        for (const t of direct) link(n.id, t.id);
        if (!this.inbound(n.id).length) {
          const client = this.ofKind("client")[0];
          if (client) link(client.id, n.id);
        }
        break;
      }
      case "service": {
        const front = this.ofKind("lb")[0] ?? this.ofKind("gateway")[0] ?? this.ofKind("client")[0];
        if (front) link(front.id, n.id);
        for (const k of ["cache", "db", "queue", "storage"] as const) for (const d of this.ofKind(k)) link(n.id, d.id);
        break;
      }
      case "cache":
      case "db":
      case "storage":
      case "queue":
        for (const s of services) link(s.id, n.id);
        if (n.kind === "queue") for (const w of this.ofKind("workers")) link(n.id, w.id);
        if (n.kind === "storage") for (const c of this.ofKind("cdn")) link(c.id, n.id);
        if (n.kind === "db" || n.kind === "storage") for (const w of this.ofKind("workers")) link(w.id, n.id);
        break;
      case "workers":
        for (const q of this.ofKind("queue")) link(q.id, n.id);
        break;
      case "cdn": {
        const client = this.ofKind("client")[0];
        if (client) link(client.id, n.id);
        for (const s of this.ofKind("storage")) link(n.id, s.id);
        if (!this.outbound(n.id).length) {
          const origin = this.ofKind("gateway")[0] ?? this.ofKind("lb")[0] ?? services[0];
          if (origin) link(n.id, origin.id);
        }
        break;
      }
      case "client":
        break;
    }
  }

  private cacheIsCritical(cacheId: string): boolean {
    // would the database run past capacity if this cache's hits all became misses?
    const cache = this.node(cacheId);
    if (!cache) return false;
    const rps = this.effectiveRps();
    let extra = 0;
    for (const p of this.paths) if (p.hit && p.steps.some((s) => s.node === cacheId)) extra += rps * p.prob;
    if (extra <= 0) return false;
    for (const svc of this.inbound(cacheId)) {
      const db = this.outbound(svc).map((x) => this.node(x)).find((x) => x?.kind === "db");
      if (!db) continue;
      let worst = 0;
      this.shardShares(db).forEach((share, sh) => {
        const { primary, replicas } = this.dbUnits(db.id, sh);
        const targets = replicas.length ? replicas : primary ? [primary] : [];
        for (const u of targets) worst = Math.max(worst, (u.load + (extra * share) / Math.max(1, targets.length)) / u.capacity);
      });
      if (worst > 1) return true;
    }
    return false;
  }

  private log(msg: string, level: LabEvent["level"]): void {
    this.events.push({ t: this.t, msg, level });
  }
}

function freshRuntime(): NodeRuntime {
  return { crashed: new Map(), downAt: null, slow: false, warmFrom: null, primaryDown: new Map(), promoted: new Map() };
}

/* ------------------------------------------------------------------ share links */
const KIND_LIST: readonly NodeKind[] = ["client", "cdn", "gateway", "lb", "service", "cache", "db", "storage", "queue", "workers"];

function sanitizeDesign(d: unknown): Design | null {
  if (!d || typeof d !== "object") return null;
  const raw = d as { nodes?: unknown; edges?: unknown };
  if (!Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) return null;
  const nodes: DesignNode[] = [];
  const counts = new Map<NodeKind, number>();
  for (const x of raw.nodes.slice(0, 14)) {
    if (!x || typeof x !== "object") continue;
    const o = x as { id?: unknown; kind?: unknown; name?: unknown; settings?: unknown };
    if (typeof o.id !== "string" || !/^[a-z0-9-]{1,24}$/.test(o.id)) continue;
    if (typeof o.kind !== "string" || !KIND_LIST.includes(o.kind as NodeKind)) continue;
    const kind = o.kind as NodeKind;
    if ((counts.get(kind) ?? 0) >= KINDS[kind].max || nodes.some((n) => n.id === o.id)) continue;
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
    const s = (o.settings && typeof o.settings === "object" ? o.settings : {}) as Record<string, unknown>;
    const num = (k: keyof NodeSettings) => (typeof s[k] === "number" && Number.isFinite(s[k]) ? (s[k] as number) : (DEFAULT_SETTINGS[k] as number));
    const settings = normaliseSettings(kind, {
      ...DEFAULT_SETTINGS,
      ...defaultsFor(kind),
      rps: num("rps"),
      writeRatio: num("writeRatio"),
      staticRatio: num("staticRatio"),
      instances: num("instances"),
      size: s.size === "large" ? "large" : "small",
      slowWork: s.slowWork === true,
      hitRatio: num("hitRatio"),
      replicas: num("replicas"),
      shards: num("shards"),
      hotShard: s.hotShard === true,
      rateLimit: num("rateLimit"),
    });
    const name = typeof o.name === "string" && o.name.trim() ? o.name.trim().slice(0, 18) : KINDS[kind].label;
    nodes.push({ id: o.id, kind, name, settings });
  }
  if (!nodes.some((n) => n.kind === "client")) return null;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges: Array<[string, string]> = [];
  for (const e of raw.edges.slice(0, 60)) {
    if (!Array.isArray(e) || e.length !== 2) continue;
    const [a, b] = e;
    if (typeof a !== "string" || typeof b !== "string") continue;
    const na = byId.get(a);
    const nb = byId.get(b);
    if (!na || !nb || a === b || !ALLOWED[na.kind].includes(nb.kind)) continue;
    if (!edges.some(([x, y]) => x === a && y === b)) edges.push([a, b]);
  }
  return { nodes, edges };
}

/** Compact, URL-safe encoding of a design for share links. */
export function encodeDesign(d: Design): string {
  const json = JSON.stringify(d);
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeDesign(s: string): Design | null {
  try {
    const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return sanitizeDesign(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return null;
  }
}
