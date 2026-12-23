/**
 * Explain diagram for a ThreadPoolExecutor (`viewBox="0 0 720 420"`): tasks arrive, and find a core thread, a place in the
 * queue, an extra thread, or nothing, in this order.
 */
import { MONO, clamp, esc, r, safeTheme, wrapText } from "../sequence.ts";
import type { Engine, EngineOptions, Theme } from "../types.ts";

export interface PoolConfig {
  core: number;
  max: number;
  /** Places in the queue; null: no limit. */
  queue: number | null;
  policy: "abort" | "caller";
  /** Tasks per second, and seconds of work per task. */
  rate: number;
  work: number;
}
export interface PoolMetrics {
  threads: number;
  queue: number;
  rejected: number;
  /** How long a task that arrives now will wait, about, in seconds. */
  wait: number;
  byCaller: number;
}
const BASE: PoolConfig = { core: 5, max: 50, queue: null, policy: "abort", rate: 40, work: 0.5 };
const DT = 0.0125;
const RUN_S = 20;
const HOLD_S = 4;

export class PoolSim {
  readonly c: PoolConfig;
  t = 0;
  /** The time each running thread is free again. */
  busy: number[] = [];
  threads = 0;
  queue: number[] = [];
  rejected = 0;
  byCaller = 0;
  done = 0;
  lastWait = 0;
  private next = 0;
  constructor(c: Partial<PoolConfig>) {
    this.c = { ...BASE, ...c };
  }
  private start(arrived: number): void {
    this.lastWait = this.t - arrived;
    this.busy.push(this.t + this.c.work);
  }
  tick(): void {
    this.t += DT;
    const c = this.c;
    const before = this.busy.length;
    this.busy = this.busy.filter((x) => x > this.t);
    this.done += before - this.busy.length;
    while (this.queue.length && this.busy.length < this.threads) this.start(this.queue.shift()!);
    while (this.next <= this.t) {
      this.next += 1 / c.rate;
      if (this.threads < c.core) {
        this.threads++;
        this.start(this.t);
      } else if (this.busy.length < this.threads && !this.queue.length) this.start(this.t);
      else if (c.queue === null || this.queue.length < c.queue) this.queue.push(this.t);
      else if (this.threads < c.max) {
        this.threads++;
        this.start(this.t);
      } else if (c.policy === "caller") {
        // whoever submits does the task itself, and submits nothing meanwhile
        this.byCaller++;
        this.next += c.work;
      } else this.rejected++;
    }
  }
}

export class PoolScene implements Engine<PoolConfig> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private sim = new PoolSim({});
  private clock = 0;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
    this.restart({});
  }
  setState(st: Partial<PoolConfig>): void {
    this.restart(st);
  }
  private restart(c: Partial<PoolConfig>): void {
    this.sim = new PoolSim(c);
    this.clock = 0;
    if (this.reduced) while (this.sim.t < RUN_S) this.sim.tick();
  }
  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0 || this.reduced) return;
    this.clock += dt;
    if (this.clock > RUN_S + HOLD_S) return this.restart(this.sim.c);
    while (this.sim.t < Math.min(this.clock, RUN_S)) this.sim.tick();
  }

  metrics(): PoolMetrics {
    const s = this.sim;
    return { threads: s.threads, queue: s.queue.length, rejected: s.rejected, byCaller: s.byCaller, wait: s.threads ? (s.queue.length * s.c.work) / s.threads : 0 };
  }

  render(theme: Theme): string {
    const c = safeTheme(theme);
    const s = this.sim;
    const m = this.metrics();
    const box = (x: number, w: number, n: string, title: string, sub: string): string =>
      `<rect x="${x}" y="46" width="${w}" height="238" rx="10" fill="${c.surface}" stroke="${c.line}"/><circle cx="${x + 18}" cy="64" r="8" fill="${c.ink}"/><text x="${x + 18}" y="67.4" text-anchor="middle" font-size="10" font-weight="700" fill="${c.surface}">${n}</text><text x="${x + 32}" y="67.6" font-size="11.4" font-weight="600" fill="${c.ink}">${title}</text><text x="${x + 12}" y="85" font-size="9.4" fill="${c.muted}">${sub}</text>`;
    let out = `<text x="20" y="20" font-size="11.4" font-weight="600" fill="${c.ink}">${s.c.rate} tasks per second, ${s.c.work} s of work each</text><text x="20" y="35" font-size="9.6" fill="${c.muted}">That is work for ${Math.ceil(s.c.rate * s.c.work)} threads.</text><text x="700" y="20" text-anchor="end" font-size="10" ${MONO} fill="${c.muted}">${s.t.toFixed(0)} s</text>`;
    // 1: core threads
    out += box(20, 180, "1", "Core threads", `the first ${s.c.core} tasks each start one`);
    const used = s.busy.length;
    const cell = (x: number, y: number, on: boolean, there: boolean): string => `<rect x="${r(x)}" y="${r(y)}" width="22" height="22" rx="5" fill="${on ? c.accent : there ? c.accentSoft : c.lane}" stroke="${there ? c.accent : c.line}"/>`;
    for (let i = 0; i < s.c.core; i++) out += cell(34 + (i % 5) * 31, 100 + Math.floor(i / 5) * 29, i < used, i < s.threads);
    // 2: the queue
    const cap = s.c.queue;
    out += box(215, 250, "2", "The queue", cap === null ? "no limit" : cap === 0 ? "no places at all: SynchronousQueue" : `room for ${cap} tasks`);
    const shown = Math.min(s.queue.length, 200);
    for (let i = 0; i < shown; i++) out += `<rect x="${r(229 + (i % 20) * 11.3)}" y="${r(98 + Math.floor(i / 20) * 12.6)}" width="8.6" height="9.6" rx="2" fill="${c.warn}"/>`;
    out += `<text x="229" y="248" font-size="19" font-weight="700" fill="${s.queue.length > 100 ? c.bad : c.ink}">${s.queue.length}</text><text x="${229 + String(s.queue.length).length * 11 + 6}" y="248" font-size="10" fill="${c.muted}">waiting${s.queue.length > shown ? `, ${shown} of them drawn` : ""}</text>`;
    out += `<text x="229" y="268" font-size="10" fill="${m.wait > 2 ? c.bad : c.muted}">a new one waits about ${m.wait < 0.05 ? "0" : m.wait.toFixed(1)} s</text>`;
    // 3: extra threads
    out += box(480, 220, "3", "Extra threads", `only when the queue is full, up to ${s.c.max}`);
    const extra = s.c.max - s.c.core;
    const cols = 9;
    for (let i = 0; i < extra; i++) {
      const x = 493 + (i % cols) * 22.2;
      const y = 100 + Math.floor(i / cols) * 22.2;
      const there = i < s.threads - s.c.core;
      out += `<rect x="${r(x)}" y="${r(y)}" width="17" height="17" rx="4" fill="${there && i < used - s.c.core ? c.accent : there ? c.accentSoft : c.lane}" stroke="${there ? c.accent : c.line}"/>`;
    }
    out += `<text x="493" y="248" font-size="19" font-weight="700" fill="${c.ink}">${Math.max(0, s.threads - s.c.core)}</text><text x="${493 + String(Math.max(0, s.threads - s.c.core)).length * 11 + 6}" y="248" font-size="10" fill="${c.muted}">extra, ${s.threads} threads in all</text>`;
    // 4: no room
    const refused = s.c.policy === "caller" ? s.byCaller : s.rejected;
    out += `<rect x="20" y="298" width="680" height="44" rx="10" fill="${refused && s.c.policy === "abort" ? c.surface : c.lane}" stroke="${refused && s.c.policy === "abort" ? c.bad : c.line}"/><circle cx="38" cy="320" r="8" fill="${c.ink}"/><text x="38" y="323.4" text-anchor="middle" font-size="10" font-weight="700" fill="${c.surface}">4</text>`;
    out += `<text x="54" y="324" font-size="11.4" font-weight="600" fill="${c.ink}">No room anywhere</text><text x="172" y="324" font-size="10.4" fill="${refused ? (s.c.policy === "abort" ? c.bad : c.ink) : c.muted}">${s.c.policy === "caller" ? `CallerRunsPolicy: the submitting thread did ${s.byCaller} tasks itself, and submitted nothing meanwhile` : `${s.rejected} tasks refused with RejectedExecutionException`}</text>`;
    // what it means
    const lines = wrapText(this.verdict(m), 118, 2);
    out += `<rect x="20" y="356" width="680" height="50" rx="10" fill="${c.surface}" stroke="${c.line}"/>`;
    lines.forEach((l, i) => (out += `<text x="34" y="${lines.length === 1 ? 385 : 377 + i * 16}" font-size="11" fill="${c.ink}">${esc(l)}</text>`));
    return out;
  }

  private verdict(m: PoolMetrics): string {
    const { c, t } = this.sim;
    const need = Math.ceil(c.rate * c.work);
    if (t < 1.2) return "A task takes the first of these that has room: a core thread, the queue, an extra thread.";
    if (c.queue === null) return m.queue > 20 ? `The queue is never full, so step 3 never comes. ${m.threads} threads do the work of ${need}, and the queue grows until the memory is gone.` : "The core threads keep up, and the queue stays short.";
    if (m.rejected) return `All ${c.max} threads are busy and the queue is full. The pool refuses the rest at once, so the caller knows, and everyone else still gets an answer.`;
    if (m.byCaller) return "The caller is busy with a task of its own, so fewer new ones come in. The pool slows down whoever feeds it.";
    if (m.threads > c.core) return c.queue ? `The queue filled up first, and only then came extra threads. Now ${m.threads} threads keep up, but the queue stays full: every task waits.` : `No queue, so extra threads start at once. ${m.threads} threads keep up, and nobody waits.`;
    return `${m.threads} threads are busy, and the queue fills up. No extra thread yet.`;
  }
  describe(): string {
    const m = this.metrics();
    return `A thread pool with ${this.sim.c.core} core threads and at most ${this.sim.c.max}: ${m.threads} threads, ${m.queue} tasks waiting, ${clamp(m.rejected, 0, 1e9)} refused.`;
  }
}
