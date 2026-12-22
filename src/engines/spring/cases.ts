/** The Spring Lab challenges as questions with a few moves. The notes were read off the simulation. */
import { pct, replayTopic, stripOf, type CaseSpec, type Move } from "../cases/cases.ts";
import { CHALLENGES, SpringLab, type SpringSnapshot } from "./lab.ts";
import { fmtMs, heapMb, type Kind, type SpringConfig, type Who } from "./sim.ts";

const MOVES: Record<string, Move<SpringConfig>> = {
  virtual: { label: "Use virtual threads", patch: { threads: "virtual" }, on: "web", chip: "virtual threads" },
  threads800: { label: "Raise the threads from 200 to 800", patch: { threads: 800 }, on: "web", chip: "800 threads" },
  java25: { label: "Move from Java 21 to Java 25", patch: { jdk: 25 }, on: "web", chip: "Java 25" },
  pool20: { label: "Set the connection pool to 20", patch: { pool: 20 }, on: "pool", chip: "20 connections" },
  pool10: { label: "Set the connection pool to 10", patch: { pool: 10 }, on: "pool", chip: "10 connections" },
  osivOff: { label: "Turn off open-in-view", patch: { osiv: false }, on: "web", chip: "open-in-view off" },
  txShort: { label: "Call Payment outside the transaction", patch: { txScope: "short" }, on: "service", chip: "short transactions" },
  proxy: { label: "Move the @Transactional method to another bean", patch: { txCall: "proxy" }, on: "service", chip: "through the proxy" },
  rollbackAll: { label: "Roll back on every exception (rollbackFor)", patch: { rollback: "all" }, on: "service", chip: "rolls back on all" },
  auditSame: { label: "Write the audit row in the same transaction", patch: { audit: "same" }, on: "service", chip: "one transaction" },
  join: { label: "Load the orders with their items in one query", patch: { fetch: "join" }, on: "service", chip: "JOIN FETCH" },
  sync: { label: "Make the method synchronized", patch: { stock: "synchronized" }, on: "service", chip: "synchronized" },
  sql: { label: "Check and subtract the stock in one UPDATE", patch: { stock: "sql" }, on: "db", chip: "one UPDATE" },
  sorted: { label: "Always lock the items in the same order", patch: { lockOrder: "sorted" }, on: "service", chip: "sorted by ID" },
  bounded: { label: "Give the cache a maximum size", patch: { cache: "bounded" }, on: "jvm", chip: "bounded cache" },
  heap50: { label: "Give the heap 50% of the pod", patch: { heap: 50 }, on: "jvm", chip: "heap 50%" },
  heap75: { label: "Give the heap 75% of the pod", patch: { heap: 75 }, on: "jvm", chip: "heap 75%" },
  heap100: { label: "Give the heap all of the pod’s memory", patch: { heap: 100 }, on: "jvm", chip: "heap 100%" },
};

const SPECS: Record<string, CaseSpec> = {
  "n-plus-one": {
    map: "client > service > pool > db",
    hurt: { service: "51 queries per page", pool: "all 10 in use", db: "4 ms away" },
    moves: [
      ["pool20", "The queue is gone, but each page still makes 51 trips to the database, one after the other. That alone takes over 200 ms."],
      "join",
      ["virtual", "Threads didn’t run out. Each page waits for 51 answers from the database."],
    ],
  },
  "payment-in-tx": {
    map: "client > web > service > pool, payment",
    hurt: { pool: "10 in use, 0 working", payment: "takes 300 ms", web: "threads wait for a connection" },
    moves: [
      ["virtual", "Product pages are back: they only need a thread. But ten connections still sit and wait for Payment."],
      "txShort",
      "osivOff",
    ],
  },
  "pool-lock": {
    map: "client > web > service > pool",
    hurt: { service: "needs 2 connections", pool: "10 held, 10 wanted", web: "frozen for 30 s" },
    moves: [
      ["threads800", "More checkouts at once, and each holds one connection while it waits for a second. The extra threads also need so much memory that the pod restarts."],
      "auditSame",
      ["virtual", "Product pages are back. Checkouts still hold one connection and wait for a second that never comes."],
      "txShort",
    ],
  },
  "bigger-pool": {
    map: "client > web > pool > db",
    hurt: { pool: "100 connections", db: "4 cores, 100 queries" },
    moves: [
      ["virtual", "Threads are cheap now, so even more requests reach the database. That’s where the queue is."],
      ["pool20", "Much better, but 20 queries still fight over 4 cores. Waiting outside the database is cheaper than waiting inside it."],
      "pool10",
    ],
  },
  "waiting-threads": {
    map: "client > web > service > payment",
    hurt: { web: "200 threads, all waiting", payment: "takes 3.6 s" },
    moves: [
      ["threads800", "Enough threads now. But each needs its own stack, outside the heap, and the pod gets killed for using too much memory."],
      ["pool20", "The connections were never full. Every thread is waiting for Payment."],
      "virtual",
    ],
  },
  pinned: {
    map: "client > web > service > payment",
    hurt: { web: "4 carrier threads, all stuck", payment: "SDK blocks in synchronized" },
    moves: [
      ["pool20", "Nobody is waiting for a connection. The four threads that carry all the others are stuck inside synchronized."],
      "java25",
      ["heap100", "Memory was never short. Now the pod restarts as well, because Java needs room outside the heap."],
    ],
  },
  checked: {
    map: "client > service > db",
    hurt: { service: "throws a checked exception", db: "order saved anyway" },
    moves: [
      ["sync", "Nothing ran at the same time here. The exception came, and Spring committed."],
      "rollbackAll",
      ["pool20", "The database had room. It saved exactly what it was told to save."],
    ],
  },
  "self-call": {
    map: "client > service > db",
    hurt: { service: "calls this.reserve()", db: "half an order saved" },
    moves: [
      ["sync", "No two requests got in each other’s way. There is no transaction at all, so nothing can roll back."],
      ["pool20", "Connections weren’t short. Each statement is saved on its own, because no transaction was started."],
      "proxy",
    ],
  },
  oversold: {
    map: "client > service > db",
    hurt: { service: "reads “1 left” twice", db: "more sold than there were" },
    moves: [
      ["sync", "Now checkouts go one at a time, so most customers give up in the queue. In real life the second pod wouldn’t even share this lock."],
      ["virtual", "Two requests still read the same number before either of them changes it."],
      "sql",
    ],
  },
  deadlock: {
    map: "client > service > pool > db",
    hurt: { service: "A then B, B then A", db: "each waits for the other", pool: "fills up" },
    moves: [
      ["sync", "No deadlocks, but only one checkout at a time. Almost everyone gives up in the queue."],
      ["pool20", "More connections to wait with. The two carts still lock the rows in opposite order."],
      "sorted",
    ],
  },
  leak: {
    map: "client > service > jvm",
    hurt: { service: "cache never forgets", jvm: "full, then restarts" },
    moves: [
      ["heap75", "It lasts a little longer, then it dies the same way."],
      "bounded",
      ["heap100", "Now the pod is killed even sooner: the heap leaves no room for the rest of Java."],
    ],
  },
  "small-heap": {
    map: "client > service > jvm",
    hurt: { jvm: "heap: 256 MB of 1 GB", service: "waits for the collector" },
    moves: [
      ["heap100", "The collector is quiet now, but the pod is killed again and again: Java also needs memory outside the heap."],
      "heap75",
      ["virtual", "Threads weren’t short. The CPU is busy collecting garbage."],
    ],
  },
  "oom-killed": {
    map: "client > service > jvm",
    hurt: { jvm: "heap: all of 1 GB" },
    moves: [
      ["virtual", "Thread stacks are only a small part of it. The heap alone may already fill the whole pod."],
      ["pool20", "Nobody was waiting for a connection. The pod itself is being killed."],
      "heap75",
    ],
  },
  "ship-it": {
    map: "client > web > service > pool, db, payment, jvm",
    hurt: { web: "runs out of threads", service: "wrong annotations", pool: "always full", payment: "3 s slower", jvm: "too small, and leaking", db: "races and deadlocks" },
    moves: ["heap75", "bounded", "virtual", "txShort", "osivOff", "auditSame", "join", "proxy", "rollbackAll", "sql", "sorted", "java25"],
  },
};

const WHO: Record<Who, string> = { client: "Browser", web: "Tomcat threads", service: "Your code", proxy: "Spring proxy", pool: "Connection pool", db: "Database", payment: "Payment", jvm: "Memory" };
const KIND: Record<Kind, string> = { product: "Product page", orders: "Order list", checkout: "Checkout" };
const LABEL: Record<Kind, string> = { product: "Product pages that loaded", orders: "Order lists that loaded in time", checkout: "Checkouts that went right" };
/** Which kinds of request a challenge is about. The others are not drawn. */
const SHOW: Record<string, readonly Kind[]> = {
  "n-plus-one": ["orders"],
  "bigger-pool": ["orders", "product"],
  checked: ["checkout"],
  "self-call": ["checkout"],
  oversold: ["checkout"],
  leak: ["product"],
  "small-heap": ["product"],
  "oom-killed": ["product"],
  "ship-it": ["checkout", "orders", "product"],
};
const TIME = ["0 s", "60 s"] as const;

export const springCases = replayTopic<SpringSnapshot, SpringLab>({
  noun: "request",
  plural: "requests",
  nodes: WHO,
  challenges: CHALLENGES,
  specs: SPECS,
  moves: MOVES,
  make: () => new SpringLab(),
  strips(s, id) {
    const bad = new Set(s.incidents.map((i) => i.id));
    const kinds = SHOW[id] ?? ["checkout", "product"];
    return kinds.map((k) => stripOf(LABEL[k], s.kinds.flatMap((x, i) => (x === k ? [i] : [])), bad, kinds.length > 1 ? 180 : 240, TIME));
  },
  // flat or rising is the whole question in these two
  chart(s, id) {
    if (id !== "leak" && id !== "small-heap") return undefined;
    const live = s.seconds.map((x) => x.live);
    return { label: "Memory still in use after each clean-up", values: live, max: heapMb(s.config), maxLabel: `heap: ${heapMb(s.config)} MB`, now: `${Math.round(Math.max(...live))} MB at most` };
  },
  now: [
    [/p99/, (s) => fmtMs(s.metrics.p99)],
    [/answered/, (s) => pct(s.metrics.ok)],
    [/wrong data/, (s) => `${s.metrics.wrongData}`],
    [/restarts/, (s) => `${s.metrics.restarts}`],
    [/deadlocks/, (s) => `${s.metrics.deadlocks}`],
    [/GC/, (s) => pct(s.metrics.gcShare)],
    [/cache/, (s) => (s.metrics.heapGrowth ? `+${Math.round(s.metrics.heapGrowth)} MB a minute` : "steady")],
  ],
  story(s) {
    const r = s.request;
    // what took the time, then what happened, in one list by time
    const spans = r.spans.filter((x) => x.end - x.start >= 1).map((x) => ({ t: x.start, who: WHO[x.who], what: `${x.name}${x.n > 1 ? ` ×${x.n}` : ""}: ${fmtMs(x.end - x.start)}`, tone: x.wait && x.end - x.start > 300 ? ("bad" as const) : ("" as const) }));
    const steps = r.steps.map((x) => ({ t: x.t, who: WHO[x.who], what: x.label, tone: x.kind === "fail" ? ("bad" as const) : ("" as const) }));
    return {
      title: `${KIND[r.kind]} #${r.id + 1}: ${r.http ? `HTTP ${r.http}` : "no answer"} after ${fmtMs(r.latencyMs)}`,
      steps: [...spans, ...steps].sort((a, b) => a.t - b.t).map(({ t, ...x }) => ({ ...x, when: fmtMs(t) })),
    };
  },
});
