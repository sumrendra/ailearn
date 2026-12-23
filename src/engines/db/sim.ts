/**
 * Database Lab engine: a seeded discrete-event simulation of one PostgreSQL-like database for 60 seconds.
 *
 * Reads are planned by ./plan.ts and use one of four cores. Writes run in real transactions: row versions, snapshots,
 * row and table locks, first-updater-wins and a check for write skew at commit. Dead rows pile up until vacuum may
 * remove them. So lost updates, lock queues, retries and bloat come out of the mechanics, they aren't scripted.
 * Arrivals come from the seed, so the same customers show up under every configuration.
 */
import { Kernel, Signal, wait, type Proc } from "../micro/kernel.ts";
import { NEW_TODAY, big, fmtMs, planFor, sqlFor, type Plan, type PlanConfig, type ReadKind, type ShopSize } from "./plan.ts";

/* ------------------------------------------------------------------ config */
export type Isolation = "read committed" | "repeatable read" | "serializable";

export interface DbConfig extends PlanConfig {
  /** Ten more indexes on payments that no query uses. */
  extra: boolean;
  /** Isolation level of payments and withdrawals. */
  isolation: Isolation;
  /** Run the transaction again when the database says "could not serialize access". */
  retry: boolean;
  /** How a balance is checked and changed. */
  write: "read-write" | "atomic" | "for-update";
  /** Isolation level of the balance report, which runs two queries. */
  report: "read committed" | "repeatable read";
  /** The shop's running total: one row changed early or late in the transaction, or a new row per payment. */
  hotRow: "early" | "late" | "append";
  queue: "for-update" | "skip-locked";
  workers: 10 | 40;
  /** lock_timeout for the release, with a retry. */
  lockTimeout: boolean;
  /** CREATE INDEX CONCURRENTLY. */
  concurrently: boolean;
  /** idle_in_transaction_session_timeout = 10 s. */
  idleTimeout: boolean;
  /** Seconds between two vacuum runs on the job table. */
  vacuumEvery: 10 | 2;
}

export interface Faults {
  /** Requests per second. */
  lists: number;
  totals: number;
  logins: number;
  payments: number;
  withdrawals: number;
  exports: number;
  settlements: number;
  imports: number;
  jobs: number;
  /** A balance report every ten seconds. */
  reports: boolean;
  /** Share of payments sent twice at once from the same wallet, for different things. */
  doubleTaps: number;
  /** Share of withdrawals where both accounts of a family pay out at once. */
  pairs: number;
  /** Share of payments that go to one shop. */
  hot: number;
  /** Row versions a second that other updates leave behind in the job table. */
  churn: number;
  /** Someone left a transaction open at 5 s. */
  idleTx: boolean;
  /** At 20 s a release adds a column to payments, at 40 s it builds an index. */
  release: boolean;
}

export const DEFAULT_CONFIG: DbConfig = {
  main: "shop",
  email: "plain",
  stats: "stale",
  paging: "offset",
  extra: true,
  isolation: "read committed",
  retry: false,
  write: "read-write",
  report: "read committed",
  hotRow: "early",
  queue: "for-update",
  workers: 10,
  lockTimeout: false,
  concurrently: false,
  idleTimeout: false,
  vacuumEvery: 10,
};

export const NO_FAULTS: Faults = {
  lists: 20,
  totals: 0,
  logins: 15,
  payments: 20,
  withdrawals: 0,
  exports: 0,
  settlements: 0,
  imports: 0,
  jobs: 0,
  reports: false,
  doubleTaps: 0,
  pairs: 0,
  hot: 0,
  churn: 0,
  idleTx: false,
  release: false,
};

export const DEFAULT_FAULTS: Faults = { ...NO_FAULTS, lists: 12, totals: 2, logins: 12, payments: 30, withdrawals: 4, exports: 0.5, settlements: 0.2, imports: 1, jobs: 30, reports: true, doubleTaps: 0.05, pairs: 0.3, hot: 0.4, churn: 200, idleTx: true, release: true };

export const DURATION_S = 60;
export const CORES = 4;
/** statement_timeout: the database cancels a query after this. */
export const STATEMENT_TIMEOUT = 2000;
/** One trip from the app to the database and back. */
const RTT = 0.5;
/** Writing the commit record to disk. */
const COMMIT_MS = 2;
/** The app's own checks between reading a balance and changing it. */
const RULES_MS = 15;
export const SLOW_MS = 500;
export const LATE_MS = 5000;
export const JOB_MS = 40;
export const LOCK_TIMEOUT = 300;
export const IDLE_LIMIT_S = 10;
export const IDLE_FROM_S = 5;
export const BATCH = 1000;
export const EXTRA_INDEXES = 10;
const MAX_TRIES = 6;
/** Stepping over one dead row version in the job table. */
const DEAD_MS = 0.002;
const QUANTUM = 5;
const RELEASE = { bi: 15, biEnd: 32, alter: 20, index: 40, buildS: 10 } as const;

/* ------------------------------------------------------------------ results */
export type Kind = ReadKind | "pay" | "withdraw" | "import" | "job" | "report";
export type StageId = "app" | "planner" | "index" | "table" | "locks" | "jobs" | "vacuum" | "release";
export type Who = "app" | "db" | "lock" | "core";
export type Cause =
  | "no-index"
  | "sort"
  | "order"
  | "fetch"
  | "function"
  | "offset"
  | "stats"
  | "extra"
  | "serialization"
  | "lost"
  | "skew"
  | "two-snapshots"
  | "hot-row"
  | "queue"
  | "workers"
  | "bloat"
  | "alter"
  | "build"
  | "same-wallet"
  | "busy";
export type IncidentType = "failed" | "slow" | "late" | "lost" | "broken" | "report";

export interface Incident {
  type: IncidentType;
  cause: Cause;
  /** Its own work was fine; others kept the cores or the lock. */
  via: "core" | "lock" | null;
  detail: string;
}

export interface Span {
  who: Who;
  name: string;
  start: number;
  end: number;
  wait: boolean;
  n: number;
}
export interface Step {
  t: number;
  who: Who;
  label: string;
  kind: "ok" | "fail" | "note";
}

export interface Request {
  id: number;
  at: number;
  kind: Kind;
  shop?: ShopSize;
  page?: number;
  latencyMs: number;
  /** What the app got back. */
  outcome: "ok" | "declined" | "timeout" | "error" | "waiting";
  plan: Plan | null;
  sql: string;
  spans: Span[];
  steps: Step[];
  tries: number;
  lockMs: number;
  coreWaitMs: number;
  incidents: Incident[];
}

/** What sessions in the database are doing. */
export type Doing = "needed" | "wasted" | "core" | "lock" | "app";
export type Counts = Record<Doing, number>;
export interface Sample {
  t: number;
  doing: Counts;
  dead: number;
  backlog: number;
}

export interface Second {
  ok: number;
  failed: number;
  slow: number;
  /** Share of the four cores in use. */
  cpu: number;
  dead: number;
  backlog: number;
  lockWait: number;
}

export interface DbMetrics {
  requests: number;
  ok: number;
  p99: number;
  cpu: number;
  /** The longest anyone waited for a lock. */
  lockMax: number;
  wrongData: number;
  failed: number;
  slow: number;
  late: number;
  lost: number;
  broken: number;
  reports: number;
  retries: number;
  /** Money that exists because a change was overwritten. */
  moneyLost: number;
  deadMax: number;
  deadEnd: number;
  backlogMax: number;
}

export interface DbResult {
  requests: Request[];
  metrics: DbMetrics;
  seconds: Second[];
  samples: Sample[];
  /** Things on the time line, such as the release. */
  marks: Array<{ from: number; to: number; label: string }>;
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
const zero = (): Counts => ({ needed: 0, wasted: 0, core: 0, lock: 0, app: 0 });

/* ------------------------------------------------------------------ locks */
type Mode = "read" | "write" | "share" | "exclusive";
const conflicts = (a: Mode, b: Mode): boolean => a === "exclusive" || b === "exclusive" || (a === "share" && b === "write") || (a === "write" && b === "share");
interface Waiter {
  tx: Tx;
  mode: Mode;
  sig: Signal<boolean>;
}
interface Held {
  tx: Tx;
  mode: Mode;
}

/** Row and table locks, first come first served. A new request also waits behind waiters it conflicts with. */
class Locks {
  private readonly map = new Map<string, { held: Held[]; queue: Waiter[] }>();
  private get(key: string) {
    let e = this.map.get(key);
    if (!e) this.map.set(key, (e = { held: [], queue: [] }));
    return e;
  }
  free(key: string): boolean {
    return !this.map.get(key)?.held.length;
  }
  /** Who stands in the way: the first conflicting holder or waiter. */
  blocker(key: string, mode: Mode): Tx | null {
    const e = this.get(key);
    return (e.held.find((h) => conflicts(h.mode, mode)) ?? e.queue.find((q) => !q.sig.done && conflicts(q.mode, mode)))?.tx ?? null;
  }
  acquire(tx: Tx, key: string, mode: Mode): Signal<boolean> {
    const e = this.get(key);
    const sig = new Signal<boolean>();
    if (e.held.some((h) => h.tx === tx && (h.mode === mode || h.mode === "exclusive"))) sig.resolve(true);
    else if (!e.held.some((h) => h.tx !== tx && conflicts(h.mode, mode)) && !e.queue.some((q) => !q.sig.done && conflicts(q.mode, mode))) {
      e.held.push({ tx, mode });
      tx.keys.add(key);
      sig.resolve(true);
    } else e.queue.push({ tx, mode, sig });
    return sig;
  }
  release(tx: Tx): void {
    for (const key of tx.keys) {
      const e = this.get(key);
      e.held = e.held.filter((h) => h.tx !== tx);
      this.pump(key);
    }
    tx.keys.clear();
  }
  /** Lets in everyone at the head of the queue who no longer conflicts. */
  pump(key: string): void {
    const e = this.get(key);
    const next: Waiter[] = [];
    while (e.queue.length) {
      const q = e.queue[0];
      if (q.sig.done) {
        e.queue.shift();
        continue;
      }
      if (e.held.some((h) => h.tx !== q.tx && conflicts(h.mode, q.mode))) break;
      e.queue.shift();
      e.held.push({ tx: q.tx, mode: q.mode });
      q.tx.keys.add(key);
      next.push(q);
    }
    for (const q of next) q.sig.resolve(true);
  }
}

/* ------------------------------------------------------------------ transactions */
interface Tx {
  label: string;
  iso: Isolation;
  /** Commits up to this number are visible; set by the first statement, or by each one in read committed. */
  snap: number | null;
  start: number;
  keys: Set<string>;
  reads: Map<string, number>;
  writes: Map<string, number>;
  lost: number;
  /** What this transaction had to wait for, so those who wait for it blame the right thing. */
  stuck: Cause | null;
}
interface Version {
  seq: number;
  value: number;
}

class Timeout extends Error {}
class Conflict extends Error {}

interface Arrival {
  at: number;
  kind: Kind;
  shop?: ShopSize;
  page?: number;
  /** Wallet rows it touches; the first is the one it changes. */
  wallets: number[];
  amount: number;
  hot: boolean;
}

function arrivals(f: Faults, seed: number): Arrival[] {
  const list: Arrival[] = [];
  let wallet = 0;
  const each = (kind: Kind, rate: number, salt: number, make: (rnd: () => number) => Partial<Arrival>): void => {
    if (rate <= 0) return;
    const rnd = mulberry32(seed + salt * 7919);
    const count = Math.round(rate * DURATION_S);
    // evenly spread with some jitter: the rate is steady, the gaps are not
    for (let i = 0; i < count; i++) {
      const at = ((i + rnd() * 0.95) / count) * (DURATION_S * 1000 - 400);
      list.push({ at, kind, wallets: [], amount: 0, hot: false, ...make(rnd) });
    }
  };
  const size = (rnd: () => number): ShopSize => {
    const x = rnd();
    return x < 0.6 ? "small" : x < 0.9 ? "medium" : "big";
  };
  each("list", f.lists, 1, (r) => ({ shop: size(r) }));
  each("total", f.totals, 2, (r) => ({ shop: size(r) }));
  each("find", f.logins, 3, () => ({}));
  each("page", f.exports, 4, (r) => ({ shop: "big" as const, page: 1 + Math.floor(r() * 1000) }));
  each("settle", f.settlements, 5, () => ({}));
  each("import", f.imports, 6, () => ({}));
  each("job", f.jobs, 7, () => ({}));
  each("pay", f.payments, 8, (r) => {
    const twin = r() < f.doubleTaps;
    const a = { wallets: [++wallet], amount: 10 + Math.floor(r() * 80), hot: r() < f.hot };
    if (twin) (a as Partial<Arrival> & { twin?: boolean }).twin = true;
    return a;
  });
  each("withdraw", f.withdrawals, 9, (r) => {
    const pair = r() < f.pairs;
    const a: Partial<Arrival> & { twin?: boolean } = { wallets: [++wallet, ++wallet], amount: 80 };
    if (pair) a.twin = true;
    return a;
  });
  if (f.reports) for (let s = 6; s < DURATION_S - 3; s += 10) list.push({ at: s * 1000, kind: "report", wallets: [], amount: 0, hot: false });
  // the second of a pair arrives a few milliseconds after the first
  const rnd = mulberry32(seed + 4242);
  for (const a of [...list] as Array<Arrival & { twin?: boolean }>)
    if (a.twin) {
      delete a.twin;
      list.push({ ...a, at: a.at + 0.3 + rnd() * 2.4, wallets: [...a.wallets].reverse(), amount: a.kind === "withdraw" ? 80 : 10 + Math.floor(rnd() * 80), hot: false });
    }
  return list.sort((x, y) => x.at - y.at);
}

/** What a read does badly under this configuration, if anything. */
export function readCause(kind: ReadKind, c: DbConfig, shop: ShopSize | undefined, plan: Plan): Cause | null {
  if (plan.ms < 20) return null;
  if (kind === "find") return "function";
  if (kind === "settle") return plan.name === "nested loop" ? "stats" : null;
  if (kind === "page") return c.main === "shop-date" || c.main === "covering" ? "offset" : c.paging === "offset" ? "offset" : "no-index";
  if (c.main === "none") return "no-index";
  if (c.main === "date-shop") return "order";
  if (c.main === "shop") return kind === "list" ? "sort" : "fetch";
  return "fetch";
}

/* ------------------------------------------------------------------ the simulation */
export function simulate(c: DbConfig, f: Faults, seed = 11): DbResult {
  const k = new Kernel();
  const locks = new Locks();
  const list = arrivals(f, seed);
  const luck = mulberry32(seed + 99);
  const end = DURATION_S * 1000;

  const doing = zero();
  const seconds: Second[] = Array.from({ length: DURATION_S }, () => ({ ok: 0, failed: 0, slow: 0, cpu: 0, dead: 0, backlog: 0, lockWait: 0 }));
  const samples: Sample[] = [];
  const marks: DbResult["marks"] = [];
  /** Core time that a better setup wouldn't need, by reason and second: blames the slow queries of others. */
  const hog = new Map<Cause, number[]>();

  /* ---------- row versions ---------- */
  let seq = 0;
  const rows = new Map<string, Version[]>();
  const versions = (key: string): Version[] => {
    let v = rows.get(key);
    if (!v) rows.set(key, (v = [{ seq: 0, value: key.startsWith("wallet") ? 100 : 0 }]));
    return v;
  };
  const latest = (key: string): Version => versions(key)[versions(key).length - 1];
  const committed: Array<{ seq: number; reads: Set<string>; writes: Set<string> }> = [];
  const open = new Set<Tx>();

  /* ---------- cores ---------- */
  let busy = 0;
  const coreQueue: Array<Signal<void>> = [];
  const freeCore = (): void => {
    const next = coreQueue.shift();
    if (next) next.resolve();
    else busy--;
  };

  /* ---------- one request ---------- */
  class Session {
    readonly r: Request;
    deadline = Infinity;
    readonly own = new Map<Cause, number>();
    readonly lockBy = new Map<Cause, number>();
    constructor(r: Request) {
      this.r = r;
    }
    span(who: Who, name: string, start: number, isWait: boolean): void {
      const from = start - this.r.at;
      const to = k.now - this.r.at;
      if (to - from < 0.005) return;
      const last = this.r.spans[this.r.spans.length - 1];
      if (last && last.who === who && last.name === name && from - last.end < 0.01) last.end = to;
      else this.r.spans.push({ who, name, start: from, end: to, wait: isWait, n: 1 });
    }
    step(who: Who, label: string, kind: Step["kind"] = "ok"): void {
      if (this.r.steps.length < 40) this.r.steps.push({ t: k.now - this.r.at, who, label, kind });
    }
    statement(limit = STATEMENT_TIMEOUT): void {
      this.deadline = k.now + limit;
    }
    /** Work on a core, in slices, so short queries get their turn between long ones. */
    *work(ms: number, name: string, wasted: Cause | null = null): Proc<void> {
      let left = ms;
      if (wasted) this.own.set(wasted, (this.own.get(wasted) ?? 0) + ms);
      while (left > 0) {
        if (busy < CORES) busy++;
        else {
          const from = k.now;
          const s = new Signal<void>();
          coreQueue.push(s);
          doing.core++;
          yield* wait(s);
          doing.core--;
          this.r.coreWaitMs += k.now - from;
          this.span("core", "waits for a free core", from, true);
        }
        if (k.now > this.deadline) {
          freeCore();
          throw new Timeout();
        }
        const slice = Math.min(QUANTUM, left);
        const from = k.now;
        doing[wasted ? "wasted" : "needed"]++;
        yield slice;
        doing[wasted ? "wasted" : "needed"]--;
        left -= slice;
        const sec = Math.min(DURATION_S - 1, Math.floor(from / 1000));
        seconds[sec].cpu += slice;
        if (wasted) {
          let h = hog.get(wasted);
          if (!h) hog.set(wasted, (h = new Array<number>(DURATION_S).fill(0)));
          h[sec] += slice;
        }
        freeCore();
        this.span("db", name, from, false);
        if (k.now > this.deadline) throw new Timeout();
      }
    }
    *trip(): Proc<void> {
      yield RTT;
    }
    *lock(tx: Tx, key: string, mode: Mode, cause: Cause, name: string): Proc<void> {
      const by = locks.blocker(key, mode);
      const got = locks.acquire(tx, key, mode);
      if (got.done) return;
      const from = k.now;
      if (Number.isFinite(this.deadline)) k.at(this.deadline, () => got.resolve(false));
      const why: Cause = by?.label === "ALTER TABLE" ? "alter" : by?.label === "CREATE INDEX" ? "build" : (by?.stuck ?? cause);
      tx.stuck ??= why;
      this.step("lock", `waits for ${name}${by ? `, held by ${by.label}` : ""}`, "note");
      doing.lock++;
      const ok = yield* wait(got);
      doing.lock--;
      const ms = k.now - from;
      this.r.lockMs += ms;
      this.lockBy.set(why, (this.lockBy.get(why) ?? 0) + ms);
      const sec = Math.min(DURATION_S - 1, Math.floor(from / 1000));
      seconds[sec].lockWait = Math.max(seconds[sec].lockWait, ms);
      this.span("lock", `waits for ${name}`, from, true);
      if (!ok) {
        locks.pump(key);
        throw new Timeout();
      }
    }
  }

  const begin = (label: string, iso: Isolation): Tx => {
    const tx: Tx = { label, iso, snap: null, start: k.now, keys: new Set(), reads: new Map(), writes: new Map(), lost: 0, stuck: null };
    open.add(tx);
    return tx;
  };
  const snapshotOf = (tx: Tx): number => {
    if (tx.iso === "read committed" || tx.snap === null) tx.snap = seq;
    return tx.snap;
  };
  const read = (tx: Tx, key: string): number => {
    const own = tx.writes.get(key);
    if (own !== undefined) return own;
    const snap = snapshotOf(tx);
    const v = versions(key);
    let i = v.length - 1;
    while (i > 0 && v[i].seq > snap) i--;
    tx.reads.set(key, v[i].seq);
    return v[i].value;
  };
  /** After the row lock: in repeatable read and above, a row someone changed since the snapshot can't be changed. */
  const checkFresh = (tx: Tx, key: string): void => {
    if (tx.iso === "read committed") return;
    if (latest(key).seq > snapshotOf(tx)) throw new Conflict();
  };
  const finish = (tx: Tx): void => {
    open.delete(tx);
    locks.release(tx);
  };
  function* commit(s: Session, tx: Tx): Proc<void> {
    if (tx.iso === "serializable") {
      const snap = tx.snap ?? seq;
      // two transactions that each read what the other wrote: no order of the two gives this result
      for (const o of committed.slice(-40)) {
        if (o.seq <= snap) continue;
        if ([...tx.reads.keys()].some((x) => o.writes.has(x)) && [...tx.writes.keys()].some((x) => o.reads.has(x))) throw new Conflict();
      }
    }
    const from = k.now;
    const entry = { seq: Infinity, reads: new Set(tx.reads.keys()), writes: new Set(tx.writes.keys()) };
    if (tx.writes.size) committed.push(entry);
    yield COMMIT_MS + RTT;
    // others see the new versions only once the commit is safe on disk
    entry.seq = ++seq;
    for (const [key, value] of tx.writes) versions(key).push({ seq, value });
    s.span("db", "COMMIT, written to disk", from, false);
    finish(tx);
  }

  /* ---------- the job table ---------- */
  let dead: Array<{ t: number; n: number }> = [];
  const deadNow = (): number => dead.reduce((a, d) => a + d.n, 0);
  const addDead = (count: number): void => {
    const last = dead[dead.length - 1];
    if (last && k.now - last.t < 1000) last.n += count;
    else dead.push({ t: k.now, n: count });
  };
  interface Job {
    s: Session;
    id: number;
    done: boolean;
    picked: boolean;
    /** Its COMMIT is on the way: whoever gets the row’s lock next finds it DONE. */
    marked: boolean;
  }
  const jobs: Job[] = [];
  let firstOpen = 0;
  let sleepers: Array<Signal<void>> = [];
  const backlog = (): number => {
    let x = 0;
    for (let i = firstOpen; i < jobs.length; i++) if (!jobs[i].done && !jobs[i].picked) x++;
    return x;
  };
  function* worker(): Proc<void> {
    for (;;) {
      while (firstOpen < jobs.length && jobs[firstOpen].done) firstOpen++;
      const pick = c.queue === "skip-locked" ? jobs.slice(firstOpen).find((j) => !j.done && !j.picked) : jobs[firstOpen];
      if (!pick) {
        const s = new Signal<void>();
        sleepers.push(s);
        yield* wait(s);
        continue;
      }
      const tx = begin("another worker", "read committed");
      const s = pick.s;
      if (c.queue === "skip-locked") pick.picked = true;
      const scanMs = 0.2 + deadNow() * DEAD_MS;
      const deadThen = deadNow();
      // workers that lose the race do this work for nothing, so it isn't part of the job's own story
      const me = c.queue === "skip-locked" ? s : new Session({ ...s.r, spans: [], steps: [], incidents: [] });
      if (c.queue === "skip-locked") s.span("lock", "waits for a free worker", s.r.at, true);
      try {
        me.deadline = Infinity;
        yield* me.work(scanMs, deadThen > 2000 ? `finds the next job: steps over ${big(deadThen)} dead rows` : "finds the next job", scanMs > 5 ? "bloat" : null);
        yield* me.lock(tx, `job:${pick.id}`, "exclusive", "queue", "the first job in the list");
      } catch {
        finish(tx);
        continue;
      }
      if (pick.marked) {
        finish(tx);
        continue;
      }
      if (c.queue === "for-update") {
        pick.picked = true;
        s.span("lock", "waits: one job at a time", s.r.at, true);
        s.lockBy.set("queue", k.now - s.r.at);
      }
      s.step("db", c.queue === "skip-locked" ? "picked and locked by a free worker" : "picked and locked; the other workers wait for this same row");
      const from = k.now;
      yield JOB_MS;
      s.span("app", "the worker does the job", from, false);
      s.step("db", "marked as done, COMMIT");
      pick.marked = true;
      yield* commit(s, tx);
      pick.done = true;
      addDead(1);
      s.r.latencyMs = k.now - s.r.at;
      s.r.outcome = "ok";
      settle(s);
    }
  }

  /* ---------- the other kinds ---------- */
  function* readQuery(s: Session, a: Arrival, kind: ReadKind): Proc<void> {
    const plan = planFor(kind, c, a);
    s.r.plan = plan;
    s.statement();
    yield* s.trip();
    const tx = begin("a query", "read committed");
    try {
      if (kind !== "find") yield* s.lock(tx, "payments", "read", "busy", "the table payments");
      yield* s.work(plan.ms, `${plan.name}: ${big(plan.pages)} pages`, readCause(kind, c, a.shop, plan));
      s.step("db", `${plan.name}: looked at ${big(plan.looked)} rows to return ${big(plan.returned)}`, plan.looked > 100 * plan.returned && plan.looked > 5000 && kind !== "total" ? "note" : "ok");
    } finally {
      finish(tx);
    }
  }

  const insertMs = 0.1 + 0.02 * (2 + (c.main === "none" ? 0 : 1) + (c.extra ? EXTRA_INDEXES : 0));

  function* pay(s: Session, a: Arrival): Proc<"ok" | "declined"> {
    const wallet = `wallet:${a.wallets[0]}`;
    const shop = `shop:${a.hot ? "hot" : `s${s.r.id}`}`;
    const tx = begin("another payment", c.isolation);
    const shopRow = function* (): Proc<void> {
      if (c.hotRow === "append") return;
      s.statement();
      yield* s.trip();
      snapshotOf(tx);
      yield* s.lock(tx, shop, "exclusive", "hot-row", "the shop’s row");
      checkFresh(tx, shop);
      tx.writes.set(shop, latest(shop).value + a.amount);
      yield* s.work(0.1, "UPDATE the shop’s total");
      s.step("db", c.hotRow === "early" ? "shop’s total changed: its row stays locked until COMMIT" : "shop’s total changed, just before COMMIT");
    };
    const rules = function* (): Proc<void> {
      const from = k.now;
      doing.app++;
      yield RULES_MS;
      doing.app--;
      s.span("app", "the app checks its rules", from, false);
    };
    try {
      if (c.hotRow === "early") yield* shopRow();
      s.statement();
      yield* s.trip();
      let balance = 0;
      if (c.write === "for-update") {
        snapshotOf(tx);
        yield* s.lock(tx, wallet, "exclusive", "same-wallet", "the wallet’s row");
        checkFresh(tx, wallet);
      }
      if (c.write !== "atomic") {
        balance = read(tx, wallet);
        yield* s.work(0.1, "SELECT balance");
        s.step("db", `balance is ${balance}${c.write === "for-update" ? ", and the row is locked" : ""}`);
      }
      yield* rules();
      if (c.write !== "atomic" && balance < a.amount) {
        s.step("app", `not enough for ${a.amount}: declined`);
        finish(tx);
        return "declined";
      }
      s.statement();
      yield* s.trip();
      const snap = snapshotOf(tx);
      yield* s.lock(tx, wallet, "exclusive", "same-wallet", "the wallet’s row");
      checkFresh(tx, wallet);
      if (c.write === "atomic") {
        balance = latest(wallet).value;
        if (balance < a.amount) {
          s.step("db", `UPDATE … WHERE balance >= ${a.amount}: 0 rows, declined`);
          finish(tx);
          return "declined";
        }
      } else if (c.write === "read-write" && latest(wallet).seq > (tx.reads.get(wallet) ?? snap)) {
        tx.lost = latest(wallet).value - balance;
      }
      tx.writes.set(wallet, balance - a.amount);
      yield* s.work(0.1, "UPDATE the wallet");
      if (tx.lost) s.step("db", `writes ${balance - a.amount} over ${latest(wallet).value}: the other payment’s change is gone`, "fail");
      else s.step("db", `balance is now ${balance - a.amount}`);
      s.statement();
      yield* s.trip();
      yield* s.lock(tx, "payments", "write", "busy", "the table payments");
      yield* s.work(insertMs, "INSERT the payment", c.extra ? "extra" : null);
      if (c.hotRow === "late") yield* shopRow();
      else if (c.hotRow === "append") s.step("db", "payment saved, with a new row for the shop’s ledger");
      yield* commit(s, tx);
      s.step("db", "COMMIT");
      if (tx.lost) {
        s.r.incidents.push({ type: "lost", cause: "lost", via: null, detail: `Two payments read the same balance of ${balance}. This one overwrote the other’s change, so ${-tx.lost} was never taken from the wallet.` });
        moneyLost += -tx.lost;
      }
      return "ok";
    } catch (e) {
      finish(tx);
      throw e;
    }
  }

  function* withdraw(s: Session, a: Arrival): Proc<"ok" | "declined"> {
    const [mine, other] = a.wallets.map((w) => `wallet:${w}`);
    const tx = begin("the other withdrawal", c.isolation);
    // together the two accounts hold 100; each alone may go below zero
    for (const [i, w] of [...a.wallets].sort((x, y) => x - y).entries()) if (!rows.has(`wallet:${w}`)) rows.set(`wallet:${w}`, [{ seq: 0, value: i ? 40 : 60 }]);
    const rules = function* (): Proc<void> {
      const from = k.now;
      doing.app++;
      yield RULES_MS;
      doing.app--;
      s.span("app", "the app checks its rules", from, false);
    };
    try {
      s.statement();
      let sum = 0;
      const look = function* (): Proc<void> {
        yield* s.trip();
        if (c.write === "for-update")
          for (const key of [mine, other].sort()) {
            snapshotOf(tx);
            yield* s.lock(tx, key, "exclusive", "same-wallet", "the family’s accounts");
            checkFresh(tx, key);
          }
        sum = read(tx, mine) + read(tx, other);
        yield* s.work(0.15, "SELECT both balances");
        s.step("db", `both accounts together: ${sum}${c.write === "for-update" ? ", and both rows are locked" : ""}`);
      };
      if (c.write === "atomic") {
        yield* rules();
        s.statement();
        yield* look();
      } else {
        yield* look();
        yield* rules();
      }
      if (sum < a.amount) {
        s.step("app", `not enough for ${a.amount}: declined`);
        finish(tx);
        return "declined";
      }
      s.statement();
      if (c.write !== "atomic") yield* s.trip();
      yield* s.lock(tx, mine, "exclusive", "same-wallet", "the account’s row");
      checkFresh(tx, mine);
      tx.writes.set(mine, latest(mine).value - a.amount);
      yield* s.work(0.1, "UPDATE one account");
      s.step("db", `takes ${a.amount} from one account`);
      yield* commit(s, tx);
      s.step("db", "COMMIT");
      const after = latest(mine).value + latest(other).value;
      if (after < 0) {
        s.r.incidents.push({ type: "broken", cause: "skew", via: null, detail: `Both withdrawals saw 100 and took 80, from different accounts. Together the accounts are now at ${after}.` });
        s.step("db", `together the accounts are at ${after}: the rule is broken`, "fail");
      }
      return "ok";
    } catch (e) {
      finish(tx);
      throw e;
    }
  }

  function* report(s: Session): Proc<void> {
    const tx = begin("the balance report", c.report);
    try {
      s.statement(30_000);
      const first = snapshotOf(tx);
      yield* s.work(600, "adds up all wallets");
      s.step("db", "query 1: the sum of all wallets");
      const second = snapshotOf(tx);
      yield* s.work(600, "adds up all payments");
      s.step("db", "query 2: the sum of all payments");
      if (second > first) {
        s.r.incidents.push({ type: "report", cause: "two-snapshots", via: null, detail: `${second - first} transactions committed between the two queries. The second query counted them, the first didn’t.` });
        s.step("app", `the two sums don’t match: ${second - first} commits in between`, "fail");
      } else s.step("app", "the two sums match");
    } finally {
      finish(tx);
    }
  }

  function* importBatch(s: Session): Proc<void> {
    const tx = begin("an import", "read committed");
    try {
      s.statement();
      yield* s.trip();
      yield* s.lock(tx, "payments", "write", "busy", "the table payments");
      const indexes = 2 + (c.main === "none" ? 0 : 1);
      yield* s.work(BATCH * (0.02 + 0.02 * indexes), `INSERT ${BATCH} rows into the table and ${indexes} indexes`);
      if (c.extra) yield* s.work(BATCH * 0.02 * EXTRA_INDEXES, `… and into ${EXTRA_INDEXES} more indexes`, "extra");
      s.step("db", `${big(BATCH)} rows written, each to the table and to ${indexes + (c.extra ? EXTRA_INDEXES : 0)} indexes`);
      yield* commit(s, tx);
    } catch (e) {
      finish(tx);
      throw e;
    }
  }

  let retries = 0;
  let moneyLost = 0;
  function* handle(s: Session, a: Arrival): Proc<void> {
    const r = s.r;
    try {
      switch (r.kind) {
        case "pay":
        case "withdraw":
          for (;;) {
            r.tries++;
            try {
              r.outcome = yield* r.kind === "pay" ? pay(s, a) : withdraw(s, a);
              break;
            } catch (e) {
              if (!(e instanceof Conflict)) throw e;
              s.step("db", "ERROR: could not serialize access", "fail");
              if (!c.retry || r.tries >= MAX_TRIES) throw e;
              retries++;
              s.step("app", "rolled back; the app runs it again from the start", "note");
              const from = k.now;
              yield 4 + luck() * 12 * r.tries;
              s.span("app", "short pause, then again", from, true);
            }
          }
          break;
        case "report":
          yield* report(s);
          r.outcome = "ok";
          break;
        case "import":
          yield* importBatch(s);
          r.outcome = "ok";
          break;
        default:
          yield* readQuery(s, a, r.kind as ReadKind);
          r.outcome = "ok";
      }
    } catch (e) {
      if (e instanceof Timeout) {
        r.outcome = "timeout";
        s.step("db", "ERROR: canceling statement due to statement timeout", "fail");
      } else if (e instanceof Conflict) r.outcome = "error";
      else throw e;
    }
    r.latencyMs = k.now - r.at;
    settle(s);
  }

  /** The request is over: was it all right, and if not, what was the main reason? */
  function settle(s: Session): void {
    const r = s.r;
    const sec = seconds[Math.min(DURATION_S - 1, Math.floor(r.at / 1000))];
    const failed = r.outcome === "timeout" || r.outcome === "error";
    const late = r.kind === "job" && (r.outcome === "waiting" || r.latencyMs > LATE_MS);
    const slow = !failed && r.kind !== "report" && r.kind !== "job" && r.latencyMs > SLOW_MS;
    if (failed || late) sec.failed++;
    else sec.ok++;
    if (slow) sec.slow++;
    if (!failed && !late && !slow) return;
    const { cause, via } = blame(s);
    const type: IncidentType = late ? "late" : failed ? "failed" : "slow";
    const what =
      r.outcome === "error"
        ? "“could not serialize access”, and the app doesn’t try again"
        : late
          ? `${r.outcome === "waiting" ? "still not done after" : "done after"} ${fmtMs(r.latencyMs)}`
          : failed
            ? `cancelled after ${fmtMs(r.latencyMs)}`
            : `took ${fmtMs(r.latencyMs)}`;
    const part = via === "core" ? `, ${fmtMs(r.coreWaitMs)} of it waiting for a core` : r.lockMs > r.latencyMs / 2 ? `, ${fmtMs(r.lockMs)} of it waiting for a lock` : "";
    r.incidents.unshift({ type, cause, via, detail: what + part });
  }

  function blame(s: Session): { cause: Cause; via: Incident["via"] } {
    const r = s.r;
    if (r.outcome === "error") return { cause: "serialization", via: null };
    const top = (m: Map<Cause, number>): [Cause, number] | undefined => [...m].sort((a, b) => b[1] - a[1])[0];
    const lock = top(s.lockBy);
    const own = top(s.own);
    if (r.kind === "job") {
      if (c.queue === "for-update") return { cause: "queue", via: null };
      const worst = hogAt(r.at, r.latencyMs);
      return worst ? { cause: worst, via: worst === "bloat" ? null : "core" } : { cause: "workers", via: null };
    }
    if (lock && r.lockMs >= r.coreWaitMs && r.lockMs > (own?.[1] ?? 0) * 0.5) return { cause: lock[0], via: lock[0] === "alter" || lock[0] === "build" || lock[0] === "hot-row" ? null : "lock" };
    // a heavy query is its own problem, even when it also had to queue
    if (own && own[1] > 60) return { cause: own[0], via: null };
    return { cause: hogAt(r.at, r.latencyMs) ?? "busy", via: "core" };
  }
  function hogAt(at: number, ms: number): Cause | null {
    let best: Cause | null = null;
    let most = 200;
    const from = Math.max(0, Math.floor(at / 1000) - 2);
    const to = Math.min(DURATION_S - 1, Math.floor((at + ms) / 1000));
    for (const [cause, h] of hog) {
      let sum = 0;
      for (let i = from; i <= to; i++) sum += h[i];
      if (sum > most) [most, best] = [sum, cause];
    }
    return best;
  }

  /* ---------- set everything going ---------- */
  const requests: Request[] = list.map((a, id) => {
    const reads = a.kind === "list" || a.kind === "total" || a.kind === "find" || a.kind === "page" || a.kind === "settle";
    return { id, at: a.at, kind: a.kind, shop: a.shop, page: a.page, latencyMs: 0, outcome: "waiting", plan: null, sql: reads ? sqlFor(a.kind as ReadKind, c, a) : writeSql(a.kind, c), spans: [], steps: [], tries: 0, lockMs: 0, coreWaitMs: 0, incidents: [] };
  });
  list.forEach((a, i) => {
    const s = new Session(requests[i]);
    k.at(a.at, () => {
      if (a.kind !== "job") return k.spawn(handle(s, a));
      jobs.push({ s, id: i, done: false, picked: false, marked: false });
      const wake = sleepers;
      sleepers = [];
      for (const w of wake) w.resolve();
    });
  });
  if (f.jobs) for (let i = 0; i < c.workers; i++) k.spawn(worker());

  let idle: Tx | null = null;
  if (f.idleTx) {
    const to = c.idleTimeout ? IDLE_FROM_S + IDLE_LIMIT_S : DURATION_S;
    k.at(IDLE_FROM_S * 1000, () => (idle = begin("an open transaction", "repeatable read")));
    if (c.idleTimeout) k.at(to * 1000, () => idle && finish(idle));
    marks.push({ from: IDLE_FROM_S, to, label: "a transaction left open" });
  }
  if (f.churn || f.jobs)
    for (let t = 1000; t <= end; t += 1000) {
      k.at(t, () => {
        if (f.churn) addDead(f.churn);
        if ((t / 1000) % c.vacuumEvery === 0) {
          // only what no open transaction could still see
          const oldest = Math.min(k.now, ...[...open].map((x) => x.start));
          dead = dead.filter((d) => d.t + 1000 > oldest);
        }
      });
    }
  if (f.release) {
    const bi = begin("a long query", "read committed");
    k.at(RELEASE.bi * 1000, () => locks.acquire(bi, "payments", "read"));
    k.at(RELEASE.biEnd * 1000, () => finish(bi));
    marks.push({ from: RELEASE.bi, to: RELEASE.biEnd, label: "a long query" });
    const alter = function* (): Proc<void> {
      for (;;) {
        const tx = begin("ALTER TABLE", "read committed");
        const got = locks.acquire(tx, "payments", "exclusive");
        const from = k.now;
        if (c.lockTimeout) k.at(k.now + LOCK_TIMEOUT, () => got.resolve(false));
        const ok = yield* wait(got);
        if (ok) {
          yield 5;
          finish(tx);
          marks.push({ from: from / 1000, to: k.now / 1000, label: "ALTER TABLE" });
          return;
        }
        finish(tx);
        locks.pump("payments");
        yield 4000;
      }
    };
    k.at(RELEASE.alter * 1000, () => k.spawn(alter()));
    const build = function* (): Proc<void> {
      const tx = begin("CREATE INDEX", "read committed");
      const from = k.now;
      if (!c.concurrently) yield* wait(locks.acquire(tx, "payments", "share"));
      yield RELEASE.buildS * 1000 * (c.concurrently ? 1.8 : 1);
      finish(tx);
      marks.push({ from: from / 1000, to: Math.min(DURATION_S, k.now / 1000), label: c.concurrently ? "CREATE INDEX CONCURRENTLY" : "CREATE INDEX" });
    };
    k.at(RELEASE.index * 1000, () => k.spawn(build()));
  }
  for (let t = 0; t <= end; t += 250)
    k.at(t, () => {
      samples.push({ t, doing: { ...doing }, dead: deadNow(), backlog: f.jobs ? backlog() : 0 });
    });

  k.run(end + 4000);

  // jobs that nobody got to
  for (const j of jobs) {
    if (j.done) continue;
    // one that a worker is busy with has a story up to now; the others end with the minute
    j.s.r.latencyMs = Math.max(0, (j.picked ? k.now : end) - j.s.r.at);
    if (j.s.r.latencyMs <= LATE_MS) {
      j.s.r.outcome = "ok";
      seconds[Math.min(DURATION_S - 1, Math.floor(j.s.r.at / 1000))].ok++;
      j.s.step("app", "still in the queue when the minute ended", "note");
      continue;
    }
    j.s.r.spans.push({ who: "lock", name: c.queue === "for-update" ? "waits: one job at a time" : "waits for a free worker", start: 0, end: j.s.r.latencyMs, wait: true, n: 1 });
    j.s.step("app", "nobody has picked it up yet", "fail");
    settle(j.s);
  }

  /* ---------- totals ---------- */
  seconds.forEach((x, i) => {
    x.cpu = Math.min(1, x.cpu / (CORES * 1000));
    const at = samples[Math.min(samples.length - 1, (i + 1) * 4 - 1)];
    x.dead = at.dead;
    x.backlog = at.backlog;
  });
  const count = (t: IncidentType): number => requests.reduce((a, r) => a + (r.incidents.some((x) => x.type === t) ? 1 : 0), 0);
  const timed = requests.filter((r) => r.kind !== "job" && r.kind !== "report").map((r) => r.latencyMs).sort((a, b) => a - b);
  const [failed, slow, late, lost, broken, reports] = (["failed", "slow", "late", "lost", "broken", "report"] as const).map(count);
  marks.sort((a, b) => a.from - b.from);
  return {
    requests,
    seconds,
    samples,
    marks,
    metrics: {
      requests: requests.length,
      ok: requests.length ? 1 - (failed + late) / requests.length : 1,
      p99: timed.length ? timed[Math.min(timed.length - 1, Math.floor(timed.length * 0.99))] : 0,
      cpu: seconds.reduce((a, x) => a + x.cpu, 0) / DURATION_S,
      lockMax: Math.max(0, ...requests.map((r) => r.lockMs)),
      wrongData: lost + broken + reports,
      failed,
      slow,
      late,
      lost,
      broken,
      reports,
      retries,
      moneyLost,
      deadMax: Math.max(...samples.map((x) => x.dead)),
      deadEnd: samples[samples.length - 1].dead,
      backlogMax: Math.max(...samples.map((x) => x.backlog)),
    },
  };
}

function writeSql(kind: Kind, c: DbConfig): string {
  const level = c.isolation === "read committed" ? "BEGIN;" : `BEGIN ISOLATION LEVEL ${c.isolation.toUpperCase()};`;
  const shop = "UPDATE shops SET total = total + $2 WHERE id = $3;";
  switch (kind) {
    case "pay": {
      const lines = [level];
      if (c.hotRow === "early") lines.push(shop);
      if (c.write === "read-write") lines.push("SELECT balance FROM wallets WHERE id = $1;", "-- the app checks and subtracts", "UPDATE wallets SET balance = $new WHERE id = $1;");
      if (c.write === "for-update") lines.push("SELECT balance FROM wallets WHERE id = $1 FOR UPDATE;", "-- the app checks and subtracts", "UPDATE wallets SET balance = $new WHERE id = $1;");
      if (c.write === "atomic") lines.push("UPDATE wallets SET balance = balance - $2", "WHERE id = $1 AND balance >= $2;");
      lines.push("INSERT INTO payments …;");
      if (c.hotRow === "late") lines.push(shop);
      if (c.hotRow === "append") lines.push("INSERT INTO shop_ledger …;");
      return [...lines, "COMMIT;"].join("\n");
    }
    case "withdraw":
      return [
        level,
        ...(c.write === "atomic"
          ? ["UPDATE accounts SET balance = balance - 80 WHERE id = $1", "AND (SELECT sum(balance) FROM accounts WHERE family = $2) >= 80;"]
          : [`SELECT balance FROM accounts WHERE family = $2${c.write === "for-update" ? " FOR UPDATE" : ""};`, "-- the app checks: is the sum at least 80?", "UPDATE accounts SET balance = balance - 80 WHERE id = $1;"]),
        "COMMIT;",
      ].join("\n");
    case "import":
      return `INSERT INTO payments … -- ${BATCH} rows, then COMMIT`;
    case "job":
      return `SELECT * FROM jobs WHERE state = 'NEW'\nORDER BY id LIMIT 1 FOR UPDATE${c.queue === "skip-locked" ? " SKIP LOCKED" : ""};\n-- the worker does the job\nUPDATE jobs SET state = 'DONE' WHERE id = $1; COMMIT;`;
    default:
      return `BEGIN${c.report === "repeatable read" ? " ISOLATION LEVEL REPEATABLE READ READ ONLY" : ""};\nSELECT sum(balance) FROM wallets;\nSELECT sum(amount) FROM payments;\nCOMMIT;`;
  }
}

/* ------------------------------------------------------------------ what to do about it */
export interface Diagnosis {
  stage: StageId;
  problem: string;
  fix: string;
  key?: keyof DbConfig;
}
export const KEY_STAGE: Readonly<Record<keyof DbConfig, StageId>> = {
  main: "index",
  email: "index",
  extra: "index",
  stats: "planner",
  paging: "app",
  isolation: "app",
  retry: "app",
  write: "app",
  report: "app",
  hotRow: "locks",
  queue: "jobs",
  workers: "jobs",
  lockTimeout: "release",
  concurrently: "release",
  idleTimeout: "vacuum",
  vacuumEvery: "vacuum",
};

export function diagnose(i: Incident, c: DbConfig, locked: ReadonlyArray<keyof DbConfig> = []): Diagnosis {
  const via = i.via === "core" ? "This query is fine. It waits for a core, because other queries use them all. " : "";
  const d = ((): Diagnosis => {
    switch (i.cause) {
      case "no-index":
        return { stage: "index", key: "main", problem: `${via}No index fits, so the database reads all 10 million payments to find one shop’s newest 20.`, fix: "create an index that starts with shop_id and goes on with created_at." };
      case "sort":
        return { stage: "index", key: "main", problem: `${via}The index finds the shop’s payments, but not in order of date. The database fetches all of them, sorts them and throws away all but 20.`, fix: "add created_at to the index, after shop_id. Then the newest 20 come first." };
      case "order":
        return { stage: "index", key: "main", problem: `${via}The index is sorted by date first. For a small shop, the database walks through the dates of every other shop until it has found 20.`, fix: "put shop_id first and created_at second. The column you compare with = goes first." };
      case "fetch":
        return c.main === "shop-date"
          ? { stage: "index", key: "main", problem: `${via}The index finds the right rows, but the amount is only in the table. That’s one page fetched for every payment.`, fix: "put the amount into the index with INCLUDE, so the query never has to go to the table." }
          : { stage: "index", key: "main", problem: `${via}The query reads far more payments than it adds up.`, fix: "an index on (shop_id, created_at) that includes the amount." };
      case "function":
        return { stage: "index", key: "email", problem: `${via}There’s an index on email, but the query asks for lower(email). The index doesn’t know that value, so every login reads a million customers.`, fix: "create the index on lower(email)." };
      case "offset":
        return { stage: "app", key: "paging", problem: `${via}OFFSET doesn’t jump. To show page 900, the database reads the 89,900 rows before it and throws them away.`, fix: "remember the last row of the page, and ask for the rows after it." };
      case "stats":
        return { stage: "planner", key: "stats", problem: `${via}The planner expected 1 new payment today, and ${big(NEW_TODAY)} came. For one row a nested loop is perfect. For ${big(NEW_TODAY)} it means ${big(NEW_TODAY)} separate lookups.`, fix: "run ANALYZE after the import, so the planner knows about today." };
      case "extra":
        return { stage: "index", key: "extra", problem: `${via}Every new payment is also written to ${EXTRA_INDEXES} indexes that no query uses.`, fix: "drop the indexes with idx_scan = 0 in pg_stat_user_indexes." };
      case "serialization":
        return { stage: "app", key: "retry", problem: "The database noticed that someone else had changed the same data, and cancelled this transaction to keep the data right. The app shows that to the customer as an error.", fix: "run the whole transaction again. Error 40001 means “try again”, not “broken”." };
      case "lost":
        return { stage: "app", key: "write", problem: "Two payments read the same balance. Each subtracted its own amount and wrote the result, so the second overwrote the first.", fix: "let the database subtract: UPDATE … SET balance = balance - ?. Or lock the row when you read it." };
      case "skew":
        return c.write === "for-update"
          ? { stage: "app", problem: "Two withdrawals each looked at both accounts, and changed a different one.", fix: "lock everything the decision depends on." }
          : { stage: "app", key: locked.includes("write") ? "isolation" : "write", problem: "Both withdrawals looked at both accounts and saw enough money. Then each took it from a different account. They never touched the same row, so nothing stopped them.", fix: locked.includes("write") ? "SERIALIZABLE, together with a retry. It notices that each one read what the other changed." : "lock both accounts when you read them (FOR UPDATE)." };
      case "two-snapshots":
        return { stage: "app", key: "report", problem: "The report runs two queries, and each one sees the database as it is at that moment. Payments that commit in between are in the second sum, but not in the first.", fix: "run the report in REPEATABLE READ. Then both queries see the same moment." };
      case "hot-row":
        return { stage: "locks", key: "hotRow", problem: "All these payments change the same row: the shop’s running total. Only one at a time can have it, and it’s held until COMMIT.", fix: "write a new row for each payment and add them up later. Or at least change the shared row last." };
      case "queue":
        return { stage: "jobs", key: "queue", problem: `All ${c.workers} workers ask for the first job in the list. One gets it, and the others wait for that same row. So one works, and ${c.workers - 1} wait.`, fix: "add SKIP LOCKED: skip the jobs that someone else already has." };
      case "workers":
        return { stage: "jobs", key: c.workers === 10 ? "workers" : undefined, problem: "More jobs arrive than the workers can do.", fix: "add workers." };
      case "bloat":
        return { stage: "vacuum", key: "idleTimeout", problem: `${via}Someone left a transaction open. Until it ends, vacuum can’t remove any row version it might still see. So every search for the next job steps over all the dead ones.`, fix: "close forgotten transactions automatically: idle_in_transaction_session_timeout." };
      case "alter":
        return { stage: "release", key: "lockTimeout", problem: "ALTER TABLE itself takes 5 ms. But it has to wait for a long query, and everyone who comes after it waits behind it.", fix: "set a short lock_timeout for the release and try again. If it can’t get the lock at once, it steps aside." };
      case "build":
        return { stage: "release", key: "concurrently", problem: "CREATE INDEX blocks every write to the table until it’s finished.", fix: "CREATE INDEX CONCURRENTLY. It takes longer, but nobody waits." };
      case "same-wallet":
        return { stage: "locks", problem: "Two payments from the same wallet wait for each other. That’s the lock doing its job.", fix: "Nothing to fix here, as long as transactions stay short." };
      case "busy":
        return { stage: "table", problem: "All four cores are busy with work that has to be done.", fix: "Less traffic, or a bigger machine. No setting here makes this cheaper." };
    }
  })();
  if (d.key && locked.includes(d.key)) return { stage: d.stage, problem: d.problem, fix: d.fix };
  return d;
}
