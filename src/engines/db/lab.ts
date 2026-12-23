/** The Database Lab's model: settings, traffic, challenges and what the board shows. The simulation is in ./sim.ts. */
import { groupProblems, nextProblem, type Problem } from "../problems/problems.ts";
import { DEFAULT_CONFIG, DEFAULT_FAULTS, NO_FAULTS, diagnose, simulate, type Cause, type DbConfig, type DbMetrics, type DbResult, type Diagnosis, type Faults, type IncidentType, type Kind, type Request, type Sample, type Second, type StageId, type Who } from "./sim.ts";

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

export interface DbChallengeDef {
  id: string;
  title: string;
  pattern: string;
  goal: string;
  hint: string;
  win: string;
}

export interface DbSnapshot {
  t: number;
  config: DbConfig;
  faults: Faults;
  metrics: DbMetrics;
  seconds: Second[];
  marks: DbResult["marks"];
  incidents: Array<{ id: number; kind: Kind; types: IncidentType[]; detail: string }>;
  kinds: Kind[];
  problems: Array<Problem<IncidentType, StageId>>;
  stageCounts: Partial<Record<StageId, number>>;
  request: Request;
  moment: Sample;
  diagnosis: Diagnosis | null;
  challenge: (DbChallengeDef & { instant: true; won: boolean; hold: number; failMsg: null; checks: Array<{ label: string; ok: boolean }> }) | null;
  completed: string[];
  locked: ReadonlyArray<keyof DbConfig>;
}

type Check = { label: string; test: (m: DbMetrics, c: DbConfig) => boolean };
interface ChallengeSpec extends DbChallengeDef {
  setup: Partial<DbConfig>;
  faults: Partial<Faults>;
  locked?: Array<keyof DbConfig>;
  checks: Check[];
}

/** A well-kept database. Challenges take away one thing at a time, so each isolates one lesson. */
export const SAFE: DbConfig = {
  main: "covering",
  email: "lower",
  stats: "fresh",
  paging: "keyset",
  extra: false,
  isolation: "read committed",
  retry: true,
  write: "for-update",
  report: "repeatable read",
  hotRow: "append",
  queue: "skip-locked",
  workers: 10,
  lockTimeout: true,
  concurrently: true,
  idleTimeout: true,
  vacuumEvery: 10,
};

const ok: Check = { label: "At least 99% done in time", test: (m) => m.ok >= 0.99 };
const p99 = (ms: number): Check => ({ label: `p99 under ${ms} ms`, test: (m) => m.p99 < ms });
const right: Check = { label: "No wrong data", test: (m) => m.wrongData === 0 };

const CHALLENGE_SPECS: readonly ChallengeSpec[] = [
  {
    id: "missing-index",
    title: "Ten million rows to show twenty",
    pattern: "Missing index",
    goal: "Shop owners open “my newest payments” and wait, or get an error. The table has 10 million rows. Get p99 under 100 ms.",
    hint: "The query filters by shop, sorts by date and takes 20. Which index would give it those 20 rows directly, without sorting?",
    win: "An index on (shop_id, created_at) keeps each shop’s payments together, newest at one end. The database goes to that spot and reads 20 entries. With shop_id alone it finds the shop, but still has to fetch and sort all of its payments.",
    setup: { main: "none" },
    faults: { lists: 20 },
    checks: [p99(100), ok],
  },
  {
    id: "column-order",
    title: "Slow only for small shops",
    pattern: "Column order",
    goal: "There’s an index on both columns, and big shops are happy. The smallest shops, with a few hundred payments, wait two seconds. Fix it for everyone.",
    hint: "The index is sorted by date first. How far must the database walk to find 20 payments of a shop that sells twice a day?",
    win: "Columns compared with = go first, then the one you sort by or compare with a range. With the date first, a small shop’s rows are scattered over the whole index: a million entries for 20 rows. A big shop hides the problem, because one of its payments is never far away.",
    setup: { main: "date-shop" },
    faults: { lists: 70 },
    checks: [p99(100), ok],
  },
  {
    id: "function",
    title: "The index nobody uses",
    pattern: "Function on a column",
    goal: "Login looks up a customer by e-mail. There’s an index on email, and the database reads the whole table anyway. At 60 logins a second everything is slow.",
    hint: "The query says lower(email). What is the index sorted by?",
    win: "An index only helps when the query asks for exactly what it stores. lower(email), created_at::date and id::text all hide the column from it. Create an index on the expression, or store the value in the form you search for. The same happens with LIKE '%text' and with a parameter of the wrong type.",
    setup: { email: "plain" },
    faults: { logins: 60 },
    checks: [p99(100), ok],
  },
  {
    id: "covering",
    title: "The right index, and still slow",
    pattern: "Covering index",
    goal: "The home page adds up each shop’s payments of this month. The index is right: (shop_id, created_at). It’s still slow for bigger shops. Get p99 under 100 ms.",
    hint: "The index knows which payments belong to the month. Where is the amount?",
    win: "For every entry in the index, the database fetched one page of the table, just to read the amount. INCLUDE (amount) puts it into the index: an index-only scan. It works while vacuum keeps the visibility map up to date. In EXPLAIN, look for “Heap Fetches: 0”.",
    setup: { main: "shop-date" },
    faults: { totals: 40 },
    checks: [p99(100), ok],
  },
  {
    id: "stale-stats",
    title: "Fast yesterday, cancelled today",
    pattern: "Wrong estimate",
    goal: "Settlement joins today’s payments with their customers. It took 0.2 s yesterday. Today every run is cancelled after 2 s. Nobody changed the code.",
    hint: "Open a failed run and compare two numbers in its plan: the rows the planner expected, and the rows that came.",
    win: "The planner chose a nested loop because its statistics said: 1 new payment today. 80,000 came with this morning’s import. ANALYZE updates the statistics, and the planner switches to a hash join. Autovacuum does this by itself only after about 10% of the table has changed, so run ANALYZE after a big import.",
    setup: { stats: "stale" },
    faults: { settlements: 1 },
    checks: [{ label: "No query cancelled", test: (m) => m.failed === 0 }, ok],
  },
  {
    id: "deep-page",
    title: "Page 900",
    pattern: "OFFSET paging",
    goal: "Big shops export their payments, 100 rows per call. The first pages take 3 ms, the last ones often fail, and they slow everyone down. Fix it.",
    hint: "OFFSET 89,900 LIMIT 100. How many rows does the database read, and how many does it send?",
    win: "OFFSET reads all the rows it skips. Keyset paging remembers the last row and asks for WHERE (created_at, id) < (?, ?), so page 900 costs the same as page 1. The id makes sure that rows with the same date aren’t skipped. You can’t jump to page 57 any more, but nobody does that in an export.",
    setup: { paging: "offset" },
    faults: { exports: 6 },
    checks: [p99(100), ok],
  },
  {
    id: "too-many",
    title: "An index for every wish",
    pattern: "Cost of indexes",
    goal: "Over the years, someone added an index for every report. Now the bank’s import can’t keep up, and payments are slow as well. Reads are fine. Get p99 under 200 ms.",
    hint: "One new payment is one row in the table. How many places must be written?",
    win: "Every index makes each INSERT dearer, takes space and memory, and gets in vacuum’s way. pg_stat_user_indexes shows idx_scan: how often an index was used. Drop the ones at 0, but check the replicas too, and keep unique ones. An index on (a, b) also does the work of an index on (a).",
    setup: { extra: true },
    faults: { imports: 17 },
    checks: [p99(200), ok],
  },
  {
    id: "retry",
    title: "The safe setting that shows errors",
    pattern: "Serialization failure",
    goal: "To stop lost money, the team moved payments to REPEATABLE READ. The balances are right now, but one payment in six fails with “could not serialize access”. Keep the data right and get rid of the errors.",
    hint: "The database cancelled the transaction on purpose. What happens if the app simply runs it again?",
    win: "In PostgreSQL, REPEATABLE READ and SERIALIZABLE don’t wait and hope: they cancel the transaction that would do harm, with SQLSTATE 40001. The app must run it again from the start, including the read. In Spring, put @Retryable outside @Transactional. Anything outside the database, such as an e-mail, must wait until after the commit.",
    setup: { isolation: "repeatable read", write: "read-write", retry: false },
    faults: { payments: 40, doubleTaps: 0.2 },
    checks: [ok, right],
  },
  {
    id: "write-skew",
    title: "Two checks passed, one rule broken",
    pattern: "Write skew",
    goal: "A family has two accounts. One may go below zero, as long as both together don’t. Every withdrawal checks that. Still, some families are at minus 60. Stop it.",
    hint: "Two withdrawals at once, from different accounts. Which row do they both change?",
    win: "None, and that’s the trap: a conflict on one row is easy to see, but these two only read each other’s rows. REPEATABLE READ doesn’t notice, and neither does a clever UPDATE. Lock everything the decision depends on with FOR UPDATE, or use SERIALIZABLE with a retry. Other examples: two doctors both going off call, one room booked twice.",
    setup: { write: "read-write" },
    faults: { withdrawals: 20, pairs: 0.3 },
    checks: [right, ok],
  },
  {
    id: "report",
    title: "The report that never adds up",
    pattern: "Read consistency",
    goal: "Every ten seconds a report compares the sum of all wallets with the sum of all payments. They never match. The auditors ask where the money went. No money is missing.",
    hint: "The two sums are two queries, half a second apart. What happened in between?",
    win: "In READ COMMITTED, the default, each query sees the latest committed data at that moment. In REPEATABLE READ, the whole transaction sees one snapshot, taken at its first query. For a read-only report that costs nothing: no locks, no errors, no waiting. Just don’t keep it open for hours, because vacuum has to wait for it.",
    setup: { report: "read committed" },
    faults: { reports: true },
    checks: [{ label: "Every report adds up", test: (m) => m.reports === 0 }],
  },
  {
    id: "queue",
    title: "Ten workers, one works",
    pattern: "SKIP LOCKED",
    goal: "Jobs wait in a table, and ten workers take them. 100 jobs arrive a second, each takes 40 ms, so ten workers should be plenty. But the queue grows and grows.",
    hint: "All ten run the same query: the first job that is still NEW, FOR UPDATE. What do they do when one of them has it?",
    win: "FOR UPDATE makes the others wait for the same row. FOR UPDATE SKIP LOCKED makes them take the next one. If a worker crashes, its lock is gone and the job is free again. Many teams run a queue like this in PostgreSQL before they need Kafka. The outbox relay is the same pattern.",
    setup: { queue: "for-update" },
    faults: { jobs: 100 },
    checks: [ok],
  },
  {
    id: "hot-row",
    title: "One row that everybody wants",
    pattern: "Hot row",
    goal: "One shop has a big sale: 72 of 90 payments a second go to it. Each payment also adds to the shop’s running total. The CPU is at 1%, and payments are timing out.",
    hint: "How long does one payment keep the shop’s row locked? How many of those fit into a second?",
    win: "The lock was held for about 20 ms, from the UPDATE to the COMMIT. That’s 50 payments a second at most, on any machine. Write one row per payment and add them up later: inserts don’t wait for each other. If you need the total at once, change it last, or split it into 16 rows. Accounting systems have always worked with entries, not totals.",
    setup: { hotRow: "early" },
    faults: { payments: 90, hot: 0.8 },
    checks: [ok, p99(200)],
  },
  {
    id: "bloat",
    title: "The table full of nothing",
    pattern: "Vacuum and long transactions",
    goal: "The job table never has more than a few hundred live rows. But finding the next job gets slower every second, until the workers can’t keep up. Vacuum runs every ten seconds and removes nothing.",
    hint: "An UPDATE writes a new version of the row and leaves the old one behind. When may the database throw the old one away?",
    win: "Only when no open transaction could still see it. One session left open with BEGIN holds back the clean-up for the whole database, however often vacuum runs. End such sessions automatically, watch the oldest transaction in pg_stat_activity, and don’t call other services inside a transaction. If the table is already huge, REPACK (from version 19) or pg_repack shrinks it.",
    setup: { idleTimeout: false },
    faults: { jobs: 60, churn: 1500, idleTx: true },
    checks: [ok],
  },
  {
    id: "release",
    title: "A 5 ms change that stopped the site",
    pattern: "Migrations and locks",
    goal: "At 20 s, a release adds a column to payments. At 40 s, it builds an index. Both are harmless on the test system. In production, the site stops twice. Make the release invisible.",
    hint: "Someone runs a long query at that moment. ALTER TABLE has to wait for it. And who has to wait for ALTER TABLE?",
    win: "Locks are first come, first served. A waiting ALTER TABLE blocks everyone behind it, even plain reads. lock_timeout makes it give up and try again later. CREATE INDEX blocks writes, and CONCURRENTLY doesn’t. It can’t run inside a transaction, and if it fails it leaves an invalid index that you have to drop. In Flyway, give it a script of its own.",
    setup: { lockTimeout: false, concurrently: false },
    faults: { release: true },
    checks: [ok, { label: "Nobody waits over 500 ms for a lock", test: (m) => m.lockMax < 500 }],
  },
  {
    id: "ship-it",
    title: "Ship it",
    pattern: "Everything at once",
    goal: "All of it on one database: slow queries, a queue, reports, a hot shop, families, a forgotten transaction and a release. Make it hold, with the data right.",
    hint: "Begin with whatever uses the cores. While they’re full, everything else looks broken too.",
    win: "Read less, lock less and for a shorter time, and close transactions. When something is slow, ask first: is it working, or waiting? EXPLAIN answers the first, pg_locks the second. That order saves you most of the guessing.",
    setup: { ...DEFAULT_CONFIG },
    faults: { ...DEFAULT_FAULTS },
    checks: [ok, p99(300), right],
  },
];

export const CHALLENGES: ReadonlyArray<DbChallengeDef> = CHALLENGE_SPECS.map(({ id, title, pattern, goal, hint, win }) => ({ id, title, pattern, goal, hint, win }));

const WHO_STAGE: Record<Who, StageId> = { app: "app", db: "table", lock: "locks", core: "planner" };
const total = (m: DbMetrics): number => m.failed + m.slow + m.late + m.wrongData;

/* ------------------------------------------------------------------ the lab */
export class DbLab {
  private t = 0;
  private cfg: DbConfig = { ...DEFAULT_CONFIG };
  private faults: Faults = { ...DEFAULT_FAULTS };
  private result: DbResult;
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
  private incidents: DbSnapshot["incidents"] = [];
  private kinds: DbSnapshot["kinds"] = [];
  private stageCounts: DbSnapshot["stageCounts"] = {};

  constructor() {
    this.result = simulate(this.cfg, this.faults);
    this.derive();
    this.selected = this.nextClean() ?? 0;
    this.log("Loaded: the database of a payment company that grew too fast, and 60 seconds of traffic.", "info");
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

  snapshot(): DbSnapshot {
    const { requests, metrics, seconds, samples, marks } = this.result;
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
      marks,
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
  configure(patch: Partial<DbConfig>): string | null {
    const locked = this.challenge?.locked ?? [];
    if ((Object.keys(patch) as Array<keyof DbConfig>).some((k) => locked.includes(k) && patch[k] !== this.cfg[k])) return "This challenge keeps that setting fixed.";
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
    let from: StageId = "app";
    const r = this.result.requests[this.selected];
    for (const s of r.spans.slice(0, 16)) {
      const to = WHO_STAGE[s.who];
      if (to === from) continue;
      this.scheduled.push({ at, flow: { from, to, color: s.wait ? "var(--warn)" : "var(--accent)" } });
      from = to;
      at += 0.3;
    }
    if (from !== "app") this.scheduled.push({ at, flow: { from, to: "app", color: r.incidents.length ? "var(--bad)" : "var(--ok)" } });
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

  /** One that went well, of the same kind when there is one. */
  nextClean(): number | null {
    return this.clean(this.result.requests[this.selected]?.kind) ?? this.clean(null);
  }
  private clean(kind: Kind | null): number | null {
    const list = this.result.requests;
    for (let k = 1; k <= list.length; k++) {
      const r = list[(this.selected + k) % list.length];
      if (!r.incidents.length && (!kind || r.kind === kind)) return r.id;
    }
    return null;
  }

  loadPreset(p: "naive" | "safe"): void {
    this.challenge = null;
    this.wonCurrent = false;
    this.cfg = p === "naive" ? { ...DEFAULT_CONFIG } : { ...SAFE };
    this.faults = { ...DEFAULT_FAULTS };
    this.log(p === "naive" ? "Reset to the neglected database." : "Loaded a well-kept database.", "info");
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
