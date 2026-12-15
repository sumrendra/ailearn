import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CONFIG, DEFAULT_FAULTS, NO_FAULTS, diagnose, simulate, type PayConfig } from "./sim.ts";
import { CHALLENGES, PaymentsLab } from "./lab.ts";

const SAFE: PayConfig = {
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

test("no faults, no incidents, whatever the config", () => {
  for (const cfg of [DEFAULT_CONFIG, SAFE]) {
    const { metrics: m, attempts } = simulate(cfg, NO_FAULTS);
    assert.equal(m.doubleCharges + m.moneyInLimbo + m.orderProblems + m.overdrafts, 0);
    assert.equal(attempts.length, 400);
  }
});

test("the naive system fails in every way the challenges teach", () => {
  const { metrics: m } = simulate(DEFAULT_CONFIG, DEFAULT_FAULTS);
  assert.ok(m.doubleCharges > 0, "double charges");
  assert.ok(m.duplicateEffects > 0, "duplicates");
  assert.ok(m.overdrafts > 0, "overdrafts");
  assert.ok(m.ledgerBreaks > 0, "money errors");
  assert.ok(m.chargedNoStock > 0, "charged without stock");
});

test("the safe system has no incidents under the same faults", () => {
  const { metrics: m } = simulate(SAFE, DEFAULT_FAULTS);
  assert.equal(m.doubleCharges, 0);
  assert.equal(m.moneyInLimbo, 0);
  assert.equal(m.orderProblems, 0);
  assert.equal(m.moneyErrors, 0);
});

test("removing any single protection brings back its own failure", () => {
  const expect: Record<string, (m: ReturnType<typeof simulate>["metrics"]) => boolean> = {
    idempotency: (m) => m.doubleCharges > 0,
    publish: (m) => m.brokenOrders > 0,
    consumers: (m) => m.duplicateEffects > 0,
    compensation: (m) => m.chargedNoStock > 0,
    money: (m) => m.ledgerBreaks > 0,
    walletLock: (m) => m.overdrafts > 0,
    reconciler: (m) => m.stuck > 0,
    monotonicStates: (m) => m.unknownPayments > 0,
  };
  for (const [k, check] of Object.entries(expect)) {
    const cfg = { ...SAFE, [k]: DEFAULT_CONFIG[k as keyof PayConfig] } as PayConfig;
    assert.ok(check(simulate(cfg, DEFAULT_FAULTS).metrics), k);
  }
});

test("common random numbers: the same attempt meets the same fault under every config", () => {
  const a = simulate(DEFAULT_CONFIG, DEFAULT_FAULTS).attempts;
  const b = simulate(SAFE, DEFAULT_FAULTS).attempts;
  for (let i = 0; i < a.length; i++) {
    assert.equal(a[i].method, b[i].method);
    assert.equal(a[i].amountCents, b[i].amountCents);
    assert.equal(Boolean(a[i].faults.doubleClick), Boolean(b[i].faults.doubleClick));
  }
});

test("float money really loses cents; integer cents don't", () => {
  const f = simulate({ ...SAFE, money: "float" }, NO_FAULTS).metrics;
  const c = simulate(SAFE, NO_FAULTS).metrics;
  assert.ok(f.centsDrift > 0);
  assert.equal(c.centsDrift, 0);
  const a = simulate({ ...SAFE, money: "float" }, NO_FAULTS).attempts.find((x) => x.incidents.some((i) => i.type === "ledger-break"));
  assert.ok(a);
  assert.match(a.incidents[0].detail, /floating point/);
});

test("checking the key only after the PSP call doesn't stop a double click", () => {
  const f = { ...NO_FAULTS, doubleClick: 0.1 };
  assert.ok(simulate({ ...SAFE, idempotency: "check" }, f).metrics.doubleCharges > 0);
  assert.equal(simulate(SAFE, f).metrics.doubleCharges, 0);
});

test("retry storms: backoff beats both immediate retries and no retries", () => {
  const f = { ...NO_FAULTS, pspBrownout: 0.25 };
  const run = (r: PayConfig["clientRetry"]) => simulate({ ...SAFE, unknown: "fail", clientRetry: r }, f).metrics.failedPayments;
  assert.ok(run("backoff") < run("off"));
  assert.ok(run("off") < run("immediate"));
});

test("every incident gets a diagnosis with a stage and a fix", () => {
  const { attempts } = simulate(DEFAULT_CONFIG, { ...DEFAULT_FAULTS, pspBrownout: 0.2 });
  const seen = new Set<string>();
  for (const a of attempts)
    for (const i of a.incidents) {
      const d = diagnose(i, DEFAULT_CONFIG);
      assert.ok(d.stage && d.problem.length > 10 && d.fix.length > 10, i.type);
      seen.add(i.type);
    }
  assert.ok(seen.size >= 6);
});

test("attempt timelines start at the customer and are in time order", () => {
  for (const a of simulate(DEFAULT_CONFIG, DEFAULT_FAULTS).attempts.slice(0, 50)) {
    assert.equal(a.steps[0].from, "customer");
    for (let i = 1; i < a.steps.length; i++) assert.ok(a.steps[i].t >= a.steps[i - 1].t);
  }
});

test("deterministic", () => {
  assert.deepEqual(simulate(DEFAULT_CONFIG, DEFAULT_FAULTS).metrics, simulate(DEFAULT_CONFIG, DEFAULT_FAULTS).metrics);
});

/* ---------------- challenges ---------------- */
const SOLUTIONS: Record<string, Partial<PayConfig> | "safe"> = {
  "double-click": { idempotency: "store-first" },
  timeout: { unknown: "query-psp" },
  "webhook-dup": { webhookDedupe: true },
  "out-of-order": { monotonicStates: true },
  outbox: { publish: "outbox" },
  consumers: { consumers: "idempotent" },
  saga: { compensation: true },
  overdraft: { walletLock: "conditional" },
  cents: { money: "cents" },
  storm: { clientRetry: "backoff" },
  stuck: { reconciler: true },
  "ship-it": "safe",
};

const WRONG: Record<string, Partial<PayConfig>> = {
  "double-click": { idempotency: "check" },
  storm: { clientRetry: "off" },
  timeout: { unknown: "retry-same-key", idempotency: "off" },
  "webhook-dup": { consumers: "idempotent" },
};

for (const c of CHALLENGES) {
  test(`challenge ${c.id}: open at the start, won by the intended fix`, () => {
    const lab = new PaymentsLab();
    lab.startChallenge(c.id);
    assert.equal(lab.snapshot().challenge?.won, false);
    const sol = SOLUTIONS[c.id];
    assert.ok(sol);
    lab.configure(sol === "safe" ? SAFE : sol);
    const s = lab.snapshot();
    assert.equal(s.challenge?.won, true, JSON.stringify(s.challenge?.checks));
  });
  if (WRONG[c.id]) {
    test(`challenge ${c.id}: the tempting wrong fix doesn't win`, () => {
      const lab = new PaymentsLab();
      lab.startChallenge(c.id);
      lab.configure(WRONG[c.id]);
      assert.equal(lab.snapshot().challenge?.won, false);
    });
  }
}

test("locked settings stay fixed during a challenge", () => {
  const lab = new PaymentsLab();
  lab.startChallenge("timeout");
  assert.match(lab.configure({ clientRetry: "backoff" }) ?? "", /keeps/);
});

test("next incident walks through failing attempts and selecting animates the steps", () => {
  const lab = new PaymentsLab();
  const n = lab.nextIncident();
  assert.ok(n != null);
  lab.select(n);
  assert.ok(lab.snapshot().attempt.incidents.length > 0);
  assert.ok(lab.snapshot().diagnosis);
  for (let i = 0; i < 100; i++) lab.update(0.05);
  assert.ok(lab.drainFlows().length >= 2);
});
