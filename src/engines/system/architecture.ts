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
import { diagnose, type Diagnosis, type GoalState } from "./architecture-diagnosis.ts";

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
  /** gateway: max requests/s from any one client (0 = no limit) */
  perClient: number;
  /** client: extra requests per second from one noisy client */
  noisy: number;
  /** lb: how it picks a server */
  algo: "round-robin" | "least";
  /** service/workers: zones the instances are spread over (1–3); db: 1 = replicas next to the primary, 2 = in other zones */
  zones: number;
  /** service: autoscaling adds servers to stay under this utilisation (0 = off) */
  target: number;
  /** db: for a few seconds after a user writes, their reads go to the primary */
  readOwn: boolean;
  /** db: how a key finds its shard */
  placement: "mod" | "ring";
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
  /** Autoscaling: seconds above the target before it reacts, and seconds a new server needs to start. */
  autoscale: { noticeS: 2, bootS: 6, downS: 8, max: 8 },
} as const;

const DEFAULT_SETTINGS: NodeSettings = {
  rps: 100, writeRatio: 0.1, staticRatio: 0, instances: 1, size: "small", slowWork: false,
  hitRatio: 0.8, replicas: 0, shards: 1, hotShard: false, rateLimit: 0, perClient: 0, noisy: 0,
  algo: "round-robin", zones: 1, target: 0, readOwn: false, placement: "mod",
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
  slow: boolean;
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
  /** Of the reads that come right after a user's own write, the share that miss it, 0–1. */
  staleRate: number;
  /** Requests a second from the noisy client, and the share of them turned away. */
  noisyRps: number;
  noisyShed: number;
}

/** One request of a class, stage by stage, at today's average speed. */
export interface TraceStep {
  node: string;
  name: string;
  ms: number;
  /** Share of requests this stage drops, 0–1. */
  drop: number;
  note: string;
}

export interface Goal {
  label: string;
  ok: boolean;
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
  group?: string;
}

export interface ChallengeStatus extends ChallengeDef {
  won: boolean;
  hold: number;
  failMsg: string | null;
  goals: Goal[];
}

export interface ArchSnapshot {
  t: number;
  nodes: NodeView[];
  edges: Array<{ from: string; to: string }>;
  metrics: ArchMetrics;
  warnings: Warning[];
  banner: string | null;
  diagnosis: Diagnosis;
  traces: Record<RequestClass, TraceStep[]>;
  zoneDown: boolean;
  /** Challenge with a daily rush: how the last one went. */
  lastRush: RushResult | null;
  template: TemplateId;
  challenge: ChallengeStatus | null;
  completed: string[];
}

export interface RushResult {
  errorRate: number;
  /** Average bill, with the rush as two hours of the day. */
  bill: number;
  /** What was overloaded at the worst moment. */
  culprit: string | null;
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
    perClient: clamp(Math.round(s.perClient), 0, 50000),
    noisy: clamp(Math.round(s.noisy), 0, 50000),
    zones: clamp(Math.round(s.zones), 1, kind === "db" ? 2 : 3),
    target: s.target <= 0 ? 0 : clamp(s.target, 0.3, 0.95),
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
  /** What a new service starts with, e.g. slow work inside the request. */
  service?: Partial<NodeSettings>;
  /** Something already broken when the challenge starts. */
  begin?: (lab: ArchitectureLab) => void;
  /** A daily rush: traffic multiplier at second t of each cycle. */
  rush?: boolean;
  /** Separate goals, shown as a checklist. All must hold. */
  goals?: (lab: ArchitectureLab, m: ArchMetrics) => Goal[];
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
  {
    id: "one-slow", group: "Traffic and zones",
    title: "One slow server",
    goal: "One of four servers is five times slower, but still passes its health check. Get errors under 1% for 10 seconds without adding servers or restarting it.",
    hint: "The load balancer takes turns, so the slow server gets as many requests as the others. Look at the load balancer's settings.",
    win: "Least connections sends work to whoever has the least in flight, so a slow server gets less of it by itself. Restarting would have worked too, until the next slow server.",
    instant: false, holdS: 10, budget: 560,
    template: "three-tier",
    tweak: (d) => {
      setOn(d, "users", { rps: 480 });
      setOn(d, "api", { instances: 4 });
    },
    begin: (lab) => lab.toggleSlowInstance("api", 1),
    check: (lab, m) => lab.slowInstances() > 0 && lab.node("api")?.settings.instances === 4 && m.errorRate < 0.01,
  },
  {
    id: "noisy", group: "Traffic and zones",
    title: "One noisy client",
    goal: "One client's broken script sends 2,000 requests a second on top of 400 from customers. Keep customers' errors under 1% for 10 seconds, for at most $600 a month.",
    hint: "Buying servers for a broken script is expensive. Put an API gateway in front and limit requests per client. A limit for the whole site turns customers away too.",
    win: "Limit each client, not the whole site. The noisy one gets 429s in a few milliseconds, and nobody else notices.",
    instant: false, holdS: 10, budget: 600,
    template: "three-tier",
    tweak: (d) => setOn(d, "users", { rps: 400, noisy: 2000 }),
    check: (_lab, m) => m.noisyRps >= 2000 && m.errorRate < 0.01,
  },
  {
    id: "missing-comment", group: "Traffic and zones",
    title: "The missing comment",
    goal: "Users post a comment, reload, and it's gone. Make sure people always see their own writes, with errors under 1% and p99 under 300 ms for 10 seconds.",
    hint: "The reload reads from a replica that is a moment behind. Removing the replicas overloads the primary. Who really needs the newest data?",
    win: "Read your own writes: only the person who just wrote reads from the primary, for a few seconds. Everyone else keeps using the replicas.",
    instant: false, holdS: 10, budget: null,
    template: "three-tier",
    tweak: (d) => {
      setOn(d, "users", { rps: 900 });
      setOn(d, "api", { instances: 6 });
      setOn(d, "cache", { hitRatio: 0.3 });
      setOn(d, "db", { replicas: 2 });
    },
    check: (_lab, m) => m.staleRate === 0 && m.errorRate < 0.01 && m.p99 < 300,
  },
  {
    id: "add-shard", group: "Traffic and zones",
    title: "Add a shard to a live system",
    goal: "Three shards are 80% full and traffic keeps growing. Add a fourth while users keep working: errors must stay under 1% until the move is finished.",
    hint: "While keys move, the databases also do the copying. With hash % N, three quarters of the keys move. Change how keys are placed before you add the shard.",
    win: "With consistent hashing only a quarter of the keys moved, so the copying fitted into the spare capacity.",
    instant: false, holdS: 3, budget: null,
    template: "three-tier",
    tweak: (d) => {
      setOn(d, "users", { rps: 1600, writeRatio: 0.35 });
      setOn(d, "api", { instances: 5, size: "large" });
      setOn(d, "cache", { hitRatio: 0.9 });
      setOn(d, "db", { shards: 3, replicas: 0 });
    },
    check: (lab) => lab.cleanReshard() && (lab.node("db")?.settings.shards ?? 0) > 3,
  },
  {
    id: "lose-zone", group: "Traffic and zones",
    title: "Lose a whole zone",
    goal: "Everything runs in zone A. Change the design so that you can press “Lose zone A” and still have errors under 1% for 8 seconds, once failover is done.",
    hint: "Spread the servers over three zones, with enough of them that two zones can carry everything. The load balancer needs a partner, and the database a replica in another zone.",
    win: "The capacity was already running when the zone went dark. Nothing had to start, so nothing could be late.",
    instant: false, holdS: 8, budget: null,
    template: "three-tier",
    tweak: (d) => setOn(d, "users", { rps: 500 }),
    check: (lab, m) => lab.zoneDownFor() > SPEC.db.failoverS + 1 && !lab.changedInTheDark() && m.errorRate < 0.01,
  },
  {
    id: "morning-rush", group: "Traffic and zones",
    title: "The morning rush",
    goal: "Every morning traffic triples within 20 seconds (a day takes a minute here). Get through one rush with errors under 2%, for at most $850 a month on average.",
    hint: "Servers for the peak all day cost too much. Turn on autoscaling, then look at when the new servers arrive. A lower target reacts earlier.",
    win: "Autoscaling is always late, so it needs room to be late in. Aiming for 60% busy buys the seconds that new servers need to start.",
    instant: true, holdS: 0, budget: null,
    template: "three-tier",
    rush: true,
    tweak: (d) => {
      setOn(d, "users", { rps: 800, writeRatio: 0.05 });
      setOn(d, "api", { instances: 3, size: "large" });
      setOn(d, "cache", { hitRatio: 0.9 });
    },
    check: (lab) => {
      const x = lab.rushResult();
      return x !== null && x.errorRate < 0.02 && x.bill <= 850;
    },
  },
  {
    id: "url-shortener", group: "Design it yourself",
    title: "Design: a URL shortener",
    goal: "Short links, 1,500 requests a second, 98% of them redirects. Start from nothing. Budget: $1,100 a month.",
    hint: "A redirect is one lookup by key and almost never changes: cache it. Writes are tiny. Then make every box survive losing a machine, then a zone.",
    win: "Read-heavy with tiny, unchanging rows: a cache does nearly all the work, and the database is mostly there to be safe. In the interview, the deep dive is how to generate the short code.",
    instant: false, holdS: 6, budget: 1100,
    template: "blank",
    tweak: (d) => setOn(d, "users", { rps: 1500, writeRatio: 0.02 }),
    goals: (lab, m) => caseGoals(lab, m, 150),
    check: (lab, m) => caseGoals(lab, m, 150).every((g) => g.ok),
  },
  {
    id: "news-feed", group: "Design it yourself",
    title: "Design: a news feed",
    goal: "3,000 requests a second: 60% are photos, and 10% of the rest are posts. Each post does slow work: it has to reach followers' feeds. Start from nothing. Budget: $1,400 a month.",
    hint: "Photos belong on a CDN with object storage. Let a queue and workers copy each post into the followers' feeds, outside the request.",
    win: "Photos never touch your servers, and posting is fast because the fan-out happens later. The deep dive: for a celebrity with millions of followers, fetch their posts when the feed is read instead.",
    instant: false, holdS: 6, budget: 1400,
    template: "blank",
    service: { slowWork: true },
    tweak: (d) => setOn(d, "users", { rps: 3000, writeRatio: 0.1, staticRatio: 0.6 }),
    goals: (lab, m) => [...caseGoals(lab, m, 250), ...asyncGoals(lab, m)],
    check: (lab, m) => [...caseGoals(lab, m, 250), ...asyncGoals(lab, m)].every((g) => g.ok),
  },
  {
    id: "notifications", group: "Design it yourself",
    title: "Design: a notification service",
    goal: "400 requests a second, 40% of them “notify this user”. Sending takes 300 ms at an outside provider. Start from nothing. Budget: $1,000 a month.",
    hint: "Accept the request, save it, put it on a queue, answer. Workers talk to the slow provider. Writes are most of the database's work here.",
    win: "The API only promises to send; the queue keeps the promise. The deep dive: retries, a dead-letter queue, and an ID per notification so that nobody is notified twice.",
    instant: false, holdS: 6, budget: 1000,
    template: "blank",
    service: { slowWork: true },
    tweak: (d) => setOn(d, "users", { rps: 400, writeRatio: 0.4 }),
    goals: (lab, m) => [...caseGoals(lab, m, 250), ...asyncGoals(lab, m)],
    check: (lab, m) => [...caseGoals(lab, m, 250), ...asyncGoals(lab, m)].every((g) => g.ok),
  },
];

/** What every "design it" challenge asks for. */
function caseGoals(lab: ArchitectureLab, m: ArchMetrics, p99: number): Goal[] {
  return [
    { label: "Errors under 1%", ok: m.errorRate < 0.01 && lab.hasDatabase() },
    { label: `p99 under ${p99} ms`, ok: m.p99 < p99 },
    { label: "Data is saved in a database", ok: lab.hasDatabase() },
    { label: "No single point of failure", ok: lab.hasDatabase() && lab.spofs().length === 0 },
    { label: "Survives losing a zone", ok: lab.hasDatabase() && lab.spofs().length === 0 && lab.zoneRisks().length === 0 },
  ];
}
function asyncGoals(lab: ArchitectureLab, m: ArchMetrics): Goal[] {
  return [{ label: "Slow work happens outside the request, within 5 s", ok: lab.hasQueue() && lab.hasWorkers() && m.queueDelayS < 5 }];
}

export const CHALLENGES: ReadonlyArray<ChallengeDef> = CHALLENGE_SPECS.map(
  ({ id, title, goal, hint, win, instant, holdS, budget, group }) => ({ id, title, goal, hint, win, instant, holdS, budget, group: group ?? "Scale and survive" }),
);

/** The rush challenge squeezes a day into this many seconds. */
const RUSH_S = 60;
function rushAt(t: number): number {
  const x = t % RUSH_S;
  return x < 8 ? 1 : x < 28 ? 1 + (2 * (x - 8)) / 20 : x < 42 ? 3 : x < 48 ? 3 - (x - 42) / 3 : 1;
}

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
  noisy: boolean;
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
  /** Service instances that are slow but alive. */
  slowInst: Set<number>;
  /** Autoscaling: servers added, when the next ones are ready, and since when it's too busy / too idle. */
  extra: number;
  booting: number[];
  busySince: number | null;
  idleSince: number | null;
  /** db: keys are being copied to new shards. */
  reshard: { from: number; at: number; dur: number; moved: number; maxErr: number } | null;
  /** db: the last finished move grew the cluster without errors. */
  reshardClean: boolean;
}

/* ------------------------------------------------------------------ engine */
export interface ArchOptions {
  random?: () => number;
  /** Told about every sampled request, as it finishes. */
  onRequest?: (r: { t: number; ms: number; error: boolean; noisy: boolean; cls: RequestClass }) => void;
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
  private zoneDownAt: number | null = null;
  /** The design was changed while zone A was dark: that isn't surviving it. */
  private touchedInDark = false;
  private rushAcc = freshRush();
  private lastRush: RushResult | null = null;
  /** When the current day started. */
  private dayFrom = 0;

  private readonly onRequest: ArchOptions["onRequest"];

  constructor(options?: ArchOptions) {
    this.onRequest = options?.onRequest;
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
    this.zoneDownAt = null;
    this.touchedInDark = false;
    this.rushAcc = freshRush();
    this.lastRush = null;
    this.dayFrom = 0;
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
    spec.begin?.(this);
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
    const n: DesignNode = { id, kind, name, settings: normaliseSettings(kind, { ...DEFAULT_SETTINGS, ...defaultsFor(kind), ...(kind === "service" ? this.challenge?.service : {}) }) };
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
    // the traffic is the problem to solve, so a running challenge keeps it
    if (n.kind === "client" && this.challenge && !this.won) return;
    if (this.zoneDownAt != null) this.touchedInDark = true;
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
    if (n.kind === "db" && n.settings.shards !== before.shards) {
      const r = this.rtOf(id);
      r.reshard = null;
      r.reshardClean = false;
      if (n.settings.shards > before.shards && this.t > 1) {
        const moved = movedOnReshard(n.settings.placement, before.shards, n.settings.shards);
        r.reshard = { from: before.shards, at: this.t, dur: 4 + moved * 16, moved, maxErr: 0 };
        this.log(`${n.name}: moving ${Math.round(moved * 100)}% of the keys to the new layout`, "warn");
      }
    }
    this.newDay();
    if (n.kind === "service" && n.settings.target === 0) {
      const r = this.rtOf(id);
      r.extra = 0;
      r.booting = [];
    }
    this.rebuild();
  }

  /** In the rush challenge every change starts a fresh day, so a result always belongs to one design. */
  private newDay(): void {
    if (!this.challenge?.rush || this.won) return;
    this.dayFrom = this.t;
    this.rushAcc = freshRush();
    this.lastRush = null;
    this.samples = [];
    for (const n of this.design.nodes) {
      const r = this.rtOf(n.id);
      r.extra = 0;
      r.booting = [];
      r.busySince = null;
      r.idleSince = null;
    }
    for (const u of this.units.values()) u.backlog = 0;
  }

  /** Servers running or crashed: the configured ones plus what autoscaling added. */
  instancesOf(n: DesignNode): number {
    return n.kind === "service" ? Math.min(SPEC.autoscale.max, n.settings.instances + this.rtOf(n.id).extra) : n.settings.instances;
  }

  /** When instance i went down (by itself or with its zone), or undefined while it's up. */
  private instDown(n: DesignNode, i: number): number | undefined {
    const at = this.rtOf(n.id).crashed.get(i);
    if (at != null) return at;
    return this.zoneDownAt != null && i % n.settings.zones === 0 ? this.zoneDownAt : undefined;
  }

  /** Load balancers, gateways, caches and queues: down when their only machine is. */
  private nodeDown(n: DesignNode): boolean {
    if (n.settings.instances > 1) return false;
    return this.rtOf(n.id).downAt != null || (this.zoneDownAt != null && ZONAL.includes(n.kind));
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
      if (this.zoneDownAt != null && r.primaryDown.size) {
        this.log(`${n.name}: the primary is in the dark zone, so it can’t start`, "bad");
        return;
      }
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

  /** One server of a service becomes five times slower, but stays up. */
  toggleSlowInstance(id: string, i: number): void {
    const n = this.node(id);
    if (!n || n.kind !== "service" || i >= this.instancesOf(n)) return;
    const r = this.rtOf(id);
    if (r.slowInst.delete(i)) this.log(`${n.name} #${i + 1} is healthy again`, "ok");
    else {
      r.slowInst.add(i);
      this.log(`${n.name} #${i + 1} is five times slower, but still passes its health check`, "warn");
    }
    this.rebuild();
  }

  /** Zone A goes dark: every machine placed there stops. */
  loseZone(): void {
    if (this.zoneDownAt != null) return;
    this.zoneDownAt = this.t;
    this.touchedInDark = false;
    this.log("Zone A is dark: every machine in it has stopped", "bad");
    for (const n of this.design.nodes) {
      if (n.kind !== "db") continue;
      const r = this.rtOf(n.id);
      for (let sh = 0; sh < n.settings.shards; sh++) {
        r.primaryDown.set(sh, this.t);
        r.promoted.delete(sh);
      }
    }
    this.rebuild();
  }

  restoreZone(): void {
    if (this.zoneDownAt == null) return;
    this.zoneDownAt = null;
    for (const n of this.design.nodes) {
      const r = this.rtOf(n.id);
      if (n.kind === "db") r.primaryDown.clear();
      if (n.kind === "cache" && n.settings.instances < 2) r.warmFrom = this.t;
    }
    this.log("Zone A is back", "ok");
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
      for (let i = 0; i < this.instancesOf(node); i++) {
        const at = this.instDown(node, i);
        if (at != null && this.t - at >= SPEC.lb.healthCheckS) n++;
      }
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

  hasDatabase(): boolean {
    return this.paths.some((p) => p.steps.some((s) => s.op === "write"));
  }

  hasWorkers(): boolean {
    return this.jobPaths.some((j) => j.steps[2]);
  }

  slowInstances(): number {
    return this.design.nodes.reduce((a, n) => a + (n.kind === "service" ? this.rtOf(n.id).slowInst.size : 0), 0);
  }

  /** The running challenge, for the diagnosis. */
  goalState(): GoalState | null {
    const c = this.challenge;
    return c ? { id: c.id, won: this.won, win: c.win, passing: this.hold > 0, holdS: c.holdS, budget: c.budget, needsDb: c.goals != null } : null;
  }

  /** Slow jobs per second that go through a queue. */
  slowWorkRate(): number {
    return this.jobPaths.reduce((a, j) => a + j.rate, 0);
  }

  /** Writes per second that reach a database, jobs included (at half the work). */
  dbWriteRate(id: string): number {
    const rps = this.effectiveRps() * this.gatePass().all;
    let w = 0;
    for (const p of this.paths) if (p.steps.some((s) => s.node === id && s.op === "write")) w += rps * p.prob;
    for (const j of this.jobPaths) if (j.steps[3] === id) w += j.rate * 0.5;
    return w;
  }

  replicaLagOf(id: string): number {
    const n = this.node(id);
    return n ? this.replicaLag(n) : 0;
  }

  zoneDark(): boolean {
    return this.zoneDownAt != null;
  }

  changedInTheDark(): boolean {
    return this.zoneDownAt != null && this.touchedInDark;
  }

  zoneDownFor(): number {
    return this.zoneDownAt == null ? 0 : this.t - this.zoneDownAt;
  }

  /** A shard was added and all its keys moved without errors. */
  cleanReshard(): boolean {
    return this.design.nodes.some((n) => n.kind === "db" && this.rtOf(n.id).reshardClean);
  }

  resharding(id: string): { moved: number; left: number } | null {
    const x = this.rtOf(id).reshard;
    return x ? { moved: x.moved, left: 1 - clamp((this.t - x.at) / x.dur, 0, 1) } : null;
  }

  rushResult(): RushResult | null {
    return this.lastRush;
  }

  /** What would break if zone A went dark. Only worth fixing once single machines aren't a problem. */
  zoneRisks(): Warning[] {
    const out: Warning[] = [];
    const onPath = new Set<string>();
    for (const p of this.paths) if (p.prob > 0) for (const s of p.steps) onPath.add(s.node);
    for (const j of this.jobPaths) for (const s of j.steps) onPath.add(s);
    for (const n of this.design.nodes) {
      if (!onPath.has(n.id)) continue;
      const s = n.settings;
      if (n.kind === "db" && s.zones < 2) out.push({ node: n.id, level: "warn", text: `${n.name} keeps its replicas in the same zone as the primary. Put them in another zone.` });
      if (n.kind !== "service" && n.kind !== "workers") continue;
      const count = this.instancesOf(n);
      if (count < 2) {
        out.push({ node: n.id, level: "warn", text: `${n.name} is one machine in one zone. Run more, spread over zones.` });
        continue;
      }
      if (s.zones < 2) {
        out.push({ node: n.id, level: "warn", text: `All of ${n.name}’s machines are in one zone. If it goes dark, they all stop. Spread them over 2 or 3 zones.` });
        continue;
      }
      // jobs wait in the queue until the zone is back, so fewer workers are fine for a while
      if (n.kind === "workers") continue;
      const left = count - Math.ceil(count / s.zones);
      const units = [...this.units.values()].filter((u) => u.node === n.id);
      const load = units.reduce((a, u) => a + u.load, 0);
      const each = SPEC.service[s.size].capacity;
      const busy = left > 0 ? load / (left * each) : 2;
      if (busy > 0.95) out.push({ node: n.id, level: "warn", text: `If zone A goes dark, ${left} of ${n.name}’s ${count} servers are left and need to do ${Math.round(busy * 100)}% of what they can. Run more of them${s.zones < 3 ? ", or use 3 zones" : ""}.` });
    }
    return out;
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
      const r = this.sampleRequest();
      this.samples.push(r);
      this.onRequest?.(r);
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
        // a replica in the dark zone can't take over
        const alive = this.zoneDownAt == null || n.settings.zones > 1;
        if (n.settings.replicas > 0 && alive && this.t - at >= SPEC.db.failoverS) {
          r.primaryDown.delete(sh);
          r.promoted.set(sh, this.t);
          this.log(`${n.name}: a replica was promoted to primary${n.settings.shards > 1 ? ` (shard ${sh + 1})` : ""} · writes work again`, "ok");
          this.rebuild();
        }
      }
      for (const [sh, at] of [...r.promoted]) {
        if (this.t - at >= SPEC.db.rebuildS && this.zoneDownAt == null) {
          r.promoted.delete(sh);
          this.log(`${n.name}: the lost replica has been rebuilt`, "info");
          this.rebuild();
        }
      }
    }
    for (const n of this.design.nodes) {
      if (n.kind === "service") this.autoscale(n);
      const x = this.rtOf(n.id).reshard;
      if (x) {
        if (this.t - x.at > 1) for (const u of this.units.values()) if (u.node === n.id) x.maxErr = Math.max(x.maxErr, u.dropFrac);
        if (this.t - x.at >= x.dur) {
          const r = this.rtOf(n.id);
          r.reshard = null;
          r.reshardClean = x.maxErr < 0.01;
          this.log(`${n.name}: all keys are in place${r.reshardClean ? "" : ", but requests failed while they moved"}`, r.reshardClean ? "ok" : "bad");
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

  private autoscale(n: DesignNode): void {
    const { target, instances } = n.settings;
    const r = this.rtOf(n.id);
    if (target <= 0) return;
    const { noticeS, bootS, downS, max } = SPEC.autoscale;
    const ready = r.booting.filter((at) => at <= this.t).length;
    if (ready) {
      r.booting = r.booting.filter((at) => at > this.t);
      r.extra = Math.min(max - instances, r.extra + ready);
      this.log(`${n.name}: ${ready} new server${ready === 1 ? "" : "s"} started`, "ok");
      this.rebuild();
    }
    const live = this.routedInstances(n.id).filter((u) => u.up);
    const load = [...this.units.values()].filter((u) => u.node === n.id).reduce((a, u) => a + u.load, 0);
    const each = SPEC.service[n.settings.size].capacity;
    const util = live.length ? load / (live.length * each) : 2;
    r.busySince = util > target * 1.02 ? (r.busySince ?? this.t) : null;
    r.idleSince = util < target * 0.7 ? (r.idleSince ?? this.t) : null;
    if (r.busySince != null && this.t - r.busySince >= noticeS) {
      const want = Math.ceil(load / each / target) - live.length - r.booting.length;
      const add = Math.min(want, max - this.instancesOf(n) - r.booting.length);
      for (let i = 0; i < add; i++) r.booting.push(this.t + bootS);
      if (add > 0) this.log(`${n.name} is ${Math.round(util * 100)}% busy: starting ${add} more server${add === 1 ? "" : "s"} (${bootS} s)`, "info");
      r.busySince = this.t;
    }
    if (r.idleSince != null && this.t - r.idleSince >= downS && r.extra > 0) {
      r.extra--;
      r.idleSince = this.t - downS + 2;
      this.log(`${n.name} is quiet: stopped one server`, "info");
      this.rebuild();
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
      const nodeUp = !this.nodeDown(n);
      const dbDark = n.kind === "db" && this.zoneDownAt != null && s.zones < 2;
      switch (n.kind) {
        case "client":
          break;
        case "service": {
          const spec = SPEC.service[s.size];
          for (let i = 0; i < this.instancesOf(n); i++) {
            const k = slow * (r.slowInst.has(i) ? 5 : 1);
            add({ id: `${n.id}#${i}`, node: n.id, label: `#${i + 1}`, role: "instance", capacity: spec.capacity / k, baseMs: SPEC.service.baseMs * k, up: this.instDown(n, i) == null });
          }
          break;
        }
        case "workers": {
          let up = 0;
          for (let i = 0; i < s.instances; i++) if (this.instDown(n, i) == null) up++;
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
              add({ id: `${n.id}/${sh}/r${k}`, node: n.id, label: s.shards > 1 ? `S${sh + 1} replica ${k + 1}` : `Replica ${k + 1}`, role: dbDark ? "failed" : "replica", capacity: SPEC.db.capacity / slow, baseMs: SPEC.db.readMs * slow, up: !dbDark });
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
    if (n.kind === "cache" ? this.nodeDown(n) : r.downAt != null) return 0;
    if (r.warmFrom == null) return n.settings.hitRatio;
    return n.settings.hitRatio * clamp((this.t - r.warmFrom) / SPEC.cache.warmupS, 0, 1);
  }

  /* ---------------- loads, latency, drops ---------------- */
  private effectiveRps(): number {
    const c = this.design.nodes.find((n) => n.kind === "client");
    if (!c) return 0;
    return this.customerRps() + c.settings.noisy;
  }

  /** Everyone except the noisy client. */
  private customerRps(): number {
    const c = this.design.nodes.find((n) => n.kind === "client");
    if (!c) return 0;
    const spike = this.spikeFrom != null && this.t - this.spikeFrom < 15;
    return c.settings.rps * (spike ? 3 : 1) * (this.challenge?.rush ? rushAt(this.t - this.dayFrom) : 1);
  }

  /** How a load balancer splits a service's traffic: equal turns, or by how much each server can take. */
  private weights(serviceId: string, inst: Unit[]): number[] {
    const least = this.inbound(serviceId).some((x) => {
      const lb = this.node(x);
      return lb?.kind === "lb" && lb.settings.algo === "least";
    });
    const total = inst.reduce((a, u) => a + u.capacity, 0);
    return inst.map((u) => (least && total > 0 ? u.capacity / total : 1 / inst.length));
  }

  /** Share of database reads that go to the primary because the user just wrote. */
  private ownReadShare(db: DesignNode): number {
    const c = this.design.nodes.find((n) => n.kind === "client");
    return db.settings.readOwn && db.settings.replicas > 0 ? Math.min(0.5, (c?.settings.writeRatio ?? 0) * 2) : 0;
  }

  /** Units a service sends traffic to: crashed ones count until a load balancer's health check notices. */
  private routedInstances(serviceId: string): Unit[] {
    const n = this.node(serviceId);
    if (!n) return [];
    const behindLb = this.inbound(serviceId).some((x) => this.node(x)?.kind === "lb");
    const out: Unit[] = [];
    for (let i = 0; i < this.instancesOf(n); i++) {
      const u = this.units.get(`${serviceId}#${i}`);
      if (!u) continue;
      const at = this.instDown(n, i);
      // without a load balancer, clients keep hitting a dead instance (DNS round robin): it never leaves the pool
      if (at == null || !behindLb || this.t - at < SPEC.lb.healthCheckS) out.push(u);
    }
    return out;
  }

  private shardShares(db: DesignNode): number[] {
    const n = db.settings.shards;
    if (n === 1) return [1];
    const x = this.rtOf(db.id).reshard;
    if (x && !db.settings.hotShard) {
      const k = clamp((this.t - x.at) / x.dur, 0, 1);
      return Array.from({ length: n }, (_, i) => (i < x.from ? (1 - k) / x.from : 0) + k / n);
    }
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

  /** Share of requests the gateway lets through: from customers, from the noisy client, and overall. */
  private gatePass(): { good: number; noisy: number; all: number } {
    const gw = this.design.nodes.find((n) => n.kind === "gateway");
    const good = this.customerRps();
    const noisy = this.effectiveRps() - good;
    const onPath = gw && this.paths.some((p) => p.steps.some((s) => s.node === gw.id));
    if (!onPath || good + noisy <= 0) return { good: 1, noisy: 1, all: 1 };
    const { rateLimit, perClient } = gw.settings;
    const own = perClient > 0 && noisy > 0 ? Math.min(1, perClient / noisy) : 1;
    const left = good + noisy * own;
    const site = rateLimit > 0 ? Math.min(1, rateLimit / left) : 1;
    return { good: site, noisy: own * site, all: (left * site) / (good + noisy) };
  }

  private computeLoads(dt: number): void {
    const rps = this.effectiveRps();
    const pass = this.gatePass().all;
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
          const w = this.weights(n.id, inst);
          inst.forEach((u, k) => addLoad(u, rate * w[k]));
        } else if (n.kind === "db") {
          // while keys move, the databases also read and write the keys being copied
          const x = this.resharding(n.id);
          const copying = x ? 1 + x.moved * x.left : 1;
          const own = this.ownReadShare(n);
          this.shardShares(n).forEach((share, sh) => {
            const { primary, replicas } = this.dbUnits(n.id, sh);
            const r = rate * share * copying;
            if (step.op === "write") {
              addLoad(primary, r * SPEC.db.writeCostPrimary);
              for (const rep of replicas) addLoad(rep, r * SPEC.db.writeCostReplica);
            } else if (replicas.length) {
              addLoad(primary, r * own);
              for (const rep of replicas) addLoad(rep, (r * (1 - own)) / replicas.length);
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
      if (!inst.length) return this.units.get(`${n.id}#0`);
      const w = this.weights(n.id, inst);
      let x = r();
      let i = 0;
      while (i < inst.length - 1 && x >= w[i]) x -= w[i++];
      return inst[i];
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
      const own = this.ownReadShare(n);
      if (step.op === "read" && replicas.length && !(own > 0 && r() < own)) return replicas[Math.floor(r() * replicas.length)];
      return primary;
    }
    return this.units.get(n.id);
  }

  private sampleRequest(): Sample {
    const p = this.pickPath();
    const pass = this.gatePass();
    // customers and the noisy client are measured separately, so their share of the samples doesn't matter
    const noisy = this.effectiveRps() > this.customerRps() && this.random() < 0.25;
    const base = { t: this.t, shed: false, noisy };
    if (!p) return { ...base, ms: SPEC.timeoutMs, error: true, cls: "read" };
    if (p.unrouted) return { ...base, ms: SPEC.timeoutMs, error: true, cls: p.cls };
    const r = this.random;
    let ms = 0;
    let failed = false;
    for (const step of p.steps) {
      const n = this.node(step.node);
      if (!n || n.kind === "client" || n.kind === "queue") continue;
      if (n.kind === "gateway" && r() > (noisy ? pass.noisy : pass.good)) {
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
    if (c.rush) this.trackRush(dt, m);
    const over = c.budget != null && m.costPerMonth > c.budget;
    this.failMsg = over ? `Over budget: ${money(m.costPerMonth)} a month (limit ${money(c.budget ?? 0)}).` : null;
    if (c.rush && this.lastRush) this.failMsg = `Last rush: ${(this.lastRush.errorRate * 100).toFixed(1)}% errors, at ${money(Math.round(this.lastRush.bill))} a month on average.`;
    if (!over && this.t > 2 && c.check(this, m)) this.hold += dt;
    else this.hold = 0;
    if (this.hold > 0 && this.hold >= c.holdS) {
      this.won = true;
      this.done.add(c.id);
      this.log(`Challenge complete: ${c.title}`, "ok");
    }
  }

  /** Sums up each simulated day: errors during the rush, and the average bill (the rush is 2 hours of 24). */
  private trackRush(dt: number, m: ArchMetrics): void {
    const a = this.rushAcc;
    const x = (this.t - this.dayFrom) % RUSH_S;
    const busy = x >= 8 && x < 48;
    const cost = this.cost();
    if (busy) {
      a.rushT += dt;
      a.rushCost += cost * dt;
      a.err += m.errorRate * dt;
      if (m.bottleneckUtil > a.worst) {
        a.worst = m.bottleneckUtil;
        a.culprit = m.bottleneck;
      }
    } else if (x < 8) {
      a.quietT += dt;
      a.quietCost += cost * dt;
    }
    if (x >= 48 && a.rushT > 39 && a.quietT > 5) {
      this.lastRush = { errorRate: a.err / a.rushT, bill: (22 * (a.quietCost / a.quietT) + 2 * (a.rushCost / a.rushT)) / 24, culprit: a.worst >= 1 ? a.culprit : null };
      this.log(`The rush is over: ${(this.lastRush.errorRate * 100).toFixed(1)}% errors, ${money(Math.round(this.lastRush.bill))} a month on average`, this.lastRush.errorRate < 0.02 ? "ok" : "bad");
      this.rushAcc = freshRush();
    }
    if (x >= 48) this.rushAcc = freshRush();
  }

  /* ---------------- outputs ---------------- */
  metrics(): ArchMetrics {
    // rate-limited requests fail fast (a 429), so they count at their real latency, not the timeout
    const mine = this.samples.filter((x) => !x.noisy);
    const all = mine.map((x) => (x.error && !x.shed ? SPEC.timeoutMs : x.ms)).sort((a, b) => a - b);
    const ok = mine.filter((x) => !x.error).map((x) => x.ms).sort((a, b) => a - b);
    const errors = mine.filter((x) => x.error).length;
    const shed = mine.filter((x) => x.shed).length;
    const writes = mine.filter((x) => x.cls === "write" && !x.error).map((x) => x.ms).sort((a, b) => a - b);
    const stat = mine.filter((x) => x.cls === "static" && !x.error).map((x) => x.ms).sort((a, b) => a - b);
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
    const n = mine.length;
    const client = this.design.nodes.find((x) => x.kind === "client");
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
      staleRate: this.staleRate(),
      noisyRps: client?.settings.noisy ?? 0,
      noisyShed: client?.settings.noisy ? 1 - this.gatePass().noisy : 0,
    };
  }

  /** How far the busiest replica is behind, ms. */
  replicaLag(db: DesignNode): number {
    let worst = 0;
    for (const u of this.units.values()) if (u.node === db.id && u.role === "replica") worst = Math.max(worst, u.load / u.capacity);
    return worst === 0 ? 0 : 50 + Math.max(0, worst - 0.5) * 1500;
  }

  /** People reload about 300 ms after they write. Do they see it? */
  private staleRate(): number {
    const writes = this.paths.some((p) => p.cls === "write" && p.prob > 0);
    let worst = 0;
    for (const n of this.design.nodes) {
      if (n.kind !== "db" || !writes || !this.inbound(n.id).length || n.settings.replicas < 1 || n.settings.readOwn) continue;
      worst = Math.max(worst, clamp(this.replicaLag(n) / 300, 0, 1));
    }
    return worst;
  }

  /** The slowest usual way through the system for one kind of request, at today's average speed. */
  trace(cls: RequestClass): TraceStep[] {
    const mine = this.paths.filter((p) => p.cls === cls && p.prob > 1e-6);
    const p = mine.sort((a, b) => b.steps.length - a.steps.length)[0];
    if (!p) return [];
    const out: TraceStep[] = [];
    for (const s of p.steps) {
      const n = this.node(s.node);
      if (!n || n.kind === "client") continue;
      const mineU = n.kind === "service" ? this.routedInstances(n.id) : n.kind === "db" ? [...this.units.values()].filter((u) => u.node === n.id && (s.op === "write" || n.settings.replicas === 0 ? u.id.endsWith("/p") : !u.id.endsWith("/p"))) : [this.units.get(n.id)];
      const us = mineU.filter((u): u is Unit => Boolean(u));
      const w = n.kind === "service" ? this.weights(n.id, us) : us.map(() => 1 / Math.max(1, us.length));
      const base = n.kind === "service" && cls === "static" ? SPEC.service.staticMs - SPEC.service.baseMs : 0;
      const ms = us.reduce((a, u, i) => a + w[i] * u.latencyMs, 0) + base;
      const note = n.kind === "cache" || n.kind === "cdn" ? `${Math.round(this.hitRatio(n) * 100)}% are answered here` : n.kind === "db" ? (s.op === "write" ? "write to the primary" : n.settings.replicas ? "read from a replica" : "read from the primary") : n.kind === "storage" ? "read the file" : "";
      out.push({ node: n.id, name: n.name, ms: Math.max(0, ms), drop: us.reduce((a, u, i) => a + w[i] * u.dropFrac, 0), note });
    }
    if (p.inlineSlow) out.push({ node: p.steps[p.steps.length - 1].node, name: "Email service", ms: SPEC.slowWorkMs, drop: 0, note: "the user waits for this" });
    if (p.enqueueAt) {
      const q = this.outbound(p.enqueueAt).find((x) => this.node(x)?.kind === "queue");
      if (q) out.push({ node: q, name: this.name(q), ms: 2, drop: 0, note: "email sent later" });
    }
    return out;
  }

  nodeCost(n: DesignNode): number {
    const s = n.settings;
    switch (n.kind) {
      case "client": return 0;
      case "cdn": return SPEC.cdn.cost;
      case "gateway": return SPEC.gateway.cost * s.instances;
      case "lb": return SPEC.lb.cost * s.instances;
      case "service": return SPEC.service[s.size].cost * (this.instancesOf(n) + this.rtOf(n.id).booting.length);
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
      diagnosis: diagnose(this, m, nodes),
      traces: { read: this.trace("read"), write: this.trace("write"), static: this.trace("static") },
      zoneDown: this.zoneDownAt != null,
      lastRush: this.lastRush,
      template: this.templateId,
      challenge: c
        ? { id: c.id, title: c.title, goal: c.goal, hint: c.hint, win: c.win, instant: c.instant, holdS: c.holdS, budget: c.budget, won: this.won, hold: this.hold, failMsg: this.failMsg, goals: c.goals?.(this, m) ?? [] }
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
      n.kind === "client" ? `${Math.round(m.rps).toLocaleString("en-US")} req/s${s.staticRatio ? ` · ${Math.round(s.staticRatio * 100)}% files` : ""}${s.noisy ? ` · ${s.noisy.toLocaleString("en-US")} from one` : ""}` :
      n.kind === "service" ? `${this.instancesOf(n)} × ${s.size}${s.zones > 1 ? ` · ${s.zones} zones` : ""}${r.booting.length ? ` · ${r.booting.length} starting` : s.slowWork ? " · emails" : s.target ? " · autoscaling" : ""}` :
      n.kind === "cache" || n.kind === "cdn" ? `hit ${Math.round(hit * 100)}%${r.warmFrom != null ? " · warming" : ""}` :
      n.kind === "db" ? `${s.shards > 1 ? `${s.shards} shards · ` : ""}${s.replicas} replica${s.replicas === 1 ? "" : "s"}${s.zones > 1 ? " · 2 zones" : ""}${r.reshard ? " · moving keys" : r.promoted.size ? " · rebuilding one" : ""}` :
      n.kind === "queue" ? `backlog ${Math.round(this.queueBacklog)}` :
      n.kind === "workers" ? `${s.instances} × ${SPEC.workers.rate}/s` :
      n.kind === "gateway" && s.perClient > 0 ? `${s.perClient.toLocaleString("en-US")}/s per client` :
      n.kind === "lb" ? `${s.algo === "least" ? "least connections" : "round robin"}${s.instances > 1 ? " · pair" : ""}` :
      n.kind === "gateway" && s.rateLimit > 0 ? `limit ${s.rateLimit.toLocaleString("en-US")}/s` :
      n.kind === "gateway" && s.instances > 1 ? "standby pair" : "";
    const units: UnitView[] =
      n.kind === "service" || n.kind === "db"
        ? mine.map((u) => ({ id: u.id, label: u.label, util: u.up && u.capacity > 0 ? u.load / u.capacity : 0, up: u.up, role: u.role, slow: n.kind === "service" && r.slowInst.has(Number(u.id.split("#")[1])) }))
        : [];
    if (n.kind === "db") {
      for (const [sh] of r.primaryDown) {
        const pu = units.find((u) => u.id === `${n.id}/${sh}/p`);
        if (pu) pu.role = s.replicas > 0 && (this.zoneDownAt == null || s.zones > 1) ? "promoting" : "failed";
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
      down: n.kind === "service" ? mine.every((u) => !u.up) : n.kind === "db" ? r.primaryDown.size > 0 && (s.replicas === 0 || (this.zoneDownAt != null && s.zones < 2)) : n.kind === "workers" ? mine.every((u) => !u.up) : this.nodeDown(n) || (r.downAt != null && s.instances < 2),
      slow: r.slow,
      bottleneck: m.bottleneck === n.id,
    };
  }

  warnings(): Warning[] {
    const out = this.spofs();
    // losing a zone only matters once losing one machine doesn't
    if (!out.length && this.hasDatabase()) out.push(...this.zoneRisks());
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
      if (!this.inbound(s.id).some((x) => this.node(x)?.kind === "lb")) out.unshift({ node: s.id, level: "warn", text: `${s.name} has ${s.settings.instances} servers but no load balancer: a crashed one keeps getting traffic.` });
    }
    return out;
  }

  private banner(m: ArchMetrics): string | null {
    if (this.zoneDownAt != null) return "Zone A is dark";
    if (this.challenge?.rush) {
      const x = (this.t - this.dayFrom) % RUSH_S;
      return x < 8 ? "Quiet · the rush starts soon" : x < 48 ? "Morning rush" : "Quiet again";
    }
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
      return `${n.id}:${n.kind}:${n.name}:${this.instancesOf(n)}:${n.settings.replicas}:${n.settings.shards}:${r.promoted.size}`;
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
  return {
    crashed: new Map(), downAt: null, slow: false, warmFrom: null, primaryDown: new Map(), promoted: new Map(),
    slowInst: new Set(), extra: 0, booting: [], busySince: null, idleSince: null, reshard: null, reshardClean: false,
  };
}

function freshRush(): { rushT: number; rushCost: number; err: number; quietT: number; quietCost: number; worst: number; culprit: string | null } {
  return { rushT: 0, rushCost: 0, err: 0, quietT: 0, quietCost: 0, worst: 0, culprit: null };
}

/** Machines that live in one zone. A CDN and object storage are spread over zones by the provider. */
const ZONAL: readonly NodeKind[] = ["lb", "gateway", "cache", "queue"];

/** Share of keys that change shard when `from` shards become `to`. */
export function movedOnReshard(method: "mod" | "ring", from: number, to: number): number {
  if (method === "ring") return 1 - from / to;
  let same = 0;
  for (let i = 0; i < from * to; i++) if (i % from === i % to) same++;
  return 1 - same / (from * to);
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
      perClient: num("perClient"),
      noisy: num("noisy"),
      algo: s.algo === "least" ? "least" : "round-robin",
      zones: num("zones"),
      target: num("target"),
      readOwn: s.readOwn === true,
      placement: s.placement === "ring" ? "ring" : "mod",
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
