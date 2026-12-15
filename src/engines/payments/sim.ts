/**
 * Payments Lab engine: a seeded simulation of 400 checkout attempts at Fernhill Pay's shop.
 *
 * Each attempt is walked step by step through the configured system: customer → checkout API → payments DB →
 * PSP → webhooks → (outbox relay) → Kafka → fulfilment / email consumers, plus a wallet and the ledger.
 * Faults are drawn once per attempt from its own seed ("common random numbers"), so the same customer meets the
 * same fault under every configuration, and a fix visibly saves specific attempts. Outcomes are computed from the
 * mechanics (a retry without a stored key really does charge twice), never scripted per question.
 *
 * Money maths is real: float mode sums real JavaScript doubles; cents mode uses integers.
 */

/* ------------------------------------------------------------------ config */
export interface PayConfig {
  /** What the customer's app does when checkout times out. */
  clientRetry: "off" | "immediate" | "backoff";
  /** Idempotency: off; key checked against finished payments only; key row stored before calling the PSP. */
  idempotency: "off" | "check" | "store-first";
  /** What the API does when the PSP call times out. */
  unknown: "fail" | "retry-same-key" | "query-psp";
  webhookDedupe: boolean;
  /** Terminal payment states never go backwards (ignore stale events). */
  monotonicStates: boolean;
  publish: "dual-write" | "outbox";
  consumers: "naive" | "idempotent";
  /** Checkout saga refunds the charge when a later step (stock) fails. */
  compensation: boolean;
  ledger: "balance" | "double-entry";
  money: "float" | "cents";
  walletLock: "none" | "row-lock" | "conditional";
  reconciler: boolean;
}

export interface Faults {
  /** Customer double-clicks Pay: two requests at once. */
  doubleClick: number;
  /** PSP charged the card, but its response was lost (the API sees a timeout). */
  lostResponse: number;
  /** PSP brownout: the call times out without charging. */
  pspBrownout: number;
  webhookDup: number;
  /** A stale "failed" webhook arrives after "succeeded". */
  webhookOutOfOrder: number;
  /** The service crashes between committing the order and publishing its event. */
  crashAfterCommit: number;
  /** A consumer receives the same event twice (rebalance, relay retry). */
  redelivery: number;
  /** Stock runs out after the card was charged. */
  outOfStock: number;
  /** Two wallet debits race on a balance that only covers one. */
  concurrentDebit: number;
}

export const DEFAULT_CONFIG: PayConfig = {
  clientRetry: "immediate",
  idempotency: "off",
  unknown: "fail",
  webhookDedupe: false,
  monotonicStates: false,
  publish: "dual-write",
  consumers: "naive",
  compensation: false,
  ledger: "balance",
  money: "float",
  walletLock: "none",
  reconciler: false,
};

export const DEFAULT_FAULTS: Faults = {
  doubleClick: 0.03,
  lostResponse: 0.03,
  pspBrownout: 0.02,
  webhookDup: 0.05,
  webhookOutOfOrder: 0.02,
  crashAfterCommit: 0.02,
  redelivery: 0.05,
  outOfStock: 0.02,
  concurrentDebit: 0.06,
};

export const NO_FAULTS: Faults = {
  doubleClick: 0, lostResponse: 0, pspBrownout: 0, webhookDup: 0, webhookOutOfOrder: 0, crashAfterCommit: 0, redelivery: 0, outOfStock: 0, concurrentDebit: 0,
};

export const ATTEMPTS = 400;
/** Share of attempts paid from a wallet balance instead of a card. */
const WALLET_SHARE = 0.25;

/* ------------------------------------------------------------------ results */
export type Lane = "customer" | "api" | "db" | "psp" | "webhook" | "kafka" | "fulfilment" | "email" | "wallet" | "ledger" | "recon";

export interface Step {
  /** ms since the attempt started (approximate, for the sequence diagram). */
  t: number;
  from: Lane;
  to: Lane;
  label: string;
  kind: "call" | "reply" | "event" | "fail" | "note" | "fix";
}

export type IncidentType =
  | "double-charge"
  | "unknown-payment"
  | "stuck"
  | "broken-order"
  | "duplicate-effect"
  | "charged-no-stock"
  | "overdraft"
  | "ledger-break"
  | "failed-payment";

export interface Incident {
  type: IncidentType;
  /** The stage where it went wrong (for the board and the diagnosis). */
  stage: StageId;
  detail: string;
}

export type StageId = "customer" | "api" | "db" | "psp" | "webhook" | "relay" | "kafka" | "consumers" | "saga" | "wallet" | "ledger" | "recon";

export interface Attempt {
  id: number;
  method: "card" | "wallet";
  amountCents: number;
  faults: Partial<Record<keyof Faults, boolean>>;
  steps: Step[];
  incidents: Incident[];
  /** Fixed by the nightly reconciler (after the fact). */
  resolvedByRecon: boolean;
  latencyMs: number;
  outcome: "paid" | "failed" | "unknown" | "refunded";
}

export interface PayMetrics {
  attempts: number;
  paid: number;
  doubleCharges: number;
  unknownPayments: number;
  stuck: number;
  brokenOrders: number;
  duplicateEffects: number;
  chargedNoStock: number;
  overdrafts: number;
  ledgerBreaks: number;
  /** Cents lost to floating-point fee rounding. */
  centsDrift: number;
  failedPayments: number;
  resolvedByRecon: number;
  /** Headline groups for the scorecard. */
  chargedTwice: number;
  moneyInLimbo: number;
  orderProblems: number;
  moneyErrors: number;
  p95: number;
}

/* ------------------------------------------------------------------ rng */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Draws {
  method: "card" | "wallet";
  amountCents: number;
  feeRate: number;
  /** One uniform number per fault, drawn up front so every config sees the same luck. */
  u: Record<keyof Faults, number>;
  retryU: number;
}

const FAULT_KEYS: Array<keyof Faults> = ["doubleClick", "lostResponse", "pspBrownout", "webhookDup", "webhookOutOfOrder", "crashAfterCommit", "redelivery", "outOfStock", "concurrentDebit"];

function draw(id: number, seed: number): Draws {
  const r = mulberry32(seed * 7919 + id * 104729 + 17);
  const method = r() < WALLET_SHARE ? "wallet" : "card";
  // everyday prices; with a 1.5% fee, some of them hit the exact half-cent floats can't represent
  const amountCents = [199, 899, 1999, 2550, 1500, 1001, 4999, 1250, 3700, 1234][Math.floor(r() * 10)];
  const u = {} as Record<keyof Faults, number>;
  for (const k of FAULT_KEYS) u[k] = r();
  return { method, amountCents, feeRate: 0.015, u, retryU: r() };
}

/* ------------------------------------------------------------------ one attempt */
const LAT = { api: 30, db: 5, psp: 450, timeout: 3000, query: 220, outbox: 3, lockWait: 60, condRetry: 8 } as const;

export function simulate(cfg: PayConfig, faults: Faults, seed = 1): { attempts: Attempt[]; metrics: PayMetrics } {
  const attempts: Attempt[] = [];
  let centsLost = 0;
  // retry storms: immediate retries pile load on a struggling PSP and make the brownout worse
  const stormFactor = faults.pspBrownout > 0 ? (cfg.clientRetry === "immediate" ? 2.6 : cfg.clientRetry === "backoff" ? 1.15 : 1) : 1;
  const brownout = Math.min(0.95, faults.pspBrownout * stormFactor);

  for (let id = 0; id < ATTEMPTS; id++) {
    const d = draw(id, seed);
    const hit = (k: keyof Faults, p = faults[k]) => d.u[k] < p;
    const steps: Step[] = [];
    const incidents: Incident[] = [];
    let t = 0;
    const step = (from: Lane, to: Lane, label: string, kind: Step["kind"] = "call", dt = 0) => {
      t += dt;
      steps.push({ t, from, to, label, kind });
    };
    const incident = (type: IncidentType, stage: StageId, detail: string) => incidents.push({ type, stage, detail });
    const f: Attempt["faults"] = {};
    let outcome: Attempt["outcome"] = "failed";
    let resolvedByRecon = false;
    let charges = 0;
    let merchantCredits = 0;

    const amountF = d.amountCents / 100;
    // the platform fee, rounded half-up to the cent: exactly (integers) vs in floating point
    const feeExact = Math.floor((d.amountCents * Math.round(d.feeRate * 1000) + 500) / 1000);
    const feeFloat = Math.round(amountF * d.feeRate * 100) / 100;

    step("customer", "api", `POST /checkout ($${amountF.toFixed(2)})`, "call", 0);

    /* ---------- wallet payments: the overdraft race ---------- */
    if (d.method === "wallet") {
      const racing = hit("concurrentDebit");
      if (racing) f.concurrentDebit = true;
      step("api", "wallet", "debit wallet", "call", LAT.api);
      if (racing) {
        step("customer", "api", "second debit, same moment (another tab)", "note", 2);
        if (cfg.walletLock === "none") {
          step("wallet", "wallet", "both read balance $50, both see enough", "fail", 3);
          step("wallet", "api", "both debits succeed: balance −$30", "fail", 4);
          incident("overdraft", "wallet", "Two debits read the same balance before either wrote it (read-check-write race).");
        } else if (cfg.walletLock === "row-lock") {
          step("wallet", "wallet", "SELECT … FOR UPDATE: second debit waits", "fix", LAT.lockWait);
          step("wallet", "api", "second debit refused: insufficient funds", "reply", 2);
          t += LAT.lockWait;
        } else {
          step("wallet", "wallet", "UPDATE … WHERE balance >= amount: second matches 0 rows", "fix", LAT.condRetry);
          step("wallet", "api", "second debit refused: insufficient funds", "reply", 2);
        }
      } else step("wallet", "api", "debited", "reply", LAT.db);
      outcome = "paid";
      charges = 1;
      merchantCredits = 1;
      step("api", "ledger", cfg.ledger === "double-entry" ? "entries: wallet −, merchant + (one transaction)" : "merchant.balance += amount", "call", LAT.db);
    } else {
      /* ---------- card payments ---------- */
      const dbl = hit("doubleClick");
      if (dbl) f.doubleClick = true;
      const lost = hit("lostResponse");
      if (lost) f.lostResponse = true;
      const brown = hit("pspBrownout", brownout);
      if (brown) f.pspBrownout = true;

      if (cfg.idempotency === "store-first") step("api", "db", "INSERT payment (idempotency key UNIQUE), status=processing", "call", LAT.api);

      // the first PSP call
      step("api", "psp", "charge card" + (cfg.idempotency !== "off" ? " (Idempotency-Key)" : ""), "call", cfg.idempotency === "store-first" ? LAT.db : LAT.api);
      let pspCharged = false;
      let timedOut = false;
      if (brown) {
        timedOut = true;
        step("psp", "api", "no response (PSP brownout)", "fail", LAT.timeout);
      } else {
        pspCharged = true;
        charges = 1;
        if (lost) {
          timedOut = true;
          step("psp", "psp", "card charged", "note", LAT.psp);
          step("psp", "api", "response lost: timeout", "fail", LAT.timeout - LAT.psp);
        } else step("psp", "api", "charged", "reply", LAT.psp);
      }

      // the API resolves a timeout
      let status: "succeeded" | "failed" | "processing" = timedOut ? "failed" : "succeeded";
      if (timedOut) {
        if (cfg.unknown === "fail") {
          step("api", "db", "status=failed (timeout treated as failure)", "fail", LAT.db);
        } else if (cfg.unknown === "retry-same-key") {
          step("api", "psp", cfg.idempotency === "off" ? "retry charge (no key to send)" : "retry with the same key", "call", LAT.api);
          if (brown) {
            step("psp", "api", "timeout again", "fail", LAT.timeout);
            status = "processing";
          } else if (cfg.idempotency === "off") {
            charges++;
            step("psp", "api", "charged again: without a key, the PSP sees a new payment", "fail", LAT.psp);
            status = "succeeded";
          } else {
            step("psp", "api", "same key → the original result: charged", "fix", LAT.psp);
            status = "succeeded";
          }
        } else {
          step("api", "psp", "GET payment status", "call", LAT.query);
          if (brown) {
            step("psp", "api", "status call times out too", "fail", LAT.timeout);
            status = "processing";
          } else {
            step("psp", "api", "status: charged", "fix", LAT.query);
            status = "succeeded";
          }
        }
      }

      // the customer's app retries the same checkout request
      if (cfg.clientRetry !== "off" && status !== "succeeded") {
        const backoff = cfg.clientRetry === "backoff";
        step("customer", "api", backoff ? "app retries after backoff + jitter" : "app retries immediately", "call", backoff ? 800 : 50);
        const recovered = d.retryU >= Math.min(0.95, faults.pspBrownout * (backoff ? 0.5 : 1.8));
        if (cfg.idempotency === "store-first" && status === "processing") {
          step("api", "db", "same key, still in progress: return 'processing'", "fix", LAT.db);
        } else if (pspCharged && cfg.idempotency !== "off" && cfg.idempotency === "store-first") {
          step("api", "psp", "same key forwarded → PSP returns the original charge", "fix", LAT.psp);
          status = "succeeded";
        } else if (!pspCharged && !recovered) {
          step("api", "psp", "charge card", "call", LAT.api);
          step("psp", "api", backoff ? "still down" : "still down (every client is retrying at once)", "fail", LAT.timeout);
        } else {
          step("api", "psp", cfg.idempotency === "check" ? "key not on a finished payment, so charge" : "charge card", "call", LAT.api);
          if (pspCharged) {
            charges++;
            step("psp", "api", "charged (a second charge)", "fail", LAT.psp);
          } else {
            charges = 1;
            pspCharged = true;
            step("psp", "api", "charged", "reply", LAT.psp);
          }
          status = "succeeded";
        }
      }

      // the double click: a second request for the same checkout, at the same moment
      if (dbl) {
        step("customer", "api", "second POST /checkout (double click)", "call", 5);
        if (cfg.idempotency === "store-first") step("api", "db", "same key: INSERT conflicts → wait for and return the first result", "fix", LAT.db);
        else {
          if (cfg.idempotency === "check") step("api", "db", "look up key: first request hasn't finished, nothing found", "fail", LAT.db);
          step("api", "psp", "charge card", "call", LAT.api);
          charges++;
          step("psp", "api", "charged (second time)", "fail", LAT.psp);
        }
      }

      // told "failed" while the card was actually charged: the customer simply buys again (a new checkout, a new key)
      let rebought = false;
      if (status === "failed" && pspCharged) {
        step("api", "customer", "payment failed (but the card was charged)", "fail", LAT.api);
        step("customer", "api", "customer pays again: a new checkout", "call", 2000);
        step("api", "psp", "charge card", "call", LAT.api);
        charges++;
        step("psp", "api", "charged", "reply", LAT.psp);
        status = "succeeded";
        rebought = true;
      }

      if (charges >= 2) {
        incident(
          "double-charge",
          rebought ? "api" : dbl && cfg.idempotency !== "store-first" ? "api" : "customer",
          rebought
            ? "The API treated a timeout as a failure. The card had been charged, so the customer was told it failed and paid again."
            : dbl && cfg.idempotency !== "store-first"
              ? "A double click sent two requests, and nothing tied them to one payment."
              : "A retry after a timeout charged the card again: the first charge had succeeded.",
        );
      }

      // webhooks: the PSP's asynchronous source of truth
      if (pspCharged) {
        step("psp", "webhook", "webhook: payment.succeeded", "event", 600);
        step("webhook", "db", status === "succeeded" ? "already succeeded" : "status=succeeded (webhook confirms the charge)", status === "succeeded" ? "reply" : "fix", LAT.db);
        status = "succeeded";
        if (hit("webhookDup")) {
          f.webhookDup = true;
          step("psp", "webhook", "the same webhook delivered again", "event", 300);
          if (cfg.webhookDedupe) step("webhook", "db", "event ID already seen: ignore", "fix", LAT.db);
          else {
            step("webhook", "ledger", "credit the merchant again", "fail", LAT.db);
            merchantCredits = 2;
            step("webhook", "kafka", "publish OrderPaid again", "fail", 2);
          }
        }
        if (hit("webhookOutOfOrder")) {
          f.webhookOutOfOrder = true;
          step("psp", "webhook", "late, older event: payment.failed (an earlier 3-D Secure try)", "event", 400);
          if (cfg.monotonicStates) step("webhook", "db", "succeeded is final: ignore the older event", "fix", LAT.db);
          else {
            step("webhook", "db", "status=failed (overwrites succeeded)", "fail", LAT.db);
            status = "failed";
            incident("unknown-payment", "webhook", "A stale failure event overwrote a successful payment: the customer paid, and the order was cancelled.");
          }
        }
      } else if (status === "processing") {
        step("db", "db", "payment stuck in PROCESSING: no answer, no webhook", "fail", 0);
      }

      if (status === "succeeded") outcome = "paid";
      else if (status === "processing") outcome = "unknown";
      else outcome = pspCharged ? "unknown" : "failed";

      if (outcome === "failed") {
        step("api", "customer", "payment failed: please try again", "reply", LAT.api);
        incident(
          "failed-payment",
          cfg.clientRetry === "immediate" && f.pspBrownout ? "customer" : "psp",
          cfg.clientRetry === "immediate" && f.pspBrownout
            ? "The PSP was struggling, and every client retrying immediately made it worse (a retry storm)."
            : "The PSP didn't answer, and the payment wasn't retried later.",
        );
      }
      if (outcome === "unknown" && status === "processing") incident("stuck", "recon", "The PSP never answered: the payment is stuck in PROCESSING.");

      if (outcome === "paid") {
        step("api", "ledger", cfg.ledger === "double-entry" ? "entries: customer −, merchant +, fee (same transaction)" : "merchant.balance += amount", "call", LAT.db);
        merchantCredits = Math.max(1, merchantCredits);
      }
    }

    /* ---------- saga: stock after charge ---------- */
    if (outcome === "paid" && hit("outOfStock")) {
      f.outOfStock = true;
      step("api", "db", "reserve stock → out of stock", "fail", LAT.db);
      if (cfg.compensation) {
        step("api", d.method === "wallet" ? "wallet" : "psp", "compensate: refund (same idempotency key + ':refund')", "fix", LAT.psp);
        step("api", "customer", "sorry, sold out: refunded", "reply", LAT.api);
        outcome = "refunded";
      } else {
        step("api", "customer", "sold out (no refund issued)", "fail", LAT.api);
        incident("charged-no-stock", "saga", "Stock ran out after the charge and nothing undid the payment.");
        outcome = "unknown";
      }
    }

    /* ---------- order paid: commit + publish ---------- */
    if (outcome === "paid") {
      const crash = hit("crashAfterCommit");
      if (crash) f.crashAfterCommit = true;
      if (cfg.publish === "outbox") {
        step("api", "db", "COMMIT order=paid + outbox row (one transaction)", "call", LAT.outbox);
        if (crash) step("api", "api", "crash after commit", "note", 1);
        step("db", "kafka", "relay publishes OrderPaid" + (crash ? " (after restart)" : ""), crash ? "fix" : "event", crash ? 2000 : 50);
      } else {
        step("api", "db", "COMMIT order=paid", "call", LAT.db);
        if (crash) {
          step("api", "api", "crash before publishing OrderPaid", "fail", 1);
          incident("broken-order", "relay", "The order was committed, but the service crashed before publishing OrderPaid: nobody ships it.");
        } else step("api", "kafka", "publish OrderPaid", "event", 2);
      }
      const published = cfg.publish === "outbox" || !crash;
      if (published) {
        const dupEvent = (cfg.publish === "outbox" && hit("redelivery", faults.redelivery)) || (f.webhookDup && !cfg.webhookDedupe);
        const redeliver = hit("redelivery");
        if (redeliver) f.redelivery = true;
        step("kafka", "fulfilment", "OrderPaid → ship", "event", 30);
        step("kafka", "email", "OrderPaid → receipt", "event", 1);
        if (redeliver || dupEvent) {
          step("kafka", "fulfilment", "same event again (redelivery)", "event", 40);
          step("kafka", "email", "same event again", "event", 1);
          if (cfg.consumers === "idempotent") step("fulfilment", "fulfilment", "message ID already processed: skip", "fix", 2);
          else {
            step("fulfilment", "fulfilment", "ships a second parcel, sends a second email", "fail", 2);
            incident("duplicate-effect", "consumers", "A consumer got the same event twice and acted twice (second shipment, second email).");
          }
        }
        step("api", "customer", "order confirmed", "reply", 0);
      }
    }

    /* ---------- money: ledger balance ---------- */
    if (merchantCredits > 1 && cfg.ledger === "balance") {
      incident("ledger-break", "ledger", "The merchant's balance was credited twice for one payment: a single balance column has no per-payment record to dedupe on.");
    } else if (merchantCredits > 1 && cfg.ledger === "double-entry") {
      step("ledger", "ledger", "entry for this payment already exists (unique payment ID): skip", "fix", 1);
    }
    if ((outcome === "paid" || outcome === "unknown") && cfg.money === "float" && Math.round(feeFloat * 100) !== feeExact) {
      centsLost++;
      step("ledger", "ledger", `fee in floats: $${amountF.toFixed(2)} × 1.5% = ${(amountF * d.feeRate).toPrecision(17)} → $${feeFloat.toFixed(2)} (should be $${(feeExact / 100).toFixed(2)})`, "fail", 1);
      incident("ledger-break", "ledger", `The fee was computed in floating point: $${amountF.toFixed(2)} × 1.5% came out as ${(amountF * d.feeRate).toPrecision(17)} and rounded to $${feeFloat.toFixed(2)} instead of $${(feeExact / 100).toFixed(2)}. A cent went missing.`);
    }

    /* ---------- the nightly reconciler ---------- */
    if (cfg.reconciler && incidents.some((i) => i.type === "unknown-payment" || i.type === "stuck" || i.type === "double-charge" || i.type === "ledger-break")) {
      step("recon", "psp", "nightly: compare ledger with PSP settlement file", "call", 86_400_000);
      for (const i of incidents) {
        if (i.type === "unknown-payment" || i.type === "stuck") {
          step("recon", "db", "found: charged at PSP, not paid here → fix status, ship or refund", "fix", 1);
          resolvedByRecon = true;
        }
        if (i.type === "double-charge") {
          step("recon", "psp", "found: two charges for one order → refund one", "fix", 1);
          resolvedByRecon = true;
        }
        if (i.type === "ledger-break") {
          step("recon", "ledger", "found: balance ≠ settlement → correcting entry", "fix", 1);
          resolvedByRecon = true;
        }
      }
    }

    const latencyMs = Math.round(steps.filter((s) => s.from !== "recon" && s.to !== "recon").reduce((a, s, i, arr) => (i ? a + Math.max(0, s.t - arr[i - 1].t) : a), 0)) || 0;
    attempts.push({ id, method: d.method, amountCents: d.amountCents, faults: f, steps, incidents, resolvedByRecon, latencyMs: Math.min(latencyMs, 12_000), outcome });
  }

  const centsDrift = centsLost;

  // the reconciler un-sticks payments; every other incident already hurt a customer, even if it's repaired the next day
  const count = (type: IncidentType) =>
    attempts.filter((a) => a.incidents.some((i) => i.type === type) && !(type === "stuck" && a.resolvedByRecon)).length;
  const lat = attempts.filter((a) => a.method === "card").map((a) => a.latencyMs).sort((a, b) => a - b);
  const p95 = lat[Math.min(lat.length - 1, Math.floor(0.95 * lat.length))] ?? 0;
  const m: PayMetrics = {
    attempts: ATTEMPTS,
    paid: attempts.filter((a) => a.outcome === "paid").length,
    doubleCharges: count("double-charge"),
    unknownPayments: count("unknown-payment"),
    stuck: count("stuck"),
    brokenOrders: count("broken-order"),
    duplicateEffects: count("duplicate-effect"),
    chargedNoStock: count("charged-no-stock"),
    overdrafts: count("overdraft"),
    ledgerBreaks: count("ledger-break"),
    centsDrift,
    failedPayments: count("failed-payment"),
    resolvedByRecon: attempts.filter((a) => a.resolvedByRecon).length,
    chargedTwice: 0,
    moneyInLimbo: 0,
    orderProblems: 0,
    moneyErrors: 0,
    p95,
  };
  m.chargedTwice = m.doubleCharges;
  m.moneyInLimbo = m.unknownPayments + m.stuck + m.chargedNoStock;
  m.orderProblems = m.brokenOrders + m.duplicateEffects;
  m.moneyErrors = m.overdrafts + m.ledgerBreaks;
  return { attempts, metrics: m };
}

/* ------------------------------------------------------------------ diagnosis */
export interface Diagnosis {
  stage: StageId;
  problem: string;
  fix: string;
  key?: keyof PayConfig;
}

/** One plain-English diagnosis for an incident: where it broke and which setting addresses it. */
export function diagnose(i: Incident, cfg: PayConfig): Diagnosis {
  switch (i.type) {
    case "double-charge":
      if (cfg.idempotency === "off") return { stage: "api", problem: i.detail, fix: "Give every checkout an idempotency key, so a repeat of the same request returns the first result instead of charging again.", key: "idempotency" };
      if (cfg.idempotency === "check") return { stage: "api", problem: `${i.detail} Checking the key only against finished payments misses requests still in flight.`, fix: "Store the key (UNIQUE) before calling the PSP, so the second request finds it immediately.", key: "idempotency" };
      return { stage: "api", problem: i.detail, fix: "When the PSP times out, don’t treat it as a failure: retry with the same key or ask the PSP.", key: "unknown" };
    case "unknown-payment":
      if (i.stage === "webhook") return { stage: "webhook", problem: i.detail, fix: "Make payment states monotonic: once succeeded, ignore older events.", key: "monotonicStates" };
      return { stage: "api", problem: i.detail, fix: "A timeout isn’t a failure. Retry with the same idempotency key, or query the PSP for the payment’s real status.", key: "unknown" };
    case "stuck":
      return { stage: "recon", problem: i.detail, fix: "Run a reconciler that compares your payments with the PSP’s settlement file and resolves stuck ones.", key: "reconciler" };
    case "broken-order":
      return { stage: "relay", problem: i.detail, fix: "Write the event to an outbox table in the same transaction as the order, and let a relay publish it.", key: "publish" };
    case "duplicate-effect":
      return cfg.webhookDedupe || cfg.publish === "outbox"
        ? { stage: "consumers", problem: i.detail, fix: "Make consumers idempotent: record each processed message ID and skip repeats.", key: "consumers" }
        : { stage: "webhook", problem: i.detail, fix: "Dedupe webhooks by event ID (and make consumers idempotent too).", key: "webhookDedupe" };
    case "charged-no-stock":
      return { stage: "saga", problem: i.detail, fix: "Give each saga step a compensating action: refund the charge when stock can’t be reserved.", key: "compensation" };
    case "overdraft":
      return { stage: "wallet", problem: i.detail, fix: "Make the check and the debit one atomic step: a conditional update (… WHERE balance >= amount) or a row lock.", key: "walletLock" };
    case "ledger-break":
      return cfg.ledger === "balance"
        ? { stage: "ledger", problem: i.detail, fix: "Record money as double-entry ledger lines keyed by payment ID, written in the same transaction.", key: "ledger" }
        : { stage: "ledger", problem: i.detail, fix: "Store amounts as integer cents, never floats.", key: "money" };
    case "failed-payment":
      return cfg.clientRetry === "immediate"
        ? { stage: "customer", problem: i.detail, fix: "Retry with exponential backoff and jitter, so a struggling PSP gets room to recover.", key: "clientRetry" }
        : { stage: "psp", problem: i.detail, fix: "Some payments fail when the PSP is down: that’s expected. Make sure they fail cleanly and can be retried safely.", key: undefined };
  }
}
