/** The Payments Lab challenges as questions with a few moves. The notes were read off the simulation. */
import { replayTopic, strip, type CaseSpec, type Move } from "../cases/cases.ts";
import { CHALLENGES, PaymentsLab, type PaySnapshot } from "./lab.ts";
import type { Lane, PayConfig } from "./sim.ts";

const MOVES: Record<string, Move<PayConfig>> = {
  keyLate: { label: "Give each checkout a key, and look it up among finished payments", patch: { idempotency: "check" }, on: "api", chip: "key, checked late" },
  keyFirst: { label: "Give each checkout a key, and save it before calling the PSP", patch: { idempotency: "store-first" }, on: "api", chip: "key saved first" },
  retryOff: { label: "Stop the app from retrying", patch: { clientRetry: "off" }, on: "customer", chip: "no retries" },
  retryNow: { label: "Let the app retry at once", patch: { clientRetry: "immediate" }, on: "customer", chip: "retries at once" },
  backoff: { label: "Let the app wait longer before each retry", patch: { clientRetry: "backoff" }, on: "customer", chip: "backoff" },
  sameKey: { label: "Ask the PSP to charge again, with the same key", patch: { unknown: "retry-same-key" }, on: "api", chip: "same key again" },
  ask: { label: "Ask the PSP what happened to the payment", patch: { unknown: "query-psp" }, on: "api", chip: "asks the PSP" },
  dedupe: { label: "Ignore a webhook you’ve already handled", patch: { webhookDedupe: true }, on: "webhook", chip: "ignores repeats" },
  final: { label: "Never move a payment back from “succeeded”", patch: { monotonicStates: true }, on: "webhook", chip: "succeeded is final" },
  outbox: { label: "Save the event together with the order (outbox)", patch: { publish: "outbox" }, on: "api", chip: "outbox" },
  direct: { label: "Send events straight to Kafka", patch: { publish: "dual-write" }, on: "api", chip: "direct to Kafka" },
  inbox: { label: "Let Shipping and Email remember what they’ve handled", patch: { consumers: "idempotent" }, on: "fulfilment", chip: "ignores repeats" },
  refund: { label: "Refund the charge when a later step fails", patch: { compensation: true }, on: "api", chip: "refunds" },
  doubleEntry: { label: "Keep a double-entry ledger, one entry per payment", patch: { ledger: "double-entry" }, on: "ledger", chip: "double entry" },
  cents: { label: "Count money in whole cents", patch: { money: "cents" }, on: "ledger", chip: "whole cents" },
  rowLock: { label: "Lock the wallet row while you check it", patch: { walletLock: "row-lock" }, on: "wallet", chip: "row lock" },
  conditional: { label: "Check and subtract in one UPDATE", patch: { walletLock: "conditional" }, on: "wallet", chip: "one UPDATE" },
  reconcile: { label: "Compare your payments with the PSP’s records", patch: { reconciler: true }, on: "recon", chip: "compares records" },
};

const SPECS: Record<string, CaseSpec> = {
  "double-click": {
    map: "customer > api > db, psp",
    hurt: { customer: "8% click twice", psp: "charges twice" },
    moves: [
      ["keyLate", "The second click arrives while the first payment is still running. There is no finished payment to find yet, so it charges again."],
      ["retryOff", "The app’s retries didn’t do this. The customer clicked twice."],
      "keyFirst",
    ],
  },
  timeout: {
    map: "customer > api > psp",
    hurt: { api: "says “failed”", psp: "charged, answer lost" },
    moves: [
      ["keyLate", "The customer was told it failed, so they start a new checkout with a new key. The old key can’t match it."],
      "sameKey",
      "ask",
    ],
  },
  "webhook-dup": {
    map: "psp > webhook > ledger, fulfilment",
    hurt: { webhook: "10% arrive twice", ledger: "credited twice", fulfilment: "ships twice" },
    moves: [
      ["inbox", "Half of it. No second parcel, but the merchant is still credited twice."],
      "dedupe",
      ["doubleEntry", "Half of it. The credit now counts once, but the second parcel still goes out."],
    ],
  },
  "out-of-order": {
    map: "psp > webhook > db",
    hurt: { webhook: "old “failed” comes last", db: "paid orders cancelled" },
    moves: [
      ["sameKey", "No call timed out here. The PSP’s old message simply arrived late."],
      ["direct", "That changes how your own events leave. This message comes from the PSP."],
      "final",
    ],
  },
  outbox: {
    map: "customer > api > kafka > fulfilment",
    hurt: { api: "crashes in between", fulfilment: "never hears about it" },
    moves: [
      ["retryNow", "The customer’s app already has its “paid”. The crash came after that, so nobody tries again."],
      "outbox",
      ["sameKey", "The PSP did its part. What got lost is your own message to Shipping."],
    ],
  },
  consumers: {
    map: "api > kafka > fulfilment, email",
    hurt: { kafka: "delivers 10% twice", fulfilment: "ships twice", email: "sends twice" },
    moves: [
      ["direct", "Kafka still delivers a message again when consumers change. And now you can lose events as well."],
      ["retryOff", "The customer’s app didn’t do this. Kafka delivered one message twice."],
      "inbox",
    ],
  },
  saga: {
    map: "customer > api > psp, db",
    hurt: { psp: "charged first", db: "then: out of stock" },
    moves: [
      ["retryNow", "The shelf is still empty. Trying again doesn’t fill it, and the card stays charged."],
      "refund",
      ["rowLock", "That protects wallet balances. Here the card is charged before anyone looks at the stock."],
    ],
  },
  overdraft: {
    map: "customer > api > wallet",
    hurt: { customer: "two debits at once", wallet: "balance below zero" },
    moves: [
      ["retryOff", "These are two real purchases, not one that was repeated."],
      "rowLock",
      "conditional",
    ],
  },
  cents: {
    map: "api > ledger",
    hurt: { ledger: "cents are missing" },
    moves: [
      ["rowLock", "No two writes got in each other’s way. Each fee was already wrong when it was calculated."],
      "cents",
      ["retryOff", "Nothing was charged twice. The calculation itself is off by a cent."],
    ],
  },
  storm: {
    map: "customer > api > psp",
    hurt: { customer: "retries at once", psp: "25% time out" },
    moves: [
      ["retryOff", "Better for the PSP, but now one timeout is enough to lose a payment that would have worked a second later."],
      "backoff",
    ],
  },
  stuck: {
    map: "customer > api > psp, db",
    hurt: { psp: "no answer, no webhook", db: "PROCESSING forever" },
    moves: [
      ["retryNow", "More calls to a PSP that’s already down. Now twice as many payments are stuck."],
      ["retryOff", "A few fewer. But a payment that never got its answer is still waiting for it."],
      "reconcile",
    ],
  },
  "ship-it": {
    map: "customer > api > psp, webhook, wallet, ledger, fulfilment",
    hurt: { customer: "clicks twice", psp: "loses answers", webhook: "late and repeated", api: "crashes, no refunds", wallet: "races", ledger: "loses cents", fulfilment: "ships twice" },
    moves: ["keyFirst", "backoff", "ask", "dedupe", "final", "outbox", "inbox", "refund", "doubleEntry", "cents", "conditional", "reconcile"],
  },
};

const LANE: Record<Lane, string> = { customer: "Customer", api: "Checkout", db: "Orders database", psp: "PSP (bank)", webhook: "Webhooks", kafka: "Kafka", fulfilment: "Shipping", email: "Email", wallet: "Wallet", ledger: "Ledger", recon: "Reconciler" };

export const paymentCases = replayTopic<PaySnapshot, PaymentsLab>({
  noun: "payment",
  plural: "payments",
  nodes: LANE,
  challenges: CHALLENGES,
  specs: SPECS,
  moves: MOVES,
  make: () => new PaymentsLab(),
  strips: (s) => [strip("Payments that went right", s.metrics.attempts, s.incidents.filter((i) => !i.resolved).map((i) => i.id), 200)],
  now: [
    [/p95/, (s) => `${(s.metrics.p95 / 1000).toFixed(1)} s`],
    [/double charges/, (s) => `${s.metrics.doubleCharges}`],
    [/Failed payments/, (s) => `${s.metrics.failedPayments}`],
    [/told|stale/, (s) => `${s.metrics.unknownPayments}`],
    [/ledger|cents/, (s) => `${s.metrics.ledgerBreaks}`],
    [/duplicate shipments/, (s) => `${s.metrics.duplicateEffects}`],
    [/unshipped/, (s) => `${s.metrics.brokenOrders}`],
    [/without an order/, (s) => `${s.metrics.chargedNoStock}`],
    [/overdrafts/, (s) => `${s.metrics.overdrafts}`],
    [/stuck/, (s) => `${s.metrics.stuck}`],
    [/limbo/, (s) => `${s.metrics.moneyInLimbo}`],
    [/broken or/, (s) => `${s.metrics.orderProblems}`],
    [/money errors/, (s) => `${s.metrics.moneyErrors}`],
  ],
  story(s) {
    const a = s.attempt;
    return {
      title: `Payment #${a.id + 1}, $${(a.amountCents / 100).toFixed(2)}`,
      steps: a.steps.map((x) => ({ who: x.from === x.to ? LANE[x.from] : `${LANE[x.from]} → ${LANE[x.to]}`, what: x.label, tone: x.kind === "fail" ? "bad" : x.kind === "fix" ? "fix" : "", when: `${(x.t / 1000).toFixed(2)} s` })),
    };
  },
});
