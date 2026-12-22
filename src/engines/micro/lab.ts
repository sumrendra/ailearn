/**
 * Services Lab model: wraps the simulation for the lab UI (shared lab shell contract): settings and faults, the
 * selected order (its trace and diagnosis), and the challenges.
 */
import { groupProblems, nextProblem, type Problem } from "../problems/problems.ts";
import { DEFAULT_CONFIG, DEFAULT_FAULTS, NO_FAULTS, diagnose, simulate, type Diagnosis, type Faults, type IncidentType, type Lane, type MicroConfig, type MicroMetrics, type Order, type Second, type StageId } from "./sim.ts";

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

export interface MicroChallengeDef {
  id: string;
  title: string;
  pattern: string;
  goal: string;
  hint: string;
  win: string;
}

export interface MicroChallengeStatus extends MicroChallengeDef {
  instant: boolean;
  won: boolean;
  hold: number;
  failMsg: string | null;
  checks: Array<{ label: string; ok: boolean }>;
}

export interface MicroSnapshot {
  t: number;
  config: MicroConfig;
  faults: Faults;
  metrics: MicroMetrics;
  seconds: Second[];
  window: { start: number; end: number } | null;
  incidents: Array<{ id: number; types: IncidentType[]; detail: string }>;
  /** The different things that went wrong, most common first. */
  problems: Array<Problem<IncidentType, StageId>>;
  stageCounts: Partial<Record<StageId, number>>;
  order: Order;
  diagnosis: Diagnosis | null;
  challenge: MicroChallengeStatus | null;
  completed: string[];
  locked: Array<keyof MicroConfig>;
}

type Check = { label: string; test: (m: MicroMetrics, c: MicroConfig) => boolean };

interface ChallengeSpec extends MicroChallengeDef {
  setup: Partial<MicroConfig>;
  faults: Partial<Faults>;
  locked?: Array<keyof MicroConfig>;
  checks: Check[];
}

/** A well-built system. Challenges switch off one protection at a time, so each isolates one lesson. */
export const SAFE: Partial<MicroConfig> = {
  gatewayRetry: false,
  timeout: 1000,
  retry: "backoff",
  breaker: "infra",
  bulkhead: true,
  fallback: true,
  email: "event",
  saga: "orchestration",
  outbox: true,
  idempotent: true,
  compRetry: true,
  pendingLock: true,
  schema: "expand",
  tracing: true,
};

/** The same, with checkout done inside the request: what the resilience challenges run on. */
const SYNC: Partial<MicroConfig> = { ...SAFE, saga: "none" };

const zero = (label: string, pick: (m: MicroMetrics) => number): Check => ({ label, test: (m) => pick(m) === 0 });
const share = (label: string, pick: (m: MicroMetrics) => number, min: number): Check => ({ label, test: (m) => pick(m) >= min });
const p99 = (ms: number): Check => ({ label: `p99 checkout under ${ms / 1000} s`, test: (m) => m.p99 < ms });

const CHALLENGE_SPECS: readonly ChallengeSpec[] = [
  {
    id: "email-down",
    title: "Email is down, so nobody can buy",
    pattern: "Calls vs events",
    goal: "Checkout calls Email before it answers. Email is down for 20 s, and every customer sees an error, although they were charged. Let people buy while Email is down.",
    hint: "Does the customer need the email to have been sent before they see “order confirmed”?",
    win: "Work the caller doesn’t have to wait for goes on an event. Kafka keeps OrderConfirmed until Email is back, so the emails arrive late instead of checkout failing. Every service you call synchronously must be up for you to be up: five calls at 99.9% each make 99.5%.",
    setup: { ...SYNC, email: "sync", breaker: "off", retry: "off" },
    faults: { emailDown: true },
    checks: [share("At least 99% of checkouts work", (m) => m.checkoutOk, 0.99), zero("Nobody told “failed” after being charged", (m) => m.toldFailed)],
  },
  {
    id: "cascade",
    title: "One slow service takes everything down",
    pattern: "Cascading failure",
    goal: "Payment’s bank hangs for 20 s. Order history doesn’t use Payment at all, yet it’s down too. Keep history working and stop customers waiting 5 s.",
    hint: "Look at the threads in use. What is each one doing while the bank hangs, and how long will it do that?",
    win: "Slow is worse than down. Without a timeout, 12 checkouts a second each hold a thread for 8 s: that needs 96 threads, and there are 30. A 1 s timeout caps it at about 12. Set it just above the service’s normal p99: too short fails healthy calls, too long doesn’t protect you.",
    setup: { ...SYNC, timeout: 0, retry: "off", breaker: "off", bulkhead: false },
    faults: { bankSlowMs: 8000 },
    locked: ["saga"],
    checks: [share("At least 99% of history pages work", (m) => m.viewsOk, 0.99), p99(2000), share("At least 55% of checkouts work", (m) => m.checkoutOk, 0.55)],
  },
  {
    id: "bulkhead",
    title: "Slow, but not broken",
    pattern: "Bulkheads",
    goal: "The bank now answers in 2.7 s. That’s allowed (some cards need 3-D Secure), so the 3 s timeout stays. But it’s enough to fill the thread pool. Keep order history fast.",
    hint: "The calls succeed, so a breaker sees nothing wrong. How do you stop one dependency from using every thread?",
    win: "A bulkhead caps how many threads may wait for one service, so the others stay free. Some checkouts are refused on purpose, which is better than everything being slow. In Spring: @ConcurrencyLimit or Resilience4j’s @Bulkhead. Virtual threads make waiting cheap, but you still need the cap to protect the service behind it.",
    setup: { ...SYNC, timeout: 3000, retry: "off", breaker: "off", bulkhead: false },
    faults: { bankSlowMs: 2400 },
    locked: ["saga", "timeout"],
    checks: [share("At least 99% of history pages work", (m) => m.viewsOk, 0.99), share("At least 75% of checkouts work", (m) => m.checkoutOk, 0.75)],
  },
  {
    id: "storm",
    title: "The outage that outlives its cause",
    pattern: "Retry storms",
    goal: "Payment loses 90% of its capacity for 20 s, then is perfectly healthy again. Checkout never comes back. Get it working again within 8 s of the incident’s end.",
    hint: "Count the calls per checkout: 3 tries at the gateway, times 3 in the Order service. Payment can handle 25 calls a second. What keeps it busy after the incident?",
    win: "Retries multiplied 12 checkouts a second into more than Payment can serve, and kept it down after the cause was gone. Retry in one layer, with backoff and jitter, and only behind something that sheds load: a breaker that stops calling when most calls fail, or a bulkhead that caps calls in flight. Backoff alone doesn’t save you here: try it.",
    setup: { ...SYNC, gatewayRetry: true, retry: "immediate", breaker: "off", bulkhead: false },
    faults: { paymentBrownout: 0.9 },
    locked: ["saga", "timeout"],
    checks: [{ label: "Checkout works again within 8 s", test: (m) => m.recoveryS <= 8 }, share("At least 99% of history pages work", (m) => m.viewsOk, 0.99)],
  },
  {
    id: "declines",
    title: "The breaker that trips on declined cards",
    pattern: "What counts as a failure",
    goal: "Fraudsters test stolen cards: 60% are declined for 20 s. Payment is healthy, but the breaker opens and refuses honest customers. Fix it, and keep a breaker.",
    hint: "Is “card declined” a sign that Payment is broken?",
    win: "A breaker should only count answers that mean the service is unhealthy: timeouts, connection errors and 5xx. A 4xx or “declined” is a correct answer. In Resilience4j that’s ignoreExceptions (or recordExceptions). The same rule holds for retries: never retry a decline.",
    setup: { ...SYNC, breaker: "all" },
    faults: { declineWave: 0.6 },
    checks: [share("At least 99% of checkouts get a real answer", (m) => m.checkoutOk, 0.99), { label: "The breaker is still on", test: (_m, c) => c.breaker !== "off" }],
  },
  {
    id: "which-service",
    title: "Which service is slow?",
    pattern: "Tracing and fallbacks",
    goal: "For 20 s, checkout takes over 2 s. Five teams each say their service is fine. Find the slow one, then get p99 under 1.8 s without failing checkouts.",
    hint: "You can’t fix what you can’t see. Once you’ve found it, ask whether checkout really needs its answer.",
    win: "A trace ID, passed along with every call and message, joins all the work for one checkout into one picture, and the longest bar is the answer. The slow one was optional, so a short timeout plus a fallback (no points shown) keeps checkout fast.",
    setup: { ...SYNC, timeout: 0, retry: "off", breaker: "off", bulkhead: false, fallback: false, tracing: false },
    faults: { loyaltySlowMs: 1600 },
    locked: ["saga"],
    checks: [{ label: "Tracing is on", test: (_m, c) => c.tracing }, p99(1800), share("At least 99% of checkouts work", (m) => m.checkoutOk, 0.99)],
  },
  {
    id: "no-parcel",
    title: "Charged, but no parcel",
    pattern: "The saga",
    goal: "Shipping can’t deliver to 6% of addresses, and finds out after the card was charged. Those customers have paid for nothing. Fix checkout.",
    hint: "Payment and Shipping have separate databases, so there’s no shared rollback. What undoes a charge?",
    win: "That’s a saga: a series of local transactions, each with an undo (a compensation). Orchestration and choreography both work here. With an orchestrator, one place knows where every order is; with choreography, services only react to each other’s events.",
    setup: { ...SYNC },
    faults: { shipRejects: 0.06 },
    checks: [zero("Nobody charged without a parcel", (m) => m.charged)],
  },
  {
    id: "half-way",
    title: "Stuck half-way",
    pattern: "Lost events",
    goal: "Sometimes Payment crashes just after it saved a charge, and the order stays PENDING forever. Get every order to finish.",
    hint: "Payment does two things: save the charge, and tell the others. What happens if it dies in between? And who notices?",
    win: "Either make the event impossible to lose (an outbox: the event is saved in the same transaction as the charge), or have someone who notices silence (an orchestrator with a timeout per step). Real systems do both, because choreography has nobody watching the whole order.",
    setup: { ...SAFE, saga: "choreography", outbox: false },
    faults: { crash: 0.05 },
    checks: [zero("No orders stuck", (m) => m.stuck)],
  },
  {
    id: "refund-failed",
    title: "The refund that failed",
    pattern: "Failed compensations",
    goal: "The saga does undo failed orders, but half the refund calls fail, and those customers never get their money back. Fix it.",
    hint: "If the undo fails, can you undo the undo? What’s left?",
    win: "A compensation can’t be skipped, so it must succeed in the end: make it idempotent, retry it with backoff, and after a few tries move it to a dead-letter queue and alert a person. A few orders here need that person. That’s a design decision, not a bug.",
    setup: { ...SAFE, compRetry: false },
    faults: { shipRejects: 0.08, refundFails: 0.5 },
    checks: [zero("Nobody left without a refund", (m) => m.charged)],
  },
  {
    id: "twice",
    title: "Two parcels",
    pattern: "Idempotent steps",
    goal: "8% of messages are delivered twice, and those customers get two parcels. Make a repeat harmless.",
    hint: "You can’t stop duplicates: brokers deliver at least once, and callers retry. What could Shipping check before it books?",
    win: "Give each step the order ID, store it with the result under a UNIQUE constraint in the same transaction, and skip the work when it’s already there. Every saga step and every compensation needs this. Payments covers it in depth.",
    setup: { ...SAFE, idempotent: false },
    faults: { duplicate: 0.08 },
    checks: [zero("No duplicates", (m) => m.duplicates)],
  },
  {
    id: "cancelled",
    title: "Cancelled, then shipped",
    pattern: "No isolation",
    goal: "Some customers press Cancel while their order is being processed. They get a refund and the parcel. Fix it.",
    hint: "A database transaction hides its half-finished work from others. A saga doesn’t. How could the order say “I’m busy”?",
    win: "Sagas have no isolation: everyone can see, and change, a half-finished order. The PENDING status works as a lock (a “semantic lock”): while it’s set, a cancel waits or is refused. This is the follow-up question that separates “I’ve read about sagas” from “I’ve run one”.",
    setup: { ...SAFE, pendingLock: false },
    faults: { cancel: 0.08 },
    checks: [zero("Nothing shipped after a cancel", (m) => m.cancelledShipped)],
  },
  {
    id: "renamed",
    title: "The renamed field",
    pattern: "Changing a contract",
    goal: "At 15 s the Payment team renames “amount” to “amountCents” and deploys. From then on no order finishes. Their tests were green. Make the change safely.",
    hint: "Both teams can’t deploy at the same instant. What must be true of the message in between?",
    win: "Expand, then contract: add the new field, keep sending the old one, move every reader over, and only then remove it. Old and new versions always run side by side during a deploy. Contract tests (Pact, Spring Cloud Contract) or a schema registry catch the break before it ships.",
    setup: { ...SAFE, saga: "choreography", schema: "rename" },
    faults: { schemaDeploy: true },
    checks: [zero("No orders stuck", (m) => m.stuck), share("At least 99% of checkouts work", (m) => m.checkoutOk, 0.99)],
  },
  {
    id: "ship-it",
    title: "Ship it",
    pattern: "Everything at once",
    goal: "A bad day: the bank hangs, Loyalty is slow, Email is down, Payment renames a field, and messages get lost and repeated. Start from the naive system and make it hold.",
    hint: "Press “Next incident” and fix what the red box says. Stop the pile-up first, then make every order finish.",
    win: "Every call has a limit, every step can be repeated or undone, and you can see what happened to any order. That’s what it takes to run one checkout across six services, and why you shouldn’t split an app before you need to.",
    setup: {},
    faults: { ...DEFAULT_FAULTS, loyaltySlowMs: 1600, emailDown: true, schemaDeploy: true },
    checks: [
      share("At least 97% of checkouts work", (m) => m.checkoutOk, 0.97),
      share("At least 99% of history pages work", (m) => m.viewsOk, 0.99),
      p99(1800),
      zero("No orders left half-done", (m) => m.halfDone),
      zero("No duplicates", (m) => m.duplicates),
    ],
  },
];

export const CHALLENGES: ReadonlyArray<MicroChallengeDef> = CHALLENGE_SPECS.map(({ id, title, pattern, goal, hint, win }) => ({ id, title, pattern, goal, hint, win }));

const total = (m: MicroMetrics): number => m.failed + m.slow + m.halfDone + m.duplicates;

/* ------------------------------------------------------------------ the lab */
export class ServicesLab {
  private t = 0;
  private cfg: MicroConfig = { ...DEFAULT_CONFIG };
  private faults: Faults = { ...DEFAULT_FAULTS };
  private result: ReturnType<typeof simulate>;
  private selected = 0;
  private events: LabEvent[] = [];
  private flows: LabFlow[] = [];
  private scheduled: Array<{ at: number; flow: LabFlow }> = [];
  private challenge: ChallengeSpec | null = null;
  private done = new Set<string>();
  private wonCurrent = false;
  private version = 0;
  private grouped: { of: unknown; list: Array<Problem<IncidentType, StageId>> } = { of: null, list: [] };

  constructor() {
    this.result = simulate(this.cfg, this.faults);
    this.selected = this.result.orders.find((o) => !o.incidents.length)?.id ?? 0;
    this.log("Loaded: a naive order system and 60 seconds of traffic.", "info");
  }

  /* ---------------- shell contract ---------------- */
  update(dt: number): void {
    this.t += dt;
    while (this.scheduled.length && this.scheduled[0].at <= this.t) {
      const s = this.scheduled.shift();
      if (s) this.flows.push(s.flow);
    }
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
  structureKey(): string {
    return `${this.version}`;
  }

  snapshot(): MicroSnapshot {
    const { orders, metrics, seconds, window } = this.result;
    const order = orders[this.selected] ?? orders[0];
    const spec = this.challenge;
    const locked = spec?.locked ?? [];
    const stageCounts: Partial<Record<StageId, number>> = {};
    for (const o of orders) for (const i of o.incidents) {
      const st = diagnose(i, this.cfg, locked).stage;
      stageCounts[st] = (stageCounts[st] ?? 0) + 1;
    }
    const first = order.incidents[0];
    return {
      t: this.t,
      config: { ...this.cfg },
      faults: { ...this.faults },
      metrics,
      seconds,
      window,
      incidents: orders.filter((o) => o.incidents.length).map((o) => ({ id: o.id, types: o.incidents.map((i) => i.type), detail: o.incidents[0].detail })),
      problems: this.problems(),
      stageCounts,
      order,
      diagnosis: first ? diagnose(first, this.cfg, locked) : null,
      challenge: spec
        ? {
            id: spec.id,
            title: spec.title,
            pattern: spec.pattern,
            goal: spec.goal,
            hint: spec.hint,
            win: spec.win,
            instant: true,
            won: this.wonCurrent,
            hold: 0,
            failMsg: null,
            checks: spec.checks.map((c) => ({ label: c.label, ok: c.test(metrics, this.cfg) })),
          }
        : null,
      completed: [...this.done],
      locked,
    };
  }

  /* ---------------- changes ---------------- */
  configure(patch: Partial<MicroConfig>): string | null {
    const locked = this.challenge?.locked ?? [];
    if ((Object.keys(patch) as Array<keyof MicroConfig>).some((k) => locked.includes(k) && patch[k] !== this.cfg[k])) return "This challenge keeps that setting fixed.";
    this.cfg = { ...this.cfg, ...patch };
    this.recompute();
    return null;
  }

  setFaults(patch: Partial<Faults>): void {
    this.faults = { ...this.faults, ...patch };
    this.recompute();
  }

  /** Select an order to inspect; animates it through the board. */
  select(id: number): void {
    this.selected = Math.max(0, Math.min(this.result.orders.length - 1, id));
    this.version++;
    this.scheduled = [];
    let at = this.t;
    for (const s of this.result.orders[this.selected].steps.slice(0, 26)) {
      if (s.from === s.to) continue;
      const anchor = (l: Lane) => (l === "customer" ? "gateway" : l);
      if (anchor(s.from) === anchor(s.to)) continue;
      this.scheduled.push({ at, flow: { from: anchor(s.from), to: anchor(s.to), color: s.kind === "fail" ? "var(--bad)" : s.kind === "fix" ? "var(--ok)" : "var(--accent)" } });
      at += 0.3;
    }
  }

  /** The next different problem, so nobody has to click through hundreds that look the same. */
  nextIncident(): number | null {
    return nextProblem(this.problems(), this.selected);
  }

  /** Grouped once per replay: snapshots are taken many times a second. */
  private problems(): Array<Problem<IncidentType, StageId>> {
    if (this.grouped.of !== this.result) {
      const hits = this.result.orders.flatMap(({ id, incidents: [i] }) => {
        if (!i) return [];
        const d = diagnose(i, this.cfg, this.challenge?.locked);
        return [{ id, type: i.type, stage: d.stage, fixable: !!d.key }];
      });
      this.grouped = { of: this.result, list: groupProblems(hits) };
    }
    return this.grouped.list;
  }

  nextClean(): number | null {
    const list = this.result.orders;
    for (let k = 1; k <= list.length; k++) {
      const o = list[(this.selected + k) % list.length];
      if (!o.incidents.length) return o.id;
    }
    return null;
  }

  loadPreset(p: "naive" | "safe"): void {
    this.challenge = null;
    this.wonCurrent = false;
    this.cfg = p === "naive" ? { ...DEFAULT_CONFIG } : { ...DEFAULT_CONFIG, ...SAFE };
    this.faults = { ...DEFAULT_FAULTS };
    this.log(p === "naive" ? "Reset to the naive system." : "Loaded a well-built system.", "info");
    this.recompute();
  }

  /* ---------------- challenges ---------------- */
  startChallenge(id: string): void {
    const spec = CHALLENGE_SPECS.find((c) => c.id === id);
    if (!spec) return;
    this.challenge = spec;
    this.wonCurrent = false;
    this.cfg = { ...DEFAULT_CONFIG, ...spec.setup };
    this.faults = { ...NO_FAULTS, ...spec.faults };
    this.log(`Challenge: ${spec.title}`, "info");
    this.recompute();
    // open a typical incident, not whichever came first
    const counts = new Map<IncidentType, number>();
    const hit = this.result.orders.filter((o) => o.incidents.length);
    for (const o of hit) counts.set(o.incidents[0].type, (counts.get(o.incidents[0].type) ?? 0) + 1);
    const typical = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    const first = hit.find((o) => o.incidents[0].type === typical);
    if (first) this.select(first.id);
  }
  restartChallenge(): void {
    if (this.challenge) this.startChallenge(this.challenge.id);
  }
  stopChallenge(): void {
    this.challenge = null;
    this.wonCurrent = false;
    this.version++;
  }

  /* ---------------- internals ---------------- */
  private recompute(): void {
    const before = total(this.result.metrics);
    this.result = simulate(this.cfg, this.faults);
    this.version++;
    const now = total(this.result.metrics);
    if (now !== before) this.log(`Replayed the 60 seconds: ${now} incident${now === 1 ? "" : "s"} (was ${before}).`, now < before ? "ok" : "warn");
    const spec = this.challenge;
    if (spec && !this.wonCurrent && spec.checks.every((c) => c.test(this.result.metrics, this.cfg))) {
      this.wonCurrent = true;
      this.done.add(spec.id);
      this.log(`Challenge complete: ${spec.title}`, "ok");
    }
  }

  private log(msg: string, level: LabEvent["level"]): void {
    this.events.push({ t: this.t, msg, level });
  }
}
