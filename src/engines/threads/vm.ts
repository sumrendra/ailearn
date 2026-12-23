/**
 * The thread machine: runs small Java-like programs one step at a time, in any order you like.
 *
 * Every thread is a generator that yields operations (read, write, lock, wait, …). Which thread goes next is a choice:
 * made by a seeded random scheduler, by a reader, or by a search through all of them. So a lost update or a deadlock is
 * found, never scripted.
 *
 * Memory: with `weak`, a plain write reaches the others later and in any order, and a thread may go on using the value
 * it read before. Locks and volatile (and what is built on them) put an end to both, like in the Java memory model.
 */
export type Val = string | number | boolean | null;

export type Op = { line: string; say?: string } & (
  | { k: "read"; v: string }
  | { k: "write"; v: string; x: Val }
  /** One indivisible step, with volatile meaning: gives back the old value. */
  | { k: "rmw"; v: string; f: (old: Val) => Val }
  | { k: "cas"; v: string; from: Val; to: Val }
  | { k: "lock"; l: string }
  | { k: "tryLock"; l: string }
  | { k: "unlock"; l: string }
  /** Shared lock: many readers at once. */
  | { k: "lockShared"; l: string }
  | { k: "unlockShared"; l: string }
  | { k: "wait"; l: string; on: string }
  | { k: "notify"; on: string; all?: boolean }
  | { k: "acquire"; s: string }
  | { k: "release"; s: string }
  /** Blocks until `ok`, then does its work in one step: a latch, a blocking queue, the result of another task. */
  | { k: "when"; idle?: true; ok: (mem: Readonly<Record<string, Val>>) => boolean; why: string; v?: string; f?: (old: Val) => Val }
  /** Sleeps until this many steps have passed. */
  | { k: "sleep"; n: number }
  | { k: "print"; x: string }
  /** Something that only this thread sees. */
  | { k: "local"; say: string }
  | { k: "fail"; say: string }
);
export type Body = Generator<Op, void, Val>;
export interface Thread {
  /** What only this thread knows, shown on its card. */
  locals: Record<string, Val>;
  /** Notes about the whole run, for the check at the end. Not part of the program's memory. */
  world: Record<string, Val>;
}
export interface CodeLine {
  id?: string;
  text: string;
}
export interface Program {
  code: readonly CodeLine[];
  /** `daemon`: doesn't keep the program alive when all the others are stuck.
   *  `late`: in a random order it arrives about this many steps after the start. */
  threads: ReadonlyArray<{ name: string; daemon?: boolean; late?: number; body: (t: Thread) => Body }>;
  vars: Readonly<Record<string, Val>>;
  volatile?: readonly string[];
  sems?: Readonly<Record<string, number>>;
  weak?: boolean;
  /** Longer than this counts as running for ever. */
  maxSteps?: number;
  /** For programs that spin: a thread that can run is passed over this many steps at most. */
  fair?: number;
  /** How likely a thread is to keep the CPU for one more step in a random order; 0.6 unless said otherwise. */
  stay?: number;
  /** How likely a waiting write is to arrive next in a random order; 0.25 unless said otherwise. */
  flush?: number;
  /** What to show of the shared memory; all variables when left out. */
  view?: (mem: Readonly<Record<string, Val>>) => ReadonlyArray<{ name: string; value: string; bad?: boolean }>;
  check: (end: End) => Bad | null;
}
export interface End {
  mem: Readonly<Record<string, Val>>;
  locals: ReadonlyArray<Readonly<Record<string, Val>>>;
  world: Readonly<Record<string, Val>>;
  out: string;
  /** Nobody can go on, though not everyone is done. */
  stuck: boolean;
  /** Stopped after maxSteps. */
  endless: boolean;
  /** Threads that ended with an exception. */
  failed: readonly string[];
}
export interface Bad {
  type: string;
  text: string;
}

/** Who goes next. `pick`: which sleeper notify() wakes. `flush` and `refresh`: a value travels through memory. */
export type Choice = { t: number; pick?: number } | { flush: string; t: number } | { refresh: string; t: number };
export type Status = "ready" | "idle" | "blocked" | "waiting" | "sleeping" | "done" | "failed";
export interface ThreadView {
  name: string;
  status: Status;
  /** The line it runs next. */
  line: string | null;
  locals: Record<string, Val>;
  /** What it's blocked on, and who has it. */
  why: string | null;
  /** Values it sees that differ from shared memory, and writes nobody else sees yet. */
  stale: Array<{ v: string; value: Val; mine: boolean }>;
}
export interface TraceStep {
  /** The thread, or null for a step of the memory. */
  who: number | null;
  line: string | null;
  text: string;
  kind: "ok" | "fail" | "wait" | "note";
}

export const show = (x: Val): string => (x === null ? "null" : String(x));

interface T {
  name: string;
  api: Thread;
  body: Body;
  op: Op | null;
  /** Set while it sleeps in wait(); then the lock it needs back. */
  waitingOn: string | null;
  relock: string | null;
  wakeAt: number;
  passedOver: number;
  failed: boolean;
  buf: Map<string, Val>;
  seen: Map<string, Val>;
}
interface Lock {
  owner: number | null;
  depth: number;
  readers: number[];
}

export class Machine {
  readonly program: Program;
  readonly trace: TraceStep[] = [];
  readonly choices: Choice[] = [];
  out = "";
  steps = 0;
  private readonly mem: Record<string, Val>;
  private readonly vol: ReadonlySet<string>;
  private readonly locks = new Map<string, Lock>();
  private readonly sems: Record<string, number>;
  private readonly ts: T[];
  private readonly keep: boolean;
  private readonly world: Record<string, Val> = {};

  /** `keep`: record what happened, for a reader. */
  constructor(program: Program, keep = false) {
    this.program = program;
    this.keep = keep;
    this.mem = { ...program.vars };
    this.vol = new Set(program.volatile);
    this.sems = { ...program.sems };
    this.ts = program.threads.map((d) => {
      const api: Thread = { locals: {}, world: this.world };
      const body = d.body(api);
      return { name: d.name, api, body, op: null, waitingOn: null, relock: null, wakeAt: 0, passedOver: 0, failed: false, buf: new Map(), seen: new Map() };
    });
    this.ts.forEach((t) => this.advance(t, null));
  }

  private lockOf(l: string): Lock {
    let k = this.locks.get(l);
    if (!k) this.locks.set(l, (k = { owner: null, depth: 0, readers: [] }));
    return k;
  }

  private advance(t: T, value: Val): void {
    const n = t.body.next(value);
    t.op = n.done ? null : n.value;
  }

  /* ---------------- who can go ---------------- */
  private free(i: number, l: string, shared = false): boolean {
    const k = this.lockOf(l);
    if (shared) return k.owner === null || k.owner === i;
    return (k.owner === null || k.owner === i) && k.readers.every((r) => r === i);
  }
  private can(i: number): boolean {
    const t = this.ts[i];
    if (t.waitingOn || (!t.op && !t.relock)) return false;
    if (t.relock) return this.free(i, t.relock);
    const op = t.op!;
    if (op.k === "lock") return this.free(i, op.l);
    if (op.k === "lockShared") return this.free(i, op.l, true);
    if (op.k === "acquire") return (this.sems[op.s] ?? 0) > 0;
    if (op.k === "when" && !op.ok(this.mem)) return false;
    return t.wakeAt <= this.steps;
  }

  options(): Choice[] {
    const list: Choice[] = [];
    const fair = this.program.fair ?? Infinity;
    const starving = this.ts.findIndex((t, i) => t.passedOver >= fair && this.can(i));
    this.ts.forEach((t, i) => {
      if (!this.can(i) || (starving >= 0 && i !== starving)) return;
      const op = t.relock ? null : t.op;
      const sleepers = op?.k === "notify" && !op.all ? this.ts.flatMap((x, j) => (x.waitingOn === op.on ? [j] : [])) : [];
      if (sleepers.length > 1) for (const pick of sleepers) list.push({ t: i, pick });
      else list.push({ t: i });
    });
    if (!list.length) {
      // everyone who could go is asleep: time passes until the first wakes up
      const asleep = this.ts.map((t, i) => ({ t, i })).filter(({ t }) => t.op && !t.waitingOn && !t.relock && t.wakeAt > this.steps && t.op.k !== "lock" && t.op.k !== "acquire" && (t.op.k !== "when" || t.op.ok(this.mem)));
      asleep.sort((a, b) => a.t.wakeAt - b.t.wakeAt);
      if (asleep.length) list.push({ t: asleep[0].i });
    }
    this.ts.forEach((t, i) => {
      for (const v of t.buf.keys()) list.push({ flush: v, t: i });
      if (t.op) for (const [v, x] of t.seen) if (!t.buf.has(v) && x !== this.mem[v]) list.push({ refresh: v, t: i });
    });
    return list;
  }
  /** A thread can still go on (values travelling through memory don't count). */
  get alive(): boolean {
    return this.options().some((c) => !("flush" in c) && !("refresh" in c));
  }
  /** Everybody who matters is stuck, and only daemons go on. */
  private get stalled(): boolean {
    let open = false;
    for (let i = 0; i < this.ts.length; i++) {
      const t = this.ts[i];
      if (!t.op || this.program.threads[i].daemon) continue;
      const l = t.relock ?? (t.op.k === "lock" ? t.op.l : null);
      const owner = l ? this.lockOf(l).owner : null;
      if (this.can(i) || t.wakeAt > this.steps || (owner !== null && this.program.threads[owner].daemon)) return false;
      open = true;
    }
    return open;
  }
  get done(): boolean {
    return this.stalled || this.steps >= (this.program.maxSteps ?? 300) || !this.alive;
  }

  /* ---------------- memory ---------------- */
  private flushAll(i: number): void {
    const t = this.ts[i];
    for (const [v, x] of t.buf) this.mem[v] = x;
    t.buf.clear();
  }
  private read(i: number, v: string): Val {
    const t = this.ts[i];
    if (!this.program.weak) return this.mem[v];
    if (this.vol.has(v)) {
      t.seen.clear();
      return this.mem[v];
    }
    if (t.buf.has(v)) return t.buf.get(v)!;
    if (!t.seen.has(v)) t.seen.set(v, this.mem[v]);
    return t.seen.get(v)!;
  }
  private write(i: number, v: string, x: Val): void {
    if (!this.program.weak || this.vol.has(v)) {
      this.flushAll(i);
      this.mem[v] = x;
    } else {
      this.ts[i].buf.set(v, x);
      this.ts[i].seen.set(v, x);
    }
  }
  private acquire(i: number): void {
    this.ts[i].seen.clear();
  }

  /* ---------------- one step ---------------- */
  step(c: Choice): void {
    this.steps++;
    this.choices.push(c);
    const t = this.ts[c.t];
    if ("flush" in c) {
      const x = t.buf.get(c.flush);
      if (x === undefined) return;
      t.buf.delete(c.flush);
      this.mem[c.flush] = x;
      this.note(null, null, `${t.name}’s write reaches the others: ${c.flush} = ${show(x)}`, "note");
      return;
    }
    if ("refresh" in c) {
      t.seen.delete(c.refresh);
      this.note(null, null, `${t.name} gets a fresh copy of ${c.refresh}`, "note");
      return;
    }
    this.ts.forEach((x, i) => (x.passedOver = i === c.t || !this.can(i) ? 0 : x.passedOver + 1));
    if (t.relock) {
      const k = this.lockOf(t.relock);
      k.owner = c.t;
      k.depth = 1;
      this.acquire(c.t);
      t.relock = null;
      this.note(c.t, t.op?.line ?? null, "is awake, and has the lock again");
      return this.advance(t, null);
    }
    const op = t.op;
    if (!op) return;
    this.exec(c.t, t, op, c.pick);
  }

  private exec(i: number, t: T, op: Op, pick?: number): void {
    const say = (auto: string, kind: TraceStep["kind"] = "ok") => this.note(i, op.line, op.say ?? auto, kind);
    let back: Val = null;
    switch (op.k) {
      case "read":
        back = this.read(i, op.v);
        say(`reads ${op.v}: ${show(back)}${back !== this.mem[op.v] ? " (an old copy)" : ""}`);
        break;
      case "write":
        this.write(i, op.v, op.x);
        say(`writes ${op.v} = ${show(op.x)}`);
        break;
      case "rmw": {
        this.flushAll(i);
        this.acquire(i);
        back = this.mem[op.v];
        this.mem[op.v] = op.f(back);
        say(`${op.v}: ${show(back)} → ${show(this.mem[op.v])}, in one step`);
        break;
      }
      case "cas":
        this.flushAll(i);
        this.acquire(i);
        back = this.mem[op.v] === op.from;
        if (back) this.mem[op.v] = op.to;
        say(back ? `swaps ${op.v}: ${show(op.from)} → ${show(op.to)}` : `can’t swap: ${op.v} is ${show(this.mem[op.v])} by now`, back ? "ok" : "note");
        break;
      case "lock":
      case "tryLock": {
        const k = this.lockOf(op.l);
        back = this.free(i, op.l);
        if (back) {
          k.owner = i;
          k.depth++;
          this.acquire(i);
        }
        say(back ? `locks ${op.l}` : `can’t have ${op.l}: ${k.owner === null ? "in use" : `${this.ts[k.owner].name} has it`}`, back ? "ok" : "note");
        break;
      }
      case "unlock": {
        const k = this.lockOf(op.l);
        this.flushAll(i);
        if (--k.depth <= 0) {
          k.owner = null;
          k.depth = 0;
        }
        say(`unlocks ${op.l}`);
        break;
      }
      case "lockShared":
        this.lockOf(op.l).readers.push(i);
        this.acquire(i);
        say(`takes the read lock${this.lockOf(op.l).readers.length > 1 ? ", together with another reader" : ""}`);
        break;
      case "unlockShared": {
        const k = this.lockOf(op.l);
        k.readers.splice(k.readers.indexOf(i), 1);
        this.flushAll(i);
        say("gives the read lock back");
        break;
      }
      case "wait": {
        const k = this.lockOf(op.l);
        this.flushAll(i);
        k.owner = null;
        k.depth = 0;
        t.waitingOn = op.on;
        say("waits, and gives the lock back", "wait");
        // it goes on once somebody has woken it and the lock is free
        return;
      }
      case "notify": {
        const sleepers = this.ts.flatMap((x, j) => (x.waitingOn === op.on ? [j] : []));
        const wake = op.all ? sleepers : sleepers.length ? [pick !== undefined && sleepers.includes(pick) ? pick : sleepers[0]] : [];
        for (const j of wake) {
          const x = this.ts[j];
          x.waitingOn = null;
          x.relock = x.op?.k === "wait" ? x.op.l : null;
        }
        say(wake.length ? `wakes ${wake.map((j) => this.ts[j].name).join(" and ")}` : "wakes nobody: nobody waits");
        break;
      }
      case "acquire":
        this.sems[op.s]--;
        this.acquire(i);
        say(`takes the permit “${op.s}”`);
        break;
      case "release":
        this.flushAll(i);
        this.sems[op.s] = (this.sems[op.s] ?? 0) + 1;
        say(`gives a permit “${op.s}”`);
        break;
      case "when":
        this.flushAll(i);
        this.acquire(i);
        if (op.v !== undefined) {
          back = this.mem[op.v];
          if (op.f) this.mem[op.v] = op.f(back);
        }
        say("goes on");
        break;
      case "sleep":
        t.wakeAt = this.steps + op.n;
        say("sleeps", "wait");
        break;
      case "print":
        this.out += op.x;
        say(`prints ${op.x}`);
        break;
      case "local":
        this.note(i, op.line, op.say);
        break;
      case "fail":
        t.failed = true;
        this.note(i, op.line, op.say, "fail");
        break;
    }
    this.advance(t, back);
  }

  private note(who: number | null, line: string | null, text: string, kind: TraceStep["kind"] = "ok"): void {
    if (this.keep) this.trace.push({ who, line, text, kind });
  }

  /* ---------------- looking at it ---------------- */
  end(): End {
    const open = this.ts.some((t) => t.op);
    const stuck = open && (this.stalled || !this.alive);
    // once nothing moves any more, every write has arrived
    const mem = { ...this.mem };
    for (const t of this.ts) for (const [v, x] of t.buf) mem[v] = x;
    return { mem, locals: this.ts.map((t) => t.api.locals), world: this.world, out: this.out, stuck, endless: !stuck && open, failed: this.ts.filter((t) => t.failed).map((t) => t.name) };
  }
  result(): Bad | null {
    return this.program.check(this.end());
  }
  memory(): Array<{ name: string; value: string; bad?: boolean }> {
    return this.program.view ? [...this.program.view(this.mem)] : Object.entries(this.mem).map(([name, x]) => ({ name, value: show(x) }));
  }
  lockTable(): Array<{ name: string; owner: string }> {
    return [...this.locks].flatMap(([name, k]) => (k.owner !== null ? [{ name, owner: this.ts[k.owner].name }] : k.readers.length ? [{ name, owner: k.readers.map((r) => this.ts[r].name).join(" and ") }] : []));
  }
  /** Those who can't go on, and what for: the last words about an order that got stuck. */
  stuckSteps(): TraceStep[] {
    return this.view().flatMap((v, who) => (v.why && (v.status === "blocked" || v.status === "waiting") ? [{ who, line: v.line, text: v.why, kind: "fail" as const }] : []));
  }
  permits(): Array<{ name: string; n: number }> {
    return Object.entries(this.sems).map(([name, n]) => ({ name, n }));
  }
  view(): ThreadView[] {
    return this.ts.map((t, i) => {
      const op = t.op;
      const wants = t.relock ?? (op?.k === "lock" || op?.k === "lockShared" ? op.l : null);
      const k = wants ? this.lockOf(wants) : null;
      const status: Status = t.failed && !op ? "failed" : !op ? "done" : t.waitingOn ? "waiting" : this.can(i) ? "ready" : t.wakeAt > this.steps ? "sleeping" : op.k === "when" && op.idle ? "idle" : "blocked";
      const owner = k?.owner !== null && k?.owner !== undefined ? this.ts[k.owner].name : k?.readers.length ? "a reader" : null;
      const why = status === "blocked" || status === "idle" ? (wants ? `needs ${wants}${owner ? `, held by ${owner}` : ""}` : op?.k === "acquire" ? `needs the permit “${op.s}”` : op?.k === "when" ? op.why : null) : status === "waiting" ? "in wait(), until someone wakes it" : null;
      const stale = [...t.seen].filter(([v, x]) => x !== this.mem[v] || t.buf.has(v)).map(([v, value]) => ({ v, value, mine: t.buf.has(v) }));
      return { name: t.name, status, line: op?.line ?? null, locals: { ...t.api.locals }, why, stale };
    });
  }
}

/* ------------------------------------------------------------------ ways to run it */
export function rng(seed: number): () => number {
  let a = (seed * 2654435761 + 97) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One random order. The same seed gives the same order for the same program. */
export function play(program: Program, seed: number, keep = false): Machine {
  const m = new Machine(program, keep);
  const rnd = rng(seed);
  const stay = program.stay ?? 0.6;
  let last = -1;
  while (!m.done) {
    const all = m.options();
    const able = all.filter((c) => !("flush" in c) && !("refresh" in c));
    const here = able.filter((c) => (program.threads[c.t].late ?? 0) <= m.steps);
    const run = here.length ? here : able;
    const flush = all.filter((c) => "flush" in c);
    const refresh = all.filter((c) => "refresh" in c);
    const x = rnd();
    let from = run;
    if (flush.length && x < (program.flush ?? 0.25)) from = flush;
    else if (refresh.length && x > 0.985) from = refresh;
    else if (run.some((c) => c.t === last) && rnd() < stay) from = run.filter((c) => c.t === last);
    const c = from[Math.floor(rnd() * from.length)];
    if (from !== flush && from !== refresh) last = c.t;
    m.step(c);
  }
  return m;
}

/** Plays exactly these choices, and stops there. */
export function replay(program: Program, choices: readonly Choice[]): Machine {
  const m = new Machine(program, true);
  for (const c of choices) m.step(c);
  return m;
}

/** Every possible order, up to `limit` complete ones. Only for small programs. */
export function explore(program: Program, limit: number): { orders: number; complete: boolean; bad: Array<{ bad: Bad; choices: Choice[] }> } {
  const bad: Array<{ bad: Bad; choices: Choice[] }> = [];
  let orders = 0;
  const stack: Choice[][] = [[]];
  while (stack.length) {
    if (orders >= limit) return { orders, complete: false, bad };
    const path = stack.pop()!;
    const m = new Machine(program);
    for (const c of path) m.step(c);
    while (!m.done) {
      const next = m.options();
      for (const c of next.slice(1)) stack.push([...m.choices, c]);
      m.step(next[0]);
    }
    orders++;
    const b = m.result();
    if (b) bad.push({ bad: b, choices: [...m.choices] });
  }
  return { orders, complete: true, bad };
}
