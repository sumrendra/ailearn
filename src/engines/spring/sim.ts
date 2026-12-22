/**
 * Spring Lab engine: a seeded discrete-event simulation of one Spring Boot pod (1 GB, 4 cores) for 60 seconds.
 *
 * Three endpoints: a product page (only needs a thread), an order list (database) and checkout (database plus a call
 * to Payment). Threads, the connection pool, row locks, garbage collection and the container's memory limit are
 * simulated event by event, so pool lock-ups, starvation, lost updates and restarts emerge from the mechanics.
 * Arrivals and each request's luck come from the seed, so the same customers show up under every configuration.
 */
import { Kernel, Signal, wait, type Proc } from "../micro/kernel.ts";

/* ------------------------------------------------------------------ config */
export interface SpringConfig {
  /** Tomcat platform threads, or a virtual thread per request. */
  threads: 200 | 800 | "virtual";
  /** Java 21 pins a virtual thread that blocks inside `synchronized`; 24 and later don't. */
  jdk: 21 | 25;
  /** HikariCP maximumPoolSize. */
  pool: 5 | 10 | 20 | 100;
  /** spring.jpa.open-in-view: the session, and its connection, stays with the request until it ends. */
  osiv: boolean;
  /** Payment is called inside the transaction, or between two short ones. */
  txScope: "whole" | "short";
  /** The @Transactional method is called with this.save(), or on another bean through its proxy. */
  txCall: "self" | "proxy";
  rollback: "runtime" | "all";
  /** The audit row: its own transaction inside the running one, or part of it. */
  audit: "requires-new" | "same";
  fetch: "lazy" | "join";
  stock: "read-write" | "synchronized" | "sql";
  lockOrder: "as-is" | "sorted";
  cache: "unbounded" | "bounded";
  /** Max heap as a percentage of the container's 1 GB. */
  heap: 25 | 50 | 75 | 100;
}

export interface Faults {
  /** Requests per second. */
  checkouts: number;
  lists: number;
  products: number;
  /** Traffic is multiplied by this during the rush. */
  burst: number;
  /** Extra ms Payment takes during the rush. */
  paymentSlowMs: number;
  /** The payment SDK does its network call inside a synchronized block. */
  legacySdk: boolean;
  /** Network time to the database and back, in ms. */
  dbRttMs: number;
  /** Database work for one order-list query, in ms. */
  listMs: number;
  /** Share of checkouts whose item is sold out (a checked exception). */
  soldOut: number;
  /** Share of cards declined (a runtime exception). */
  declines: number;
  /** Share of checkouts that buy the two sale items together. */
  sale: number;
  /** Units of each sale item; 0 = plenty. */
  saleStock: number;
  /** A second copy of the app sells the same stock. */
  secondPod: boolean;
  /** Memory the app really needs for its product catalogue, in MB. */
  catalogMb: number;
}

export const DEFAULT_CONFIG: SpringConfig = {
  threads: 200,
  jdk: 21,
  pool: 10,
  osiv: true,
  txScope: "whole",
  txCall: "self",
  rollback: "runtime",
  audit: "requires-new",
  fetch: "lazy",
  stock: "read-write",
  lockOrder: "as-is",
  cache: "unbounded",
  heap: 25,
};

export const NO_FAULTS: Faults = {
  checkouts: 15,
  lists: 15,
  products: 30,
  burst: 1,
  paymentSlowMs: 0,
  legacySdk: false,
  dbRttMs: 1,
  listMs: 3,
  soldOut: 0,
  declines: 0,
  sale: 0,
  saleStock: 0,
  secondPod: false,
  catalogMb: 20,
};

export const DEFAULT_FAULTS: Faults = { ...NO_FAULTS, lists: 25, dbRttMs: 2, soldOut: 0.03, declines: 0.03, sale: 0.15, saleStock: 120, secondPod: true };

export const CORES = 4;
export const DB_CORES = 4;
export const CONTAINER_MB = 1024;
/** Orders on one list page; lazy loading runs one more query for each. */
export const PAGE_SIZE = 50;
export const PAYMENT_MS = 300;
/** Browsers and gateways give up after this. The server keeps working on the request. */
export const CLIENT_TIMEOUT = 5000;
export const CONNECTION_TIMEOUT = 30000;
export const DEADLOCK_TIMEOUT = 1000;
export const RESTART_MS = 8000;
/** Slower than this, not counting Payment's own time, is a slow request. */
export const SLOW_MS = 500;
const BASE_LIVE_MB = 110;
const REQUEST_LIVE_MB = 0.25;
const REQUEST_ALLOC_MB = 1.3;
const CACHE_ENTRY_MB = 0.22;
const CACHE_MAX_MB = 30;
const NATIVE_MB = 180;
/** Memory a platform thread's stack uses here (1 MB is reserved for it). */
const STACK_MB = 0.4;

export const heapMb = (c: SpringConfig): number => Math.round((CONTAINER_MB * c.heap) / 100);

/* ------------------------------------------------------------------ results */
export type Kind = "product" | "orders" | "checkout";
/** What a request is doing at a moment. */
export type Doing = "thread" | "core" | "cpu" | "gc" | "conn" | "query" | "lock" | "payment";
export type StageId = "web" | "proxy" | "jpa" | "pool" | "db" | "payment" | "heap";
export type Who = "client" | "web" | "service" | "proxy" | "pool" | "db" | "payment" | "jvm";

export interface Span {
  who: Who;
  name: string;
  start: number;
  end: number;
  /** Waiting for something, as opposed to working. */
  wait: boolean;
  /** Merged repeats, such as 50 identical queries. */
  n: number;
}

export interface Step {
  t: number;
  who: Who;
  label: string;
  kind: "ok" | "fail" | "note";
}

export type IncidentType = "failed" | "slow" | "ghost" | "charged" | "oversold";
export type Cause =
  | "threads-payment"
  | "conn-payment"
  | "conn-locked"
  | "n-plus-one"
  | "db-busy"
  | "payment-slow"
  | "pinned"
  | "deadlock"
  | "lock-wait"
  | "gc"
  | "oom"
  | "killed"
  | "checked"
  | "self"
  | "race"
  | "cpu";

export interface Incident {
  type: IncidentType;
  cause: Cause;
  /** What this request itself was queueing for, when others caused the queue. */
  via: "thread" | "conn" | null;
  detail: string;
}

export interface Request {
  id: number;
  at: number;
  kind: Kind;
  /** HTTP status the client saw; 0 = no answer in time. */
  http: number;
  latencyMs: number;
  queries: number;
  /** Total ms a connection was held. */
  connMs: number;
  spent: Record<Doing, number>;
  spans: Span[];
  steps: Step[];
  row: "none" | "NEW" | "PAID" | "CANCELLED";
  charged: boolean;
  incidents: Incident[];
}

export type Counts = Record<Doing, number>;

export interface Sample {
  t: number;
  up: boolean;
  /** Requests holding a thread, by what they do. */
  threads: number;
  threadWait: number;
  threadDoing: Counts;
  conns: number;
  connWait: number;
  /** Connections, by what their request does. */
  connDoing: Counts;
  dbActive: number;
  heapUsed: number;
  live: number;
  rss: number;
  /** The part of rss that isn't heap. */
  offHeap: number;
  gc: boolean;
  pinned: number;
}

export interface Second {
  ok: number;
  failed: number;
  productFailed: number;
  slow: number;
  /** Heap still in use after the last collection, in MB. */
  live: number;
  heapUsed: number;
  gcMs: number;
  connWait: number;
  up: boolean;
}

export interface SpringMetrics {
  requests: number;
  ok: number;
  productOk: number;
  /** Without the time Payment itself takes. */
  p99: number;
  connWaitMax: number;
  gcShare: number;
  wrongData: number;
  failed: number;
  slow: number;
  ghosts: number;
  charged: number;
  oversold: number;
  deadlocks: number;
  restarts: number;
  maxThreads: number;
  maxConns: number;
  queriesPerList: number;
  /** MB per minute that the cache adds and never frees. */
  heapGrowth: number;
}

export interface SpringResult {
  requests: Request[];
  metrics: SpringMetrics;
  seconds: Second[];
  samples: Sample[];
  crashes: Array<{ t: number; why: "oom" | "killed" }>;
  window: { start: number; end: number } | null;
}

export interface SimOptions {
  seed?: number;
  durationS?: number;
  window?: [number, number];
  sampleMs?: number;
}

/* ------------------------------------------------------------------ helpers */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const zeroCounts = (): Counts => ({ thread: 0, core: 0, cpu: 0, gc: 0, conn: 0, query: 0, lock: 0, payment: 0 });
export const fmtMs = (ms: number): string => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);

/** A fixed number of slots, first come first served. A waiter may give up (its signal resolves early). */
class Slots {
  busy = 0;
  private queue: Array<Signal<boolean>> = [];
  readonly size: number;
  constructor(size: number) {
    this.size = size;
  }
  get waiting(): number {
    let n = 0;
    for (const s of this.queue) if (!s.done) n++;
    return n;
  }
  acquire(): Signal<boolean> {
    const s = new Signal<boolean>();
    if (this.busy < this.size) {
      this.busy++;
      s.resolve(true);
    } else this.queue.push(s);
    return s;
  }
  release(): void {
    let next = this.queue.shift();
    while (next?.done) next = this.queue.shift();
    if (next) next.resolve(true);
    else this.busy--;
  }
}

/** The JVM is gone: unwinds a request's process. */
class Dead extends Error {}
class AppError extends Error {
  readonly checked: boolean;
  readonly http: number;
  readonly why: Cause | null;
  constructor(name: string, checked: boolean, http: number, why: Cause | null = null) {
    super(name);
    this.checked = checked;
    this.http = http;
    this.why = why;
  }
}

interface Tx {
  slots: Slots | null;
  since: number;
  locks: Set<string>;
  onCommit: Array<() => void>;
}

interface Live extends Request {
  doing: Doing;
  since: number;
  answered: boolean;
  dead: boolean;
  conns: number;
  txs: Set<Tx>;
  session: Tx | null;
  luck: { soldOut: boolean; declined: boolean; sale: boolean; single: boolean; flip: boolean; item: number; lat: number };
  dataCause: Cause | null;
  oversold: boolean;
  causeAt: Cause | null;
  via: Incident["via"];
}

interface RowLock {
  owner: Tx;
  queue: Array<{ tx: Tx; sig: Signal<"ok" | "deadlock"> }>;
}

/* ------------------------------------------------------------------ simulation */
export function simulate(cfg: SpringConfig, faults: Faults, opts: SimOptions = {}): SpringResult {
  const durationMs = (opts.durationS ?? 60) * 1000;
  const [ws, we] = opts.window ?? [15, 35];
  const seed = opts.seed ?? 7;
  const k = new Kernel();
  const timed = faults.burst > 1 || faults.paymentSlowMs > 0;
  const inRush = (t: number) => timed && t >= ws * 1000 && t < we * 1000;
  const virtual = cfg.threads === "virtual";
  const heapMax = heapMb(cfg);

  /* ---- the JVM ---- */
  let up = true;
  let threads = new Slots(virtual ? 1e9 : (cfg.threads as number));
  let cores = new Slots(CORES);
  let conns = new Slots(cfg.pool);
  let monitor = new Slots(1);
  let pausedUntil = 0;
  let gcTotal = 0;
  const gcPerSecond = new Map<number, number>();
  let cacheMb = 0;
  let heapUsed = BASE_LIVE_MB + faults.catalogMb;
  let heapPeak = heapUsed;
  let liveAfterGc = heapUsed;
  let threadPeak = 10;
  let pinned = 0;
  const crashes: SpringResult["crashes"] = [];
  const inflight = new Set<Live>();
  /** Those that hold a thread. */
  const running = new Set<Live>();

  /* ---- the database ---- */
  const dbCores = new Slots(DB_CORES);
  let dbActive = 0;
  const rowLocks = new Map<string, RowLock>();
  const stock = new Map<string, number>();
  const taken = new Map<string, number>();
  const plenty = faults.saleStock <= 0;
  const left = (row: string) => (plenty || !row.startsWith("sale") ? 1e9 : (stock.get(row) ?? faults.saleStock));
  let deadlocks = 0;
  let connWaitMax = 0;

  /* ---- bookkeeping ---- */
  const set = (r: Live, d: Doing) => {
    r.spent[r.doing] += k.now - r.since;
    r.doing = d;
    r.since = k.now;
  };
  const span = (r: Live, who: Who, name: string, start: number, isWait: boolean) => {
    if (r.spans.length > 40) return;
    const s = start - r.at;
    const e = k.now - r.at;
    const last = r.spans[r.spans.length - 1];
    if (last && last.name === name && last.who === who) {
      last.end = e;
      last.n++;
    } else if (!isWait || e - s >= 1) r.spans.push({ who, name, start: s, end: e, wait: isWait, n: 1 });
  };
  const note = (r: Live, who: Who, label: string, kind: Step["kind"] = "ok") => {
    if (r.kind === "checkout" || kind === "fail") r.steps.push({ t: k.now - r.at, who, label, kind });
  };
  const alive = (r: Live) => {
    if (r.dead) throw new Dead();
  };

  const doingOf = (list: Iterable<Live>, weight: (r: Live) => number): Counts => {
    const c = zeroCounts();
    for (const r of list) c[r.doing] += weight(r);
    return c;
  };
  const top = (c: Counts): Doing => (Object.keys(c) as Doing[]).reduce((a, b) => (c[b] > c[a] ? b : a), "cpu");

  /** What holders were doing since `from`: a single moment can mislead, for example just after ten timeouts. */
  const since = (from: number, key: "threadDoing" | "connDoing"): Counts => {
    const c = doingOf(running, key === "connDoing" ? (r) => r.conns : () => 1);
    for (let i = samples.length - 1; i >= 0 && samples[i].t >= from; i--) for (const d of Object.keys(c) as Doing[]) c[d] += samples[i][key][d];
    return c;
  };
  /** Why connections aren't coming back: what their holders are doing. */
  const connCause = (from: number): Cause => {
    const c = since(from, "connDoing");
    if (c.conn > 0 && c.conn >= c.payment && c.conn >= c.query) return "conn-locked";
    return holderCause(top(c), "conn-payment", from);
  };
  const holderCause = (d: Doing, payment: Cause, from: number): Cause => {
    switch (d) {
      case "payment":
        return payment;
      case "conn":
        return connCause(from);
      case "lock":
        return "lock-wait";
      case "gc":
        return "gc";
      case "query":
        return cfg.fetch === "lazy" ? "n-plus-one" : "db-busy";
      default:
        return pinned ? "pinned" : "cpu";
    }
  };
  /** The main reason this request is late, judged at this moment. */
  const lateCause = (r: Live): [Cause, Incident["via"]] => {
    const spent = { ...r.spent };
    spent[r.doing] += k.now - r.since;
    const d = (Object.keys(spent) as Doing[]).reduce((a, b) => (spent[b] > spent[a] ? b : a), "cpu");
    if (d === "thread") return [holderCause(top(since(r.at, "threadDoing")), "threads-payment", r.at), "thread"];
    if (d === "conn") return [connCause(r.at), "conn"];
    if (d === "query") return [r.kind === "orders" && cfg.fetch === "lazy" ? "n-plus-one" : "db-busy", null];
    return [holderCause(d, "payment-slow", r.at), null];
  };

  const answer = (r: Live, http: number, why: Cause | null = null) => {
    if (r.answered) return;
    r.answered = true;
    r.http = http;
    r.latencyMs = k.now - r.at;
    [r.causeAt, r.via] = why ? [why, null] : lateCause(r);
  };

  /* ---- memory ---- */
  const liveNow = () => BASE_LIVE_MB + faults.catalogMb + cacheMb + (virtual ? inflight.size : threads.busy) * REQUEST_LIVE_MB;
  const crash = (why: "oom" | "killed") => {
    crashes.push({ t: k.now, why });
    up = false;
    for (const r of [...inflight]) {
      set(r, r.doing);
      note(r, "jvm", why === "oom" ? "OutOfMemoryError: Java heap space. The JVM exits." : "The container passed its memory limit. Killed, exit code 137.", "fail");
      answer(r, 502, why);
      r.dead = true;
      for (const tx of [...r.txs]) dropLocks(tx);
      settle(r);
    }
    inflight.clear();
    running.clear();
    k.at(k.now + RESTART_MS, () => {
      threads = new Slots(threads.size);
      cores = new Slots(CORES);
      conns = new Slots(cfg.pool);
      monitor = new Slots(1);
      pinned = 0;
      cacheMb = 0;
      heapUsed = heapPeak = liveAfterGc = BASE_LIVE_MB + faults.catalogMb;
      threadPeak = 10;
      pausedUntil = k.now;
      up = true;
    });
  };
  const rss = () => heapPeak + NATIVE_MB + (virtual ? 5 : threadPeak * STACK_MB);
  const alloc = (mb: number) => {
    if (!up) return;
    if (heapUsed + mb > heapMax * 0.95) {
      const live = liveNow();
      liveAfterGc = live;
      if (live > heapMax * 0.94) return crash("oom");
      const pause = 8 + live * 0.2;
      gcTotal += pause;
      const sec = Math.floor(k.now / 1000);
      gcPerSecond.set(sec, (gcPerSecond.get(sec) ?? 0) + pause);
      pausedUntil = Math.max(k.now, pausedUntil) + pause;
      heapUsed = live;
    }
    heapUsed += mb;
    heapPeak = Math.max(heapPeak, heapUsed);
    if (rss() > CONTAINER_MB) crash("killed");
  };

  /* ---- steps a request is made of ---- */
  function* cpu(r: Live, ms: number): Proc<void> {
    const c = cores;
    const got = c.acquire();
    if (!got.done) {
      set(r, "core");
      const t0 = k.now;
      yield* wait(got);
      alive(r);
      span(r, "jvm", "waits for a CPU core", t0, true);
    }
    while (k.now < pausedUntil) {
      set(r, "gc");
      const t0 = k.now;
      yield pausedUntil - k.now;
      alive(r);
      span(r, "jvm", "garbage collection", t0, true);
    }
    set(r, "cpu");
    yield ms;
    alive(r);
    c.release();
  }

  function* connection(r: Live, second: boolean): Proc<Slots> {
    const pool = conns;
    const got = pool.acquire();
    if (!got.done) {
      const before = r.doing;
      set(r, "conn");
      const t0 = k.now;
      k.at(k.now + CONNECTION_TIMEOUT, () => got.resolve(false));
      const ok = yield* wait(got);
      alive(r);
      connWaitMax = Math.max(connWaitMax, k.now - t0);
      span(r, "pool", second ? "waits for a second connection" : "waits for a connection", t0, true);
      if (!ok) {
        note(r, "pool", "Connection is not available, request timed out after 30 s", "fail");
        throw new AppError("SQLTransientConnectionException", false, 500, connCause(r.at));
      }
      set(r, before);
    }
    r.conns++;
    return pool;
  }

  function* begin(r: Live, own = false): Proc<Tx> {
    if (cfg.osiv && !own) {
      if (!r.session) {
        const slots = yield* connection(r, false);
        r.session = { slots, since: k.now, locks: new Set(), onCommit: [] };
      }
      const tx: Tx = { slots: null, since: k.now, locks: new Set(), onCommit: [] };
      r.txs.add(tx);
      return tx;
    }
    const slots = yield* connection(r, r.conns > 0);
    const tx: Tx = { slots, since: k.now, locks: new Set(), onCommit: [] };
    r.txs.add(tx);
    return tx;
  }
  const giveBack = (r: Live, tx: Tx) => {
    if (!tx.slots) return;
    tx.slots.release();
    tx.slots = null;
    r.conns--;
    r.connMs += k.now - tx.since;
  };
  function* end(r: Live, tx: Tx, commit: boolean): Proc<void> {
    try {
      yield* query(r, commit ? "COMMIT" : "ROLLBACK", 0.6);
      if (commit) for (const f of tx.onCommit) f();
    } finally {
      dropLocks(tx);
      r.txs.delete(tx);
      if (!r.dead) giveBack(r, tx);
    }
  }

  function* query(r: Live, name: string, ms: number): Proc<void> {
    const t0 = k.now;
    set(r, "query");
    if (name !== "COMMIT" && name !== "ROLLBACK") r.queries++;
    dbActive++;
    try {
      yield faults.dbRttMs;
      const got = dbCores.acquire();
      if (!got.done) yield* wait(got);
      // Too many active connections: context switches, cache misses and lock queues inside the database.
      yield ms * (1 + 0.03 * Math.max(0, dbActive - 3 * DB_CORES));
      dbCores.release();
    } finally {
      dbActive--;
    }
    alive(r);
    span(r, "db", name, t0, false);
    set(r, "cpu");
  }

  /* ---- row locks ---- */
  const waitsFor = (tx: Tx): Tx | null => {
    for (const l of rowLocks.values()) if (l.queue.some((q) => q.tx === tx && !q.sig.done)) return l.owner;
    return null;
  };
  const inCycle = (tx: Tx): boolean => {
    let cur = waitsFor(tx);
    for (let i = 0; cur && i < 50; i++) {
      if (cur === tx) return true;
      cur = waitsFor(cur);
    }
    return false;
  };
  function dropLocks(tx: Tx): void {
    for (const row of tx.locks) {
      const l = rowLocks.get(row);
      if (!l || l.owner !== tx) continue;
      let next = l.queue.shift();
      while (next?.sig.done) next = l.queue.shift();
      if (next) {
        l.owner = next.tx;
        next.tx.locks.add(row);
        next.sig.resolve("ok");
      } else rowLocks.delete(row);
    }
    tx.locks.clear();
    for (const l of rowLocks.values()) for (const q of l.queue) if (q.tx === tx) q.sig.resolve("deadlock");
  }
  function rowLock(tx: Tx, row: string): Signal<"ok" | "deadlock"> {
    const sig = new Signal<"ok" | "deadlock">();
    const l = rowLocks.get(row);
    if (!l) {
      rowLocks.set(row, { owner: tx, queue: [] });
      tx.locks.add(row);
      sig.resolve("ok");
    } else if (l.owner === tx) sig.resolve("ok");
    else {
      l.queue.push({ tx, sig });
      const check = () => {
        if (sig.done) return;
        if (inCycle(tx)) {
          deadlocks++;
          sig.resolve("deadlock");
        } else k.at(k.now + DEADLOCK_TIMEOUT, check);
      };
      k.at(k.now + DEADLOCK_TIMEOUT, check);
    }
    return sig;
  }
  function* lockRow(r: Live, tx: Tx, row: string): Proc<void> {
    const sig = rowLock(tx, row);
    if (!sig.done) {
      set(r, "lock");
      const t0 = k.now;
      const res = yield* wait(sig);
      alive(r);
      span(r, "db", `waits for the lock on ${rowName(row)}`, t0, true);
      if (res === "deadlock") {
        note(r, "db", "ERROR: deadlock detected. The database cancels this transaction.", "fail");
        throw new AppError("CannotAcquireLockException", false, 500, "deadlock");
      }
    }
  }

  /** Run a statement in the given transaction, or in one of its own when there is none. */
  function* statement<T>(r: Live, tx: Tx | null, body: (tx: Tx) => Proc<T>): Proc<T> {
    if (tx) return yield* body(tx);
    const own = yield* begin(r);
    let out: T;
    try {
      out = yield* body(own);
    } catch (e) {
      if (!(e instanceof Dead)) yield* end(r, own, false);
      throw e;
    }
    yield* end(r, own, true);
    return out;
  }

  /** What Spring's proxy does around a @Transactional method, or nothing at all when it's bypassed. */
  function* transactional(r: Live, method: string, body: (tx: Tx | null) => Proc<void>): Proc<void> {
    if (cfg.txCall === "self") {
      note(r, "service", `this.${method}(): a plain call, the proxy never sees it. No transaction.`, "note");
      yield* body(null);
      return;
    }
    const tx = yield* begin(r);
    note(r, "proxy", `BEGIN, then ${method}()`);
    try {
      yield* body(tx);
    } catch (e) {
      if (e instanceof Dead) throw e;
      const commits = e instanceof AppError && e.checked && cfg.rollback === "runtime";
      if (commits) {
        note(r, "proxy", `${(e as Error).message} is a checked exception, so: COMMIT`, "fail");
        r.dataCause = "checked";
      } else note(r, "proxy", `${(e as Error).message}, so: ROLLBACK`);
      yield* end(r, tx, commits);
      throw e;
    }
    yield* end(r, tx, true);
    note(r, "proxy", "COMMIT");
  }

  function* reserve(r: Live, tx: Tx | null): Proc<void> {
    if (r.luck.soldOut) {
      yield* statement(r, tx, () => query(r, "SELECT stock", 0.5));
      note(r, "service", "Sold out: throws OutOfStockException", "note");
      throw new AppError("OutOfStockException", true, 409);
    }
    let items = !r.luck.sale ? [`p-${r.luck.item}`] : r.luck.single ? ["sale-A"] : r.luck.flip ? ["sale-B", "sale-A"] : ["sale-A", "sale-B"];
    if (cfg.lockOrder === "sorted") items = [...items].sort();
    for (const row of items) {
      if (cfg.stock === "sql") {
        yield* statement(r, tx, function* (t) {
          yield* query(r, `UPDATE stock … qty > 0 (${rowName(row)})`, 0.5);
          yield* lockRow(r, t, row);
          if (left(row) <= 0) throw new AppError("OutOfStockException", true, 409);
          t.onCommit.push(() => take(r, row, left(row) - 1));
        });
        note(r, "db", `UPDATE ${rowName(row)}: qty = qty - 1 where qty > 0`);
        continue;
      }
      const lock = cfg.stock === "synchronized" ? monitor : null;
      if (lock) {
        const got = lock.acquire();
        if (!got.done) {
          set(r, "lock");
          const t0 = k.now;
          yield* wait(got);
          alive(r);
          span(r, "jvm", "waits for synchronized", t0, true);
        }
      }
      try {
        let seen = 0;
        yield* statement(r, tx, function* () {
          yield* query(r, `SELECT stock (${rowName(row)})`, 0.5);
          seen = left(row);
        });
        yield* cpu(r, 0.8);
        if (seen <= 0) throw new AppError("OutOfStockException", true, 409);
        yield* statement(r, tx, function* (t) {
          yield* query(r, `UPDATE stock (${rowName(row)})`, 0.5);
          yield* lockRow(r, t, row);
          t.onCommit.push(() => take(r, row, seen - 1));
        });
        note(r, "db", row.startsWith("sale") && !plenty ? `Read ${rowName(row)}: ${seen} left. Wrote ${seen - 1}.` : `Read, then wrote ${rowName(row)}`);
      } finally {
        if (lock && !r.dead) lock.release();
      }
    }
  }
  const take = (r: Live | null, row: string, next: number) => {
    if (!row.startsWith("sale") || plenty) return;
    stock.set(row, next);
    const n = (taken.get(row) ?? 0) + 1;
    taken.set(row, n);
    if (r && n > faults.saleStock) r.oversold = true;
  };
  const restock = (r: Live) => {
    if (!r.luck.sale || plenty) return;
    for (const row of r.luck.single ? ["sale-A"] : ["sale-A", "sale-B"]) {
      stock.set(row, left(row) + 1);
      taken.set(row, (taken.get(row) ?? 1) - 1);
    }
  };

  function* charge(r: Live): Proc<void> {
    const pin = virtual && cfg.jdk === 21 && faults.legacySdk;
    const c = cores;
    if (pin) {
      const got = c.acquire();
      if (!got.done) {
        set(r, "core");
        const t0 = k.now;
        yield* wait(got);
        alive(r);
        span(r, "jvm", "waits for a CPU core", t0, true);
      }
      pinned++;
    }
    set(r, "payment");
    const t0 = k.now;
    yield PAYMENT_MS * r.luck.lat + (inRush(r.at) ? faults.paymentSlowMs : 0);
    alive(r);
    if (pin) {
      pinned--;
      c.release();
    }
    span(r, "payment", pin ? "charge (pins a CPU core)" : "charge", t0, false);
    set(r, "cpu");
    if (r.luck.declined) {
      note(r, "payment", "Card declined: throws PaymentDeclinedException", "note");
      throw new AppError("PaymentDeclinedException", false, 402);
    }
    r.charged = true;
    note(r, "payment", "Card charged");
  }

  function* audit(r: Live, tx: Tx | null): Proc<void> {
    if (cfg.audit === "same" || !tx) {
      yield* statement(r, tx, () => query(r, "INSERT audit", 0.5));
      return;
    }
    note(r, "proxy", "REQUIRES_NEW: the first transaction waits, and a second connection is needed", "note");
    const own = yield* begin(r, true);
    yield* query(r, "INSERT audit", 0.5);
    yield* end(r, own, true);
  }

  const insert = (r: Live, tx: Tx | null) =>
    statement(r, tx, function* (t) {
      yield* query(r, "INSERT order", 0.6);
      t.onCommit.push(() => (r.row = "NEW"));
      note(r, "db", "INSERT order (NEW)");
    });
  const markAs = (r: Live, tx: Tx | null, s: "PAID" | "CANCELLED") =>
    statement(r, tx, function* (t) {
      yield* query(r, `UPDATE order (${s})`, 0.6);
      t.onCommit.push(() => (r.row = s));
      note(r, "db", `UPDATE order (${s})`);
    });

  function* checkout(r: Live): Proc<void> {
    if (cfg.txScope === "whole") {
      yield* transactional(r, "placeOrder", function* (tx) {
        yield* insert(r, tx);
        yield* reserve(r, tx);
        yield* charge(r);
        yield* markAs(r, tx, "PAID");
        yield* audit(r, tx);
      });
      return;
    }
    yield* transactional(r, "reserve", function* (tx) {
      yield* insert(r, tx);
      yield* reserve(r, tx);
    });
    try {
      yield* charge(r);
    } catch (e) {
      if (e instanceof Dead) throw e;
      yield* transactional(r, "cancel", function* (tx) {
        yield* markAs(r, tx, "CANCELLED");
        yield* statement(r, tx, function* (t) {
          yield* query(r, "UPDATE stock (put back)", 0.5);
          t.onCommit.push(() => restock(r));
        });
      });
      throw e;
    }
    yield* transactional(r, "confirm", function* (tx) {
      yield* markAs(r, tx, "PAID");
      yield* audit(r, tx);
    });
  }

  function* orderList(r: Live): Proc<void> {
    const tx = yield* begin(r);
    try {
      if (cfg.fetch === "join") yield* query(r, "SELECT orders JOIN FETCH items", faults.listMs * 1.6);
      else {
        yield* query(r, "SELECT orders", faults.listMs);
        for (let i = 0; i < PAGE_SIZE; i++) yield* query(r, "SELECT items WHERE order_id = ?", 0.25);
      }
    } finally {
      if (!r.dead) {
        r.txs.delete(tx);
        giveBack(r, tx);
      }
    }
    yield* cpu(r, 3);
  }

  function* handle(r: Live): Proc<void> {
    const pool = threads;
    const got = pool.acquire();
    if (!got.done) {
      yield* wait(got);
      alive(r);
      span(r, "web", "waits for a thread", r.at, true);
    }
    running.add(r);
    threadPeak = Math.max(threadPeak, pool.busy);
    set(r, "cpu");
    try {
      alloc(REQUEST_ALLOC_MB);
      alive(r);
      yield* cpu(r, 1.5);
      if (r.kind === "product") {
        cacheMb = cfg.cache === "unbounded" ? cacheMb + CACHE_ENTRY_MB : Math.min(CACHE_MAX_MB, cacheMb + CACHE_ENTRY_MB);
        yield* cpu(r, 1.5);
      } else if (r.kind === "orders") yield* orderList(r);
      else yield* checkout(r);
      set(r, r.doing);
      answer(r, 200);
    } catch (e) {
      if (e instanceof Dead) return;
      if (!(e instanceof AppError)) throw e;
      set(r, r.doing);
      if (e.http === 500 && !r.answered) note(r, "web", `500: ${e.message}`, "fail");
      if (r.row === "NEW" && cfg.txCall === "self") r.dataCause = "self";
      answer(r, e.http, e.why);
    }
    if (r.session) {
      const s = r.session;
      r.session = null;
      giveBack(r, s);
    }
    running.delete(r);
    pool.release();
    inflight.delete(r);
    settle(r);
  }

  /* ---- judging a finished request ---- */
  function settle(r: Live): void {
    const cause = r.causeAt ?? "cpu";
    const add = (type: IncidentType, c: Cause, detail: string) => r.incidents.push({ type, cause: c, via: c === r.causeAt ? r.via : null, detail });
    const errored = r.http !== 200;
    if (r.oversold) add("oversold", "race", "Sold an item that wasn’t there any more.");
    if (r.kind === "checkout" && errored && r.row === "NEW" && !r.charged && r.dataCause) add("ghost", r.dataCause, `The customer saw an error, but the order was saved${r.dataCause === "self" && r.luck.declined ? " and the stock is gone" : ""}.`);
    if (r.kind === "checkout" && r.charged && r.row === "none") add("charged", cause, "The card was charged, then the transaction rolled back. No order exists.");
    if (r.http === 0) add("failed", cause, "No answer within 5 s.");
    else if (r.http >= 500) add("failed", cause, r.http === 502 ? "The app went down in the middle of this request." : "The customer saw an error page.");
    else if (ownTime(r) > SLOW_MS) add("slow", cause, `Took ${fmtMs(ownTime(r))}${r.kind === "checkout" ? ", not counting Payment" : ""}.`);
  }

  /* ---- arrivals ---- */
  const requests: Live[] = [];
  const arrive = (id: number, at: number, kind: Kind, luck: Live["luck"]) => {
    const r: Live = {
      id, at, kind, http: 200, latencyMs: 0, queries: 0, connMs: 0, spent: zeroCounts(), spans: [], steps: [], row: "none", charged: false, incidents: [],
      doing: "thread", since: at, answered: false, dead: false, conns: 0, txs: new Set(), session: null, luck, dataCause: null, oversold: false, causeAt: null, via: null,
    };
    requests.push(r);
    k.at(at, () => {
      if (!up) {
        r.steps.push({ t: 0, who: "jvm", label: "The app is restarting. Connection refused.", kind: "fail" });
        r.answered = true;
        r.http = 502;
        r.causeAt = crashes[crashes.length - 1]?.why ?? "oom";
        r.incidents.push({ type: "failed", cause: r.causeAt, via: null, detail: "The app was restarting." });
        return;
      }
      inflight.add(r);
      k.spawn(handle(r));
      k.at(at + CLIENT_TIMEOUT, () => {
        if (r.answered) return;
        note(r, "client", "Gives up after 5 s", "fail");
        answer(r, 0);
      });
    });
  };
  const plan: Array<{ at: number; kind: Kind; luck: Live["luck"] }> = [];
  (["product", "orders", "checkout"] as const).forEach((kind, i) => {
    const rate = kind === "product" ? faults.products : kind === "orders" ? faults.lists : faults.checkouts;
    if (rate <= 0) return;
    const rnd = mulberry32(seed * 7919 + i * 104729 + 31);
    let t = 0;
    while (t < durationMs) {
      const now = rate * (inRush(t) ? faults.burst : 1);
      t += (1000 / now) * -Math.log(1 - rnd());
      const u = [rnd(), rnd(), rnd(), rnd(), rnd(), rnd()];
      if (t < durationMs) plan.push({ at: t, kind, luck: { soldOut: u[0] < faults.soldOut, declined: u[1] < faults.declines, sale: u[2] < faults.sale, flip: u[3] < 0.5, single: !plenty && u[3] % 0.2 < 0.12, item: Math.floor(u[4] * 5000), lat: 0.75 + u[5] * 0.5 } });
    }
  });
  plan.sort((a, b) => a.at - b.at).forEach((p, id) => arrive(id, p.at, p.kind, p.luck));

  /* ---- the second pod: same database, its own JVM ---- */
  if (faults.secondPod && faults.sale > 0) {
    const rnd = mulberry32(seed * 31 + 5);
    let t = 0;
    while (t < durationMs) {
      t += (1000 / Math.max(0.5, faults.checkouts * faults.sale)) * -Math.log(1 - rnd());
      k.at(t, () => k.spawn(otherPod()));
    }
  }
  function* otherPod(): Proc<void> {
    const tx: Tx = { slots: null, since: 0, locks: new Set(), onCommit: [] };
    for (const row of ["sale-A", "sale-B"]) {
      yield faults.dbRttMs + 0.5;
      const seen = left(row);
      if (cfg.stock !== "sql") {
        if (seen <= 0) break;
        yield 1 + faults.dbRttMs;
      }
      const got = rowLock(tx, row);
      if (!got.done && (yield* wait(got)) === "deadlock") {
        tx.onCommit = [];
        break;
      }
      if (cfg.stock === "sql" && left(row) <= 0) break;
      tx.onCommit.push(() => take(null, row, (cfg.stock === "sql" ? left(row) : seen) - 1));
    }
    yield faults.dbRttMs + 0.6;
    if (tx.onCommit.length === 2) for (const f of tx.onCommit) f();
    dropLocks(tx);
  }

  /* ---- sampling ---- */
  const samples: Sample[] = [];
  const sampleMs = opts.sampleMs ?? 250;
  let maxThreads = 0;
  let maxConns = 0;
  for (let t = 0; t <= durationMs; t += sampleMs)
    k.at(t, () => {
      const busy = up ? (virtual ? inflight.size : threads.busy) : 0;
      maxThreads = Math.max(maxThreads, busy);
      maxConns = Math.max(maxConns, conns.busy);
      const waiting = up ? threads.waiting : 0;
      samples.push({
        t, up, threads: busy, threadWait: waiting,
        threadDoing: doingOf(running, () => 1),
        conns: up ? conns.busy : 0, connWait: up ? conns.waiting : 0,
        connDoing: doingOf(running, (r) => r.conns),
        dbActive, heapUsed: up ? heapUsed : 0, live: up ? liveAfterGc : 0, rss: up ? rss() : 0, offHeap: up ? rss() - heapPeak : 0, gc: k.now < pausedUntil, pinned,
      });
    });

  k.run(durationMs + 65000);
  for (const r of requests) if (!r.answered) {
    answer(r, 0);
    settle(r);
  }

  /* ---- totals ---- */
  const seconds: Second[] = Array.from({ length: Math.ceil(durationMs / 1000) }, (_, i) => ({ ok: 0, failed: 0, productFailed: 0, slow: 0, live: 0, heapUsed: 0, gcMs: Math.min(1000, gcPerSecond.get(i) ?? 0), connWait: 0, up: true }));
  for (const r of requests) {
    const s = seconds[Math.min(seconds.length - 1, Math.floor(r.at / 1000))];
    if (good(r)) s.ok++;
    else {
      s.failed++;
      if (r.kind === "product") s.productFailed++;
    }
    if (r.incidents.some((i) => i.type === "slow")) s.slow++;
  }
  for (const s of samples) {
    const sec = seconds[Math.floor(s.t / 1000)];
    if (!sec) continue;
    sec.live = s.live;
    sec.heapUsed = Math.max(sec.heapUsed, s.heapUsed);
    sec.connWait = Math.max(sec.connWait, s.connWait);
    if (!s.up) sec.up = false;
  }
  const count = (t: IncidentType) => requests.filter((r) => r.incidents.some((i) => i.type === t)).length;
  const own = requests.map(ownTime).sort((a, b) => a - b);
  const products = requests.filter((r) => r.kind === "product");
  const lists = requests.filter((r) => r.kind === "orders" && r.http === 200);
  const wrong: IncidentType[] = ["ghost", "charged", "oversold"];
  const metrics: SpringMetrics = {
    requests: requests.length,
    ok: requests.filter(good).length / Math.max(1, requests.length),
    productOk: products.filter(good).length / Math.max(1, products.length),
    p99: own[Math.min(own.length - 1, Math.floor(own.length * 0.99))] ?? 0,
    connWaitMax,
    gcShare: gcTotal / durationMs,
    wrongData: requests.filter((r) => r.incidents.some((i) => wrong.includes(i.type))).length,
    failed: count("failed"),
    slow: count("slow"),
    ghosts: count("ghost"),
    charged: count("charged"),
    oversold: count("oversold"),
    deadlocks,
    restarts: crashes.length,
    maxThreads,
    maxConns,
    queriesPerList: lists.length ? Math.max(...lists.map((r) => r.queries)) : 0,
    heapGrowth: cfg.cache === "unbounded" ? Math.round((products.length * CACHE_ENTRY_MB * 60000) / durationMs) : 0,
  };
  return { requests: requests.map(strip), metrics, seconds, samples, crashes, window: timed ? { start: ws, end: we } : null };
}

const rowName = (row: string) => (row === "sale-A" ? "item A" : row === "sale-B" ? "item B" : "the item");
const ownTime = (r: Request) => Math.max(0, r.latencyMs - (r.kind === "checkout" ? r.spent.payment : 0));
/** The client got a proper answer in time. “Sold out” and “card declined” are proper answers. */
const good = (r: Request) => r.http > 0 && r.http < 500;

function strip(r: Live): Request {
  const { id, at, kind, http, latencyMs, queries, connMs, spent, spans, steps, row, charged, incidents } = r;
  return { id, at, kind, http, latencyMs, queries, connMs, spent, spans, steps, row, charged, incidents };
}

/* ------------------------------------------------------------------ diagnosis */
export interface Diagnosis {
  stage: StageId;
  problem: string;
  fix: string;
  /** The setting to open and highlight; absent when nothing that is still free would help. */
  key?: keyof SpringConfig;
}

export const KEY_STAGE: Record<keyof SpringConfig, StageId> = {
  threads: "web",
  jdk: "web",
  txCall: "proxy",
  rollback: "proxy",
  txScope: "proxy",
  audit: "proxy",
  fetch: "jpa",
  osiv: "jpa",
  pool: "pool",
  stock: "db",
  lockOrder: "db",
  cache: "heap",
  heap: "heap",
};

interface Advice {
  key: keyof SpringConfig;
  when: boolean;
  fix: string;
}

/** What went wrong for one request, and the most useful setting to change next (skipping locked ones). */
export function diagnose(i: Incident, cfg: SpringConfig, locked: ReadonlyArray<keyof SpringConfig> = []): Diagnosis {
  const queued = i.via === "thread" ? "This request never got a thread: they were all taken. " : i.via === "conn" ? "This request waited for a database connection. " : "";
  const advise = (stage: StageId, problem: string, options: Advice[], nothing = "Nothing left to change here: this is what the load itself costs."): Diagnosis => {
    const a = options.find((o) => o.when && !locked.includes(o.key));
    return a ? { stage, problem: queued + problem, fix: a.fix, key: a.key } : { stage, problem: queued + problem, fix: nothing };
  };
  const threads = cfg.threads === "virtual" ? "" : `${cfg.threads}`;
  switch (i.cause) {
    case "threads-payment":
      return advise("web", `All ${threads} threads belong to checkouts that wait for Payment, and a waiting thread can’t do anything else.`, [
        { key: "threads", when: cfg.threads !== "virtual", fix: "Use virtual threads: waiting then costs a little heap instead of a thread. More platform threads would also work, until their stacks don’t fit in the container." },
      ]);
    case "conn-payment":
      return advise("pool", `All ${cfg.pool} connections are held by checkouts that wait for Payment. The database itself has almost nothing to do.`, [
        { key: "txScope", when: cfg.txScope === "whole" && cfg.txCall === "proxy", fix: "Take the Payment call out of the transaction: one short transaction before it, one after it." },
        { key: "osiv", when: cfg.osiv, fix: "Turn off open-in-view. It keeps the connection with the request until the response is sent, even after the transaction has ended." },
        { key: "txScope", when: cfg.txScope === "whole", fix: "Take the Payment call out of the transaction: one short transaction before it, one after it." },
      ]);
    case "conn-locked":
      return advise("proxy", `The pool has locked itself up. Each of the ${cfg.pool} connections is held by a checkout that waits for a second one, for its audit row. Nobody can finish.`, [
        { key: "audit", when: cfg.audit === "requires-new", fix: "Write the audit row in the same transaction. REQUIRES_NEW keeps the first connection and asks for another." },
        { key: "osiv", when: cfg.osiv, fix: "Turn off open-in-view, so a request doesn’t keep a connection it isn’t using." },
      ]);
    case "n-plus-one":
      return advise("jpa", `The order list runs 1 query for the orders and then ${PAGE_SIZE} more, one per order, and holds its connection all that time.`, [
        { key: "fetch", when: cfg.fetch === "lazy", fix: "Load the orders with their items in one query: JOIN FETCH or @EntityGraph." },
      ]);
    case "db-busy":
      return advise("pool", cfg.pool > 10 ? `The database has ${DB_CORES} cores and up to ${cfg.pool} queries at once. They fight over the cores, so each one gets slower, and that makes the queue longer.` : "The database can’t keep up with this many queries.", [
        { key: "pool", when: cfg.pool > 10, fix: `Make the pool smaller. About 2 × cores + 1 (here 10) keeps ${DB_CORES} cores busy; the others wait their turn in the pool, which is cheap.` },
        { key: "fetch", when: cfg.fetch === "lazy", fix: "Send fewer queries: load the orders with their items in one." },
      ]);
    case "payment-slow":
      return advise("payment", "Payment itself was slow. Your own code hardly took any time.", [], "Not something this service can fix. A timeout, a breaker and doing it in the background are in the Microservices topic.");
    case "pinned":
      return advise("web", `The payment SDK waits for the network inside a synchronized block. On Java 21 that nails the virtual thread to its CPU core’s carrier thread, and there are only ${CORES}. Every other request waits.`, [
        { key: "jdk", when: cfg.jdk === 21, fix: "Run on Java 25. Since Java 24 a virtual thread lets go of its carrier inside synchronized too." },
        { key: "threads", when: cfg.threads === "virtual", fix: "Go back to platform threads until the SDK is fixed." },
      ]);
    case "deadlock":
    case "lock-wait":
      if (cfg.stock === "synchronized")
        return advise("db", "One request holds the Java lock and waits for a row. The row’s owner waits for the Java lock. The database can’t see the Java half, so it never breaks the deadlock.", [
          { key: "stock", when: true, fix: "Drop synchronized and let the database do the counting, in one UPDATE." },
        ]);
      return advise("db", i.cause === "deadlock" ? "Two checkouts locked the same two rows in opposite order and waited for each other. After 1 s the database cancelled this one." : "Rows of the sale items were locked by checkouts that were deadlocked with each other. While they wait, everybody else queues behind them.", [
        { key: "lockOrder", when: cfg.lockOrder === "as-is", fix: "Always lock rows in the same order: sort the items by ID first. Then a circle can’t form." },
        { key: "txScope", when: cfg.txScope === "whole", fix: "Take Payment out of the transaction. Row locks are held until the commit, so for the whole call." },
      ]);
    case "gc":
    case "oom": {
      const small = i.cause === "gc" ? "The app spends its time collecting garbage: the heap is almost full of things that are still in use, so each collection frees little and the next one follows at once." : "The heap filled up with objects that are still in use: OutOfMemoryError, and the pod restarts.";
      return advise("heap", cfg.cache === "unbounded" ? `${small} Look at the memory left after each collection: it only goes up. That’s a leak, the product cache.` : `${small} The memory left after each collection is flat, so nothing leaks. The heap is too small.`, [
        { key: "cache", when: cfg.cache === "unbounded", fix: "Give the cache a maximum size (Caffeine, maximumSize). A bigger heap would only move the crash to later." },
        { key: "heap", when: cfg.heap < 75, fix: "Give the heap up to about 75% of the container (-XX:MaxRAMPercentage=75). By default Java takes only 25%." },
      ]);
    }
    case "killed":
      return advise("heap", `No Java error, just exit code 137. Heap, thread stacks, metaspace and buffers together passed the container’s ${CONTAINER_MB} MB, so the kernel killed it.`, [
        { key: "heap", when: cfg.heap > 75, fix: "Leave room for what isn’t heap: at most about 75% of the container." },
        { key: "threads", when: cfg.threads === 800, fix: "Fewer platform threads: each one needs its own stack outside the heap. Virtual threads keep theirs on the heap, and small." },
        { key: "cache", when: cfg.cache === "unbounded", fix: "Give the cache a maximum size." },
      ]);
    case "checked":
      return advise("proxy", "OutOfStockException is a checked exception. By default Spring rolls back only on RuntimeException and Error, so it committed the half-made order.", [
        { key: "rollback", when: cfg.rollback === "runtime", fix: "Roll back on every exception: @Transactional(rollbackFor = Exception.class), or rollbackOn = ALL_EXCEPTIONS for the whole app." },
      ]);
    case "self":
      return advise("proxy", "@Transactional did nothing: the method was called as this.reserve() from the same class, so the call never went through Spring’s proxy. Every statement was saved on its own.", [
        { key: "txCall", when: cfg.txCall === "self", fix: "Move the method to another bean and call it there, so the call goes through the proxy." },
      ]);
    case "race":
      return advise("db", `Two requests read the same stock, both subtracted 1 and both wrote the same number. One sale was never counted.${cfg.stock === "synchronized" ? " synchronized ends before the commit, and the second pod doesn’t have this lock at all." : ""}`, [
        { key: "stock", when: cfg.stock !== "sql", fix: "Check and subtract in one statement: UPDATE … SET qty = qty - 1 WHERE id = ? AND qty > 0." },
      ]);
    case "cpu":
      return advise("web", "Too much work at once for the pod’s CPU cores.", []);
  }
}
