/**
 * Services Lab engine: a seeded discrete-event simulation of a shop's order system.
 *
 * 12 checkouts/s and 8 order-history views/s arrive at a gateway and are handled by an Order service with 30
 * worker threads, which calls Loyalty, Inventory, Payment, Shipping and Email. Threads, queues, timeouts, retries
 * and breaker windows are simulated event by event, so overload, cascades and retry storms emerge from the
 * mechanics. A call that timed out keeps running on the other side, so it may still take effect.
 *
 * Faults are drawn once per order from its own seed, so the same customer meets the same bad luck under every
 * configuration and a fix visibly saves specific orders.
 */
import { Kernel, Pool, Signal, wait, type Proc } from "./kernel.ts";

/* ------------------------------------------------------------------ config */
export interface MicroConfig {
  /** The gateway re-sends a failed checkout up to 2 more times. */
  gatewayRetry: boolean;
  /** Timeout on every call the Order service makes, in ms. 0 = none (the client library waits 30 s). */
  timeout: 0 | 300 | 1000 | 3000;
  /** Retries of a failed call inside the Order service (3 attempts in all). */
  retry: "off" | "immediate" | "backoff";
  /** Circuit breaker per dependency: off; counts every unsuccessful answer; counts only timeouts and 5xx. */
  breaker: "off" | "all" | "infra";
  /** At most 12 threads may wait on any one dependency. */
  bulkhead: boolean;
  /** Carry on without loyalty points when Loyalty fails. */
  fallback: boolean;
  email: "sync" | "event";
  saga: "none" | "choreography" | "orchestration";
  /** Save the state change and its event in one transaction; a relay publishes it. */
  outbox: boolean;
  /** Every step is keyed by order ID, so repeating it changes nothing. */
  idempotent: boolean;
  /** Retry failed compensations with backoff, then dead-letter them and alert a person. */
  compRetry: boolean;
  /** While an order is PENDING, a cancel waits for the saga to finish. */
  pendingLock: boolean;
  /** How Payment renames a field: in place, or by adding the new one and removing the old one later. */
  schema: "rename" | "expand";
  tracing: boolean;
}

export interface Faults {
  /** Extra ms Payment waits for its bank, during the incident. From 5 s up, the bank gives up without charging. */
  bankSlowMs: number;
  /** Payment loses this share of its own capacity during the incident. */
  paymentBrownout: number;
  /** Extra ms Loyalty takes during the incident. */
  loyaltySlowMs: number;
  /** Email answers with errors during the incident. */
  emailDown: boolean;
  /** Share of cards declined during the incident (a fraud wave), on top of `declines`. */
  declineWave: number;
  /** Share of cards declined at any time. */
  declines: number;
  /** Shipping can't deliver to this address. */
  shipRejects: number;
  /** A service dies right after the card is charged. */
  crash: number;
  /** A message is delivered twice. */
  duplicate: number;
  /** The refund call fails (one in four of those keeps failing). */
  refundFails: number;
  /** The customer cancels while the order is still being processed. */
  cancel: number;
  /** Payment renames a field in its messages when the incident starts. */
  schemaDeploy: boolean;
}

export const DEFAULT_CONFIG: MicroConfig = {
  gatewayRetry: true,
  timeout: 0,
  retry: "immediate",
  breaker: "off",
  bulkhead: false,
  fallback: false,
  email: "sync",
  saga: "none",
  outbox: false,
  idempotent: false,
  compRetry: false,
  pendingLock: false,
  schema: "rename",
  tracing: false,
};

export const NO_FAULTS: Faults = {
  bankSlowMs: 0,
  paymentBrownout: 0,
  loyaltySlowMs: 0,
  emailDown: false,
  declineWave: 0,
  declines: 0,
  shipRejects: 0,
  crash: 0,
  duplicate: 0,
  refundFails: 0,
  cancel: 0,
  schemaDeploy: false,
};

export const DEFAULT_FAULTS: Faults = {
  ...NO_FAULTS,
  bankSlowMs: 8000,
  declines: 0.03,
  shipRejects: 0.02,
  crash: 0.01,
  duplicate: 0.03,
  refundFails: 0.2,
  cancel: 0.01,
};

export const THREADS = 30;
export const BULKHEAD = 12;
export const ORDERS_PER_S = 12;
export const VIEWS_PER_S = 8;
export const GATEWAY_TIMEOUT = 5000;
/** Slower than this counts as slow; a history page slower than this counts as failed. */
export const SLOW_MS = 2000;
const NO_TIMEOUT_MS = 30000;
const BREAKER = { window: 20, minCalls: 10, threshold: 0.5, openMs: 5000, probes: 3 } as const;

/* ------------------------------------------------------------------ results */
export type Dep = "loyalty" | "inventory" | "payment" | "shipping" | "email";
export type Lane = "customer" | "gateway" | "order" | Dep | "kafka";
export type StageId = "gateway" | "order" | Dep | "kafka" | "saga" | "tracing";

export interface Step {
  /** ms since the order was placed. */
  t: number;
  from: Lane;
  to: Lane;
  label: string;
  kind: "call" | "reply" | "event" | "fail" | "note" | "fix";
}

/** One timed piece of work in an order's trace. */
export interface Span {
  svc: Lane;
  name: string;
  depth: number;
  start: number;
  end: number;
  status: "ok" | "error" | "timeout";
}

/** A message between two services, for the animated diagram (absolute ms). */
export interface Hop {
  from: Lane;
  to: Lane;
  t0: number;
  t1: number;
  ok: boolean;
}

export type IncidentType = "failed" | "slow" | "told-failed" | "charged" | "stuck" | "duplicate" | "cancelled-shipped";

export type Cause =
  | "no-thread"
  | "bank-slow"
  | "timeout-short"
  | "overload"
  | "breaker-open"
  | "breaker-declines"
  | "bulkhead"
  | "loyalty-slow"
  | "loyalty-fail"
  | "email-down"
  | "declined"
  | "ship-rejected"
  | "crash"
  | "schema"
  | "refund-failed"
  | "redelivery"
  | "retry-duplicate"
  | "cancel";

export interface Incident {
  type: IncidentType;
  cause: Cause;
  /** The service the order was waiting for or refused by, when there is one. */
  dep: Dep | null;
  detail: string;
}

export type OrderStatus = "PENDING" | "CONFIRMED" | "CANCELLED" | "FAILED";

export interface Order {
  id: number;
  at: number;
  amount: number;
  status: OrderStatus;
  /** What the customer's browser was told. */
  told: "ok" | "failed";
  latencyMs: number;
  charges: number;
  refunds: number;
  stock: number;
  shipments: number;
  emails: number;
  /** Handed to a person through the dead-letter queue. */
  manual: boolean;
  /** The order ended the way the business wants: confirmed, or cleanly declined, rejected or cancelled. */
  good: boolean;
  faults: Partial<Record<keyof Faults, boolean>>;
  steps: Step[];
  spans: Span[];
  incidents: Incident[];
}

export interface Sample {
  t: number;
  threads: number;
  waiting: number;
  payBusy: number;
  payWaiting: number;
  /** Order-service threads waiting on each service. */
  inflight: Record<Dep, number>;
  breakers: Partial<Record<Dep, BreakerState>>;
}

export interface Second {
  ok: number;
  failed: number;
  viewsOk: number;
  viewsFailed: number;
  /** The Payment breaker was open for part of this second. */
  open: boolean;
  threads: number;
}

export interface MicroMetrics {
  orders: number;
  views: number;
  checkoutOk: number;
  viewsOk: number;
  p50: number;
  p99: number;
  halfDone: number;
  duplicates: number;
  failed: number;
  slow: number;
  toldFailed: number;
  charged: number;
  stuck: number;
  cancelledShipped: number;
  manual: number;
  /** Most calls per second that reached Payment. */
  paymentPeak: number;
  maxThreads: number;
  /** Seconds after the incident ended until checkouts worked again for good. */
  recoveryS: number;
}

export interface MicroResult {
  orders: Order[];
  metrics: MicroMetrics;
  seconds: Second[];
  samples: Sample[];
  hops: Hop[];
  window: { start: number; end: number } | null;
}

export interface SimOptions {
  seed?: number;
  /** Seconds of arriving traffic (default 60). */
  durationS?: number;
  /** When the timed faults apply, in seconds (default 15–35). */
  window?: [number, number];
  /** ms between samples (default 250). */
  sampleMs?: number;
}

/* ------------------------------------------------------------------ luck */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type RateFault = "declineWave" | "declines" | "shipRejects" | "crash" | "duplicate" | "refundFails" | "cancel";
const RATE_FAULTS: readonly RateFault[] = ["declineWave", "declines", "shipRejects", "crash", "duplicate", "refundFails", "cancel"];

interface Luck {
  jitter: number;
  amount: number;
  u: Record<RateFault, number>;
  permanent: number;
  lat: number[];
}

function drawLuck(id: number, seed: number): Luck {
  const r = mulberry32(seed * 7919 + id * 104729 + 31);
  const jitter = r();
  const amount = [12, 18, 24, 35, 42, 59, 80, 120][Math.floor(r() * 8)];
  const u = {} as Record<RateFault, number>;
  for (const k of RATE_FAULTS) u[k] = r();
  const permanent = r();
  return { jitter, amount, u, permanent, lat: Array.from({ length: 16 }, () => 0.75 + r() * 0.5) };
}

/* ------------------------------------------------------------------ breaker */
export type BreakerState = "closed" | "open" | "half-open";

class Breaker {
  state: BreakerState = "closed";
  /** True when declines alone pushed it open. */
  byDeclines = false;
  private results: Array<{ bad: boolean; business: boolean }> = [];
  private openedAt = 0;
  private probes = 0;
  private probeResults: boolean[] = [];

  allow(now: number): boolean {
    if (this.state === "open" && now - this.openedAt >= BREAKER.openMs) {
      this.state = "half-open";
      this.probes = 0;
      this.probeResults = [];
    }
    if (this.state === "open") return false;
    if (this.state === "half-open") {
      if (this.probes >= BREAKER.probes) return false;
      this.probes++;
    }
    return true;
  }

  record(now: number, bad: boolean, business: boolean): void {
    if (this.state === "half-open") {
      this.probeResults.push(bad);
      if (this.probeResults.length >= BREAKER.probes) {
        if (this.probeResults.filter(Boolean).length / this.probeResults.length >= BREAKER.threshold) this.open(now, business);
        else {
          this.state = "closed";
          this.results = [];
        }
      }
      return;
    }
    if (this.state === "open") return;
    this.results.push({ bad, business });
    if (this.results.length > BREAKER.window) this.results.shift();
    const n = this.results.length;
    const failures = this.results.filter((x) => x.bad);
    if (n >= BREAKER.minCalls && failures.length / n >= BREAKER.threshold) this.open(now, failures.filter((x) => x.business).length > failures.length / 2);
  }

  private open(now: number, byDeclines: boolean): void {
    this.state = "open";
    this.openedAt = now;
    this.byDeclines = byDeclines;
    this.results = [];
  }
}

/* ------------------------------------------------------------------ services */
type Reply = { st: "ok" | "declined" | "rejected" | "error" | "timeout" | "busy" | "open" | "bulkhead" | "garbled" };

/** cpu = ms of a worker's time; io = ms waiting afterwards, which holds no worker. */
const SERVICES: Record<Dep, { workers: number; queue: number; cpu: number; io: number }> = {
  loyalty: { workers: 20, queue: 200, cpu: 20, io: 40 },
  inventory: { workers: 12, queue: 200, cpu: 40, io: 10 },
  payment: { workers: 4, queue: 60, cpu: 160, io: 160 },
  shipping: { workers: 20, queue: 200, cpu: 30, io: 90 },
  email: { workers: 10, queue: 400, cpu: 30, io: 50 },
};

const OP: Record<Dep, string> = {
  loyalty: "get points",
  inventory: "reserve stock",
  payment: "charge card",
  shipping: "book parcel",
  email: "send confirmation",
};

export const DEP_NAME: Record<Dep, string> = { loyalty: "Loyalty", inventory: "Inventory", payment: "Payment", shipping: "Shipping", email: "Email" };

const DB_MS = 10;
const EVENT_LAG = 40;
const STEP_RETRY_MS = 2000;

const isInfra = (st: Reply["st"]): boolean => st === "error" || st === "timeout" || st === "busy";

/* ------------------------------------------------------------------ the simulation */
interface Live extends Order {
  luck: Luck;
  cause: Cause | null;
  causeDep: Dep | null;
  /** The service this order's thread is waiting for right now. */
  waitsFor: Dep | null;
  cancelWanted: boolean;
  sagaStarted: boolean;
  callNo: number;
  dupCause: Cause | null;
}

export function simulate(cfg: MicroConfig, faults: Faults, opts: SimOptions = {}): MicroResult {
  const seed = opts.seed ?? 1;
  const durationMs = (opts.durationS ?? 60) * 1000;
  const [ws, we] = opts.window ?? [15, 35];
  const start = ws * 1000;
  const end = we * 1000;
  const timed = faults.bankSlowMs > 0 || faults.paymentBrownout > 0 || faults.loyaltySlowMs > 0 || faults.emailDown || faults.declineWave > 0 || faults.schemaDeploy;

  const k = new Kernel();
  const inWindow = () => k.now >= start && k.now < end;
  const threads = new Pool(THREADS, 400);
  const pools = Object.fromEntries((Object.keys(SERVICES) as Dep[]).map((d) => [d, new Pool(SERVICES[d].workers, SERVICES[d].queue)])) as Record<Dep, Pool>;
  const breakers = Object.fromEntries((Object.keys(SERVICES) as Dep[]).map((d) => [d, new Breaker()])) as Record<Dep, Breaker>;
  const inflight: Record<Dep, number> = { loyalty: 0, inventory: 0, payment: 0, shipping: 0, email: 0 };
  const hops: Hop[] = [];
  const orders: Live[] = [];
  const views: Array<{ at: number; ok: boolean }> = [];
  const payCalls: number[] = [];

  const step = (o: Live, from: Lane, to: Lane, label: string, kind: Step["kind"]) => o.steps.push({ t: Math.round(k.now - o.at), from, to, label, kind });
  const span = (o: Live, svc: Lane, name: string, depth: number, t0: number, status: Span["status"]) => o.spans.push({ svc, name, depth, start: Math.round(t0 - o.at), end: Math.round(k.now - o.at), status });
  const hop = (from: Lane, to: Lane, t0: number, ok: boolean) => hops.push({ from, to, t0, t1: k.now, ok });
  /** The service most threads are waiting for. */
  const busiest = (): Dep => (Object.keys(inflight) as Dep[]).reduce((a, b) => (inflight[b] > inflight[a] ? b : a));
  const blame = (o: Live, c: Cause, dep: Dep | null = null) => {
    if (o.cause) return;
    o.cause = c;
    o.causeDep = dep;
  };

  /* ---------------- the effect of each operation ---------------- */
  function effect(o: Live, dep: Dep, dupCause: Cause, bankHung: boolean): Reply {
    const again = (done: boolean): boolean => {
      if (!done) return false;
      if (cfg.idempotent) {
        step(o, dep, dep, "already done for this order: no repeat", "fix");
        return true;
      }
      if (!o.dupCause) o.dupCause = dupCause;
      return false;
    };
    switch (dep) {
      case "inventory":
        if (!again(o.stock > 0)) o.stock++;
        return { st: "ok" };
      case "payment": {
        const wave = faults.declineWave > 0 && inWindow() && o.luck.u.declineWave < faults.declineWave;
        if (wave || o.luck.u.declines < faults.declines) {
          if (wave) o.faults.declineWave = true;
          else o.faults.declines = true;
          return { st: "declined" };
        }
        if (bankHung) return { st: "error" };
        if (!again(o.charges - o.refunds > 0)) {
          o.charges++;
          step(o, "payment", "payment", `card charged $${o.amount}`, o.charges - o.refunds > 1 ? "fail" : "note");
        }
        return { st: "ok" };
      }
      case "shipping":
        if (o.luck.u.shipRejects < faults.shipRejects) {
          o.faults.shipRejects = true;
          return { st: "rejected" };
        }
        if (!again(o.shipments > 0)) {
          o.shipments++;
          if (o.shipments > 1) step(o, "shipping", "shipping", "a second parcel is booked", "fail");
        }
        return { st: "ok" };
      case "email":
        o.emails++;
        return { st: "ok" };
      case "loyalty":
        return { st: "ok" };
    }
  }

  /** The other side of a call. It runs to the end whether or not the caller is still waiting. */
  function* serve(o: Live, dep: Dep, reply: Signal<Reply>, dupCause: Cause): Proc<void> {
    const s = SERVICES[dep];
    const pool = pools[dep];
    const jitter = o.luck.lat[o.callNo++ % o.luck.lat.length];
    if (dep === "payment") payCalls.push(k.now);
    if (dep === "email" && faults.emailDown && inWindow()) {
      o.faults.emailDown = true;
      yield 20;
      reply.resolve({ st: "error" });
      return;
    }
    if (!(yield* wait(pool.acquire()))) {
      reply.resolve({ st: "busy" });
      return;
    }
    const brown = dep === "payment" && inWindow() ? faults.paymentBrownout : 0;
    if (brown) o.faults.paymentBrownout = true;
    yield (s.cpu * jitter) / Math.max(0.05, 1 - brown);
    pool.release();
    let io = s.io * jitter;
    const bankSlow = dep === "payment" && faults.bankSlowMs > 0 && inWindow();
    if (bankSlow) {
      io += faults.bankSlowMs;
      o.faults.bankSlowMs = true;
    }
    if (dep === "loyalty" && faults.loyaltySlowMs && inWindow()) {
      io += faults.loyaltySlowMs;
      o.faults.loyaltySlowMs = true;
    }
    yield io;
    reply.resolve(effect(o, dep, dupCause, bankSlow && faults.bankSlowMs >= 5000));
  }

  /* ---------------- a call from the Order service ---------------- */
  function* call(o: Live, dep: Dep): Proc<Reply> {
    const attempts = cfg.retry === "off" ? 1 : 3;
    let res: Reply = { st: "error" };
    for (let a = 1; a <= attempts; a++) {
      if (a > 1 && cfg.retry === "backoff") yield 200 * 2 ** (a - 2) * (0.5 + o.luck.jitter);
      const b = breakers[dep];
      if (cfg.breaker !== "off" && !b.allow(k.now)) {
        step(o, "order", "order", `breaker for ${DEP_NAME[dep]} is open: fail at once`, b.byDeclines ? "fail" : "fix");
        span(o, "order", `${DEP_NAME[dep]} breaker open`, 2, k.now, "error");
        blame(o, b.byDeclines ? "breaker-declines" : "breaker-open", dep);
        return { st: "open" };
      }
      if (cfg.bulkhead && inflight[dep] >= BULKHEAD) {
        step(o, "order", "order", `${BULKHEAD} calls to ${DEP_NAME[dep]} already waiting: refuse`, "fix");
        span(o, "order", `${DEP_NAME[dep]} bulkhead full`, 2, k.now, "error");
        blame(o, "bulkhead", dep);
        return { st: "bulkhead" };
      }
      const t0 = k.now;
      step(o, "order", dep, a > 1 ? `${OP[dep]} (try ${a})` : OP[dep], "call");
      inflight[dep]++;
      o.waitsFor = dep;
      const reply = new Signal<Reply>();
      k.spawn(serve(o, dep, reply, "retry-duplicate"));
      const limit = cfg.timeout || NO_TIMEOUT_MS;
      k.at(t0 + limit, () => reply.resolve({ st: "timeout" }));
      res = yield* wait(reply);
      inflight[dep]--;
      o.waitsFor = null;
      const ms = k.now - t0;
      const infra = isInfra(res.st);
      const business = res.st === "declined" || res.st === "rejected";
      if (cfg.breaker !== "off") b.record(k.now, infra || (cfg.breaker === "all" && business), business);
      hop("order", dep, t0, !infra);
      span(o, dep, OP[dep] + (a > 1 ? ` (try ${a})` : ""), 2, t0, res.st === "timeout" ? "timeout" : infra ? "error" : "ok");
      if (res.st === "timeout") {
        step(o, "order", "order", `no answer from ${DEP_NAME[dep]} after ${fmtMs(ms)}: give up`, "fail");
        if (dep === "payment") blame(o, faults.bankSlowMs && o.faults.bankSlowMs ? "bank-slow" : limit <= 300 ? "timeout-short" : "overload", dep);
        else if (dep === "loyalty") blame(o, o.faults.loyaltySlowMs ? "loyalty-slow" : "timeout-short", dep);
        else blame(o, "timeout-short", dep);
      } else if (infra) {
        step(o, dep, "order", res.st === "busy" ? "503: too many requests waiting" : "error", "fail");
        if (dep === "email") blame(o, "email-down", dep);
        else if (dep === "payment") blame(o, o.faults.bankSlowMs ? "bank-slow" : "overload", dep);
        else blame(o, "overload", dep);
      } else {
        step(o, dep, "order", res.st === "declined" ? "card declined" : res.st === "rejected" ? "can’t deliver there" : ms > 1500 ? `ok, after ${fmtMs(ms)}` : "ok", business ? "fail" : "reply");
        if (dep === "loyalty" && ms > 1000) blame(o, "loyalty-slow");
        if (dep === "payment" && ms > 1500 && o.faults.bankSlowMs) blame(o, "bank-slow");
      }
      if (!infra) break;
    }
    if (dep === "payment" && res.st === "ok" && garbled()) {
      o.faults.schemaDeploy = true;
      step(o, "order", "order", "can’t read Payment’s reply: field “amount” is gone", "fail");
      blame(o, "schema");
      return { st: "garbled" };
    }
    return res;
  }

  /** Payment now sends `amountCents`, and the reader still looks for `amount`. */
  const garbled = (): boolean => faults.schemaDeploy && cfg.schema === "rename" && k.now >= start;

  /* ---------------- checkout, inside an Order service thread ---------------- */
  function* checkout(o: Live, arrived: number): Proc<"ok" | "failed"> {
    const q0 = k.now;
    if (!(yield* wait(threads.acquire()))) {
      blame(o, "no-thread");
      return "failed";
    }
    if (k.now - q0 > 50) {
      span(o, "order", "waiting for a free thread", 1, q0, k.now - q0 > 1000 ? "error" : "ok");
      step(o, "order", "order", `waited ${fmtMs(k.now - q0)} for a free thread`, "fail");
      if (k.now - arrived > GATEWAY_TIMEOUT) blame(o, "no-thread");
    }
    const t0 = k.now;
    const done = (r: "ok" | "failed"): "ok" | "failed" => {
      threads.release();
      span(o, "order", "POST /orders", 1, t0, r === "ok" ? "ok" : "error");
      return r;
    };
    // the order ID is the idempotency key: a repeat of a finished order just returns its result
    if (cfg.idempotent && (o.status === "CONFIRMED" || o.sagaStarted)) return done("ok");
    yield DB_MS;
    if (o.status === "FAILED") o.status = "PENDING";
    step(o, "order", "order", "save order: PENDING", "note");

    const points = yield* call(o, "loyalty");
    if (points.st !== "ok") {
      if (!cfg.fallback) {
        blame(o, "loyalty-fail");
        if (o.charges === 0) o.status = "FAILED";
        return done("failed");
      }
      step(o, "order", "order", "fallback: carry on without points", "fix");
    }

    if (cfg.saga !== "none") {
      if (!o.sagaStarted) {
        o.sagaStarted = true;
        k.spawn(cfg.saga === "orchestration" ? orchestrate(o) : choreograph(o));
        maybeCancel(o);
      }
      return done("ok");
    }

    // no saga: call each service in turn, and hope
    const fail = (): "failed" => {
      if (o.status === "PENDING") o.status = "FAILED";
      return done("failed") as "failed";
    };
    if ((yield* call(o, "inventory")).st !== "ok") return fail();
    const pay = yield* call(o, "payment");
    if (pay.st === "declined") {
      blame(o, "declined");
      o.status = "CANCELLED";
      step(o, "order", "order", "order cancelled; the reservation expires by itself", "note");
      return done("ok");
    }
    if (pay.st !== "ok") return fail();
    if (o.luck.u.crash < faults.crash && !o.faults.crash) {
      o.faults.crash = true;
      blame(o, "crash");
      step(o, "order", "order", "Order service crashes", "fail");
      return done("failed");
    }
    const ship = yield* call(o, "shipping");
    if (ship.st !== "ok") {
      if (ship.st === "rejected") blame(o, "ship-rejected");
      o.status = "FAILED";
      step(o, "order", "order", "order failed; nobody refunds the card", "fail");
      return done("failed");
    }
    if (cfg.email === "sync") {
      if ((yield* call(o, "email")).st !== "ok") {
        step(o, "order", "order", "checkout answers 500, though the order went through", "fail");
        o.status = "CONFIRMED";
        return done("failed");
      }
      o.status = "CONFIRMED";
    } else confirm(o);
    return done("ok");
  }

  function confirm(o: Live): void {
    o.status = "CONFIRMED";
    step(o, "order", "order", "order CONFIRMED", "note");
    if (cfg.email === "event" || cfg.saga !== "none") k.spawn(emailByEvent(o));
  }

  function* emailByEvent(o: Live): Proc<void> {
    step(o, "order", "kafka", "OrderConfirmed", "event");
    yield* deliver(o, "email", "OrderConfirmed");
  }

  /* ---------------- messages ---------------- */
  /** Deliver a message until the consumer handles it; the broker keeps it while the consumer is down. */
  function* deliver(o: Live, dep: Dep, label: string, dupCause: Cause = "redelivery"): Proc<Reply> {
    for (let a = 1; ; a++) {
      const t0 = k.now;
      yield EVENT_LAG;
      step(o, "kafka", dep, a > 1 ? `${label} (redelivered)` : label, "event");
      const reply = new Signal<Reply>();
      k.spawn(serve(o, dep, reply, dupCause));
      const r = yield* wait(reply);
      hop("kafka", dep, t0, !isInfra(r.st));
      span(o, dep, OP[dep] + (a > 1 ? ` (try ${a})` : ""), 2, t0, isInfra(r.st) ? "error" : "ok");
      if (!isInfra(r.st)) return r;
      if (a === 1) step(o, dep, dep, "failed: the message waits for a retry", "note");
      if (a >= 30) return r;
      yield STEP_RETRY_MS;
    }
  }

  /** The broker hands the same message over twice (a rebalance, a relay retry). */
  function maybeDuplicate(o: Live, dep: Dep, label: string): void {
    if (o.luck.u.duplicate >= faults.duplicate || o.faults.duplicate) return;
    o.faults.duplicate = true;
    k.at(k.now + 700, () => {
      step(o, "kafka", dep, `${label} delivered again`, "event");
      k.spawn(serve(o, dep, new Signal<Reply>(), "redelivery"));
    });
  }

  function crashes(o: Live): boolean {
    if (o.luck.u.crash >= faults.crash || o.faults.crash) return false;
    o.faults.crash = true;
    return true;
  }

  /* ---------------- compensation ---------------- */
  function* refund(o: Live): Proc<boolean> {
    if (o.charges - o.refunds <= 0) return true;
    const flaky = o.luck.u.refundFails < faults.refundFails;
    const permanent = flaky && o.luck.permanent < 0.25;
    const tries = cfg.compRetry ? 4 : 1;
    for (let a = 1; a <= tries; a++) {
      if (a > 1) yield 1000 * 2 ** (a - 2);
      step(o, cfg.saga === "orchestration" ? "order" : "kafka", "payment", a > 1 ? `refund (try ${a})` : "refund", cfg.saga === "orchestration" ? "call" : "event");
      const t0 = k.now;
      yield 200;
      const ok = !flaky || (!permanent && a >= 2);
      span(o, "payment", `refund${a > 1 ? ` (try ${a})` : ""}`, 2, t0, ok ? "ok" : "error");
      if (ok) {
        o.refunds = o.charges;
        step(o, "payment", "payment", `refunded $${o.amount}`, "fix");
        return true;
      }
      o.faults.refundFails = true;
      step(o, "payment", "payment", "refund failed", "fail");
    }
    if (cfg.compRetry) {
      o.manual = true;
      step(o, "payment", "kafka", "to the dead-letter queue: a person is alerted", "fix");
      return true;
    }
    o.cause = "refund-failed";
    step(o, "payment", "payment", "nobody tries again", "fail");
    return false;
  }

  function* releaseStock(o: Live): Proc<void> {
    if (o.stock <= 0) return;
    yield EVENT_LAG;
    step(o, cfg.saga === "orchestration" ? "order" : "kafka", "inventory", "release stock", cfg.saga === "orchestration" ? "call" : "event");
    o.stock = 0;
  }

  function* compensate(o: Live, why: string): Proc<void> {
    if (o.status === "CANCELLED") return;
    step(o, "order", "order", `undo: ${why}`, "note");
    if (o.shipments > 0) {
      step(o, "order", "shipping", "cancel parcel", "call");
      o.shipments = 0;
      yield EVENT_LAG;
    }
    yield* refund(o);
    yield* releaseStock(o);
    o.status = "CANCELLED";
    step(o, "order", "order", "order CANCELLED", "note");
  }

  /* ---------------- orchestration: one coordinator drives every step ---------------- */
  function* orchestrate(o: Live): Proc<void> {
    const t0 = k.now;
    step(o, "order", "order", "saga started, state saved", "note");
    const command = function* (dep: Dep): Proc<Reply> {
      const deadline = k.now + 20000;
      for (let a = 1; ; a++) {
        const c0 = k.now;
        step(o, "order", dep, a > 1 ? `${OP[dep]} (sent again)` : OP[dep], "call");
        yield EVENT_LAG;
        const reply = new Signal<Reply>();
        k.spawn(serve(o, dep, reply, "retry-duplicate"));
        if (dep === "shipping") maybeDuplicate(o, "shipping", "BookParcel");
        let r = yield* wait(reply);
        hop("order", dep, c0, !isInfra(r.st));
        span(o, dep, OP[dep] + (a > 1 ? ` (try ${a})` : ""), 2, c0, isInfra(r.st) ? "error" : "ok");
        if (dep === "payment" && r.st === "ok") {
          if (garbled()) {
            o.faults.schemaDeploy = true;
            blame(o, "schema");
            step(o, "order", "order", "can’t read Payment’s reply: field “amount” is gone", "fail");
            r = { st: "garbled" };
          } else if (crashes(o)) {
            step(o, "payment", "payment", "Payment crashes before it replies", "fail");
            blame(o, "crash");
            if (cfg.outbox) {
              yield 1500;
              step(o, "payment", "order", "reply sent from the outbox after restart", "fix");
            } else {
              yield 3000;
              step(o, "order", "order", "orchestrator: no reply in 3 s, ask again", "fix");
              r = { st: "timeout" };
            }
          }
        }
        if (!isInfra(r.st) && r.st !== "garbled") {
          if (!(dep === "payment" && o.faults.crash && cfg.outbox && a === 1 && r.st === "ok")) step(o, dep, "order", r.st === "declined" ? "card declined" : r.st === "rejected" ? "can’t deliver there" : "done", r.st === "ok" ? "reply" : "fail");
          return r;
        }
        if (k.now >= deadline) return r;
        if (r.st !== "timeout") yield STEP_RETRY_MS;
      }
    };
    const inv = yield* command("inventory");
    if (inv.st !== "ok") return yield* compensate(o, "no stock reserved");
    const pay = yield* command("payment");
    if (pay.st !== "ok") {
      if (pay.st !== "declined") blame(o, o.faults.bankSlowMs ? "bank-slow" : "overload", "payment");
      return yield* compensate(o, pay.st === "declined" ? "card declined" : "payment never completed");
    }
    const ship = yield* command("shipping");
    if (ship.st !== "ok") return yield* compensate(o, "can’t ship");
    yield* finish(o);
    span(o, "order", "saga", 1, t0, "ok");
  }

  /* ---------------- choreography: each service reacts to the previous one's event ---------------- */
  function* choreograph(o: Live): Proc<void> {
    step(o, "order", "kafka", "OrderCreated", "event");
    if ((yield* deliver(o, "inventory", "OrderCreated")).st !== "ok") return;
    step(o, "inventory", "kafka", "StockReserved", "event");
    const pay = yield* deliver(o, "payment", "StockReserved");
    if (pay.st === "declined") {
      step(o, "payment", "kafka", "PaymentDeclined", "event");
      yield* releaseStock(o);
      o.status = "CANCELLED";
      step(o, "kafka", "order", "order CANCELLED", "event");
      return;
    }
    if (pay.st !== "ok") return;
    if (crashes(o)) {
      step(o, "payment", "payment", "charge saved, then Payment crashes", "fail");
      if (!cfg.outbox) {
        step(o, "payment", "kafka", "PaymentCompleted is never published", "fail");
        blame(o, "crash");
        return;
      }
      yield 1500;
      step(o, "payment", "payment", "restarts: the outbox still has the event", "fix");
    }
    step(o, "payment", "kafka", faults.schemaDeploy && k.now >= start ? (cfg.schema === "rename" ? "PaymentCompleted (amountCents)" : "PaymentCompleted (amount + amountCents)") : "PaymentCompleted", "event");
    if (garbled()) {
      o.faults.schemaDeploy = true;
      yield EVENT_LAG;
      step(o, "kafka", "shipping", "PaymentCompleted", "event");
      step(o, "shipping", "shipping", "can’t read it: field “amount” is gone", "fail");
      blame(o, "schema");
      return;
    }
    maybeDuplicate(o, "shipping", "PaymentCompleted");
    const ship = yield* deliver(o, "shipping", "PaymentCompleted");
    if (ship.st !== "ok") {
      step(o, "shipping", "kafka", "ShippingFailed", "event");
      yield* compensate(o, "can’t ship");
      return;
    }
    step(o, "shipping", "kafka", "ParcelBooked", "event");
    yield EVENT_LAG;
    yield* finish(o);
  }

  function* finish(o: Live): Proc<void> {
    if (o.cancelWanted && cfg.pendingLock) {
      step(o, "order", "order", "saga done, now handle the waiting cancel", "fix");
      yield* compensate(o, "customer cancelled");
      return;
    }
    if (o.status === "CANCELLED") return;
    confirm(o);
  }

  /** The customer presses Cancel just after the card is charged, while Shipping is still working. */
  function maybeCancel(o: Live): void {
    if (o.luck.u.cancel >= faults.cancel) return;
    const tryCancel = (): void => {
      if (o.status !== "PENDING") return;
      if (o.charges === 0) {
        k.at(k.now + 30, tryCancel);
        return;
      }
      o.faults.cancel = true;
      o.cancelWanted = true;
      step(o, "customer", "order", "cancel my order", "call");
      if (cfg.pendingLock) {
        step(o, "order", "order", "order is PENDING: the cancel waits", "fix");
        return;
      }
      blame(o, "cancel");
      o.status = "CANCELLED";
      step(o, "order", "order", "cancelled and refunded; the saga doesn’t know", "fail");
      o.refunds = o.charges;
      o.stock = 0;
    };
    k.at(k.now + 60, tryCancel);
  }

  /* ---------------- the gateway ---------------- */
  function* gateway(o: Live): Proc<void> {
    const tries = cfg.gatewayRetry ? 3 : 1;
    step(o, "customer", "gateway", `checkout $${o.amount}`, "call");
    for (let a = 1; a <= tries; a++) {
      const t0 = k.now;
      step(o, "gateway", "order", a > 1 ? `POST /orders (try ${a})` : "POST /orders", "call");
      const reply = new Signal<"ok" | "failed" | "timeout">();
      k.spawn(checkout(o, t0), (r) => reply.resolve(r));
      k.at(t0 + GATEWAY_TIMEOUT, () => reply.resolve("timeout"));
      const r = yield* wait(reply);
      hop("gateway", "order", t0, r === "ok");
      if (r === "ok") {
        o.told = "ok";
        break;
      }
      if (r === "timeout") {
        step(o, "gateway", "gateway", "504: no answer in 5 s", "fail");
        const on = o.waitsFor;
        if (on === "payment" && faults.bankSlowMs) blame(o, "bank-slow", on);
        else if (on === "loyalty" && faults.loyaltySlowMs) blame(o, "loyalty-slow", on);
        else if (on) blame(o, "overload", on);
        else blame(o, "no-thread", busiest());
      }
    }
    o.latencyMs = Math.round(k.now - o.at);
    span(o, "gateway", "checkout", 0, o.at, o.told === "ok" ? "ok" : "error");
    step(o, "gateway", "customer", o.told === "ok" ? (o.status === "CANCELLED" ? "payment declined" : cfg.saga === "none" ? "order confirmed" : "202: order received") : "something went wrong", o.told === "ok" ? "reply" : "fail");
  }

  function* view(at: number): Proc<void> {
    const reply = new Signal<boolean>();
    k.spawn(
      (function* (): Proc<void> {
        if (!(yield* wait(threads.acquire()))) {
          reply.resolve(false);
          return;
        }
        yield 40;
        threads.release();
        reply.resolve(true);
      })(),
    );
    k.at(k.now + GATEWAY_TIMEOUT, () => reply.resolve(false));
    const ok = yield* wait(reply);
    hop("gateway", "order", at, ok);
    views.push({ at, ok: ok && k.now - at <= SLOW_MS });
  }

  /* ---------------- traffic ---------------- */
  const nOrders = Math.round((durationMs / 1000) * ORDERS_PER_S);
  for (let id = 0; id < nOrders; id++) {
    const luck = drawLuck(id, seed);
    const at = ((id + luck.jitter * 0.9) * 1000) / ORDERS_PER_S;
    const o: Live = {
      id, at, amount: luck.amount, status: "PENDING", told: "failed", latencyMs: 0, charges: 0, refunds: 0, stock: 0, shipments: 0, emails: 0,
      manual: false, good: false, faults: {}, steps: [], spans: [], incidents: [], luck, cause: null, causeDep: null, waitsFor: null, cancelWanted: false, sagaStarted: false, callNo: 0, dupCause: null,
    };
    orders.push(o);
    k.at(at, () => k.spawn(gateway(o)));
  }
  const nViews = Math.round((durationMs / 1000) * VIEWS_PER_S);
  for (let i = 0; i < nViews; i++) {
    const at = ((i + 0.5) * 1000) / VIEWS_PER_S;
    k.at(at, () => k.spawn(view(at)));
  }

  /* ---------------- sampling ---------------- */
  const samples: Sample[] = [];
  const sampleMs = opts.sampleMs ?? 250;
  let maxThreads = 0;
  for (let t = 0; t <= durationMs; t += sampleMs)
    k.at(t, () => {
      maxThreads = Math.max(maxThreads, threads.busy);
      const st: Sample["breakers"] = {};
      if (cfg.breaker !== "off") for (const d of Object.keys(breakers) as Dep[]) st[d] = breakers[d].state;
      samples.push({ t, threads: threads.busy, waiting: threads.waiting, payBusy: pools.payment.busy, payWaiting: pools.payment.waiting, inflight: { ...inflight }, breakers: st });
    });

  k.run(durationMs + 70000);

  /* ---------------- judge each order ---------------- */
  for (const o of orders) judge(o, cfg);

  const seconds: Second[] = Array.from({ length: Math.ceil(durationMs / 1000) }, () => ({ ok: 0, failed: 0, viewsOk: 0, viewsFailed: 0, open: false, threads: 0 }));
  for (const o of orders) {
    const s = seconds[Math.min(seconds.length - 1, Math.floor(o.at / 1000))];
    if (succeeded(o)) s.ok++;
    else s.failed++;
  }
  for (const v of views) {
    const s = seconds[Math.min(seconds.length - 1, Math.floor(v.at / 1000))];
    if (v.ok) s.viewsOk++;
    else s.viewsFailed++;
  }
  for (const s of samples) {
    const sec = seconds[Math.floor(s.t / 1000)];
    if (!sec) continue;
    if (s.breakers.payment === "open" || s.breakers.loyalty === "open") sec.open = true;
    sec.threads = Math.max(sec.threads, s.threads);
  }

  const count = (t: IncidentType) => orders.filter((o) => o.incidents.some((i) => i.type === t)).length;
  const lat = orders.map((o) => o.latencyMs).sort((a, b) => a - b);
  const pct = (p: number) => lat[Math.min(lat.length - 1, Math.floor(lat.length * p))] ?? 0;
  const perSec = new Map<number, number>();
  for (const t of payCalls) perSec.set(Math.floor(t / 1000), (perSec.get(Math.floor(t / 1000)) ?? 0) + 1);
  let recoveryS = 0;
  if (timed) for (let i = Math.floor(end / 1000); i < seconds.length; i++) if (seconds[i].failed / Math.max(1, seconds[i].ok + seconds[i].failed) > 0.1) recoveryS = i + 1 - end / 1000;
  const halfTypes: IncidentType[] = ["told-failed", "charged", "stuck", "cancelled-shipped"];

  const metrics: MicroMetrics = {
    orders: orders.length,
    views: views.length,
    checkoutOk: orders.filter(succeeded).length / Math.max(1, orders.length),
    viewsOk: views.filter((v) => v.ok).length / Math.max(1, views.length),
    p50: pct(0.5),
    p99: pct(0.99),
    halfDone: orders.filter((o) => o.incidents.some((i) => halfTypes.includes(i.type))).length,
    duplicates: count("duplicate"),
    failed: count("failed"),
    slow: count("slow"),
    toldFailed: count("told-failed"),
    charged: count("charged"),
    stuck: count("stuck"),
    cancelledShipped: count("cancelled-shipped"),
    manual: orders.filter((o) => o.manual).length,
    paymentPeak: Math.max(0, ...perSec.values()),
    maxThreads,
    recoveryS,
  };
  return { orders: orders.map(strip), metrics, seconds, samples, hops, window: timed ? { start: ws, end: we } : null };
}

/** The customer got an answer they can act on, and the order isn't failed or stuck behind the scenes. */
function succeeded(o: Order): boolean {
  return o.told === "ok" && o.good;
}

function strip(o: Live): Order {
  const { luck: _l, cause: _c, causeDep: _cd, waitsFor: _wf, cancelWanted: _w, sagaStarted: _s, callNo: _n, dupCause: _d, ...rest } = o;
  void [_l, _c, _cd, _wf, _w, _s, _n, _d];
  rest.steps.sort((a, b) => a.t - b.t);
  rest.spans.sort((a, b) => a.start - b.start || a.depth - b.depth);
  return rest;
}

export const fmtMs = (ms: number): string => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);

function judge(o: Live, cfg: MicroConfig): void {
  const cause = o.cause ?? "overload";
  const net = o.charges - o.refunds;
  const add = (type: IncidentType, c: Cause, detail: string) => o.incidents.push({ type, cause: c, dep: o.causeDep, detail });
  const finished = o.status === "CONFIRMED" || o.status === "CANCELLED";
  const businessEnd = o.status === "CANCELLED" && (o.faults.declines || o.faults.declineWave || o.faults.shipRejects || o.faults.cancel);
  o.good = o.status === "CONFIRMED" || Boolean(businessEnd);

  if (net > 1) add("duplicate", o.dupCause ?? "retry-duplicate", `Charged ${net} times for one order.`);
  else if (o.shipments > 1) add("duplicate", o.dupCause ?? "redelivery", `${o.shipments} parcels for one order.`);
  if (o.status === "CANCELLED" && o.shipments > 0) add("cancelled-shipped", "cancel", "Refunded, but the parcel is on its way.");
  else if (o.status === "PENDING" && (o.sagaStarted || net > 0)) add("stuck", cause, `PENDING forever${net > 0 ? `: $${o.amount} taken, nothing shipped` : ""}.`);
  else if (o.status === "CONFIRMED" && o.told === "failed") add("told-failed", cause, "Told “something went wrong”, but charged and shipped.");
  else if (o.status !== "CONFIRMED" && net > 0 && !o.manual) add("charged", cause, `$${o.amount} taken, no parcel, no refund.`);
  if (!o.incidents.length && o.told === "failed") add("failed", cause, "Checkout failed. Nothing was charged.");
  if (!o.incidents.length && finished && !o.good) add("failed", cause, "Accepted, then cancelled because a service never answered.");
  if (!o.incidents.length && o.latencyMs > SLOW_MS) add("slow", cause === "overload" && cfg.timeout === 0 ? "no-thread" : cause, `The customer waited ${fmtMs(o.latencyMs)}.`);
}

/* ------------------------------------------------------------------ diagnosis */
export interface Diagnosis {
  stage: StageId;
  problem: string;
  fix: string;
  /** The setting to open and highlight; absent when nothing that is still free would help. */
  key?: keyof MicroConfig;
}

export const KEY_STAGE: Record<keyof MicroConfig, StageId> = {
  gatewayRetry: "gateway",
  timeout: "order",
  retry: "order",
  breaker: "order",
  bulkhead: "order",
  fallback: "loyalty",
  email: "email",
  saga: "saga",
  compRetry: "saga",
  pendingLock: "saga",
  idempotent: "saga",
  outbox: "kafka",
  schema: "kafka",
  tracing: "tracing",
};

interface Advice {
  key: keyof MicroConfig;
  when: boolean;
  fix: string;
}

/** What went wrong for one order, and the most useful setting to change next (skipping locked ones). */
export function diagnose(i: Incident, cfg: MicroConfig, locked: ReadonlyArray<keyof MicroConfig> = []): Diagnosis {
  const dep = i.dep ? DEP_NAME[i.dep] : "a service";
  const noTimeout = cfg.timeout === 0;
  const lateCharge = i.type === "charged" ? "The call to Payment timed out, but the charge went through. " : "";
  const advise = (stage: StageId, problem: string, options: Advice[], nothing = "Nothing left to change here: this is what the incident itself costs."): Diagnosis => {
    const a = options.find((o) => o.when && !locked.includes(o.key));
    const p = i.cause === "overload" || i.cause === "bank-slow" ? lateCharge + problem : problem;
    return a ? { stage, problem: p, fix: a.fix, key: a.key } : { stage, problem: p, fix: nothing };
  };
  const inBackground: Advice = { key: "saga", when: cfg.saga === "none", fix: "Accept the order first and do the rest in the background with a saga, so a slow service delays orders instead of losing them." };

  if (i.type === "slow" && !cfg.tracing)
    return advise("tracing", `${i.detail} Each service has its own log, and nothing ties one checkout’s lines together, so you can’t say which call was slow.`, [
      { key: "tracing", when: true, fix: "Turn on tracing, then read this order’s trace below: the longest bar is the culprit." },
    ]);

  switch (i.cause) {
    case "no-thread":
      return advise("order", `All ${THREADS} Order service threads were stuck waiting for ${i.dep ? dep : "slow calls"}, so this request sat in the queue until the gateway gave up.`, [
        { key: "timeout", when: noTimeout || cfg.timeout > 1000, fix: "Give every call a timeout, a bit above the service’s normal worst case (about 0.5 s here). A thread that stops waiting is free for the next customer." },
        { key: "retry", when: cfg.retry !== "off", fix: "Three tries hold a thread three times as long. Cut the retries." },
        { key: "bulkhead", when: !cfg.bulkhead, fix: `Cap how many threads may wait for one service (${BULKHEAD} of ${THREADS}), so the rest stay free.` },
        { key: "breaker", when: cfg.breaker === "off", fix: "Add a circuit breaker: after enough failures, stop calling for a while." },
      ]);
    case "bank-slow":
      return advise("payment", i.type === "slow" ? `${i.detail} Payment’s bank was slow.` : noTimeout ? "Checkout waited for Payment, whose bank doesn’t answer, until the gateway gave up after 5 s. Its thread waited all that time too." : "Payment’s bank didn’t answer in time.", [
        { key: "timeout", when: noTimeout, fix: "Set a timeout, so a thread doesn’t wait 8 s for an answer that won’t come." },
        { key: "bulkhead", when: !cfg.bulkhead && i.type !== "failed", fix: "Cap how many threads may wait for Payment, so slow checkouts can’t take the other pages down." },
        inBackground,
      ], "The bank is down, so card payments can’t work right now. What you control is that nothing else goes down with it.");
    case "timeout-short":
      return advise("order", `The Order service gave up on ${dep} after ${fmtMs(cfg.timeout)}, but that’s within its normal response time.`, [{ key: "timeout", when: cfg.timeout > 0 && cfg.timeout < 1000, fix: "Set the timeout above the service’s normal p99 (Payment’s is about 0.5 s)." }]);
    case "overload":
      return advise("payment", `${dep === "a service" ? "Payment" : dep} has more calls than it can handle (Payment: 25 per second), so answers come too late or not at all.${cfg.retry !== "off" || cfg.gatewayRetry ? " Every retry adds another call to the queue." : ""}`, [
        { key: "gatewayRetry", when: cfg.gatewayRetry, fix: "Retry in one place only. The gateway’s 3 tries times the Order service’s 3 tries make 9 calls per checkout." },
        { key: "breaker", when: cfg.breaker === "off", fix: "Add a circuit breaker, so Payment gets a break and can work through its queue." },
        { key: "retry", when: cfg.retry !== "off", fix: "Turn the retries off, or at least space them out: they arrive exactly when Payment can’t cope." },
        inBackground,
      ], "Payment has lost most of its capacity, so some checkouts must fail. What matters is that it recovers when the incident ends.");
    case "breaker-open":
      return advise("order", `The breaker for ${dep} was open, so the Order service refused at once instead of waiting.`, [
        { key: "email", when: i.dep === "email" && cfg.email === "sync", fix: "An email shouldn’t decide whether an order succeeds. Send it by event, after the order is confirmed." },
        { key: "fallback", when: i.dep === "loyalty" && !cfg.fallback, fix: "Loyalty points are optional. Add a fallback and carry on without them." },
        inBackground,
      ], "That’s the breaker doing its job: a fast “no” protects the threads and gives the service room to recover.");
    case "breaker-declines":
      return advise("order", "The breaker opened although Payment is healthy: it counted declined cards as failures, and now it refuses good customers too.", [
        { key: "breaker", when: cfg.breaker === "all", fix: "Count only real failures: timeouts and 5xx. A declined card is a correct answer." },
      ]);
    case "bulkhead":
      return advise("order", `${BULKHEAD} calls to ${dep} were already waiting, so this one was refused at once.`, [inBackground], "That’s the bulkhead doing its job: some checkouts are refused, so that every other page keeps working.");
    case "loyalty-slow":
    case "loyalty-fail":
      return advise("loyalty", i.type === "slow" ? `${i.detail} Nearly all of it was the Loyalty call.` : "Loyalty didn’t answer in time, and checkout failed over a points balance.", [
        { key: "timeout", when: i.type === "slow" && (noTimeout || cfg.timeout > 1000), fix: "Stop waiting for it after 1 s. Then decide what checkout does without an answer." },
        { key: "fallback", when: !cfg.fallback, fix: "Points are nice to have. Add a fallback: carry on without them." },
        { key: "retry", when: i.type === "slow" && cfg.retry !== "off", fix: `Every try waits up to ${fmtMs(cfg.timeout)}, and there are three. Cut the retries: one try is enough for something you can do without.` },
        { key: "breaker", when: cfg.breaker === "off", fix: "Add a circuit breaker: after a few slow answers it skips Loyalty at once, instead of making every customer wait for the timeout." },
      ]);
    case "email-down":
      return advise("email", "Email was down, so checkout answered “something went wrong” although the order was charged and shipped.", [
        { key: "email", when: cfg.email === "sync", fix: "Publish an OrderConfirmed event and let Email send the message when it can. Checkout no longer needs Email to be up." },
      ]);
    case "ship-rejected":
    case "declined":
      return advise("saga", "The card was charged, then Shipping refused the address. Nothing undoes the charge.", [
        { key: "saga", when: cfg.saga === "none", fix: "Run checkout as a saga: each step has an undo, so a failed parcel triggers a refund." },
      ]);
    case "crash":
      return cfg.saga === "none"
        ? advise("saga", "The Order service died right after the charge. The only record of where this order was up to was in its memory.", [{ key: "saga", when: true, fix: "Run checkout as a saga, with its progress saved outside the process." }])
        : advise("kafka", "Payment saved the charge, then died before it published PaymentCompleted. Shipping never heard about it.", [
            { key: "outbox", when: !cfg.outbox, fix: "Use an outbox: save the event in the same transaction as the charge, and a relay publishes it after the restart." },
            { key: "saga", when: cfg.saga === "choreography", fix: "Use an orchestrator: it notices the missing reply and asks again." },
          ]);
    case "schema":
      return advise("kafka", "Payment renamed “amount” to “amountCents”. The service that reads the message wasn’t updated yet and can’t parse it.", [
        { key: "schema", when: cfg.schema === "rename", fix: "Add the new field next to the old one, move every reader over, and only then remove the old one." },
      ]);
    case "refund-failed":
      return advise("saga", "The saga tried to undo the charge, the refund call failed, and nobody tried again.", [
        { key: "compRetry", when: !cfg.compRetry, fix: "An undo has to finish in the end: retry it with backoff, and after a few tries put it in a dead-letter queue for a person." },
      ]);
    case "redelivery":
      return advise("saga", "The same message was delivered twice, and the step ran twice.", [{ key: "idempotent", when: !cfg.idempotent, fix: "Make each step idempotent: store the order ID with the result, and skip the work when it’s already there." }]);
    case "retry-duplicate":
      return advise("saga", "A call timed out but had worked, and the retry did it again.", [{ key: "idempotent", when: !cfg.idempotent, fix: "Make each step idempotent: send the order ID with every call, so a repeat returns the first result." }]);
    case "cancel":
      return advise("saga", "The customer cancelled while the saga was still running. The cancel refunded the money; the saga carried on and shipped.", [
        { key: "pendingLock", when: !cfg.pendingLock, fix: "Treat PENDING as a lock: a cancel waits until the saga has finished, then runs the undo steps." },
      ]);
  }
}
