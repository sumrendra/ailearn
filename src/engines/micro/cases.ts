/** The Services Lab challenges as questions with a few moves. The notes were read off the simulation. */
import { pct, replayTopic, strip, type CaseSpec, type Move } from "../cases/cases.ts";
import { CHALLENGES, ServicesLab, type MicroSnapshot } from "./lab.ts";
import { BULKHEAD, VIEWS_PER_S, type Lane, type MicroConfig } from "./sim.ts";

const MOVES: Record<string, Move<MicroConfig>> = {
  timeout: { label: "Give every call a 1 s timeout", patch: { timeout: 1000 }, on: "order", chip: "1 s timeout" },
  timeoutShort: { label: "Give every call a 0.3 s timeout", patch: { timeout: 300 }, on: "order", chip: "0.3 s timeout" },
  retryOff: { label: "Turn the retries off", patch: { retry: "off" }, on: "order", chip: "no retries" },
  backoff: { label: "Space the retries out", patch: { retry: "backoff" }, on: "order", chip: "backoff" },
  retryNow: { label: "Try each failed call 3 times", patch: { retry: "immediate" }, on: "order", chip: "3 tries" },
  breaker: { label: "Add a circuit breaker", patch: { breaker: "infra" }, on: "order", chip: "breaker" },
  breakerCount: { label: "Count only timeouts and server errors as failures", patch: { breaker: "infra" }, on: "order", chip: "breaker: real failures" },
  breakerOff: { label: "Remove the breaker", patch: { breaker: "off" }, on: "order", chip: "no breaker" },
  bulkhead: { label: `Let at most ${BULKHEAD} threads wait for one service`, patch: { bulkhead: true }, on: "order", chip: "bulkhead" },
  fallback: { label: "Carry on without the loyalty points", patch: { fallback: true }, on: "loyalty", chip: "optional" },
  emailEvent: { label: "Send the email later, by event", patch: { email: "event" }, on: "email", chip: "by event" },
  gatewayOff: { label: "Stop the gateway’s own retries", patch: { gatewayRetry: false }, on: "gateway", chip: "no retries" },
  gatewayOn: { label: "Let the gateway retry the checkout", patch: { gatewayRetry: true }, on: "gateway", chip: "3 tries" },
  orchestrate: { label: "Run checkout as a saga, with one coordinator", patch: { saga: "orchestration" }, on: "order", chip: "saga: coordinator" },
  choreograph: { label: "Run checkout as a saga, by events alone", patch: { saga: "choreography" }, on: "order", chip: "saga: events" },
  outbox: { label: "Save the event together with the charge (outbox)", patch: { outbox: true }, on: "payment", chip: "outbox" },
  idempotent: { label: "Remember which orders each step has handled", patch: { idempotent: true }, on: "shipping", chip: "idempotent" },
  retryRefund: { label: "Keep retrying the refund, then alert a person", patch: { compRetry: true }, on: "payment", chip: "refund retried" },
  pending: { label: "Make a cancel wait while the order is PENDING", patch: { pendingLock: true }, on: "order", chip: "PENDING locks" },
  expand: { label: "Send both field names until everyone has moved", patch: { schema: "expand" }, on: "payment", chip: "both names" },
  tracing: { label: "Turn on tracing", patch: { tracing: true }, on: "order", chip: "traced" },
};

const SPECS: Record<string, CaseSpec> = {
  "email-down": {
    map: "customer > gateway > order > payment, shipping, email",
    hurt: { email: "down for 20 s" },
    moves: [
      ["breaker", "Now checkout fails faster, but it still fails. A breaker protects you from a broken service. It doesn’t replace what you needed from it."],
      "emailEvent",
      ["backoff", "Email stays down for 20 seconds. A few tries within one checkout can’t outlast that, and the customer waits longer for the same error."],
    ],
  },
  cascade: {
    map: "customer > gateway > order > payment",
    hurt: { payment: "hangs for 20 s", order: "30 threads, all waiting" },
    moves: [
      ["retryNow", "Each try waits for the same hanging bank, so every checkout now holds its thread even longer."],
      "timeout",
      ["timeoutShort", "The threads are free again, but Payment needs up to 0.5 s on a good day. Now healthy calls are cut off too, after the card was charged."],
      ["bulkhead", "History is safe: only some threads can get stuck. But those customers still wait 5 s, because nothing ends a call."],
    ],
    left: "The orders that are still red needed the bank while it was hanging. You can’t fix the bank. You can keep it from hurting everyone else.",
  },
  bulkhead: {
    map: "customer > gateway > order > payment",
    hurt: { payment: "answers in 2.7 s", order: "every thread waits" },
    moves: [
      ["breaker", "The breaker never opens. The calls are slow, but they succeed, and a breaker only counts failures."],
      ["gatewayOn", "More tries for the customer means more calls waiting for the same slow bank. History stays slow."],
      "bulkhead",
    ],
    left: "The orders that are still red were slow or refused while the bank was slow. That’s the price of keeping everything else fast.",
  },
  storm: {
    map: "customer > gateway > order > payment",
    hurt: { payment: "too many calls to recover", gateway: "3 tries", order: "3 tries each" },
    moves: [
      ["backoff", "The same number of calls, only later. Payment’s queue never empties, and waiting calls now hold threads, so history slows down too."],
      ["gatewayOff", "Fewer calls, but the queue in front of Payment is already long. Answers come too late, so every call still times out."],
      "breaker",
      "bulkhead",
    ],
    left: "The orders that are still red came in while Payment had lost its capacity. What matters is that it now recovers when the incident ends.",
  },
  declines: {
    map: "customer > gateway > order > payment",
    hurt: { order: "breaker is open", payment: "healthy, declines 60%" },
    moves: [
      ["breakerOff", "Honest customers can buy again. But the next time Payment really is down, nothing will protect you. The goal is to keep a breaker."],
      "breakerCount",
      ["retryOff", "Nothing changes: declined cards were never retried. The breaker still counts them."],
    ],
  },
  "which-service": {
    map: "customer > order > loyalty, inventory, payment, shipping",
    hurt: { order: "over 2 s, but where?" },
    moves: [
      "tracing",
      "timeout",
      "fallback",
      ["bulkhead", "Fewer checkouts at a time, and the ones that get through are just as slow. You still don’t know which call takes so long."],
    ],
  },
  "no-parcel": {
    map: "customer > order > payment, shipping",
    hurt: { shipping: "refuses 6% of addresses", payment: "already charged" },
    moves: [
      ["retryNow", "Shipping gives the same answer every time: it doesn’t deliver there. Trying again helps with a glitch, not with a “no”."],
      "orchestrate",
      "choreograph",
    ],
  },
  "half-way": {
    map: "customer > order > payment > shipping",
    hurt: { payment: "crashes after the charge", shipping: "never hears about it" },
    moves: [
      ["retryNow", "Nobody is there to retry: the service that should have sent the message is the one that crashed."],
      "outbox",
      "orchestrate",
    ],
  },
  "refund-failed": {
    map: "customer > order > payment, shipping",
    hurt: { shipping: "refuses 8%", payment: "half the refunds fail" },
    moves: [
      ["choreograph", "The refund still gets one try. Who asks for it doesn’t matter, only whether someone asks again."],
      "retryRefund",
      ["retryNow", "This setting covers the calls of a checkout. The refund is a separate step of the saga, and it still gets one try."],
    ],
  },
  twice: {
    map: "customer > order > payment > shipping",
    hurt: { shipping: "gets 8% of messages twice" },
    moves: [
      ["retryOff", "The second copy doesn’t come from your retries. Kafka delivers each message at least once, so sometimes twice."],
      ["choreograph", "Events are delivered at least once too, so Shipping still books twice."],
      "idempotent",
    ],
  },
  cancelled: {
    map: "customer > order > payment > shipping",
    hurt: { order: "cancelled halfway", shipping: "ships anyway" },
    moves: [
      ["choreograph", "Now the services react to each other’s events, and none of them knows that the customer has cancelled."],
      "pending",
      ["retryOff", "No call failed here, so there was nothing to retry. Two things simply happened to one order at the same time."],
    ],
  },
  renamed: {
    map: "customer > order > payment > shipping",
    hurt: { payment: "sends “amountCents”", shipping: "expects “amount”" },
    moves: [
      ["orchestrate", "The coordinator notices the silence and cancels the orders. Better than stuck, but nobody can buy anything."],
      ["retryNow", "The message arrives every time. Shipping just can’t read it."],
      "expand",
    ],
  },
  "ship-it": {
    map: "customer > gateway > order > loyalty, payment, shipping, email",
    hurt: { payment: "bank hangs, field renamed", loyalty: "slow", email: "down", order: "no limits, no undo" },
    moves: ["timeout", "bulkhead", "breaker", "retryOff", "gatewayOff", "fallback", "emailEvent", "orchestrate", "outbox", "idempotent", "retryRefund", "pending", "expand", "tracing"],
  },
};

const LANE: Record<Lane, string> = { customer: "Customer", gateway: "Gateway", order: "Order service", kafka: "Kafka", loyalty: "Loyalty", inventory: "Inventory", payment: "Payment", shipping: "Shipping", email: "Email" };
const TIME = ["0 s", "60 s"] as const;
/** Challenges in which pages that don't need Payment suffer too. */
const WITH_HISTORY = new Set(["cascade", "bulkhead", "storm", "ship-it"]);

export const microCases = replayTopic<MicroSnapshot, ServicesLab>({
  noun: "order",
  plural: "orders",
  nodes: LANE,
  challenges: CHALLENGES,
  specs: SPECS,
  moves: MOVES,
  make: () => new ServicesLab(),
  strips(s, id) {
    const out = [strip("Orders that ended well", s.metrics.orders, s.incidents.map((i) => i.id), 240, TIME)];
    if (WITH_HISTORY.has(id)) {
      const slow = s.seconds.flatMap((x, sec) => Array.from({ length: x.viewsFailed }, (_, k) => sec * VIEWS_PER_S + k));
      out.push({ ...strip("Order history pages that loaded", s.metrics.views, slow, 120, TIME), pick: false });
    }
    return out;
  },
  now: [
    [/p99/, (s) => `${(s.metrics.p99 / 1000).toFixed(1)} s`],
    [/history/, (s) => pct(s.metrics.viewsOk)],
    [/checkouts/, (s) => pct(s.metrics.checkoutOk)],
    [/within/, (s) => (s.metrics.recoveryS >= 25 ? "never" : `${s.metrics.recoveryS} s`)],
    [/told/, (s) => `${s.metrics.toldFailed}`],
    [/stuck/, (s) => `${s.metrics.stuck}`],
    [/half-done/, (s) => `${s.metrics.halfDone}`],
    [/duplicates/, (s) => `${s.metrics.duplicates}`],
    [/after a cancel/, (s) => `${s.metrics.cancelledShipped}`],
    [/charged|refund/, (s) => `${s.metrics.charged}`],
  ],
  story(s) {
    const o = s.order;
    const title = `Order #${o.id + 1}, $${o.amount}`;
    if (!s.config.tracing) return { title, steps: [], missing: "Every service has its own log, and nothing links the lines of one order. Nobody can say where the time went." };
    return {
      title,
      steps: o.steps.map((x) => ({ who: x.from === x.to ? LANE[x.from] : `${LANE[x.from]} → ${LANE[x.to]}`, what: x.label, tone: x.kind === "fail" ? "bad" : x.kind === "fix" ? "fix" : "", when: `${(x.t / 1000).toFixed(2)} s` })),
    };
  },
});
