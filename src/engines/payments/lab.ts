/**
 * Payments Lab model: wraps the simulation for the lab UI (shared lab shell contract): config and fault
 * changes, the selected attempt (its sequence diagram and diagnosis), and the challenges.
 */
import { groupProblems, nextProblem, type Problem } from "../problems/problems.ts";
import { ATTEMPTS, DEFAULT_CONFIG, DEFAULT_FAULTS, NO_FAULTS, diagnose, simulate, type Attempt, type Diagnosis, type Faults, type IncidentType, type PayConfig, type PayMetrics, type StageId } from "./sim.ts";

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

export interface PayChallengeDef {
  id: string;
  title: string;
  pattern: string;
  goal: string;
  hint: string;
  win: string;
}

export interface PayChallengeStatus extends PayChallengeDef {
  instant: boolean;
  won: boolean;
  hold: number;
  failMsg: string | null;
  checks: Array<{ label: string; ok: boolean }>;
}

export interface PaySnapshot {
  t: number;
  config: PayConfig;
  faults: Faults;
  metrics: PayMetrics;
  /** Attempts with at least one incident, in order. */
  incidents: Array<{ id: number; types: IncidentType[]; /** Put right later by the reconciler. */ resolved: boolean }>;
  /** The different things that went wrong, most common first. */
  problems: Array<Problem<IncidentType, StageId>>;
  /** Incidents per stage (where each went wrong, per the diagnosis), for the board's badges. */
  stageCounts: Partial<Record<StageId, number>>;
  attempt: Attempt;
  diagnosis: Diagnosis | null;
  challenge: PayChallengeStatus | null;
  completed: string[];
  locked: Array<keyof PayConfig>;
}

type Check = { label: string; test: (m: PayMetrics, c: PayConfig) => boolean };

interface ChallengeSpec extends PayChallengeDef {
  setup: Partial<PayConfig>;
  faults: Partial<Faults>;
  locked?: Array<keyof PayConfig>;
  checks: Check[];
}

/** A clean baseline the challenges switch single protections off from, so each isolates one lesson. */
const SAFE: Partial<PayConfig> = {
  clientRetry: "backoff",
  idempotency: "store-first",
  unknown: "query-psp",
  webhookDedupe: true,
  monotonicStates: true,
  publish: "outbox",
  consumers: "idempotent",
  compensation: true,
  ledger: "double-entry",
  money: "cents",
  walletLock: "conditional",
  reconciler: true,
};

/** Stuck payments that the reconciler settled: nothing is wrong with them any more. */
const resolved = (a: Attempt): boolean => a.resolvedByRecon && a.incidents.every((i) => i.type === "stuck");

const zero = (label: string, pick: (m: PayMetrics) => number): Check => ({ label, test: (m) => pick(m) === 0 });

const CHALLENGE_SPECS: readonly ChallengeSpec[] = [
  {
    id: "double-click",
    title: "The double click",
    pattern: "Idempotency keys",
    goal: "8% of customers double-click Pay, and some are charged twice. Get double charges to zero.",
    hint: "Two identical requests arrive at once. What tells the server they're the same payment, and when does it have to know?",
    win: "An idempotency key, stored with a UNIQUE constraint before calling the PSP, turns the second request into a lookup. Checking the key only against finished payments is too late: the first request is still in flight.",
    setup: { ...SAFE, idempotency: "off" },
    faults: { doubleClick: 0.08 },
    checks: [zero("No double charges", (m) => m.doubleCharges)],
  },
  {
    id: "timeout",
    title: "Timeout after success",
    pattern: "Unknown outcomes",
    goal: "The PSP sometimes charges the card but its response never arrives. The mobile app can’t retry, so customers are told “failed” and pay again. Stop the double charges.",
    hint: "A timeout means “I don’t know”, not “it failed”. Who does know whether the card was charged?",
    win: "Never turn a timeout into a failure. Retry with the same idempotency key (the PSP returns the original result) or ask the PSP for the payment’s status, and only then answer the customer.",
    setup: { ...SAFE, clientRetry: "off", unknown: "fail" },
    faults: { lostResponse: 0.06 },
    locked: ["clientRetry"],
    checks: [zero("No double charges", (m) => m.doubleCharges), zero("No customers told “failed” after being charged", (m) => m.unknownPayments)],
  },
  {
    id: "webhook-dup",
    title: "The webhook arrives twice",
    pattern: "At-least-once webhooks",
    goal: "PSPs redeliver webhooks. Each duplicate credits the merchant again and triggers a second shipment. Make duplicates harmless.",
    hint: "Every webhook has an event ID. Where should duplicates be stopped first?",
    win: "Store each processed event ID with a UNIQUE constraint and ignore repeats. Belt and braces: a double-entry ledger keyed by payment ID and idempotent consumers also absorb duplicates further down.",
    setup: { ...SAFE, webhookDedupe: false, ledger: "balance", consumers: "naive" },
    faults: { webhookDup: 0.1 },
    checks: [zero("No ledger breaks", (m) => m.ledgerBreaks), zero("No duplicate shipments or emails", (m) => m.duplicateEffects)],
  },
  {
    id: "out-of-order",
    title: "Succeeded, then failed",
    pattern: "Out-of-order events",
    goal: "A late, older payment.failed event arrives after payment.succeeded and cancels paid orders. Make the state machine robust.",
    hint: "Should a payment ever go from succeeded back to failed?",
    win: "Make terminal states final and transitions one-way (or compare event versions/timestamps). Events arrive in any order; the state machine must not care.",
    setup: { ...SAFE, monotonicStates: false },
    faults: { webhookOutOfOrder: 0.08 },
    checks: [zero("No paid orders cancelled by stale events", (m) => m.unknownPayments)],
  },
  {
    id: "outbox",
    title: "Paid, never shipped",
    pattern: "The dual-write problem",
    goal: "The service sometimes crashes between committing the order and publishing OrderPaid, and those orders are never shipped. Fix it without two-phase commit.",
    hint: "Two writes (the database and Kafka) can’t be atomic. What if the event were part of the database write?",
    win: "The transactional outbox: write the event to an outbox table in the same transaction as the order, and let a relay publish it. It’s at-least-once, so consumers must be idempotent.",
    setup: { ...SAFE, publish: "dual-write" },
    faults: { crashAfterCommit: 0.06 },
    checks: [zero("No paid orders left unshipped", (m) => m.brokenOrders)],
  },
  {
    id: "consumers",
    title: "Two confirmation emails",
    pattern: "Idempotent consumers",
    goal: "After consumer-group rebalances, some customers get two parcels and two emails. Make the consumers safe.",
    hint: "Kafka (and the outbox relay) deliver at least once. Which side has to cope with duplicates?",
    win: "Idempotent consumers: record each processed message ID (an ‘inbox’ table) in the same transaction as the side effect, and skip repeats.",
    setup: { ...SAFE, consumers: "naive" },
    faults: { redelivery: 0.1 },
    checks: [zero("No duplicate shipments or emails", (m) => m.duplicateEffects)],
  },
  {
    id: "saga",
    title: "Charged, out of stock",
    pattern: "Sagas and compensation",
    goal: "Stock sometimes runs out after the card is charged, and those customers lose their money. Fix the checkout flow.",
    hint: "There’s no rollback across services. What undoes a successful charge?",
    win: "A saga: each step has a compensating action (refund the charge, release the stock). Compensations need idempotency keys too, because they can be retried.",
    setup: { ...SAFE, compensation: false },
    faults: { outOfStock: 0.06 },
    checks: [zero("No customers charged without an order", (m) => m.chargedNoStock)],
  },
  {
    id: "overdraft",
    title: "The overdraft race",
    pattern: "Balances under concurrency",
    goal: "Wallet balances go negative when two debits land at the same moment. Stop the overdrafts.",
    hint: "Both requests read the balance, both see enough, both write. How do you make check-and-debit one step?",
    win: "Make the check part of the write: UPDATE … SET balance = balance − x WHERE balance ≥ x (zero rows means insufficient funds), or lock the row with SELECT … FOR UPDATE. The conditional update is cheaper on hot wallets.",
    setup: { ...SAFE, walletLock: "none" },
    faults: { concurrentDebit: 0.15 },
    checks: [zero("No overdrafts", (m) => m.overdrafts)],
  },
  {
    id: "cents",
    title: "Where did the cent go?",
    pattern: "Money as integers",
    goal: "Finance says the fees don’t add up: cents are missing. Find and fix it.",
    hint: "Open a failed payment and read the fee line. What is $15.00 × 1.5% in floating point?",
    win: "Never store or compute money in floating point. Use integer minor units (cents) with explicit rounding rules, and keep a double-entry ledger so every transaction balances to zero.",
    setup: { ...SAFE, money: "float" },
    faults: {},
    checks: [zero("No cents lost", (m) => m.ledgerBreaks)],
  },
  {
    id: "storm",
    title: "Retry storm",
    pattern: "Backoff and jitter",
    goal: "The PSP is having a bad day (25% of calls time out). Get failed payments under 15, without any double charges.",
    hint: "Every app retries the instant a call fails. What does that do to a PSP that’s already struggling?",
    win: "Exponential backoff with jitter spreads retries out and gives the dependency room to recover. Immediate retries multiply the load exactly when there’s the least capacity. Never retrying gives up too early.",
    setup: { ...SAFE, clientRetry: "immediate", unknown: "fail" },
    faults: { pspBrownout: 0.25 },
    locked: ["unknown"],
    checks: [{ label: "Failed payments < 15", test: (m) => m.failedPayments < 15 }, zero("No double charges", (m) => m.doubleCharges)],
  },
  {
    id: "stuck",
    title: "Stuck in PROCESSING",
    pattern: "Reconciliation",
    goal: "During a PSP outage, some payments never get an answer or a webhook, and sit in PROCESSING forever. Resolve every one.",
    hint: "Your system can’t know what it never heard. Who has the authoritative record, and when do you compare against it?",
    win: "A reconciler compares your payments and ledger against the PSP’s settlement file every day, and resolves what differs. In payments, “exactly once” is at-least-once delivery + idempotency + reconciliation.",
    setup: { ...SAFE, reconciler: false },
    faults: { pspBrownout: 0.1 },
    locked: ["unknown"],
    checks: [zero("No payments stuck", (m) => m.stuck)],
  },
  {
    id: "ship-it",
    title: "Ship it",
    pattern: "Everything at once",
    goal: "All faults at once, at realistic rates. Zero double charges, money in limbo, broken orders, duplicates and money errors, with a p95 checkout under 2 seconds.",
    hint: "Work from what goes wrong now, one kind of mistake at a time. Check the p95 at the end.",
    win: "That’s a payment system you can trust: idempotent at every hop, no dual writes, compensations, a double-entry ledger in integer cents, atomic balance updates, and a reconciler as the backstop.",
    setup: {},
    faults: DEFAULT_FAULTS,
    checks: [
      zero("No double charges", (m) => m.doubleCharges),
      zero("No money in limbo", (m) => m.moneyInLimbo),
      zero("No broken or duplicated orders", (m) => m.orderProblems),
      zero("No money errors", (m) => m.moneyErrors),
      { label: "p95 checkout < 2 s", test: (m) => m.p95 < 2000 },
    ],
  },
];

export const CHALLENGES: ReadonlyArray<PayChallengeDef> = CHALLENGE_SPECS.map(({ id, title, pattern, goal, hint, win }) => ({ id, title, pattern, goal, hint, win }));

/* ------------------------------------------------------------------ the lab */
export class PaymentsLab {
  private t = 0;
  private cfg: PayConfig = { ...DEFAULT_CONFIG };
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
    this.selected = this.firstClean();
    this.log(`Loaded: a naive payment system, ${ATTEMPTS} checkouts with realistic faults.`, "info");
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

  snapshot(): PaySnapshot {
    const { attempts, metrics } = this.result;
    const attempt = attempts[this.selected] ?? attempts[0];
    const first = attempt.incidents[0];
    const spec = this.challenge;
    const stageCounts: Partial<Record<StageId, number>> = {};
    for (const a of attempts) for (const i of a.incidents) {
      const st = diagnose(i, this.cfg).stage;
      stageCounts[st] = (stageCounts[st] ?? 0) + 1;
    }
    return {
      t: this.t,
      config: { ...this.cfg },
      faults: { ...this.faults },
      metrics,
      incidents: attempts.filter((a) => a.incidents.length).map((a) => ({ id: a.id, types: [...new Set(a.incidents.map((i) => i.type))], resolved: resolved(a) })),
      problems: this.problems(),
      stageCounts,
      attempt,
      diagnosis: first ? diagnose(first, this.cfg) : null,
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
      locked: spec?.locked ?? [],
    };
  }

  /* ---------------- changes ---------------- */
  configure(patch: Partial<PayConfig>): string | null {
    const locked = this.challenge?.locked ?? [];
    const blocked = (Object.keys(patch) as Array<keyof PayConfig>).find((k) => locked.includes(k) && patch[k] !== this.cfg[k]);
    if (blocked) return `This challenge keeps “${blocked}” fixed.`;
    this.cfg = { ...this.cfg, ...patch };
    this.recompute();
    return null;
  }

  setFaults(patch: Partial<Faults>): void {
    this.faults = { ...this.faults, ...patch };
    this.recompute();
  }

  get config(): Readonly<PayConfig> {
    return this.cfg;
  }

  /** Select an attempt to inspect; animates it through the system. */
  select(id: number): void {
    this.selected = Math.max(0, Math.min(ATTEMPTS - 1, id));
    this.version++;
    const a = this.result.attempts[this.selected];
    let at = this.t;
    for (const s of a.steps.slice(0, 24)) {
      if (s.from === s.to) continue;
      this.scheduled.push({ at, flow: { from: s.from, to: s.to, color: s.kind === "fail" ? "var(--bad)" : s.kind === "fix" ? "var(--ok)" : "var(--accent)" } });
      at += 0.35;
    }
  }

  /** The next different problem, so nobody has to click through hundreds that look the same. */
  nextIncident(): number | null {
    return nextProblem(this.problems(), this.selected);
  }

  /** Grouped once per replay: snapshots are taken many times a second. */
  private problems(): Array<Problem<IncidentType, StageId>> {
    if (this.grouped.of !== this.result) {
      const hits = this.result.attempts.flatMap((a) => {
        const { id, incidents: [i] } = a;
        if (!i || resolved(a)) return [];
        const d = diagnose(i, this.cfg);
        return [{ id, type: i.type, stage: d.stage, fixable: !!d.key }];
      });
      this.grouped = { of: this.result, list: groupProblems(hits) };
    }
    return this.grouped.list;
  }

  loadPreset(p: "naive" | "safe"): void {
    this.challenge = null;
    this.wonCurrent = false;
    this.cfg = p === "naive" ? { ...DEFAULT_CONFIG } : { ...DEFAULT_CONFIG, ...SAFE };
    this.faults = { ...DEFAULT_FAULTS };
    this.log(p === "naive" ? "Reset to the naive system." : "Loaded a production-grade setup.", "info");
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
    const first = this.nextIncidentFrom(-1);
    if (first != null) this.select(first);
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
  private nextIncidentFrom(from: number): number | null {
    const a = this.result.attempts.find((x) => x.id > from && x.incidents.length);
    return a?.id ?? null;
  }

  private firstClean(): number {
    return this.result.attempts.find((a) => !a.incidents.length && a.method === "card")?.id ?? 0;
  }

  private recompute(): void {
    const before = this.result.metrics;
    this.result = simulate(this.cfg, this.faults);
    this.version++;
    const m = this.result.metrics;
    const incidentsNow = m.doubleCharges + m.moneyInLimbo + m.orderProblems + m.moneyErrors;
    const incidentsBefore = before.doubleCharges + before.moneyInLimbo + before.orderProblems + before.moneyErrors;
    if (incidentsNow !== incidentsBefore) this.log(`Re-ran ${ATTEMPTS} checkouts: ${incidentsNow} incident${incidentsNow === 1 ? "" : "s"} (was ${incidentsBefore}).`, incidentsNow < incidentsBefore ? "ok" : "warn");
    const spec = this.challenge;
    if (spec && !this.wonCurrent && spec.checks.every((c) => c.test(m, this.cfg))) {
      this.wonCurrent = true;
      this.done.add(spec.id);
      this.log(`Challenge complete: ${spec.title}`, "ok");
    }
  }

  private log(msg: string, level: LabEvent["level"]): void {
    this.events.push({ t: this.t, msg, level });
  }
}
