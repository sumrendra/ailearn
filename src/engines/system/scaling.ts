/**
 * "How systems scale": a request-path simulator.
 *
 * Traffic flows users → (load balancer) → app servers → (cache) → database (shards × primary + replicas),
 * with optional slow work (an email per write) done inline or deferred to a queue + workers.
 *
 * The model is a fluid queueing approximation, deliberately simple and labelled as such on the page:
 * - each component has a capacity (ops/s) and a base latency; utilisation ρ = load / capacity
 * - below capacity, latency grows like base × (1 + ρ²/(1−ρ)): flat at first, then a sharp "knee"
 * - above capacity, a backlog builds; once requests would wait longer than the timeout, the excess is dropped (errors)
 * - p50/p99 and error rate come from a stream of sampled requests, so tails behave like tails
 * Numbers are round, made-up but plausible orders of magnitude. They teach shape, not benchmarks.
 */
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { renderScaling } from "./scaling-render.ts";

/* ------------------------------------------------------------------ constants */
export const SPEC = {
  app: { small: { capacity: 200, cost: 40 }, large: { capacity: 400, cost: 100 }, baseMs: 20 },
  lb: { capacity: 20000, baseMs: 1, cost: 20, healthCheckS: 3 },
  cache: { capacity: 20000, baseMs: 1, cost: 50, warmupS: 15 },
  db: { capacity: 500, readMs: 10, writeMs: 15, cost: 150, writeCostPrimary: 2, writeCostReplica: 1 },
  queue: { cost: 10, workerRate: 10, workerCost: 30 },
  slowWorkMs: 300,
  timeoutMs: 1000,
  maxLatencyFactor: 50,
} as const;

/* ------------------------------------------------------------------ public types */
export interface ScalingState {
  /** Incoming requests per second. */
  rps: number;
  /** Fraction of requests that are writes (0–1). */
  writeRatio: number;
  appServers: number;               // 1–8
  appSize: "small" | "large";
  /** Load balancer in front of the app servers (forced on when appServers > 1). */
  lb: boolean;
  cache: boolean;
  /** Target cache hit ratio for reads (0–0.95). */
  hitRatio: number;
  /** Read replicas per shard (0–3). Reads go to replicas when there are any. */
  replicas: number;
  /** Database shards (1–4); data is split by key. */
  shards: number;
  /** One shard owns a hot key range and gets extra traffic. */
  hotShard: boolean;
  /** Each write triggers slow work (a 300 ms email call). */
  slowWork: boolean;
  /** Slow work goes to a queue processed by workers instead of running inside the request. */
  queue: boolean;
  workers: number;                  // 1–8
  /** Scripted events for walkthrough steps. */
  killApp: number | null;           // crash this app server 1.5 s after setState
  coldCache: boolean;               // the cache starts empty and warms up over ~15 s
  spike: boolean;                   // traffic ×3 from 2 s to 17 s
  /** Visually emphasise one part of the diagram. */
  highlight: "app" | "db" | "cache" | "queue" | "lb" | null;
}

export type ComponentKind = "users" | "lb" | "app" | "cache" | "db-primary" | "db-replica" | "queue" | "workers";

export interface ComponentView {
  id: string;                 // "users", "lb", "app-0".., "cache", "db-0-p", "db-0-r0".., "queue", "workers"
  kind: ComponentKind;
  label: string;              // e.g. "App 1", "Shard 2 primary"
  /** Load ÷ capacity. Above 1 means overloaded. */
  util: number;
  /** Ops per second arriving at this component. */
  load: number;
  capacity: number;
  /** Current mean latency added by this component, ms. */
  latencyMs: number;
  up: boolean;
  /** Short extra text, e.g. "×2 size", "hit 80%", "backlog 120". */
  detail: string;
  shard?: number;
}

export interface DotView {
  /** Component ids the request visits, in order. */
  route: string[];
  /** Progress along the route: 0 = at route[0], route.length − 1 = arrived. Fractional = between hops. */
  pos: number;
  kind: "read" | "write" | "job" | "error";
}

export interface ScalingMetrics {
  rps: number;                // effective incoming rate (including spikes)
  p50: number;                // ms
  p99: number;                // ms
  errorRate: number;          // 0–1, over the last 3 s
  costPerMonth: number;       // $
  /** The most loaded component group: "app", "db", "cache", "lb", "workers" or null when nothing is above 70%. */
  bottleneck: string | null;
  bottleneckUtil: number;
  /** Emails waiting in the queue (async mode). */
  queueBacklog: number;
  /** How far behind the email queue is, seconds. */
  queueDelayS: number;
  /** Replication lag shown on replicas, ms. */
  replicaLagMs: number;
  /** Cache hit ratio actually achieved right now (lower while warming up). */
  effectiveHitRatio: number;
  /** Median latency of writes only, ms (shows the cost of inline slow work). */
  writeP50: number;
  /** The cache is refilling after a flush or cold start. */
  cacheWarming: boolean;
  /** App servers that are down and already removed by the load balancer. */
  appsDown: number;
}

export interface ScalingView {
  t: number;
  state: Readonly<ScalingState>;
  components: ComponentView[];
  dots: DotView[];
  metrics: ScalingMetrics;
  /** A short banner for scripted events, e.g. "App 2 crashed · load balancer hasn't noticed yet". */
  banner: string | null;
}

export interface ScalingOptions extends EngineOptions {
  random?: () => number;
}

const DEFAULTS: ScalingState = {
  rps: 100, writeRatio: 0.1, appServers: 1, appSize: "small", lb: false, cache: false, hitRatio: 0.8,
  replicas: 0, shards: 1, hotShard: false, slowWork: false, queue: false, workers: 2,
  killApp: null, coldCache: false, spike: false, highlight: null,
};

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
/** Mean latency of a component at utilisation ρ (below capacity). */
export function latencyAt(baseMs: number, rho: number): number {
  if (rho >= 0.98) return baseMs * SPEC.maxLatencyFactor;
  return Math.min(baseMs * SPEC.maxLatencyFactor, baseMs * (1 + (rho * rho) / (1 - rho)));
}
function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

interface Comp {
  id: string; kind: ComponentKind; label: string; capacity: number; baseMs: number; up: boolean;
  load: number; backlog: number; latencyMs: number; dropFrac: number; shard?: number; detail: string;
}
interface Sample { t: number; ms: number; error: boolean; write: boolean }
interface Dot { route: string[]; pos: number; kind: DotView["kind"]; failAt: number | null; speed: number[]; stuck: number | null }

/* ------------------------------------------------------------------ engine */
export class ScalingEngine implements Engine<ScalingState> {
  readonly viewBox = "0 0 720 420";
  private s: ScalingState = { ...DEFAULTS };
  private t = 0;
  private comps = new Map<string, Comp>();
  private samples: Sample[] = [];
  private dots: Dot[] = [];
  private sampleAcc = 0;
  private dotAcc = 0;
  private crashedAt = new Map<number, number>(); // app index → time it crashed
  private cacheWarmFrom: number | null = null;
  private queueBacklog = 0;
  private readonly random: () => number;
  private readonly reduced: boolean;

  constructor(options?: ScalingOptions) {
    this.random = options?.random ?? mulberry32(7);
    this.reduced = Boolean(options?.reducedMotion);
    this.setState({});
  }

  /* ---------------- state ---------------- */
  setState(state: Partial<ScalingState>): void {
    this.s = normalise({ ...DEFAULTS, ...state });
    this.t = 0;
    this.samples = [];
    this.dots = [];
    this.sampleAcc = 0;
    this.dotAcc = 0;
    this.crashedAt.clear();
    this.queueBacklog = 0;
    this.cacheWarmFrom = this.s.coldCache ? 0 : null;
    this.spikeFrom = null;
    this.build();
    this.recompute(0);
  }

  /** Lab: change settings without resetting time, backlogs or failures. */
  configure(c: Partial<Omit<ScalingState, "killApp" | "coldCache" | "spike">>): void {
    const next = normalise({ ...this.s, ...c });
    const structural = next.appServers !== this.s.appServers || next.appSize !== this.s.appSize || next.shards !== this.s.shards || next.replicas !== this.s.replicas ||
      next.cache !== this.s.cache || next.lb !== this.s.lb || next.queue !== this.s.queue || next.slowWork !== this.s.slowWork;
    this.s = next;
    if (structural) this.build();
    this.recompute(0);
  }

  /** Lab: crash an app server (the load balancer notices after its health check). */
  killServer(i: number): void {
    if (i >= 0 && i < this.s.appServers && !this.crashedAt.has(i)) this.crashedAt.set(i, this.t);
    const c = this.comps.get(`app-${i}`);
    if (c) c.up = false;
  }
  restartServer(i: number): void {
    this.crashedAt.delete(i);
    const c = this.comps.get(`app-${i}`);
    if (c) c.up = true;
  }
  /** Lab: wipe the cache; it refills over ~15 s. */
  flushCache(): void {
    if (this.s.cache) this.cacheWarmFrom = this.t;
  }
  /** Lab: start a 15-second ×3 spike now. */
  startSpike(): void {
    this.spikeFrom = this.t;
  }
  private spikeFrom: number | null = null;

  get state(): Readonly<ScalingState> {
    return { ...this.s };
  }

  /* ---------------- topology ---------------- */
  private build(): void {
    const prev = this.comps;
    const comps = new Map<string, Comp>();
    const add = (c: Omit<Comp, "load" | "backlog" | "latencyMs" | "dropFrac" | "detail">) => {
      const old = prev.get(c.id);
      comps.set(c.id, { ...c, load: 0, backlog: old?.backlog ?? 0, latencyMs: c.baseMs, dropFrac: 0, detail: "", up: old ? old.up : c.up });
    };
    add({ id: "users", kind: "users", label: "Users", capacity: Infinity, baseMs: 0, up: true });
    if (this.s.lb) add({ id: "lb", kind: "lb", label: "Load balancer", capacity: SPEC.lb.capacity, baseMs: SPEC.lb.baseMs, up: true });
    const appCap = SPEC.app[this.s.appSize].capacity;
    for (let i = 0; i < this.s.appServers; i++) add({ id: `app-${i}`, kind: "app", label: `App ${i + 1}`, capacity: appCap, baseMs: SPEC.app.baseMs, up: !this.crashedAt.has(i) });
    if (this.s.cache) add({ id: "cache", kind: "cache", label: "Cache", capacity: SPEC.cache.capacity, baseMs: SPEC.cache.baseMs, up: true });
    for (let sh = 0; sh < this.s.shards; sh++) {
      const name = this.s.shards > 1 ? `Shard ${sh + 1}` : "Database";
      add({ id: `db-${sh}-p`, kind: "db-primary", label: `${name} primary`, capacity: SPEC.db.capacity, baseMs: SPEC.db.writeMs, up: true, shard: sh });
      for (let r = 0; r < this.s.replicas; r++) add({ id: `db-${sh}-r${r}`, kind: "db-replica", label: `${name} replica ${r + 1}`, capacity: SPEC.db.capacity, baseMs: SPEC.db.readMs, up: true, shard: sh });
    }
    if (this.s.slowWork && this.s.queue) {
      add({ id: "queue", kind: "queue", label: "Queue", capacity: Infinity, baseMs: 0, up: true });
      add({ id: "workers", kind: "workers", label: "Workers", capacity: this.s.workers * SPEC.queue.workerRate, baseMs: SPEC.slowWorkMs, up: true });
    }
    this.comps = comps;
  }

  /* ---------------- traffic model ---------------- */
  private effectiveRps(): number {
    const scripted = this.s.spike && this.t >= 2 && this.t < 17;
    const manual = this.spikeFrom != null && this.t - this.spikeFrom < 15;
    return this.s.rps * (scripted || manual ? 3 : 1);
  }
  private effectiveHit(): number {
    if (!this.s.cache) return 0;
    if (this.cacheWarmFrom == null) return this.s.hitRatio;
    const k = clamp((this.t - this.cacheWarmFrom) / SPEC.cache.warmupS, 0, 1);
    if (k >= 1) this.cacheWarmFrom = null;
    return this.s.hitRatio * k;
  }
  private shardShares(): number[] {
    const n = this.s.shards;
    if (n === 1) return [1];
    if (!this.s.hotShard) return Array.from({ length: n }, () => 1 / n);
    const hot = 0.5 + 0.5 / n;
    return Array.from({ length: n }, (_, i) => (i === 0 ? hot : (1 - hot) / (n - 1)));
  }
  /** App servers the load balancer still sends traffic to (crashed ones until the health check notices). */
  private routedApps(): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.s.appServers; i++) {
      const crashed = this.crashedAt.get(i);
      if (crashed == null || this.t - crashed < SPEC.lb.healthCheckS) out.push(i);
    }
    return out;
  }

  /** Recompute loads, latencies and drop fractions for the current instant; advance backlogs by dt. */
  private recompute(dt: number): void {
    const rps = this.effectiveRps();
    const writes = rps * this.s.writeRatio;
    const reads = rps - writes;
    const hit = this.effectiveHit();
    for (const c of this.comps.values()) c.load = 0;
    const set = (id: string, load: number) => { const c = this.comps.get(id); if (c) c.load += load; };

    set("users", rps);
    if (this.s.lb) set("lb", rps);
    const routed = this.routedApps();
    for (const i of routed) set(`app-${i}`, rps / Math.max(1, routed.length));
    if (this.s.cache) set("cache", reads);
    const miss = reads * (1 - hit);
    this.shardShares().forEach((share, sh) => {
      const w = writes * share, r = miss * share;
      set(`db-${sh}-p`, w * SPEC.db.writeCostPrimary + (this.s.replicas === 0 ? r : 0));
      for (let k = 0; k < this.s.replicas; k++) set(`db-${sh}-r${k}`, r / this.s.replicas + w * SPEC.db.writeCostReplica);
    });
    const async = this.s.slowWork && this.s.queue;
    if (async) {
      set("queue", writes);
      set("workers", writes);
      const cap = this.s.workers * SPEC.queue.workerRate;
      this.queueBacklog = Math.max(0, this.queueBacklog + (writes - cap) * dt);
    }

    for (const c of this.comps.values()) {
      if (c.kind === "users" || c.kind === "queue") { c.latencyMs = 0; c.dropFrac = 0; continue; }
      if (c.kind === "workers") { c.latencyMs = SPEC.slowWorkMs; c.dropFrac = 0; continue; }
      if (!c.up) { c.latencyMs = 0; c.dropFrac = 1; c.backlog = 0; continue; }
      const rho = c.load / c.capacity;
      c.backlog = Math.max(0, c.backlog + (c.load - c.capacity) * dt);
      const maxBacklog = c.capacity * (SPEC.timeoutMs / 1000);
      c.dropFrac = 0;
      if (c.backlog > maxBacklog) {
        c.backlog = maxBacklog;
        c.dropFrac = c.load > 0 ? clamp((c.load - c.capacity) / c.load, 0, 1) : 0;
      }
      c.latencyMs = latencyAt(c.baseMs, Math.min(rho, 0.98)) + (c.backlog / c.capacity) * 1000;
    }
    // detail strings
    for (const c of this.comps.values()) {
      c.detail =
        c.kind === "users" ? `${Math.round(rps)} req/s` :
        c.kind === "app" ? (this.s.appSize === "large" ? "×2 size" : "") :
        c.kind === "cache" ? `hit ${Math.round(hit * 100)}%` :
        c.kind === "db-replica" ? `lag ${Math.round(this.replicaLag())} ms` :
        c.kind === "queue" ? `backlog ${Math.round(this.queueBacklog)}` :
        c.kind === "workers" ? `${this.s.workers} × ${SPEC.queue.workerRate}/s` : "";
    }
  }

  private replicaLag(): number {
    let worst = 0;
    for (const c of this.comps.values()) if (c.kind === "db-replica") worst = Math.max(worst, c.load / c.capacity);
    return worst === 0 ? 0 : 20 + Math.max(0, worst - 0.6) * 2000;
  }

  /** One synthetic request: which components it visits, its latency, and whether it fails. */
  private sampleRequest(): { route: string[]; ms: number; error: boolean; failAt: number | null; kind: "read" | "write" } {
    const r = this.random;
    const write = r() < this.s.writeRatio;
    const route = ["users"];
    if (this.s.lb) route.push("lb");
    const routed = this.routedApps();
    const app = routed.length ? routed[Math.floor(r() * routed.length)] : 0;
    route.push(`app-${app}`);
    let viaDb = true;
    if (!write && this.s.cache) {
      route.push("cache");
      if (r() < this.effectiveHit()) viaDb = false;
    }
    if (viaDb) {
      const shares = this.shardShares();
      let x = r(), sh = 0;
      while (sh < shares.length - 1 && x > shares[sh]) { x -= shares[sh]; sh++; }
      route.push(!write && this.s.replicas > 0 ? `db-${sh}-r${Math.floor(r() * this.s.replicas)}` : `db-${sh}-p`);
    }
    let ms = 0, failAt: number | null = null;
    route.forEach((id, i) => {
      const c = this.comps.get(id);
      if (!c || failAt != null) return;
      if (c.dropFrac > 0 && r() < c.dropFrac) { failAt = i; return; }
      const queueing = Math.max(0, c.latencyMs - c.baseMs);
      ms += c.baseMs + queueing * -Math.log(1 - r() * 0.999);
    });
    if (write && this.s.slowWork && !this.s.queue) ms += SPEC.slowWorkMs * (0.8 + 0.4 * r());
    const error = failAt != null || ms > SPEC.timeoutMs;
    return { route, ms: Math.min(ms, SPEC.timeoutMs), error, failAt, kind: write ? "write" : "read" };
  }

  /* ---------------- frame ---------------- */
  update(dt: number): void {
    this.t += dt;
    if (this.s.killApp != null && !this.crashedAt.has(this.s.killApp) && this.t >= 1.5) this.killServer(this.s.killApp);
    this.recompute(dt);

    // latency samples: a fixed sampling rate, independent of traffic, so percentiles stay stable
    this.sampleAcc += dt * 360;
    while (this.sampleAcc >= 1) {
      this.sampleAcc -= 1;
      const q = this.sampleRequest();
      this.samples.push({ t: this.t, ms: q.ms, error: q.error, write: q.kind === "write" });
    }
    while (this.samples.length && this.samples[0].t < this.t - 3) this.samples.shift();

    // visual dots: a handful per second, more when traffic is higher
    this.dotAcc += dt * clamp(this.effectiveRps() / 60, 2, 14);
    while (this.dotAcc >= 1) {
      this.dotAcc -= 1;
      const q = this.sampleRequest();
      const speed = q.route.map((id) => {
        const c = this.comps.get(id);
        return c ? 1 / (0.22 + Math.min(1.2, c.latencyMs / 400)) : 4;
      });
      this.dots.push({ route: q.route, pos: 0, kind: q.error ? "error" : q.kind, failAt: q.failAt, speed, stuck: null });
      if (q.kind === "write" && this.s.slowWork && this.s.queue && !q.error) {
        const app = q.route.find((x) => x.startsWith("app")) ?? "app-0";
        // the job leaves the app server once the request has passed it
        this.dots.push({ route: [app, "queue", "workers"], pos: -1.5, kind: "job", failAt: null, speed: [2, 0.7, 0.7], stuck: null });
      }
    }
    for (const d of this.dots) {
      if (d.stuck != null) continue;
      const seg = Math.max(0, Math.floor(d.pos));
      d.pos += dt * (this.reduced ? 6 : (d.speed[Math.min(seg, d.speed.length - 1)] ?? 2));
      if (d.failAt != null && d.pos >= d.failAt) { d.pos = d.failAt; d.stuck = this.t; }
    }
    // arrived requests disappear; failed ones linger in red for 0.6 s at the component that dropped them
    this.dots = this.dots.filter((d) => (d.stuck != null ? this.t - d.stuck < 0.6 : d.pos < d.route.length - 1)).slice(-80);
  }

  /* ---------------- outputs ---------------- */
  metrics(): ScalingMetrics {
    const ok = this.samples.filter((x) => !x.error).map((x) => x.ms).sort((a, b) => a - b);
    const all = this.samples.map((x) => (x.error ? SPEC.timeoutMs : x.ms)).sort((a, b) => a - b);
    const errors = this.samples.filter((x) => x.error).length;
    const groups: Record<string, number> = {};
    for (const c of this.comps.values()) {
      if (c.kind === "users" || c.kind === "queue" || !c.up) continue;
      const g = c.kind.startsWith("db") ? "db" : c.kind;
      groups[g] = Math.max(groups[g] ?? 0, c.load / c.capacity);
    }
    const [bName, bUtil] = Object.entries(groups).sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
    const cap = this.s.workers * SPEC.queue.workerRate;
    const w = this.samples.filter((x) => x.write && !x.error).map((x) => x.ms).sort((a, b) => a - b);
    return {
      rps: this.effectiveRps(),
      p50: Math.round(percentile(ok.length ? ok : all, 0.5)),
      p99: Math.round(percentile(all, 0.99)),
      errorRate: this.samples.length ? errors / this.samples.length : 0,
      costPerMonth: this.cost(),
      bottleneck: bUtil >= 0.7 ? bName : null,
      bottleneckUtil: bUtil,
      queueBacklog: Math.round(this.queueBacklog),
      queueDelayS: this.s.slowWork && this.s.queue ? this.queueBacklog / cap : 0,
      replicaLagMs: Math.round(this.replicaLag()),
      effectiveHitRatio: this.effectiveHit(),
      writeP50: Math.round(percentile(w, 0.5)),
      cacheWarming: this.cacheWarmFrom != null,
      appsDown: [...this.crashedAt.values()].filter((at) => this.t - at >= SPEC.lb.healthCheckS).length,
    };
  }

  cost(): number {
    const s = this.s;
    return (s.lb ? SPEC.lb.cost : 0) + s.appServers * SPEC.app[s.appSize].cost + (s.cache ? SPEC.cache.cost : 0) +
      s.shards * (1 + s.replicas) * SPEC.db.cost + (s.slowWork && s.queue ? SPEC.queue.cost + s.workers * SPEC.queue.workerCost : 0);
  }

  view(): ScalingView {
    const crashedUnnoticed = [...this.crashedAt.entries()].find(([, at]) => this.t - at < SPEC.lb.healthCheckS);
    const crashedNoticed = [...this.crashedAt.entries()].find(([, at]) => this.t - at >= SPEC.lb.healthCheckS);
    const banner =
      crashedUnnoticed ? `App ${crashedUnnoticed[0] + 1} crashed · the load balancer hasn't noticed yet` :
      this.cacheWarmFrom != null ? "Cache is cold · every read goes to the database" :
      this.effectiveRps() > this.s.rps ? "Traffic spike · 3× normal load" :
      crashedNoticed ? `App ${crashedNoticed[0] + 1} is down · health check removed it` : null;
    return {
      t: this.t,
      state: { ...this.s },
      components: [...this.comps.values()].map((c) => ({
        id: c.id, kind: c.kind, label: c.label, util: c.capacity === Infinity ? 0 : c.load / c.capacity, load: c.load,
        capacity: c.capacity, latencyMs: c.latencyMs, up: c.up, detail: c.detail, shard: c.shard,
      })),
      dots: this.dots.map((d) => ({ route: [...d.route], pos: Math.max(0, d.pos), kind: d.kind })).filter((d) => d.pos >= 0),
      metrics: this.metrics(),
      banner,
    };
  }

  render(theme: Theme): string {
    return renderScaling(this.view(), theme);
  }

  describe(): string {
    const m = this.metrics();
    const s = this.s;
    const v = this.view();
    const parts: string[] = [];
    parts.push(`${Math.round(m.rps)} requests a second${s.writeRatio > 0 ? ` (${Math.round(s.writeRatio * 100)}% writes)` : ""}`);
    const apps = v.components.filter((c) => c.kind === "app");
    const upApps = apps.filter((c) => c.up);
    parts.push(`${upApps.length}${apps.length !== upApps.length ? ` of ${apps.length}` : ""} ${s.appSize === "large" ? "large " : ""}app server${apps.length > 1 ? "s" : ""}${upApps.length ? ` at ${Math.round(Math.max(...upApps.map((c) => c.util)) * 100)}%` : ""}`);
    if (s.cache) parts.push(`cache hit ratio ${Math.round(m.effectiveHitRatio * 100)}%`);
    const dbs = v.components.filter((c) => c.kind.startsWith("db"));
    parts.push(`${s.shards > 1 ? `${s.shards} shards, ` : ""}${dbs.length} database node${dbs.length > 1 ? "s" : ""} (busiest at ${Math.round(Math.max(...dbs.map((c) => c.util)) * 100)}%)`);
    let t = parts.join(", ") + ". ";
    if (m.bottleneck) t += `The bottleneck is the ${({ app: "app tier", db: "database", cache: "cache", lb: "load balancer", workers: "worker pool" } as Record<string, string>)[m.bottleneck] ?? m.bottleneck} at ${Math.round(m.bottleneckUtil * 100)}%. `;
    t += `p50 ${m.p50} ms, p99 ${m.p99} ms, ${(m.errorRate * 100).toFixed(m.errorRate > 0 && m.errorRate < 0.1 ? 1 : 0)}% errors.`;
    if (s.slowWork) t += s.queue ? ` Emails are queued: ${m.queueBacklog} waiting.` : " Each write waits for its email to send.";
    if (v.banner) t = `${v.banner}. ${t}`;
    return t;
  }
}

function normalise(s: ScalingState): ScalingState {
  const appServers = clamp(Math.round(s.appServers), 1, 8);
  return {
    ...s,
    rps: clamp(s.rps, 0, 20000),
    writeRatio: clamp(s.writeRatio, 0, 1),
    appServers,
    lb: s.lb || appServers > 1,
    hitRatio: clamp(s.hitRatio, 0, 0.95),
    replicas: clamp(Math.round(s.replicas), 0, 3),
    shards: clamp(Math.round(s.shards), 1, 4),
    workers: clamp(Math.round(s.workers), 1, 8),
    killApp: s.killApp != null && s.killApp < appServers ? s.killApp : null,
  };
}

/* ------------------------------------------------------------------ lab challenges */
export interface ScalingChallenge {
  id: string;
  title: string;
  goal: string;
  hint: string;
  win: string;
  /** Starting configuration. */
  setup: Partial<ScalingState>;
  /** Monthly budget the solution must fit in ($), or null for none. */
  budget: number | null;
  /** Seconds the condition must hold continuously. */
  holdS: number;
  /** The condition, checked every frame. */
  check(m: ScalingMetrics, s: Readonly<ScalingState>): boolean;
}

export const SCALING_CHALLENGES: readonly ScalingChallenge[] = [
  {
    id: "ten-x",
    title: "Ten times the traffic",
    goal: "Launch day: 2,000 requests a second. Keep p99 under 300 ms and errors under 1% for 10 seconds, for at most $1,200 a month.",
    hint: "Find the bottleneck, fix it, then find the next one. Big servers give the app tier headroom; a high cache hit ratio and a replica protect the database.",
    win: "That's the core loop of scaling: find the bottleneck, move work away from it, repeat, and stop when the numbers meet the goal at the lowest cost.",
    setup: { rps: 2000 }, budget: 1200, holdS: 10,
    check: (m) => m.p99 < 300 && m.errorRate < 0.01,
  },
  {
    id: "lose-one",
    title: "Lose a server, keep serving",
    goal: "800 requests a second on 4 app servers. Make it so that killing any one server (after the load balancer notices) leaves errors under 1% for 10 seconds.",
    hint: "4 servers at 100% have no headroom. Capacity planning is N+1: enough servers that the load still fits when one is gone.",
    win: "Headroom is what makes failures boring. Running at 100% leaves nothing to absorb the loss of a single machine.",
    setup: { rps: 800, appServers: 4, cache: true, hitRatio: 0.8 }, budget: null, holdS: 10,
    check: (m) => m.appsDown >= 1 && m.errorRate < 0.01,
  },
  {
    id: "cold-start",
    title: "Survive a cold cache",
    goal: "900 requests a second with a 90% cache hit ratio. Flush the cache and keep errors under 1% for the whole 15-second warm-up.",
    hint: "While the cache is empty, every read hits the database. Give the database enough read capacity to take the full load for a while.",
    win: "A cache the system can't survive without is a single point of failure. Size the database for the miss storm, or warm the cache before taking traffic.",
    setup: { rps: 900, appServers: 6, cache: true, hitRatio: 0.9 }, budget: null, holdS: 12,
    check: (m) => m.cacheWarming && m.errorRate < 0.01,
  },
  {
    id: "no-wait",
    title: "Don't make users wait for email",
    goal: "Every write sends an email, which takes 300 ms. Get the median write under 100 ms while emails go out within 5 seconds, for 10 seconds.",
    hint: "Move the email off the request path onto a queue, then give the queue enough workers to keep up.",
    win: "Deferring slow work makes requests fast, but only if the workers keep up. Otherwise the queue just grows and emails arrive later and later.",
    setup: { rps: 600, appServers: 4, cache: true, hitRatio: 0.8, slowWork: true }, budget: null, holdS: 10,
    check: (m, s) => s.queue && m.writeP50 < 100 && m.queueDelayS < 5,
  },
  {
    id: "write-heavy",
    title: "When writes are the problem",
    goal: "A write-heavy app: 1,200 requests a second, 30% writes. Keep errors under 1% and p99 under 500 ms for 10 seconds, for at most $2,000 a month.",
    hint: "Caches and replicas only help reads. Every write still lands on the primary, so split the data across more primaries.",
    win: "Sharding is how you scale writes: each primary owns part of the data. The price is complexity, so it usually comes last.",
    setup: { rps: 1200, writeRatio: 0.3, appServers: 8, cache: true, hitRatio: 0.9 }, budget: 2000, holdS: 10,
    check: (m) => m.errorRate < 0.01 && m.p99 < 500,
  },
];

/** Tracks one challenge attempt: how long the condition has held, and whether it's won. */
export class ChallengeRun {
  hold = 0;
  won = false;
  readonly def: ScalingChallenge;
  constructor(def: ScalingChallenge) {
    this.def = def;
  }
  /** Call every frame after engine.update(dt). Returns a message when the configuration is over budget. */
  tick(engine: ScalingEngine, dt: number): string | null {
    if (this.won) return null;
    const m = engine.metrics();
    const overBudget = this.def.budget != null && m.costPerMonth > this.def.budget;
    if (!overBudget && this.def.check(m, engine.state)) this.hold += dt;
    else this.hold = 0;
    if (this.hold >= this.def.holdS) this.won = true;
    return overBudget ? `Over budget: $${m.costPerMonth} a month (limit $${this.def.budget}).` : null;
  }
}
