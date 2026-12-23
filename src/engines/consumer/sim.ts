/**
 * Consumer Lab engine: a seeded discrete-event simulation of one Kafka consumer group for 20 minutes.
 *
 * Six partitions of payments, read by a group of instances. Polls, commits, the poll limit, crashes, session timeouts,
 * rebalances, retries, dead letters, transactions and share groups follow Kafka's rules and default time limits, so lost,
 * doubled, late and overtaken payments come out of the mechanics, they aren't scripted.
 * Payments come from the seed, so the same ones arrive under every configuration.
 */

/* ------------------------------------------------------------------ config */
export interface PipeConfig {
  consumers: 3 | 6 | 12 | 24;
  /** A consumer group owns partitions; a share group hands out single records. */
  mode: "consumer" | "share";
  /** Classic protocol with everyone stopping, classic with cooperative-sticky, or group.protocol=consumer. */
  assign: "eager" | "cooperative" | "new";
  /** group.instance.id: an instance that comes back in time keeps its partitions. */
  staticId: boolean;
  /** max.poll.records */
  pollRecords: 500 | 50;
  /** max.poll.interval.ms, in minutes. */
  pollInterval: 5 | 15;
  /** Commit the offsets before or after the work. */
  commit: "before" | "after";
  /** One database transaction per payment, or one per poll. */
  write: "each" | "batch";
  /** The payment's ID is stored in the same database transaction. */
  dedup: boolean;
  /** What happens to a record that can never be read. */
  bad: "stuck" | "log" | "dlt";
  /** What happens when the database or a partner doesn't answer. */
  retry: "ten" | "wait" | "topic";
  /** How the results get into the fees topic. */
  output: "plain" | "tx";
  /** isolation.level of whoever reads the fees topic. */
  reader: "uncommitted" | "committed";
  /** The rule the schema registry checks. */
  compat: "backward" | "forward" | "full";
  /** The new version of the producer: replaces a field, or adds one and keeps the old. */
  change: "replace" | "add";
}

export interface Faults {
  /** Payments per second. */
  rate: number;
  /** Database time per payment. One transaction for many payments saves it. */
  dbMs: number;
  /** A call to another company per payment. Nothing saves it. */
  partnerMs: number;
  /** Payments that already wait at the start. */
  backlog: number;
  /** An instance dies at minutes 4, 7, 10 and 13. */
  crash: boolean;
  /** Minute 5: a new version, one instance after the other. */
  release: boolean;
  /** Minutes 5 to 8: the database doesn't answer. */
  outage: boolean;
  /** Two records nobody can read. */
  poison: boolean;
  /** Minute 5: a new version of the producer. */
  schema: boolean;
  /** Book payments in the ledger database, write a fee for each to another topic, or send a text message (order doesn't matter). */
  job: "ledger" | "fees" | "mail";
}

export const DEFAULT_CONFIG: PipeConfig = {
  consumers: 6,
  mode: "consumer",
  assign: "eager",
  staticId: false,
  pollRecords: 500,
  pollInterval: 5,
  commit: "before",
  write: "each",
  dedup: false,
  bad: "stuck",
  retry: "ten",
  output: "plain",
  reader: "uncommitted",
  compat: "backward",
  change: "replace",
};

export const NO_FAULTS: Faults = { rate: 8, dbMs: 100, partnerMs: 0, backlog: 0, crash: false, release: false, outage: false, poison: false, schema: false, job: "ledger" };
export const DEFAULT_FAULTS: Faults = { ...NO_FAULTS, dbMs: 400, crash: true, release: true, outage: true, poison: true, schema: true };

export const DURATION_S = 1200;
export const PARTITIONS = 6;
export const BIN_S = 10;
export const BINS = DURATION_S / BIN_S;
/** session.timeout.ms: how long the group waits for a silent instance. */
export const SESSION_S = 45;
/** A new instance needs this long to start. */
export const RESTART_S = 20;
/** Loading the accounts of the partitions an instance was given. */
export const LOAD_S = 5;
/** Longer than this between arriving and being booked is late. */
export const LATE_S = 60;
export const OUTAGE = { from: 300, to: 480 } as const;
export const RELEASE_S = 300;
export const SCHEMA_S = 300;
export const CRASHES: readonly number[] = [240, 420, 600, 780];
const POISON: readonly number[] = [150, 390];
/** One instance after the other. */
const RELEASE_GAP_S = 25;
const RETRY_TOPIC_S = 60;
const JOIN_S = 3;
const ACCOUNTS = 120;
/** One more payment in a transaction that is open anyway. */
const BATCH_EXTRA_S = 0.004;
/** Share group: the lock on a record, and how often it is handed out. */
const LOCK_S = 30;
const DELIVERIES = 5;

/* ------------------------------------------------------------------ results */
export type StageId = "producer" | "topic" | "group" | "loop" | "errors" | "ledger" | "fees";
export type Who = "producer" | "topic" | "group" | "instance" | "ledger" | "retry" | "dlt" | "fees";
export type IncidentType = "lost" | "twice" | "order" | "late" | "waiting" | "parked";
export type Cause = "commit-before" | "gave-up" | "skipped" | "crash-again" | "poll-again" | "reader" | "retry-topic" | "share-order" | "rebalance" | "crash" | "blocked" | "retry" | "poll" | "capacity" | "idle" | "schema";

export interface Incident {
  type: IncidentType;
  cause: Cause;
  detail: string;
}
export interface Step {
  t: number;
  who: Who;
  label: string;
  kind: "ok" | "fail" | "note";
}
export interface Payment {
  id: number;
  at: number;
  account: number;
  partition: number;
  offset: number;
  amount: number;
  v: 1 | 2;
  bad: boolean;
  /** Waited from before the start. */
  old: boolean;
  /** When it was booked, or its fee became visible. */
  doneAt: number | null;
  /** How often it was booked. */
  copies: number;
  tries: number;
  end: "booked" | "lost" | "parked" | "waiting";
  steps: Step[];
  incidents: Incident[];
}
/** "out": thrown out of the group, and still working without knowing it. */
export type Doing = "work" | "idle" | "rebalance" | "load" | "retry" | "out" | "down";
export interface Segment {
  from: number;
  to: number;
  doing: Doing;
}
/** Ten seconds. */
export interface Bin {
  ok: number;
  bad: number;
  lag: number;
}
export interface Mark {
  from: number;
  to: number;
  label: string;
}
export interface PipeMetrics {
  payments: number;
  /** Booked once, in time and in order; or an unreadable one that was set aside. */
  ok: number;
  lost: number;
  twice: number;
  disorder: number;
  late: number;
  waiting: number;
  parked: number;
  /** Seconds from arriving to being booked. */
  p99: number;
  lagEnd: number;
  lagMax: number;
  rebalances: number;
  /** How often an instance was thrown out for not polling. */
  kicks: number;
  /** Seconds in which no instance worked, because the group was sharing out partitions. */
  stopped: number;
}
export interface PipeResult {
  payments: Payment[];
  metrics: PipeMetrics;
  bins: Bin[];
  /** What each instance did, one list per instance. */
  instances: Segment[][];
  marks: Mark[];
  /** The registry refused the producer's new version. */
  refused: boolean;
}

export const fmtS = (s: number): string => (s < 0.995 ? `${Math.max(1, Math.round(s * 1000))} ms` : s < 10 ? `${s.toFixed(1)} s` : s < 120 ? `${Math.round(s)} s` : `${(s / 60).toFixed(1)} min`);
export const clock = (t: number): string => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The registry's rule against the producer's change. The new field has a default value; the old one was required. */
export function accepts(compat: PipeConfig["compat"], change: PipeConfig["change"]): boolean {
  // replacing a required field: a new reader can still read old data (BACKWARD), an old reader can't read new data (FORWARD)
  return change === "add" || compat === "backward";
}

function arrivals(f: Faults, v2: boolean): Payment[] {
  const rnd = mulberry32(4711);
  const list: Payment[] = [];
  const offsets = Array<number>(PARTITIONS).fill(0);
  const add = (at: number, old: boolean) => {
    const account = Math.floor(rnd() * ACCOUNTS);
    const amount = 5 + Math.floor(rnd() * 195);
    const partition = account % PARTITIONS;
    list.push({ id: list.length, at, account, partition, offset: offsets[partition]++, amount, v: v2 && at >= SCHEMA_S ? 2 : 1, bad: false, old, doneAt: null, copies: 0, tries: 0, end: "waiting", steps: [], incidents: [] });
  };
  for (let i = 0; i < f.backlog; i++) add(0, true);
  for (let i = 0; f.rate > 0; i++) {
    const at = (i + 0.2 + rnd() * 0.6) / f.rate;
    if (at >= DURATION_S) break;
    add(at, false);
  }
  if (f.poison) for (const at of POISON) {
    const p = list.find((x) => x.at >= at);
    if (p) p.bad = true;
  }
  return list;
}

/* ------------------------------------------------------------------ engine */
interface Member {
  id: number;
  pod: number;
  alive: boolean;
  /** Still a member in the coordinator's eyes. */
  inGroup: boolean;
  /** Thrown out, but it doesn't know yet. */
  zombie: boolean;
  joined: boolean;
  stopping: (() => void) | null;
  token: number;
  poll: number;
  batch: Payment[];
  i: number;
  /** Fees written in the open transaction. */
  tx: Payment[];
  turn: number;
  idle: boolean;
}
interface Partition {
  log: Payment[];
  committed: number;
  owner: Member | null;
  want: Member | null;
  blocked: boolean;
  gapFrom: number | null;
  gapWhy: Cause;
  gaps: Array<{ from: number; to: number; why: Cause }>;
  arrived: number;
}

export function simulate(c: PipeConfig, f: Faults): PipeResult {
  const refused = f.schema && !accepts(c.compat, c.change);
  const v2 = f.schema && !refused;
  const payments = arrivals(f, v2);
  const share = c.mode === "share";
  const fees = f.job === "fees";
  const mail = f.job === "mail";
  const tx = fees && c.output === "tx";
  const before = c.commit === "before" && !tx && !share;
  const parts: Partition[] = Array.from({ length: PARTITIONS }, () => ({ log: [], committed: 0, owner: null, want: null, blocked: false, gapFrom: null, gapWhy: "rebalance", gaps: [], arrived: 0 }));
  for (const p of payments) parts[p.partition].log.push(p);
  const newest = new Map<number, number>();
  const marks: Mark[] = [];
  const segs: Segment[][] = Array.from({ length: c.consumers }, () => []);
  const bins: Bin[] = [];
  let rebalances = 0;
  let kicks = 0;

  /* events, in order of time */
  const heap: Array<{ t: number; n: number; run: () => void }> = [];
  let now = 0;
  let seq = 0;
  const less = (a: number, b: number) => heap[a].t < heap[b].t || (heap[a].t === heap[b].t && heap[a].n < heap[b].n);
  const swap = (a: number, b: number) => ([heap[a], heap[b]] = [heap[b], heap[a]]);
  const at = (t: number, run: () => void) => {
    heap.push({ t: Math.max(t, now), n: seq++, run });
    for (let i = heap.length - 1; i > 0; ) {
      const up = (i - 1) >> 1;
      if (!less(i, up)) break;
      swap(i, up);
      i = up;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length && last) {
      heap[0] = last;
      for (let i = 0; ; ) {
        let s = i;
        for (const k of [2 * i + 1, 2 * i + 2]) if (k < heap.length && less(k, s)) s = k;
        if (s === i) break;
        swap(i, s);
        i = s;
      }
    }
    return top;
  };

  const doing = (m: Member, d: Doing) => {
    const list = segs[m.pod];
    const last = list[list.length - 1];
    if (last?.doing === d && last.to === Infinity) return;
    if (last) last.to = Math.min(last.to, now);
    list.push({ from: now, to: Infinity, doing: d });
  };
  const note = (p: Payment, who: Who, label: string, kind: Step["kind"] = "ok") => {
    if (p.steps.length < 24) p.steps.push({ t: now, who, label, kind });
  };
  const incident = (p: Payment, type: IncidentType, cause: Cause, detail: string) => {
    if (!p.incidents.some((i) => i.type === type)) p.incidents.push({ type, cause, detail });
  };
  const gap = (p: Partition, why: Cause) => {
    if (p.gapFrom === null) {
      p.gapFrom = now;
      p.gapWhy = why;
    }
  };
  const ungap = (p: Partition) => {
    if (p.gapFrom !== null && !p.blocked) {
      p.gaps.push({ from: p.gapFrom, to: now, why: p.gapWhy });
      p.gapFrom = null;
    }
  };
  const down = () => f.outage && now >= OUTAGE.from && now < OUTAGE.to;
  const who = (m: Member) => `Instance ${m.pod + 1}`;

  /* ---- a payment's end ---- */
  const visible = (p: Payment, cause: Cause) => {
    p.copies++;
    if (p.copies > 1) {
      if (fees) note(p, "fees", "Its fee is in the topic a second time", "fail");
      incident(p, "twice", cause, fees ? "Its fee counts twice" : mail ? "Sent twice" : "Booked twice");
      return;
    }
    p.doneAt = now;
    p.end = "booked";
    // given up on before, but its offset wasn't committed, so it came again
    p.incidents = p.incidents.filter((i) => i.type !== "lost" && i.type !== "parked");
    const n = newest.get(p.account) ?? -1;
    if (p.id < n && !mail) {
      note(p, "ledger", "A later payment of this account was booked before it", "fail");
      incident(p, "order", share ? "share-order" : "retry-topic", "Booked after a later payment of the same account");
    } else newest.set(p.account, p.id);
  };
  const again = new Map<number, Cause>();
  const book = (p: Payment, m: Member | null) => {
    const cause = again.get(p.id) ?? "crash-again";
    if (tx && m) {
      m.tx.push(p);
      note(p, "fees", "Fee written, in an open transaction");
      if (c.reader === "uncommitted") visible(p, "reader");
      return;
    }
    if (fees) {
      if (!p.copies) note(p, "fees", "Fee written");
      return visible(p, cause);
    }
    if (p.doneAt !== null && c.dedup && !mail) return note(p, "ledger", "Its ID is there already: not booked again", "note");
    if (p.doneAt !== null) note(p, mail ? "instance" : "ledger", mail ? "Message sent a second time" : "Booked a second time", "fail");
    else note(p, mail ? "instance" : "ledger", mail ? "Message sent" : "Booked");
    visible(p, cause);
  };
  /** Safe in the retry topic, whatever happens to the instance. */
  const retrying = new Set<number>();
  const lose = (p: Payment, cause: Cause, detail: string) => {
    if (p.doneAt !== null || p.end === "parked" || retrying.has(p.id)) return;
    p.end = "lost";
    incident(p, "lost", cause, detail);
  };
  const park = (p: Payment, cause: Cause | null) => {
    if (p.doneAt !== null) return;
    p.end = "parked";
    p.doneAt = null;
    note(p, "dlt", "Put into the dead-letter topic, with the error", cause ? "fail" : "note");
    if (cause) incident(p, "parked", cause, "In the dead-letter topic, though nothing is wrong with it");
  };

  /* ---- the group ---- */
  let ids = 0;
  const members = new Set<Member>();
  const idlers = new Set<Member>();
  let barrier = false;
  let settle = 0;
  const inGroup = () => [...members].filter((m) => m.inGroup);

  const plan = () => {
    const list = inGroup();
    if (!list.length) return void parts.forEach((p) => (p.want = null));
    if (c.assign === "eager") {
      const sorted = [...list].sort((a, b) => a.id - b.id);
      const n = Math.min(sorted.length, PARTITIONS);
      parts.forEach((p, i) => (p.want = sorted[Math.floor((i * n) / PARTITIONS)]));
      return;
    }
    // sticky: everyone keeps what they have, as far as that is fair
    const min = Math.floor(PARTITIONS / list.length);
    let extra = PARTITIONS % list.length;
    const has = new Map(list.map((m) => [m, 0]));
    const free: Partition[] = [];
    for (const p of parts) {
      const o = p.owner && has.has(p.owner) ? p.owner : null;
      const n = o ? (has.get(o) ?? 0) : 0;
      if (o && n < min) p.want = o;
      else if (o && n === min && extra > 0) {
        p.want = o;
        extra--;
      } else {
        free.push(p);
        continue;
      }
      has.set(o, n + 1);
    }
    for (const p of free) {
      const m = list.reduce((a, b) => ((has.get(b) ?? 0) < (has.get(a) ?? 0) ? b : a));
      p.want = m;
      has.set(m, (has.get(m) ?? 0) + 1);
    }
  };
  const rebalance = (why: Cause) => {
    if (share) return;
    rebalances++;
    const s = ++settle;
    if (c.assign === "eager") {
      // whoever already waits for the last rebalance waits for this one too
      if (!barrier) for (const m of inGroup()) m.joined = false;
      barrier = true;
      for (const p of parts) if (!p.owner) gap(p, why);
      for (const m of [...idlers]) if (m.inGroup) wake(m);
      checkBarrier();
      return;
    }
    at(now + (c.assign === "new" ? 1 : 2 * JOIN_S), () => {
      if (s !== settle) return;
      plan();
      for (const p of parts) if (p.want && !p.owner) give(p);
      for (const p of parts) if (p.owner && p.want !== p.owner && idlers.has(p.owner)) wake(p.owner);
    });
  };
  /** Classic protocol: nobody goes on until every member has come back, also one that is dead and not missed yet. */
  const checkBarrier = () => {
    const list = inGroup();
    if (!barrier || !list.length || list.some((m) => !m.joined)) return;
    const s = settle;
    at(now + JOIN_S, () => {
      if (s !== settle || !barrier) return;
      barrier = false;
      plan();
      for (const p of parts) p.owner = p.want;
      for (const m of inGroup()) load(m);
    });
  };
  const give = (p: Partition) => {
    p.owner = p.want;
    if (p.owner && (idlers.has(p.owner) || p.owner.batch.length === 0)) load(p.owner);
  };
  const load = (m: Member) => {
    if (!m.alive) return;
    idlers.delete(m);
    const tok = ++m.token;
    const has = parts.some((p) => p.owner === m);
    doing(m, has ? "load" : "idle");
    at(now + (has ? LOAD_S : 0), () => {
      if (tok !== m.token) return;
      poll(m);
    });
  };
  const wake = (m: Member) => {
    if (!idlers.delete(m)) return;
    const tok = ++m.token;
    at(now, () => {
      if (tok === m.token) poll(m);
    });
  };
  const leave = (m: Member, why: Cause) => {
    m.inGroup = false;
    for (const p of parts) if (p.owner === m) {
      p.owner = null;
      gap(p, why);
    }
    rebalance(why);
  };
  const join = (pod: number) => {
    const m: Member = { id: ids++, pod, alive: true, inGroup: true, zombie: false, joined: false, stopping: null, token: 0, poll: 0, batch: [], i: 0, tx: [], turn: pod, idle: false };
    members.add(m);
    return m;
  };

  /* ---- the poll loop ---- */
  const commitUpTo = (m: Member) => {
    // the first record of each partition that isn't finished yet
    if (m.zombie) return;
    const open = new Map<number, number>();
    for (const p of m.batch.slice(m.i)) if (!open.has(p.partition)) open.set(p.partition, p.offset);
    for (const p of m.batch.slice(0, m.i)) if (!open.has(p.partition)) parts[p.partition].committed = Math.max(parts[p.partition].committed, p.offset + 1);
    for (const [i, o] of open) parts[i].committed = Math.max(parts[i].committed, o);
  };
  const endTx = (m: Member, ok: boolean) => {
    for (const p of m.tx) {
      if (ok) {
        note(p, "fees", "Transaction committed: the fee and the offset together");
        if (c.reader === "committed") visible(p, "crash-again");
      } else {
        note(p, "fees", c.reader === "committed" ? "Transaction aborted: readers never see this fee" : "Transaction aborted, but the reader has seen the fee", c.reader === "committed" ? "note" : "fail");
      }
    }
    m.tx = [];
  };

  const queue: Payment[] = [];
  let next = 0;
  const poll = (m: Member) => {
    if (!m.alive) return;
    m.batch = [];
    m.i = 0;
    if (m.stopping) return halt(m);
    if (share) return pull(m);
    if (m.zombie) {
      // only now does it learn that it was thrown out
      m.zombie = false;
      m.inGroup = true;
      m.id = ids++;
      doing(m, "rebalance");
      if (c.assign === "eager") m.joined = false;
      idlers.add(m);
      rebalance("poll");
      if (barrier) {
        m.joined = true;
        checkBarrier();
      }
      return;
    }
    if (barrier) {
      m.joined = true;
      m.token++;
      doing(m, "rebalance");
      for (const p of parts) if (p.owner === m) gap(p, "rebalance");
      checkBarrier();
      return;
    }
    for (const p of parts) if (p.owner === m && p.want !== m && c.assign !== "eager") {
      p.owner = null;
      gap(p, "rebalance");
      if (p.want) give(p);
    }
    const mine = parts.filter((p) => p.owner === m);
    for (const p of mine) ungap(p);
    m.turn++;
    for (let k = 0; k < mine.length && m.batch.length < c.pollRecords; k++) {
      const p = mine[(m.turn + k) % mine.length];
      if (p.blocked) continue;
      for (let o = p.committed; o < p.log.length && p.log[o].at <= now && m.batch.length < c.pollRecords; o++) m.batch.push(p.log[o]);
    }
    if (!m.batch.length) {
      doing(m, mine.some((p) => p.blocked) ? "retry" : "idle");
      idlers.add(m);
      m.token++;
      return;
    }
    for (const p of m.batch) {
      p.tries++;
      if (p.tries === 1) delays(p);
      note(p, "instance", p.tries > 1 ? `${who(m)} gets it again` : `${who(m)} gets it, in a poll of ${m.batch.length}`, p.tries > 1 ? "note" : "ok");
    }
    if (before) {
      for (const p of m.batch) parts[p.partition].committed = Math.max(parts[p.partition].committed, p.offset + 1);
      if (m.batch.length > 1) for (const p of m.batch) note(p, "group", "Offset committed, before the work", "note");
    }
    limit(m);
    doing(m, "work");
    if (c.write === "batch") workAll(m, 0);
    else work(m, 0);
  };
  /** What kept the partition from being read since the payment arrived. */
  const delays = (p: Payment) => {
    const part = parts[p.partition];
    const seen = part.gaps.filter((g) => g.to > p.at + 1 && (g.why !== "poll" || g.to - g.from > 60)).slice(-3);
    for (const g of seen) p.steps.push({ t: Math.max(p.at, g.from), who: "group", label: `Partition ${p.partition}: ${GAP[g.why] ?? "nobody reads it"}, ${g.why === "poll" ? "after" : "for"} ${fmtS(g.to - Math.max(p.at, g.from))}`, kind: "fail" });
  };
  /** max.poll.interval.ms: the time until the next poll. */
  const limit = (m: Member) => {
    const n = ++m.poll;
    const from = now;
    at(now + c.pollInterval * 60, () => {
      if (n !== m.poll || !m.alive || !m.inGroup || !m.batch.length) return;
      kicks++;
      m.zombie = true;
      doing(m, "out");
      for (const p of m.batch) {
        if (before) continue;
        note(p, "group", `No poll for ${c.pollInterval} minutes: ${who(m)} is out of the group`, "fail");
        again.set(p.id, "poll-again");
      }
      for (const p of parts) if (p.owner === m) p.gaps.push({ from, to: now, why: "poll" });
      if (tx) endTx(m, false);
      leave(m, "poll");
    });
  };
  const finish = (m: Member) => {
    m.poll++;
    if (m.zombie) {
      if (!before) for (const p of m.batch) note(p, "group", "Commit refused: the partition has another owner", "fail");
    } else if (!before && !share) commitUpTo(m);
    if (tx) endTx(m, !m.zombie);
    poll(m);
  };
  /** A record that can never be read. Returns the seconds it costs. */
  const unreadable = (p: Payment, m: Member): number => {
    const schema = p.v === 2;
    note(p, "instance", schema ? "Can’t read it: the field “amount” is missing" : "Can’t read it: not a valid payment", "fail");
    if (c.bad === "dlt") {
      park(p, schema ? "schema" : null);
      return 0.01;
    }
    if (c.bad === "log" || share) {
      if (share) note(p, "group", `Handed out ${DELIVERIES} times, then given up`, "fail");
      note(p, "instance", "Written to the log, and skipped", "fail");
      lose(p, schema ? "schema" : "skipped", "Skipped: only a line in the log is left");
      return 0.01;
    }
    if (m.zombie) {
      // the partition belongs to someone else now
      if (before) lose(p, "commit-before", "Committed before the work, and then nobody could read it");
      return 0.01;
    }
    note(p, "topic", `Partition ${p.partition} is stuck here: the same record comes again and again`, "fail");
    const part = parts[p.partition];
    part.blocked = true;
    gap(part, schema ? "schema" : "blocked");
    part.gapWhy = schema ? "schema" : "blocked";
    // it can't be read, so it was never handed over, and its offset was never committed
    part.committed = p.offset;
    // the rest of this partition stays unread
    m.batch = m.batch.filter((x, i) => i < m.i || x.partition !== p.partition);
    m.i--;
    return 0.01;
  };
  const cannotRead = (p: Payment) => p.bad || (p.v === 2 && c.change === "replace");
  /** The database doesn't answer. Returns true when the caller must wait and try the same record again. */
  const failed = (list: Payment[], m: Member | null, tries: number): boolean => {
    for (const p of list) if (tries === 0) note(p, "ledger", "No answer", "fail");
    if (c.retry === "wait") return true;
    for (const p of list) {
      if (c.retry === "topic") {
        retrying.add(p.id);
        note(p, "retry", `Moved to the retry topic, next try in ${RETRY_TOPIC_S} s`, "note");
        const tryAgain = () => {
          if (down()) {
            note(p, "retry", "Still no answer", "fail");
            at(now + RETRY_TOPIC_S, tryAgain);
          } else book(p, null);
        };
        at(now + RETRY_TOPIC_S, tryAgain);
      } else {
        note(p, "instance", share ? `Handed out ${DELIVERIES} times within a second, no answer` : "Ten tries within a second, no answer", "fail");
        if (c.bad === "dlt") park(p, "gave-up");
        else {
          note(p, "instance", "Written to the log, and skipped", "fail");
          lose(p, "gave-up", "Given up after a second: only a line in the log is left");
        }
      }
    }
    void m;
    return false;
  };
  const pauseFor = (tries: number) => Math.min(30, 2 ** tries);
  const jitter = (p: Payment) => 0.7 + 0.6 * (((p.id * 2654435761) >>> 0) / 4294967296);

  const work = (m: Member, tries: number) => {
    const tok = m.token;
    if (m.stopping && !m.zombie) return halt(m);
    const p = m.batch[m.i];
    if (!p) return finish(m);
    const then = (s: number, fn: () => void) => at(now + s, () => (tok === m.token && m.alive ? fn() : undefined));
    const step = () => {
      m.i++;
      if (share) pull(m);
      else work(m, 0);
    };
    if (cannotRead(p)) {
      const cost = unreadable(p, m);
      return then(cost, step);
    }
    if (down()) {
      if (!failed([p], m, tries)) return then(c.retry === "ten" ? 1 : 0.1, step);
      doing(m, "retry");
      for (const x of parts) if (x.owner === m) gap(x, "retry");
      // it pauses and keeps polling, so it stays in the group
      limit(m);
      return then(pauseFor(tries), () => {
        if (!down()) {
          doing(m, "work");
          for (const x of parts) if (x.owner === m) ungap(x);
        }
        work(m, tries + 1);
      });
    }
    then(((f.dbMs + f.partnerMs) / 1000) * jitter(p), () => {
      book(p, m);
      step();
    });
  };
  /** One transaction for everything the poll brought. */
  const workAll = (m: Member, tries: number) => {
    const tok = m.token;
    const then = (s: number, fn: () => void) => at(now + s, () => (tok === m.token && m.alive ? fn() : undefined));
    for (m.i = 0; m.i < m.batch.length; m.i++) if (m.batch[m.i].end === "waiting" && cannotRead(m.batch[m.i])) unreadable(m.batch[m.i], m);
    const good = m.batch.filter((p) => !cannotRead(p));
    const done = () => {
      m.i = m.batch.length;
      if (m.stopping && !m.zombie) halt(m);
      else finish(m);
    };
    if (!good.length) return then(0.01, done);
    if (down()) {
      if (!failed(good, m, tries)) return then(1, done);
      doing(m, "retry");
      for (const x of parts) if (x.owner === m) gap(x, "retry");
      limit(m);
      return then(pauseFor(tries), () => {
        if (!down()) {
          doing(m, "work");
          for (const x of parts) if (x.owner === m) ungap(x);
        }
        workAll(m, tries + 1);
      });
    }
    then(f.dbMs / 1000 + good.length * (BATCH_EXTRA_S + f.partnerMs / 1000), () => {
      for (const p of good) book(p, m);
      done();
    });
  };

  /* ---- share group: any instance takes the next record ---- */
  const pull = (m: Member) => {
    if (m.stopping) return halt(m);
    const p = queue.shift() ?? (next < payments.length && payments[next].at <= now ? payments[next++] : null);
    if (!p) {
      m.batch = [];
      doing(m, "idle");
      idlers.add(m);
      m.token++;
      return;
    }
    p.tries++;
    note(p, "instance", p.tries > 1 ? `${who(m)} gets it again` : `${who(m)} gets it, whatever its partition`);
    m.batch = [p];
    m.i = 0;
    doing(m, "work");
    work(m, 0);
  };

  /* ---- instances come and go ---- */
  const start = (pod: number, old: Member | null) => {
    if (share) {
      const m = join(pod);
      return pull(m);
    }
    if (old && c.staticId && old.inGroup) {
      // same group.instance.id: the partitions are still its own
      old.alive = true;
      old.stopping = null;
      old.batch = [];
      if (barrier) {
        old.joined = true;
        doing(old, "rebalance");
        return checkBarrier();
      }
      return load(old);
    }
    const m = join(pod);
    doing(m, "rebalance");
    if (now > 0) rebalance("rebalance");
    if (barrier) {
      m.joined = true;
      checkBarrier();
    } else idlers.add(m);
  };
  const die = (m: Member) => {
    m.alive = false;
    m.token++;
    m.poll++;
    idlers.delete(m);
    doing(m, "down");
    const open = m.batch.slice(m.i);
    if (share) {
      for (const p of open) at(now + LOCK_S, () => {
        queue.push(p);
        for (const x of idlers) return wake(x);
      });
    } else {
      for (const p of m.batch) {
        const undone = open.includes(p);
        if (before && undone) {
          note(p, "instance", `${who(m)} dies. The offset says this one is done`, "fail");
          lose(p, "commit-before", "Committed before the work, then the instance died");
        }
        if (!before && !m.zombie) {
          note(p, "instance", `${who(m)} dies before it commits`, "fail");
          if (!again.has(p.id)) again.set(p.id, "crash-again");
        }
      }
      if (tx) endTx(m, false);
      for (const p of parts) if (p.owner === m) gap(p, "crash");
    }
    m.batch = [];
  };
  const halt = (m: Member) => {
    commitUpTo(m);
    if (before && !m.zombie) for (const p of m.batch.slice(m.i)) {
      note(p, "instance", `${who(m)} stops. The offset says this one is done`, "fail");
      lose(p, "commit-before", "Committed before the work, then the instance stopped");
    }
    if (tx) endTx(m, true);
    const back = m.stopping;
    if (!before && !share && !m.zombie) for (const p of m.batch.slice(m.i)) note(p, "instance", `${who(m)} stops, and leaves this one to the next owner`, "note");
    m.batch = [];
    m.alive = false;
    m.token++;
    m.poll++;
    idlers.delete(m);
    doing(m, "down");
    if (!share) {
      if (c.staticId) {
        for (const p of parts) if (p.owner === m) gap(p, "rebalance");
      } else leave(m, "rebalance");
    }
    back?.();
  };
  const podMember = (pod: number) => [...members].reverse().find((m) => m.pod === pod && m.alive) ?? null;

  for (let pod = 0; pod < c.consumers; pod++) join(pod);
  if (share) for (const m of members) pull(m);
  else {
    plan();
    for (const p of parts) p.owner = p.want;
    for (const m of [...members]) poll(m);
  }

  if (f.crash) CRASHES.forEach((t, i) => {
    const pod = (i * 2) % c.consumers;
    marks.push({ from: t, to: t + RESTART_S, label: `instance ${pod + 1} dies` });
    at(t, () => {
      const m = podMember(pod);
      if (!m) return;
      die(m);
      at(now + RESTART_S, () => start(pod, m));
      if (!share) at(now + SESSION_S, () => {
        if (m.inGroup && !m.alive) {
          leave(m, "crash");
          for (const p of parts) if (!p.owner && p.gapFrom === null) gap(p, "crash");
        }
      });
    });
  });
  if (f.release) {
    const gapS = Math.min(RELEASE_GAP_S, 300 / c.consumers);
    marks.push({ from: RELEASE_S, to: RELEASE_S + c.consumers * gapS, label: "new version, one by one" });
    for (let pod = 0; pod < c.consumers; pod++) at(RELEASE_S + pod * gapS, () => {
      const m = podMember(pod);
      if (!m) return;
      m.stopping = () => at(now + RESTART_S, () => start(pod, m));
      // between two polls it can stop at once
      if (!m.batch.length) halt(m);
    });
  }
  if (f.outage) marks.push({ from: OUTAGE.from, to: OUTAGE.to, label: "the database is down" });
  if (f.schema) marks.push({ from: SCHEMA_S, to: SCHEMA_S + 15, label: refused ? "the registry refuses the producer’s new version" : "new version of the producer" });
  marks.sort((a, b) => a.from - b.from);

  // arrivals wake idle instances
  for (const p of payments) if (p.at > 0) at(p.at, () => {
    const part = parts[p.partition];
    const ahead = share ? p.id - next : p.offset - part.committed;
    if (ahead > 20) note(p, "topic", `${ahead} payments are ahead of it${share ? "" : ` in partition ${p.partition}`}`, "note");
    if (share) {
      for (const m of idlers) return wake(m);
    } else if (part.owner && !part.blocked && idlers.has(part.owner)) wake(part.owner);
  });
  let done = 0;
  for (let b = 1; b <= BINS; b++) at(b * BIN_S - 1e-6, () => {
    let lag = 0;
    if (share) {
      while (done < payments.length && payments[done].at <= now) done++;
      lag = payments.slice(0, done).filter((p) => p.end === "waiting").length;
    } else for (const p of parts) {
      while (p.arrived < p.log.length && p.log[p.arrived].at <= now) p.arrived++;
      lag += p.arrived - p.committed;
    }
    bins.push({ ok: 0, bad: 0, lag });
  });

  while (heap.length && heap[0].t <= DURATION_S) {
    const e = pop();
    now = e.t;
    e.run();
  }
  now = DURATION_S;
  for (const list of segs) for (const s of list) s.to = Math.min(s.to, now);
  for (const p of parts) if (p.gapFrom !== null) p.gaps.push({ from: p.gapFrom, to: now, why: p.gapWhy });

  for (const p of payments) if (p.end === "waiting" && !p.tries && DURATION_S - p.at > LATE_S && !share) delays(p);

  return { payments, metrics: judge(c, f, payments, parts, bins, { rebalances, kicks, segs }), bins, instances: segs.map(readable), marks, refused };
}

const CELL_S = 4;
/** Instances switch between working and waiting many times a second. For the eye: what each did in every four seconds. */
function readable(list: Segment[]): Segment[] {
  const out: Segment[] = [];
  let k = 0;
  for (let t = 0; t < DURATION_S; t += CELL_S) {
    const sum = new Map<Doing, number>();
    while (k < list.length && list[k].to <= t) k++;
    for (let i = k; i < list.length && list[i].from < t + CELL_S; i++) {
      const s = Math.min(list[i].to, t + CELL_S) - Math.max(list[i].from, t);
      sum.set(list[i].doing, (sum.get(list[i].doing) ?? 0) + s);
    }
    const rare = [...sum].filter(([d, s]) => d !== "work" && d !== "idle" && s >= CELL_S * 0.4).sort((a, b) => b[1] - a[1])[0];
    const doing: Doing = rare?.[0] ?? ((sum.get("work") ?? 0) >= CELL_S * 0.1 ? "work" : "idle");
    const last = out[out.length - 1];
    if (last?.doing === doing) last.to = t + CELL_S;
    else out.push({ from: t, to: t + CELL_S, doing });
  }
  return out;
}

const GAP: Partial<Record<Cause, string>> = {
  rebalance: "no reader while the group shares out partitions",
  crash: "its reader is dead, and the group hasn’t noticed yet",
  blocked: "stuck behind a record nobody can read",
  schema: "stuck behind a record nobody can read",
  retry: "waits, because the database is down",
  poll: "its reader is still busy with one poll, and is thrown out",
};

/** Late or still waiting: what kept its partition from being read? */
function reason(p: Payment, until: number, parts: Partition[], c: PipeConfig): Cause {
  if (c.mode === "share") return "capacity";
  const sum = new Map<Cause, number>();
  for (const g of parts[p.partition].gaps) {
    const s = Math.min(until, g.to) - Math.max(p.at - 180, g.from);
    if (s > 0) sum.set(g.why, (sum.get(g.why) ?? 0) + s);
  }
  if (sum.has("schema")) return "schema";
  if (sum.has("blocked")) return "blocked";
  if (sum.has("poll")) return "poll";
  const [top] = [...sum].sort((a, b) => b[1] - a[1]);
  if (top && top[1] > 0.1 * (until - p.at)) return top[0];
  return c.consumers > PARTITIONS ? "idle" : "capacity";
}
const REASON: Record<Cause, string> = {
  rebalance: "its group was sharing out the partitions",
  crash: "its instance was dead and nobody had noticed",
  blocked: "its partition was stuck behind a bad record",
  schema: "nobody could read the records before it",
  retry: "its partition was waiting for the database",
  poll: "the same records were worked on again and again",
  capacity: "the instances couldn’t keep up",
  idle: "the instances with a partition couldn’t keep up",
  "commit-before": "",
  "gave-up": "",
  skipped: "",
  "crash-again": "",
  "poll-again": "",
  reader: "",
  "retry-topic": "",
  "share-order": "",
};

function judge(c: PipeConfig, f: Faults, payments: Payment[], parts: Partition[], bins: Bin[], x: { rebalances: number; kicks: number; segs: Segment[][] }): PipeMetrics {
  const m: PipeMetrics = { payments: payments.length, ok: 0, lost: 0, twice: 0, disorder: 0, late: 0, waiting: 0, parked: 0, p99: 0, lagEnd: bins[bins.length - 1]?.lag ?? 0, lagMax: 0, rebalances: x.rebalances, kicks: x.kicks, stopped: 0 };
  const waits: number[] = [];
  let ok = 0;
  for (const p of payments) {
    // while the database is down nobody can book anything: count from when it is back
    const from = f.outage && p.at >= OUTAGE.from - LATE_S && p.at < OUTAGE.to ? OUTAGE.to : p.at;
    if (p.end === "booked" && p.doneAt !== null) {
      const w = Math.max(0, p.doneAt - from);
      if (!p.old) waits.push(w);
      if (w > LATE_S && !f.backlog) {
        const why = reason(p, p.doneAt, parts, c);
        p.incidents.push({ type: "late", cause: why, detail: `Waited ${fmtS(p.doneAt - p.at)}: ${REASON[why]}` });
      }
    } else if (p.end === "waiting" && DURATION_S - p.at > LATE_S) {
      const why: Cause = p.bad ? "blocked" : reason(p, DURATION_S, parts, c);
      p.incidents.push({ type: "waiting", cause: why, detail: p.bad ? "Nobody can read it, and it blocks its partition" : `Still waiting after ${fmtS(DURATION_S - p.at)}: ${REASON[why]}` });
    }
    const bin = bins[Math.min(BINS - 1, Math.floor(p.at / BIN_S))];
    if (p.incidents.length) bin.bad++;
    else {
      bin.ok++;
      ok++;
    }
    for (const i of p.incidents) {
      if (i.type === "lost") m.lost++;
      else if (i.type === "twice") m.twice++;
      else if (i.type === "order") m.disorder++;
      else if (i.type === "late") m.late++;
      else if (i.type === "waiting") m.waiting++;
      else m.parked++;
    }
  }
  waits.sort((a, b) => a - b);
  m.p99 = waits[Math.min(waits.length - 1, Math.floor(waits.length * 0.99))] ?? 0;
  m.ok = payments.length ? ok / payments.length : 1;
  m.lagMax = Math.max(0, ...bins.map((b) => b.lag));
  // whole seconds in which everyone who is up waits for the group
  for (let t = 0.5; t < DURATION_S; t++) {
    let some = false;
    let other = false;
    for (const list of x.segs) {
      const s = list.find((y) => y.from <= t && t < y.to);
      if (s?.doing === "rebalance" || s?.doing === "load") some = true;
      else if (s && s.doing !== "down") other = true;
    }
    if (some && !other) m.stopped++;
  }
  return m;
}

/* ------------------------------------------------------------------ diagnosis */
export interface Diagnosis {
  stage: StageId;
  problem: string;
  fix: string;
  key?: keyof PipeConfig;
}
export const KEY_STAGE: Readonly<Record<keyof PipeConfig, StageId>> = {
  consumers: "group",
  mode: "group",
  assign: "group",
  staticId: "group",
  pollRecords: "loop",
  pollInterval: "loop",
  commit: "loop",
  write: "loop",
  dedup: "ledger",
  bad: "errors",
  retry: "errors",
  output: "fees",
  reader: "fees",
  compat: "producer",
  change: "producer",
};

/** What went wrong with one payment, why, and which setting fixes it. */
export function diagnose(i: Incident, c: PipeConfig, f: Faults): Diagnosis {
  const fees = f.job === "fees";
  switch (i.cause) {
    case "commit-before":
      return { stage: "loop", key: "commit", problem: "The offset was committed before the work was done. Then the instance died. The next one starts after this record, and nobody ever looks at it again.", fix: "commit after the work. Then a crash means doing something again, not losing it." };
    case "gave-up":
      return i.type === "parked"
        ? { stage: "errors", key: "retry", problem: "The database was down for three minutes. The consumer tried ten times within a second, and then set a perfectly good payment aside.", fix: "wait between the tries, longer each time. An outage lasts minutes, not milliseconds." }
        : { stage: "errors", key: "retry", problem: "The database was down for three minutes. The consumer tried ten times within a second, wrote a line to the log and went on. That’s Spring Kafka’s default.", fix: "wait between the tries, longer each time. An outage lasts minutes, not milliseconds." };
    case "skipped":
      return { stage: "errors", key: "bad", problem: "Nobody could read this record, so the consumer skipped it. Only a line in the log is left.", fix: "put it into a dead-letter topic, with the error. Someone can repair it and send it again." };
    case "crash-again":
      return fees
        ? { stage: "fees", key: "output", problem: "The fee was written, and then the instance died before it committed the offset. The next one started from the old offset and wrote the fee again.", fix: "write the fee and the offset in one Kafka transaction. Either both count or none." }
        : f.job === "mail"
          ? { stage: "ledger", problem: "The message was sent, and then the instance died before it committed the offset.", fix: "Send the payment’s ID along, so that the other company can ignore the second one." }
          : { stage: "ledger", key: "dedup", problem: "The payment was booked, and then the instance died before it committed the offset. The next one got the payment again, and booked it again.", fix: "store the payment’s ID in the same database transaction. The second time, it’s already there." };
    case "poll-again":
      return { stage: "loop", key: "pollRecords", problem: `The work for one poll took longer than ${c.pollInterval} minutes, so the group gave the partition to another instance. Both worked on the same payments.`, fix: "take fewer records per poll, so that each round ends in time." };
    case "reader":
      return { stage: "fees", key: "reader", problem: "The transaction with this fee was aborted, and the fee was written again in the next one. But the reader doesn’t look at transactions: it takes aborted records too.", fix: "set isolation.level=read_committed for whoever reads the topic. It isn’t the default." };
    case "retry-topic":
      return { stage: "errors", key: "retry", problem: "This payment failed and went to the retry topic for a minute. A later payment of the same account didn’t fail, and was booked first.", fix: "retry in place: the partition waits, so nothing can overtake. If order doesn’t matter to you, the retry topic is fine." };
    case "share-order":
      return { stage: "group", key: "mode", problem: "A share group hands each record to whoever is free. Two payments of one account went to two instances, and the later one was faster.", fix: "use a consumer group where order matters. One partition, one reader, one after the other." };
    case "rebalance":
      return c.assign === "eager"
        ? { stage: "group", key: "assign", problem: "Whenever an instance leaves or joins, the whole group stops, gives back all partitions and shares them out again. A release does that twice per instance.", fix: "move only the partitions that have to move: CooperativeStickyAssignor, or the new protocol (group.protocol=consumer)." }
        : { stage: "group", key: "staticId", problem: "Partitions moved from one instance to another, and each time the new owner had to get ready first.", fix: "give each instance a fixed group.instance.id. If it’s back within 45 s, nothing moves." };
    case "crash":
      return c.assign === "eager"
        ? { stage: "group", key: "assign", problem: "An instance died. The group only notices after 45 s without a heartbeat. Until then the others wait for it before they can share out the partitions.", fix: "let the others go on meanwhile: cooperative-sticky, or the new protocol." }
        : { stage: "group", key: "staticId", problem: "An instance died. The group only notices after 45 s without a heartbeat, and until then nobody reads its partitions.", fix: "give each instance a fixed group.instance.id. The restarted one takes its partitions back at once." };
    case "blocked":
      return { stage: "errors", key: "bad", problem: "One record can’t be read. The consumer fails, starts again at the same offset and fails again. Everything behind it in this partition waits, for ever.", fix: "give up on this one record at once, and put it into a dead-letter topic. Trying again won’t make it readable." };
    case "schema":
      return { stage: "producer", key: "compat", problem: "The new version of the producer no longer sends “amount”. Your consumer needs it. The registry only checked whether new consumers can read old data (BACKWARD).", fix: "check the other direction too: FORWARD or FULL. Then the registry refuses the change before it reaches anyone." };
    case "retry":
      return { stage: "errors", problem: "The database was down. The partition waited, and then had to catch up.", fix: "That’s the price of keeping the order. Nothing was lost, and nothing overtook." };
    case "poll":
      return { stage: "loop", key: "pollRecords", problem: `One poll brings up to ${c.pollRecords} payments. The work takes longer than ${c.pollInterval} minutes, so the group throws the instance out before it can commit. The next one starts from the beginning.`, fix: "take fewer records per poll (max.poll.records), or allow more time (max.poll.interval.ms)." };
    case "idle":
      return { stage: "loop", key: c.write === "each" && f.dbMs > f.partnerMs ? "write" : "mode", problem: `There are ${c.consumers} instances but only ${PARTITIONS} partitions. A partition has one reader, so ${c.consumers - PARTITIONS} instances have nothing to do, and the other ${PARTITIONS} are too slow.`, fix: c.write === "each" && f.dbMs > f.partnerMs ? "make each reader faster: write the whole poll to the database at once." : "if order doesn’t matter, use a share group. Then every instance gets work." };
    case "capacity": {
      const save = c.write === "each" && f.dbMs > f.partnerMs;
      if (save && c.mode === "consumer") return { stage: "loop", key: "write", problem: `Each payment takes ${fmtS((f.dbMs + f.partnerMs) / 1000)}, one after the other. More arrive than the instances can book.`, fix: "write the whole poll in one database transaction. The trips to the database are what costs time." };
      if (c.consumers < PARTITIONS || c.mode === "share") return { stage: "group", key: c.consumers < 24 ? "consumers" : undefined, problem: `${c.consumers} instances are too few for ${f.rate} payments a second.`, fix: "add instances." };
      return { stage: "group", key: "mode", problem: `Each payment waits ${fmtS((f.dbMs + f.partnerMs) / 1000)} for another company. ${PARTITIONS} partitions mean ${PARTITIONS} at a time, and more arrive.`, fix: "if order doesn’t matter, use a share group with more instances. Otherwise you need more partitions." };
    }
  }
}
