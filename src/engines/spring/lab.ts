/**
 * Spring Lab model: wraps the simulation for the lab UI (shared lab shell contract): settings and traffic, the selected
 * request (its trace and diagnosis), and the challenges.
 */
import { groupProblems, nextProblem, type Problem } from "../problems/problems.ts";
import { DEFAULT_CONFIG, DEFAULT_FAULTS, NO_FAULTS, diagnose, simulate, type Cause, type Diagnosis, type Faults, type IncidentType, type Request, type Sample, type SpringConfig, type SpringMetrics, type SpringResult, type StageId, type Who } from "./sim.ts";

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

export interface SpringChallengeDef {
  id: string;
  title: string;
  pattern: string;
  goal: string;
  hint: string;
  win: string;
}

export interface SpringChallengeStatus extends SpringChallengeDef {
  instant: boolean;
  won: boolean;
  hold: number;
  failMsg: string | null;
  checks: Array<{ label: string; ok: boolean }>;
}

export interface SpringSnapshot {
  t: number;
  config: SpringConfig;
  faults: Faults;
  metrics: SpringMetrics;
  seconds: SpringResult["seconds"];
  crashes: SpringResult["crashes"];
  window: SpringResult["window"];
  incidents: Array<{ id: number; kind: Request["kind"]; types: IncidentType[]; detail: string }>;
  /** What each request asked for, by id. */
  kinds: ReadonlyArray<Request["kind"]>;
  /** The different things that went wrong, most common first. */
  problems: Array<Problem<IncidentType, StageId>>;
  stageCounts: Partial<Record<StageId, number>>;
  request: Request;
  /** The whole service half-way through the selected request. */
  moment: Sample;
  diagnosis: Diagnosis | null;
  challenge: SpringChallengeStatus | null;
  completed: string[];
  locked: Array<keyof SpringConfig>;
}

type Check = { label: string; test: (m: SpringMetrics, c: SpringConfig) => boolean };

interface ChallengeSpec extends SpringChallengeDef {
  setup: Partial<SpringConfig>;
  faults: Partial<Faults>;
  locked?: Array<keyof SpringConfig>;
  checks: Check[];
}

/** A well-built service. Challenges switch off one protection at a time, so each isolates one lesson. */
export const SAFE: SpringConfig = {
  threads: 200,
  jdk: 25,
  pool: 10,
  osiv: false,
  txScope: "short",
  txCall: "proxy",
  rollback: "all",
  audit: "same",
  fetch: "join",
  stock: "sql",
  lockOrder: "sorted",
  cache: "bounded",
  heap: 75,
};

const ok = (min: number): Check => ({ label: `At least ${min * 100}% of requests answered`, test: (m) => m.ok >= min });
const p99 = (ms: number): Check => ({ label: `p99 under ${ms} ms`, test: (m) => m.p99 < ms });
const right: Check = { label: "No wrong data", test: (m) => m.wrongData === 0 };
const noRestart: Check = { label: "No restarts", test: (m) => m.restarts === 0 };

const CHALLENGE_SPECS: readonly ChallengeSpec[] = [
  {
    id: "n-plus-one",
    title: "51 queries for one page",
    pattern: "N+1 queries",
    goal: "The order list is fast on a laptop and slow in production, where the database is 4 ms away. Get p99 under 200 ms.",
    hint: "Open one of the failed requests and look at what it did. How many queries does it run, and what does each one wait for?",
    win: "One query for 50 orders, then one per order for its items: 51 round trips, and the connection is held the whole time. JOIN FETCH or @EntityGraph loads it in one. EAGER doesn’t fix it: with a JPQL query it still sends the extra queries. For several collections, or with paging, use @BatchSize instead.",
    setup: { fetch: "lazy" },
    faults: { lists: 46, dbRttMs: 4 },
    checks: [p99(200), ok(0.99)],
  },
  {
    id: "payment-in-tx",
    title: "Ten connections, and nobody uses them",
    pattern: "Remote call in a transaction",
    goal: "Every page that needs the database is down, but the database’s CPU is at 5%. The DBA won’t give you more connections. Get 99% of requests answered.",
    hint: "What does each connection do during the 300 ms that Payment takes? After your first fix, look again: something else still holds on to it.",
    win: "A transaction owns its connection until it ends. 10 connections ÷ 0.3 s is about 33 checkouts a second, however fast the database is. So: a short transaction, the call, another short transaction. And open-in-view, on by default, keeps the connection until the response is sent, so it had to go too.",
    setup: { txScope: "whole", osiv: true },
    faults: { checkouts: 40 },
    locked: ["pool"],
    checks: [ok(0.99), p99(200)],
  },
  {
    id: "pool-lock",
    title: "The pool that locks itself",
    pattern: "REQUIRES_NEW",
    goal: "Someone added an audit row to checkout, in its own transaction. At peak time the whole app freezes for 30 s, product pages included. Fix it.",
    hint: "How many connections does one checkout need at the same moment? What if ten checkouts each hold their first one?",
    win: "REQUIRES_NEW keeps the outer connection and asks for a second. Ten checkouts hold ten connections and all wait for the eleventh: a deadlock that ends only with Hikari’s 30 s timeout. Spring’s own docs warn about it. Write the row in the same transaction, or after the commit. A shorter transaction makes it rare, not impossible.",
    setup: { txScope: "whole", audit: "requires-new" },
    faults: { checkouts: 18 },
    locked: ["pool"],
    checks: [ok(0.99), right],
  },
  {
    id: "bigger-pool",
    title: "A bigger pool made it slower",
    pattern: "Pool sizing",
    goal: "To get through the evening rush, the team raised the pool from 10 to 100. Now the rush takes the app down, and it doesn’t recover. The queries are already good.",
    hint: `The database has 4 cores. What do 100 queries at once do to each other?`,
    win: "4 cores can work on 4 queries. With 100 at once they switch back and forth and compete for memory and locks, so each gets slower. HikariCP’s starting point is cores × 2 + disks: about 10 here. A small pool with a short queue is faster than a big one. Remember to count every pod: 10 pods × 20 connections is 200.",
    setup: { pool: 100 },
    faults: { lists: 105, listMs: 16, burst: 1.4 },
    checks: [ok(0.99), p99(500)],
  },
  {
    id: "waiting-threads",
    title: "200 threads, all waiting",
    pattern: "Virtual threads",
    goal: "During a sale the bank asks for 3-D Secure, so Payment takes 3.6 s. That’s allowed. But 200 threads are gone, and product pages are down. Get every page back.",
    hint: "75 checkouts a second × 3.6 s: how many are waiting at once?",
    win: "Little’s law: 75 × 3.6 ≈ 270 requests at once, and there are 200 threads. Virtual threads make waiting cheap, so they fit this kind of service. 800 platform threads would do as well, if their stacks fitted in the pod. Virtual threads don’t make anything faster, and they no longer limit how much you send to others: the pool, or a bulkhead, has to.",
    setup: { threads: 200 },
    faults: { checkouts: 75, paymentSlowMs: 3300 },
    checks: [ok(0.99), noRestart],
  },
  {
    id: "pinned",
    title: "Virtual threads made it worse",
    pattern: "Pinning",
    goal: "The team switched on virtual threads, and the app got much slower with almost no CPU in use. An old payment SDK is involved. Keep virtual threads and fix it.",
    hint: "A virtual thread runs on one of 4 carrier threads and lets go of it when it waits. When can’t it let go?",
    win: "On Java 21 to 23, blocking inside synchronized pins the virtual thread to its carrier. Four payments at once, and the app stands still. Java 24 fixed that (JEP 491), and 25 is the LTS with the fix. If you can’t upgrade: a ReentrantLock in your own code, or a small platform pool for that SDK. Native calls still pin.",
    setup: { threads: "virtual", jdk: 21 },
    faults: { legacySdk: true },
    locked: ["threads"],
    checks: [ok(0.99), p99(200)],
  },
  {
    id: "checked",
    title: "The exception that didn’t roll back",
    pattern: "Rollback rules",
    goal: "When an item is sold out, checkout throws OutOfStockException and the customer sees “sold out”. But the order is in the database anyway, and support gets the calls. Fix it.",
    hint: "OutOfStockException extends Exception, not RuntimeException. What does Spring do with that?",
    win: "By default Spring commits when a checked exception leaves the method. That comes from EJB and surprises everyone. Use rollbackFor = Exception.class, make your exceptions unchecked, or set rollbackOn = ALL_EXCEPTIONS once for the app. Its cousin: catch the exception inside the method, and Spring never sees it, so it commits too.",
    setup: { rollback: "runtime" },
    faults: { soldOut: 0.05 },
    checks: [right],
  },
  {
    id: "self-call",
    title: "The annotation that did nothing",
    pattern: "Self-invocation",
    goal: "The rollback rule is right, @Transactional is on the method, and half-made orders are still saved. Find out why.",
    hint: "Who starts the transaction? Follow the call: controller, then placeOrder(), then this.reserve().",
    win: "Spring wraps the bean in a proxy, and the proxy opens the transaction. this.reserve() never leaves the object, so nothing opens. The same goes for @Async, @Cacheable, @Retryable and @PreAuthorize. Move the method to another bean, or use a TransactionTemplate.",
    setup: { txCall: "self" },
    faults: { soldOut: 0.05, declines: 0.04 },
    checks: [right],
  },
  {
    id: "oversold",
    title: "The last ticket, sold twice",
    pattern: "Lost update",
    goal: "There are 250 tickets, and more than 250 people have one. The code checks the stock before it sells. The app runs in two pods. Stop it.",
    hint: "Two requests read “1 left” in the same millisecond. Who could make sure that only one of them wins, in both pods?",
    win: "Check and change must be one step. A single UPDATE … WHERE qty > 0 lets the database do both under its row lock, for every pod. synchronized fails twice: it’s released before the commit, and other pods don’t have it. For bigger changes use @Version (optimistic, retry on conflict) or SELECT … FOR UPDATE.",
    setup: { stock: "read-write" },
    faults: { sale: 0.6, saleStock: 250, secondPod: true },
    checks: [right, ok(0.99)],
  },
  {
    id: "deadlock",
    title: "Two carts, opposite order",
    pattern: "Deadlock",
    goal: "Two items are on sale, and many people buy both. Now and then checkout stops for a second, and then for everyone. The log says “deadlock detected”. Fix it.",
    hint: "One cart has A, then B. The other has B, then A. Which row does each one lock first?",
    win: "A deadlock needs a circle. If everyone locks in the same order, there can’t be one. Keep transactions short as well, and retry the one the database cancels: it’s a temporary error. In Java the same rule holds for two locks, but there nobody cancels: find it with jcmd <pid> Thread.print.",
    setup: { lockOrder: "as-is" },
    faults: { sale: 0.4 },
    checks: [{ label: "No deadlocks", test: (m) => m.deadlocks === 0 }, ok(0.99)],
  },
  {
    id: "leak",
    title: "It dies every hour",
    pattern: "Memory leak",
    goal: "The pod runs out of memory again and again. The team doubled the heap, and now it takes twice as long to die. Stop it for good.",
    hint: "Look at the memory chart. After each clean-up, is the line flat, or does it rise?",
    win: "Memory left after GC that keeps rising is a leak: something holds on to objects forever. Usually it’s a static map used as a cache, a ThreadLocal that’s never cleared, or listeners. Take a heap dump, open it in Eclipse MAT and look at the biggest retained set. A cache needs a maximum size and an expiry.",
    setup: { cache: "unbounded", heap: 50 },
    faults: { products: 50 },
    checks: [{ label: "The cache stops growing", test: (m) => m.heapGrowth === 0 }, noRestart],
  },
  {
    id: "small-heap",
    title: "Leak, or just too small?",
    pattern: "Heap sizing",
    goal: "The app is slow and burns CPU, and the profiler shows mostly GC. The pod has 1 GB. Someone says “memory leak”. Are they right? Get GC under 5%.",
    hint: "Look at the memory chart: does the line rise, or is it flat? Then look at how much of the 1 GB Java may use.",
    win: "Flat after GC means no leak: the app really needs that much, and the heap is too small. Without a setting, Java takes a quarter of the container, here 256 MB of the 1 GB you pay for. MaxRAMPercentage=75 is a common starting point.",
    setup: { heap: 25 },
    faults: { products: 90, catalogMb: 86 },
    checks: [{ label: "Less than 5% of time in GC", test: (m) => m.gcShare < 0.05 }, noRestart, ok(0.99)],
  },
  {
    id: "oom-killed",
    title: "Killed without a stack trace",
    pattern: "Container memory",
    goal: "To be safe, someone gave the heap all of the pod’s 1 GB. Now it restarts every few seconds, with no Java error: only “OOMKilled, exit code 137”. Fix it.",
    hint: "What else does a Java process keep in memory, besides the heap?",
    win: "The limit counts the whole process: heap, plus metaspace, compiled code, thread stacks, buffers and the collector itself. An OutOfMemoryError comes from Java, leaves a message and can write a heap dump. OOMKilled comes from the kernel and leaves nothing. Leave about 25% free.",
    setup: { heap: 100 },
    faults: {},
    checks: [noRestart, { label: "Less than 5% of time in GC", test: (m) => m.gcShare < 0.05 }],
  },
  {
    id: "ship-it",
    title: "Ship it",
    pattern: "Everything at once",
    goal: "A sale, a slow Payment, sold-out items, declined cards, two pods. Start from the code as someone wrote it on a Friday, and make it hold.",
    hint: "Work from what goes wrong now. Get it to stay up first, then make the data right.",
    win: "Borrow late, give back early: threads, connections, locks and memory. Let the database settle who was first. And know what each annotation really does. That’s most of what a senior Spring interview is about.",
    setup: { ...DEFAULT_CONFIG },
    faults: { ...DEFAULT_FAULTS, checkouts: 75, lists: 40, paymentSlowMs: 3000, sale: 0.3, saleStock: 600 },
    checks: [ok(0.99), p99(300), right, noRestart],
  },
];

export const CHALLENGES: ReadonlyArray<SpringChallengeDef> = CHALLENGE_SPECS.map(({ id, title, pattern, goal, hint, win }) => ({ id, title, pattern, goal, hint, win }));

const WHO_STAGE: Record<Who, StageId> = { client: "web", web: "web", service: "proxy", proxy: "proxy", pool: "pool", db: "db", payment: "payment", jvm: "heap" };
const total = (m: SpringMetrics): number => m.failed + m.slow + m.wrongData;

/* ------------------------------------------------------------------ the lab */
export class SpringLab {
  private t = 0;
  private cfg: SpringConfig = { ...DEFAULT_CONFIG };
  private faults: Faults = { ...DEFAULT_FAULTS };
  private result: SpringResult;
  private selected = 0;
  private events: LabEvent[] = [];
  private flows: LabFlow[] = [];
  private scheduled: Array<{ at: number; flow: LabFlow }> = [];
  private challenge: ChallengeSpec | null = null;
  private done = new Set<string>();
  private wonCurrent = false;
  private version = 0;
  private grouped: { of: unknown; list: Array<Problem<IncidentType, StageId>> } = { of: null, list: [] };
  /** Derived once per replay: snapshots are taken many times a second. */
  private incidents: SpringSnapshot["incidents"] = [];
  private kinds: SpringSnapshot["kinds"] = [];
  private stageCounts: SpringSnapshot["stageCounts"] = {};

  constructor() {
    this.result = simulate(this.cfg, this.faults);
    this.derive();
    this.selected = this.result.requests.find((r) => r.kind === "checkout" && !r.incidents.length)?.id ?? 0;
    this.log("Loaded: a Spring Boot service as someone wrote it in a hurry, and 60 seconds of traffic.", "info");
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

  snapshot(): SpringSnapshot {
    const { requests, metrics, seconds, samples, crashes, window } = this.result;
    const request = requests[this.selected] ?? requests[0];
    const spec = this.challenge;
    const locked = spec?.locked ?? [];
    const first = request.incidents[0];
    return {
      t: this.t,
      config: { ...this.cfg },
      faults: { ...this.faults },
      metrics,
      seconds,
      crashes,
      window,
      incidents: this.incidents,
      kinds: this.kinds,
      problems: this.problems(),
      stageCounts: this.stageCounts,
      request,
      moment: samples[Math.min(samples.length - 1, Math.ceil((request.at + request.latencyMs / 2) / 250))],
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
  configure(patch: Partial<SpringConfig>): string | null {
    const locked = this.challenge?.locked ?? [];
    if ((Object.keys(patch) as Array<keyof SpringConfig>).some((k) => locked.includes(k) && patch[k] !== this.cfg[k])) return "This challenge keeps that setting fixed.";
    this.cfg = { ...this.cfg, ...patch };
    this.recompute();
    return null;
  }

  setFaults(patch: Partial<Faults>): void {
    this.faults = { ...this.faults, ...patch };
    this.recompute();
  }

  /** Select a request to inspect; animates it through the board. */
  select(id: number): void {
    this.selected = Math.max(0, Math.min(this.result.requests.length - 1, id));
    this.version++;
    this.scheduled = [];
    let at = this.t;
    let from: StageId = "web";
    const r = this.result.requests[this.selected];
    for (const s of r.spans.slice(0, 16)) {
      const to = WHO_STAGE[s.who];
      if (to === from) continue;
      this.scheduled.push({ at, flow: { from, to, color: s.wait ? "var(--warn)" : "var(--accent)" } });
      from = to;
      at += 0.3;
    }
    if (from !== "web") this.scheduled.push({ at, flow: { from, to: "web", color: r.incidents.length ? "var(--bad)" : "var(--ok)" } });
  }

  /** The next different problem, so nobody has to click through hundreds that look the same. */
  nextIncident(): number | null {
    return nextProblem(this.problems(), this.selected);
  }

  /** Grouped once per replay: snapshots are taken many times a second. */
  private problems(): Array<Problem<IncidentType, StageId>> {
    if (this.grouped.of !== this.result) {
      const hits = this.result.requests.flatMap(({ id, incidents: [i] }) => {
        if (!i) return [];
        const d = diagnose(i, this.cfg, this.challenge?.locked);
        return [{ id, type: i.type, stage: d.stage, fixable: !!d.key }];
      });
      this.grouped = { of: this.result, list: groupProblems(hits) };
    }
    return this.grouped.list;
  }

  nextClean(): number | null {
    const list = this.result.requests;
    for (let k = 1; k <= list.length; k++) {
      const r = list[(this.selected + k) % list.length];
      if (!r.incidents.length && r.kind === "checkout") return r.id;
    }
    return null;
  }

  loadPreset(p: "naive" | "safe"): void {
    this.challenge = null;
    this.wonCurrent = false;
    this.cfg = p === "naive" ? { ...DEFAULT_CONFIG } : { ...SAFE };
    this.faults = { ...DEFAULT_FAULTS };
    this.log(p === "naive" ? "Reset to the hurried version." : "Loaded a well-built service.", "info");
    this.recompute();
  }

  /* ---------------- challenges ---------------- */
  startChallenge(id: string): void {
    const spec = CHALLENGE_SPECS.find((c) => c.id === id);
    if (!spec) return;
    this.challenge = spec;
    this.wonCurrent = false;
    this.cfg = { ...SAFE, ...spec.setup };
    this.faults = { ...NO_FAULTS, ...spec.faults };
    this.log(`Challenge: ${spec.title}`, "info");
    this.recompute();
    // open a typical incident, not whichever came first
    const counts = new Map<Cause, number>();
    const hit = this.result.requests.filter((r) => r.incidents.length);
    this.kinds = this.result.requests.map((r) => r.kind);
    for (const r of hit) counts.set(r.incidents[0].cause, (counts.get(r.incidents[0].cause) ?? 0) + 1);
    const typical = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    const first = hit.find((r) => r.incidents[0].cause === typical && !r.incidents[0].via) ?? hit.find((r) => r.incidents[0].cause === typical);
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
    this.derive();
    this.selected = Math.min(this.selected, this.result.requests.length - 1);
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

  private derive(): void {
    const hit = this.result.requests.filter((r) => r.incidents.length);
    this.kinds = this.result.requests.map((r) => r.kind);
    this.incidents = hit.map((r) => ({ id: r.id, kind: r.kind, types: r.incidents.map((i) => i.type), detail: r.incidents[0].detail }));
    const stageOf = new Map<Cause, StageId>();
    this.stageCounts = {};
    for (const r of hit) for (const i of r.incidents) {
      let st = stageOf.get(i.cause);
      if (!st) stageOf.set(i.cause, (st = diagnose(i, this.cfg).stage));
      this.stageCounts[st] = (this.stageCounts[st] ?? 0) + 1;
    }
  }

  private log(msg: string, level: LabEvent["level"]): void {
    this.events.push({ t: this.t, msg, level });
  }
}
