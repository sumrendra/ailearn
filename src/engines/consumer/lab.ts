/** The Consumer Lab's model: settings, faults, challenges and what the board shows. The simulation is in ./sim.ts. */
import { groupProblems, nextProblem, type Problem } from "../problems/problems.ts";
import { DEFAULT_CONFIG, DEFAULT_FAULTS, NO_FAULTS, diagnose, simulate, type Bin, type Cause, type Diagnosis, type Faults, type IncidentType, type Payment, type PipeConfig, type PipeMetrics, type PipeResult, type Segment, type StageId, type Who } from "./sim.ts";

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

export interface PipeChallengeDef {
  id: string;
  title: string;
  pattern: string;
  goal: string;
  hint: string;
  win: string;
}

export interface PipeSnapshot {
  t: number;
  config: PipeConfig;
  faults: Faults;
  metrics: PipeMetrics;
  bins: Bin[];
  instances: Segment[][];
  marks: PipeResult["marks"];
  refused: boolean;
  incidents: Array<{ id: number; at: number; types: IncidentType[]; detail: string }>;
  problems: Array<Problem<IncidentType, StageId>>;
  stageCounts: Partial<Record<StageId, number>>;
  payment: Payment;
  diagnosis: Diagnosis | null;
  challenge: (PipeChallengeDef & { instant: true; won: boolean; hold: number; failMsg: null; checks: Array<{ label: string; ok: boolean }> }) | null;
  completed: string[];
  locked: ReadonlyArray<keyof PipeConfig>;
}

type Check = { label: string; test: (m: PipeMetrics, c: PipeConfig) => boolean };
interface ChallengeSpec extends PipeChallengeDef {
  setup: Partial<PipeConfig>;
  faults: Partial<Faults>;
  locked?: Array<keyof PipeConfig>;
  checks: Check[];
}

/** A careful consumer. Challenges take away one thing at a time, so each isolates one lesson. */
export const SAFE: PipeConfig = {
  consumers: 6,
  mode: "consumer",
  assign: "new",
  staticId: true,
  pollRecords: 50,
  pollInterval: 5,
  commit: "after",
  write: "each",
  dedup: true,
  bad: "dlt",
  retry: "wait",
  output: "tx",
  reader: "committed",
  compat: "full",
  change: "replace",
};

const lost: Check = { label: "No payment is lost", test: (m) => m.lost === 0 };
const twice: Check = { label: "Nothing is booked twice", test: (m) => m.twice === 0 };
const onTime: Check = { label: "Nobody waits over a minute", test: (m) => m.late === 0 && m.waiting === 0 };

const CHALLENGE_SPECS: readonly ChallengeSpec[] = [
  {
    id: "commit",
    title: "Lost when an instance dies",
    pattern: "When to commit",
    goal: "Now and then an instance dies and comes back. Each time a few payments are never booked, and nobody gets an error. Every payment must be booked exactly once.",
    hint: "The offset says how far the group is. When is it saved: before the work, or after it? And what does a crash do in each case?",
    win: "Commit before the work, and a crash loses payments. Commit after it, and a crash repeats them. Kafka gives you no third choice, so take the repeat and make it harmless: store the payment’s ID in the same database transaction. That’s “zero data loss” in one sentence: at least once, plus a consumer that can take the same thing twice.",
    setup: { consumers: 3, pollRecords: 500, commit: "before", dedup: false },
    faults: { rate: 8.5, dbMs: 300, crash: true },
    checks: [lost, twice],
  },
  {
    id: "poll-limit",
    title: "The same payments, again and again",
    pattern: "max.poll.interval.ms",
    goal: "2,700 payments wait after a night of maintenance. All six instances are busy, and each payment takes 0.9 s. But after 20 minutes even more are waiting than before.",
    hint: "One poll can bring 500 payments. How long do they take, and how long does the group wait for the next poll?",
    win: "500 payments × 0.9 s is over seven minutes. After five without a poll, the group takes the instance for stuck and gives its partition away. Its commit is refused, and the next one starts again. Heartbeats don’t help: they come from another thread. Poll fewer records, or allow more time. It strikes just when you have a backlog.",
    setup: { pollRecords: 500, staticId: false },
    faults: { rate: 3, partnerMs: 800, backlog: 2700 },
    checks: [
      { label: "No instance is thrown out", test: (m) => m.kicks === 0 },
      { label: "The backlog is gone", test: (m) => m.lagEnd < 100 },
    ],
  },
  {
    id: "rebalance",
    title: "Every release stops the payments",
    pattern: "Rebalancing",
    goal: "At minute 5, a new version goes out, one instance at a time. Five of six are always running. Still, payments wait for up to two minutes.",
    hint: "Look at what the instances do during the release. How many stop when only one restarts?",
    win: "With the old default, the whole group stops whenever someone leaves or joins, and all partitions are shared out again. Cooperative-sticky and the new protocol (group.protocol=consumer, ready since 4.0, but still not the default) move only what has to move. A fixed group.instance.id avoids the move altogether, if the instance is back within the session timeout.",
    setup: { assign: "eager", staticId: false },
    faults: { rate: 10, dbMs: 400, release: true },
    checks: [onTime],
  },
  {
    id: "slow-lag",
    title: "Twice the consumers, same lag",
    pattern: "Reading lag",
    goal: "10 payments arrive each second, and the lag grows and grows. Someone wants to double the instances to twelve. There are six partitions. Get rid of the lag.",
    hint: "How many instances can read six partitions? So what else can become faster?",
    win: "Lag grows when each partition gets more than its one reader can do. Twelve readers for six partitions means six are idle. So first make the reader faster: 0.8 s per payment was mostly trips to the database, and one transaction per poll makes them once for all. More partitions would help too, but then keys move to other partitions, and their order breaks at that moment.",
    setup: {},
    faults: { rate: 10, dbMs: 800 },
    checks: [onTime],
  },
  {
    id: "share-group",
    title: "24 workers, six partitions",
    pattern: "Share groups",
    goal: "Each payment sends a text message through a partner, and that takes 1.5 s. You can’t make it faster. 12 arrive each second. Order doesn’t matter here. Keep up.",
    hint: "12 a second × 1.5 s each: how many must be under way at once? What stops a consumer group from doing that?",
    win: "You need 18 at a time, and a consumer group can’t have more readers than partitions. A share group (production-ready since Kafka 4.2) hands out single records, so any number of instances can work. Each record is acknowledged on its own, and given up after five deliveries. The price is order: there is none.",
    setup: {},
    faults: { rate: 12, dbMs: 0, partnerMs: 1500, job: "mail" },
    checks: [onTime],
  },
  {
    id: "poison",
    title: "Two bad records",
    pattern: "Poison message",
    goal: "Two records out of 9,600 are broken: nobody can read them. Since then a quarter of all payments wait. Restarting doesn’t help. Get the others going, and lose nothing.",
    hint: "The consumer fails at one offset, starts again and reads from the same offset. What should it do with a record that will never work?",
    win: "A consumer can’t go past an offset by itself. So give up on that one record: put it into a dead-letter topic with the error, commit and go on. In Spring that’s ErrorHandlingDeserializer plus DeadLetterPublishingRecoverer. Without the first, the error happens inside poll() and no handler sees it. And watch the dead-letter topic: a full one that nobody reads is lost data too.",
    setup: { bad: "stuck" },
    faults: { poison: true },
    checks: [{ label: "No good payment waits", test: (m) => m.waiting === 0 }, lost],
  },
  {
    id: "outage",
    title: "Three minutes without a database",
    pattern: "Retry with back-off",
    goal: "From minute 5 to 8 the database is down. After that everything looks fine, but over a thousand payments were never booked. Lose none, and leave none for someone to repair by hand.",
    hint: "Ten tries sound like a lot. How long do they take?",
    win: "Spring Kafka’s default is ten tries with no pause, then a line in the log. An outage takes minutes, so wait between the tries, longer each time. The partition waits too, and that’s fine: the next payment would fail as well. Keep polling while you wait (ContainerPausingBackOffHandler), or the group throws you out. Dead letters are for records that can’t work, not for bad luck.",
    setup: { retry: "ten", bad: "log" },
    faults: { outage: true },
    checks: [lost, { label: "No good payment is set aside", test: (m) => m.parked === 0 }],
  },
  {
    id: "retry-order",
    title: "The retry that came too late",
    pattern: "Retry topic and order",
    goal: "Payments that fail go to a retry topic and are tried again a minute later. Nothing is lost. But after an outage, some accounts have their payments booked in the wrong order. Fix that.",
    hint: "While payment A waits in the retry topic, payment B of the same account arrives. Who is first?",
    win: "A retry topic keeps the partition moving, and that’s exactly how a later payment gets ahead. Spring’s documentation says it plainly: you lose Kafka’s ordering for that topic. If order matters, retry in place. If it doesn’t, as with e-mails, the retry topic is the better one, because a single failure holds up nobody.",
    setup: { retry: "topic" },
    faults: { outage: true },
    checks: [{ label: "Every account in order", test: (m) => m.disorder === 0 }, { label: "No good payment is set aside", test: (m) => m.parked === 0 }],
  },
  {
    id: "fees",
    title: "Exactly once, they said",
    pattern: "Kafka transactions",
    goal: "This job reads payments and writes a fee for each into another topic. When an instance dies, a few fees are written twice. There’s no database that could remember IDs. Make every fee count once.",
    hint: "Two things must happen together: the fee is written, and the offset moves on. And whoever reads the fees must know which ones count.",
    win: "A Kafka transaction commits the fees and the offsets together, or neither. Aborted fees stay in the topic, though, so the reader needs isolation.level=read_committed, which isn’t the default. This is exactly-once from topic to topic. A database, an e-mail or an HTTP call isn’t part of it: there you need IDs again.",
    setup: { consumers: 3, pollRecords: 500, output: "plain", reader: "uncommitted" },
    faults: { rate: 8.5, dbMs: 300, crash: true, job: "fees" },
    checks: [{ label: "No fee counts twice", test: (m) => m.twice === 0 }, { label: "No fee is missing", test: (m) => m.lost === 0 && m.waiting === 0 }],
  },
  {
    id: "schema",
    title: "The field that went away",
    pattern: "Schema evolution",
    goal: "At minute 5, another team’s new version replaces the field “amount” by “amount_minor”. The schema registry approved it. Now every payment lands in your dead-letter topic. Stop such changes.",
    hint: "The registry checked that a new consumer can read old data. Who is reading new data here?",
    win: "BACKWARD, the default, protects new consumers from old data. So it lets you delete a field, and it expects consumers to be upgraded first. Here the producer went first, so old consumers had to read new data: that’s FORWARD. FULL checks both. Or make the change in steps: add the new field, wait until every consumer uses it, then remove the old one.",
    setup: { compat: "backward" },
    faults: { schema: true },
    checks: [{ label: "Every payment can be read", test: (m) => m.parked === 0 && m.lost === 0 }],
  },
  {
    id: "ship-it",
    title: "Ship it",
    pattern: "Everything at once",
    goal: "All of it in 20 minutes: crashes, a release, an outage, bad records and another team’s change. Every payment must be booked once, in order and in time.",
    hint: "First stop losing payments, then stop repeating them, then make it fast.",
    win: "That’s the consumer to describe in an interview: commit after the work, make repeats harmless, wait when a service is down, set aside what can’t work, don’t stop the group for one instance, and let the registry guard the format. And one sentence about its limits: order only within a partition, exactly-once only within Kafka.",
    setup: { ...DEFAULT_CONFIG },
    faults: { ...DEFAULT_FAULTS },
    checks: [lost, twice, { label: "No good payment is set aside", test: (m) => m.parked === 0 }, onTime],
  },
];

export const CHALLENGES: ReadonlyArray<PipeChallengeDef> = CHALLENGE_SPECS.map(({ id, title, pattern, goal, hint, win }) => ({ id, title, pattern, goal, hint, win }));

const WHO_STAGE: Record<Who, StageId> = { producer: "producer", topic: "topic", group: "group", instance: "loop", ledger: "ledger", retry: "errors", dlt: "errors", fees: "fees" };
const total = (m: PipeMetrics): number => m.lost + m.twice + m.disorder + m.late + m.waiting + m.parked;

/* ------------------------------------------------------------------ the lab */
export class PipeLab {
  private t = 0;
  private cfg: PipeConfig = { ...DEFAULT_CONFIG };
  private faults: Faults = { ...DEFAULT_FAULTS };
  private result: PipeResult;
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
  private incidents: PipeSnapshot["incidents"] = [];
  private stageCounts: PipeSnapshot["stageCounts"] = {};

  constructor() {
    this.result = simulate(this.cfg, this.faults);
    this.derive();
    this.selected = this.nextClean() ?? 0;
    this.log("Loaded: a consumer group that books a bank’s payments, and 20 minutes of them.", "info");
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

  snapshot(): PipeSnapshot {
    const { payments, metrics, bins, instances, marks, refused } = this.result;
    const payment = payments[this.selected] ?? payments[0];
    const spec = this.challenge;
    const locked = spec?.locked ?? [];
    const first = payment.incidents[0];
    return {
      t: this.t,
      config: { ...this.cfg },
      faults: { ...this.faults },
      metrics,
      bins,
      instances,
      marks,
      refused,
      incidents: this.incidents,
      problems: this.problems(),
      stageCounts: this.stageCounts,
      payment,
      diagnosis: first ? diagnose(first, this.cfg, this.faults) : null,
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
  configure(patch: Partial<PipeConfig>): string | null {
    const locked = this.challenge?.locked ?? [];
    if ((Object.keys(patch) as Array<keyof PipeConfig>).some((k) => locked.includes(k) && patch[k] !== this.cfg[k])) return "This challenge keeps that setting fixed.";
    this.cfg = { ...this.cfg, ...patch };
    this.recompute();
    return null;
  }

  setFaults(patch: Partial<Faults>): void {
    this.faults = { ...this.faults, ...patch };
    this.recompute();
  }

  /** Select a payment to inspect; animates it through the board. */
  select(id: number): void {
    this.selected = Math.max(0, Math.min(this.result.payments.length - 1, id));
    this.version++;
    this.scheduled = [];
    let at = this.t;
    let from: StageId = "producer";
    const r = this.result.payments[this.selected];
    for (const s of r.steps.slice(0, 16)) {
      const to = WHO_STAGE[s.who];
      if (to === from) continue;
      this.scheduled.push({ at, flow: { from, to, color: s.kind === "fail" ? "var(--bad)" : "var(--accent)" } });
      from = to;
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
      const hits = this.result.payments.flatMap(({ id, incidents: [i] }) => {
        if (!i) return [];
        const d = diagnose(i, this.cfg, this.faults);
        return [{ id, type: i.type, stage: d.stage, fixable: !!d.key }];
      });
      this.grouped = { of: this.result, list: groupProblems(hits) };
    }
    return this.grouped.list;
  }

  /** The next one that went well. */
  nextClean(): number | null {
    const list = this.result.payments;
    for (let k = 1; k <= list.length; k++) {
      const r = list[(this.selected + k) % list.length];
      if (!r.incidents.length && r.tries) return r.id;
    }
    return null;
  }

  loadPreset(p: "naive" | "safe"): void {
    this.challenge = null;
    this.wonCurrent = false;
    this.cfg = p === "naive" ? { ...DEFAULT_CONFIG } : { ...SAFE };
    this.faults = { ...DEFAULT_FAULTS };
    this.log(p === "naive" ? "Reset to the hurried version." : "Loaded a careful consumer.", "info");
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
    const first = this.problems()[0]?.examples[0];
    if (first !== undefined) this.select(first);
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
    this.selected = Math.min(this.selected, this.result.payments.length - 1);
    this.version++;
    const now = total(this.result.metrics);
    if (now !== before) this.log(`Replayed the 20 minutes: ${now} incident${now === 1 ? "" : "s"} (was ${before}).`, now < before ? "ok" : "warn");
    const spec = this.challenge;
    if (spec && !this.wonCurrent && spec.checks.every((c) => c.test(this.result.metrics, this.cfg))) {
      this.wonCurrent = true;
      this.done.add(spec.id);
      this.log(`Challenge complete: ${spec.title}`, "ok");
    }
  }

  private derive(): void {
    const hit = this.result.payments.filter((r) => r.incidents.length);
    this.incidents = hit.map((r) => ({ id: r.id, at: r.at, types: r.incidents.map((i) => i.type), detail: r.incidents[0].detail }));
    const stageOf = new Map<Cause, StageId>();
    this.stageCounts = {};
    for (const r of hit) for (const i of r.incidents) {
      let st = stageOf.get(i.cause);
      if (!st) stageOf.set(i.cause, (st = diagnose(i, this.cfg, this.faults).stage));
      this.stageCounts[st] = (this.stageCounts[st] ?? 0) + 1;
    }
  }

  private log(msg: string, level: LabEvent["level"]): void {
    this.events.push({ t: this.t, msg, level });
  }
}
