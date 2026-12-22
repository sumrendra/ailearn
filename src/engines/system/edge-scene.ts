/**
 * "The front door" Explain diagram (`viewBox="0 0 720 420"`): clients → gateway (token bucket) → load balancer → four
 * servers. A small discrete-event simulation runs once per state, then replays. Each server works on five requests at a
 * time; the rest wait in its queue, and a request that takes longer than the timeout fails.
 */
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { MONO, clamp, esc, r, safeTheme } from "../sequence.ts";

export interface EdgeSceneState {
  algo: "round-robin" | "least";
  /** Requests per second from all normal customers together. */
  rps: number;
  /** Requests per second from one extra, noisy client. */
  noisy: number;
  /** Server that becomes ten times slower during the incident. */
  slow: number | null;
  /** Server that crashes when the incident starts. */
  kill: number | null;
  /** Health check: seconds between checks, and failures needed. */
  checkS: number;
  checks: number;
  /** Token bucket per client: tokens a second (0 = no limit) and bucket size. */
  limit: number;
  burst: number;
  /** Shown instead of the traffic chart. */
  table: { head: string[]; rows: string[][] } | null;
  window: [number, number];
  durationS: number;
  speed: number;
}

const DEFAULTS: EdgeSceneState = {
  algo: "round-robin", rps: 80, noisy: 0, slow: null, kill: null, checkS: 5, checks: 2, limit: 0, burst: 40,
  table: null, window: [5, 25], durationS: 30, speed: 2,
};

export const SERVERS = 4;
export const SLOTS = 5;
const WORK_MS = 100;
const TIMEOUT_MS = 1000;
const SAMPLE_MS = 100;

type Outcome = "ok" | "late" | "dead" | "limited";
interface Req { t: number; noisy: boolean; server: number; start: number; end: number; out: Outcome }
interface Sec { ok: number; failed: number; limited: number; noisyOk: number; noisyFailed: number; noisyLimited: number }
interface Snap { inflight: number[]; waiting: number[]; tokens: number; removed: boolean[] }
interface Run { reqs: Req[]; secs: Sec[]; snaps: Snap[]; per: number[]; noticedAt: number | null }

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function simulateEdge(s: EdgeSceneState): Run {
  const rand = rng(5);
  const end = s.durationS * 1000;
  const w0 = s.window[0] * 1000;
  const w1 = s.window[1] * 1000;
  const arrivals: Array<{ t: number; noisy: boolean }> = [];
  const poisson = (rate: number, from: number, to: number, noisy: boolean) => {
    for (let t = from; rate > 0; ) {
      t += (-Math.log(1 - rand()) / rate) * 1000;
      if (t >= to) break;
      arrivals.push({ t, noisy });
    }
  };
  poisson(s.rps, 0, end, false);
  poisson(s.noisy, w0, w1, true);
  arrivals.sort((a, b) => a.t - b.t);

  // the first failed check comes up to one interval after the crash; take the average case: half an interval
  const noticedAt = s.kill === null ? null : w0 + (s.checkS / 2 + (s.checks - 1) * s.checkS) * 1000;
  const slots = Array.from({ length: SERVERS }, () => Array<number>(SLOTS).fill(0));
  const live: number[][] = Array.from({ length: SERVERS }, () => []);
  const reqs: Req[] = [];
  const per = Array<number>(SERVERS).fill(0);
  const tokensAt: Array<[number, number]> = [[0, s.burst]];
  let tokens = s.burst;
  let last = 0;
  let next = 0;
  for (const a of arrivals) {
    if (s.limit > 0 && a.noisy) {
      tokens = Math.min(s.burst, tokens + ((a.t - last) / 1000) * s.limit);
      last = a.t;
      const pass = tokens >= 1;
      if (pass) tokens -= 1;
      tokensAt.push([a.t, tokens]);
      if (!pass) {
        reqs.push({ t: a.t, noisy: true, server: -1, start: a.t, end: a.t, out: "limited" });
        continue;
      }
    }
    const up = [0, 1, 2, 3].filter((i) => !(i === s.kill && noticedAt !== null && a.t >= noticedAt && a.t < w1));
    for (const l of live) while (l.length && l[0] <= a.t) l.shift();
    let sv: number;
    if (s.algo === "round-robin") {
      do sv = next++ % SERVERS; while (!up.includes(sv));
    } else {
      const min = Math.min(...up.map((i) => live[i].length));
      const best = up.filter((i) => live[i].length === min);
      sv = best[next++ % best.length];
    }
    per[sv]++;
    if (sv === s.kill && a.t >= w0 && a.t < w1) {
      reqs.push({ t: a.t, noisy: a.noisy, server: sv, start: a.t, end: a.t + 5, out: "dead" });
      continue;
    }
    const mean = sv === s.slow && a.t >= w0 && a.t < w1 ? WORK_MS * 10 : WORK_MS;
    const slot = slots[sv].indexOf(Math.min(...slots[sv]));
    const start = Math.max(a.t, slots[sv][slot]);
    // gives up before its turn comes: never takes the slot
    if (start - a.t >= TIMEOUT_MS) {
      const endT = a.t + TIMEOUT_MS;
      live[sv].push(endT);
      live[sv].sort((x, y) => x - y);
      reqs.push({ t: a.t, noisy: a.noisy, server: sv, start: endT, end: endT, out: "late" });
      continue;
    }
    const done = start + mean * (0.6 + 0.8 * rand());
    slots[sv][slot] = done;
    const seen = Math.min(done, a.t + TIMEOUT_MS);
    live[sv].push(done);
    live[sv].sort((x, y) => x - y);
    reqs.push({ t: a.t, noisy: a.noisy, server: sv, start, end: seen, out: done - a.t > TIMEOUT_MS ? "late" : "ok" });
  }

  const secs: Sec[] = Array.from({ length: s.durationS }, () => ({ ok: 0, failed: 0, limited: 0, noisyOk: 0, noisyFailed: 0, noisyLimited: 0 }));
  for (const q of reqs) {
    const x = secs[Math.min(secs.length - 1, Math.floor(q.t / 1000))];
    if (q.noisy) x[q.out === "ok" ? "noisyOk" : q.out === "limited" ? "noisyLimited" : "noisyFailed"]++;
    else x[q.out === "ok" ? "ok" : q.out === "limited" ? "limited" : "failed"]++;
  }
  const n = Math.ceil(end / SAMPLE_MS);
  const snaps: Snap[] = Array.from({ length: n }, (_, i) => ({
    inflight: Array<number>(SERVERS).fill(0), waiting: Array<number>(SERVERS).fill(0), tokens: s.burst,
    removed: [0, 1, 2, 3].map((k) => k === s.kill && noticedAt !== null && i * SAMPLE_MS >= noticedAt && i * SAMPLE_MS < w1),
  }));
  for (const q of reqs) {
    if (q.server < 0 || q.out === "dead") continue;
    for (let i = Math.ceil(q.t / SAMPLE_MS); i < Math.min(n, q.start / SAMPLE_MS); i++) snaps[i].waiting[q.server]++;
    for (let i = Math.ceil(q.start / SAMPLE_MS); i < Math.min(n, q.end / SAMPLE_MS); i++) snaps[i].inflight[q.server]++;
  }
  let k = 0;
  for (let i = 0; i < n; i++) {
    const t = i * SAMPLE_MS;
    while (k + 1 < tokensAt.length && tokensAt[k + 1][0] <= t) k++;
    snaps[i].tokens = Math.min(s.burst, tokensAt[k][1] + ((t - tokensAt[k][0]) / 1000) * s.limit);
  }
  return { reqs, secs, snaps, per, noticedAt };
}

export interface EdgeMetrics {
  /** Normal customers' requests that worked over the last 3 s. */
  ok: number;
  /** p99 of normal customers over the last 3 s, ms (timeouts count as the timeout). */
  p99: number;
  /** Share of all requests so far that went to the slow or dead server. */
  rejected: number;
  waiting: number;
  table: boolean;
}

const COL = { clients: 12, gate: 148, lb: 286, srv: 440 };
const srvY = (i: number) => 34 + i * 54;

export class EdgeScene implements Engine<EdgeSceneState> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private s: EdgeSceneState = DEFAULTS;
  private run!: Run;
  private shown: Req[] = [];
  private clock = 0;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
    this.setState({});
  }

  setState(state: Partial<EdgeSceneState>): void {
    this.s = { ...DEFAULTS, ...state };
    this.run = simulateEdge(this.s);
    const stride = Math.max(1, Math.round((this.s.rps + this.s.noisy * 0.6) * this.s.speed / 26));
    this.shown = this.run.reqs.filter((_, i) => i % stride === 0);
    this.clock = this.reduced ? (this.s.window[1] - 1) / this.s.speed : 0.2;
  }

  update(dt: number): void {
    if (this.reduced || !Number.isFinite(dt) || dt <= 0) return;
    this.clock += dt;
    if (this.clock >= this.s.durationS / this.s.speed + 2.5) this.clock = 0;
  }

  private get now(): number {
    return Math.min(this.clock * this.s.speed, this.s.durationS - 0.001) * 1000;
  }

  private snap(): Snap {
    return this.run.snaps[Math.min(this.run.snaps.length - 1, Math.floor(this.now / SAMPLE_MS))];
  }

  private get hasIncident(): boolean {
    return this.s.slow !== null || this.s.kill !== null || this.s.noisy > 0;
  }

  private get inWindow(): boolean {
    const t = this.now / 1000;
    return this.hasIncident && t >= this.s.window[0] && t < this.s.window[1];
  }

  /** Over the whole incident: the numbers the step text quotes. */
  incident(): { ok: number; p99: number; noisyOk: number; limited: number } {
    const inside = this.run.reqs.filter((q) => q.t >= this.s.window[0] * 1000 && q.t < this.s.window[1] * 1000);
    const normal = inside.filter((q) => !q.noisy);
    const noisy = inside.filter((q) => q.noisy);
    const ms = normal.map((q) => (q.out === "ok" ? q.end - q.t : TIMEOUT_MS)).sort((a, b) => a - b);
    return {
      ok: normal.filter((q) => q.out === "ok").length / Math.max(1, normal.length),
      p99: ms[Math.floor(ms.length * 0.99)] ?? 0,
      noisyOk: noisy.filter((q) => q.out === "ok").length / Math.max(1, noisy.length),
      limited: noisy.filter((q) => q.out === "limited").length / Math.max(1, noisy.length),
    };
  }

  metrics(): EdgeMetrics {
    const t = this.now;
    const recent = this.run.reqs.filter((q) => q.t > t - 3000 && q.t <= t && !q.noisy);
    const ms = recent.map((q) => (q.out === "ok" ? q.end - q.t : TIMEOUT_MS)).sort((a, b) => a - b);
    const all = this.run.reqs.filter((q) => q.t > t - 3000 && q.t <= t);
    return {
      ok: recent.length ? recent.filter((q) => q.out === "ok").length / recent.length : 1,
      p99: Math.round(ms[Math.floor(ms.length * 0.99)] ?? 0),
      rejected: all.length ? all.filter((q) => q.out === "limited").length / all.length : 0,
      waiting: this.snap().waiting.reduce((a, b) => a + b, 0),
      table: this.s.table !== null,
    };
  }

  describe(): string {
    const s = this.s;
    if (s.table) return "Every request goes through the load balancer, which passes it to one of four servers.";
    const i = this.incident();
    const algo = s.algo === "least" ? "Least connections" : "Round robin";
    const ok = `${Math.round(i.ok * 100)}% of customers’ requests work during the incident`;
    if (s.noisy) return `${s.rps} requests a second from customers, plus ${s.noisy} from one noisy client. The four servers can do about ${(SERVERS * SLOTS * 1000) / WORK_MS}. ${s.limit ? `Each client gets ${s.limit} a second, with bursts of ${s.burst}.` : "There is no limit per client."} ${ok}.`;
    if (s.kill !== null) return `Server ${s.kill + 1} crashes at ${s.window[0]} s. A health check runs every ${s.checkS} s, and ${s.checks} failures remove the server. ${ok}.`;
    if (s.slow !== null) return `${algo}. Server ${s.slow + 1} is ten times slower from ${s.window[0]} s to ${s.window[1]} s. ${ok}; the slow server got ${Math.round(this.slowShare() * 100)}% of them.`;
    return `${algo} over four healthy servers.`;
  }

  /** Share of requests sent to the slow server while it was slow. */
  slowShare(): number {
    const inside = this.run.reqs.filter((q) => q.server >= 0 && q.t >= this.s.window[0] * 1000 && q.t < this.s.window[1] * 1000);
    return inside.filter((q) => q.server === this.s.slow).length / Math.max(1, inside.length);
  }

  /* ---------------- drawing ---------------- */
  render(theme: Theme): string {
    const c = safeTheme(theme);
    return this.header(c) + this.links(c) + this.dots(c) + this.boxes(c) + (this.s.table ? this.drawTable(c) : this.chart(c));
  }

  private header(c: Theme): string {
    if (this.s.table || !this.hasIncident) return "";
    const s = this.s;
    const on = this.inWindow;
    const what = s.noisy ? `One client sends ${s.noisy} a second` : s.kill !== null ? `Server ${s.kill + 1} has crashed` : `Server ${(s.slow ?? 0) + 1} is ten times slower`;
    const text = on ? what : "All healthy";
    const w = Math.round(text.length * 5.1 + 20);
    return (
      `<text x="14" y="17" font-size="9.5" ${MONO} fill="${c.muted}">${(this.now / 1000).toFixed(0)} s</text>` +
      `<rect x="${704 - w}" y="4" width="${w}" height="18" rx="9" fill="${on ? c.bad : c.lane}"/>` +
      `<text x="${r(704 - w / 2)}" y="16.2" text-anchor="middle" font-size="9.6" font-weight="600" fill="${on ? "#fff" : c.muted}">${esc(text)}</text>`
    );
  }

  private links(c: Theme): string {
    const ln = (d: string) => `<path d="${d}" fill="none" stroke="${c.line}" stroke-width="1.5"/>`;
    let out = "";
    const gate = this.s.limit > 0;
    const inX = gate ? COL.gate : COL.lb;
    out += ln(`M104 ${this.s.noisy ? 108 : 138} C 125 ${this.s.noisy ? 108 : 138}, 125 138, ${inX} 138`);
    if (this.s.noisy) out += ln(`M104 190 C 130 190, 125 138, ${inX} 138`);
    if (gate) out += ln(`M${COL.gate + 104} 138 H${COL.lb}`);
    for (let i = 0; i < SERVERS; i++) out += ln(`M${COL.lb + 110} 138 C 420 138, 415 ${srvY(i) + 22}, ${COL.srv} ${srvY(i) + 22}`);
    return out;
  }

  private dots(c: Theme): string {
    if (this.reduced) return "";
    const t = this.now;
    const s = this.s;
    const legMs = 350 * s.speed;
    let out = "";
    for (const q of this.shown) {
      if (q.t > t) break;
      const p = (t - q.t) / legMs;
      if (p > 2) continue;
      const y0 = q.noisy ? 190 : s.noisy ? 108 : 138;
      const inX = q.out === "limited" ? COL.gate + 8 : COL.lb;
      const col = q.out === "ok" ? (q.noisy ? c.accent2 : c.accent) : c.bad;
      let x: number;
      let y: number;
      if (p <= 1) {
        x = 104 + (inX - 104) * p;
        y = y0 + (138 - y0) * Math.min(1, p * 2);
      } else {
        if (q.server < 0) continue;
        const k = p - 1;
        x = COL.lb + 110 + (COL.srv - COL.lb - 110) * k;
        y = 138 + (srvY(q.server) + 22 - 138) * (k * k * (3 - 2 * k));
      }
      out += `<circle cx="${r(x)}" cy="${r(y)}" r="3.3" fill="${col}"/>`;
    }
    return out;
  }

  private boxes(c: Theme): string {
    const s = this.s;
    const sn = this.snap();
    const on = this.inWindow;
    const tx = (x: number, y: number, size: number, fill: string, str: string, extra = "") => `<text x="${r(x)}" y="${r(y)}" font-size="${size}" fill="${fill}" ${extra}>${esc(str)}</text>`;
    const box = (x: number, y: number, w: number, h: number, col = c.line, sw = 1.3) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="9" fill="${c.surface}" stroke="${col}" stroke-width="${sw}"/>`;
    let out = "";
    const cy = s.noisy ? 108 : 138;
    out += box(COL.clients, cy - 24, 92, 48) + tx(COL.clients + 10, cy - 4, 11, c.ink, "Customers", 'font-weight="600"') + tx(COL.clients + 10, cy + 11, 8.8, c.muted, `${s.rps} / s`, MONO);
    if (s.noisy) out += box(COL.clients, 166, 92, 48, on ? c.accent2 : c.line, on ? 2 : 1.3) + tx(COL.clients + 10, 186, 11, c.ink, "One client", 'font-weight="600"') + tx(COL.clients + 10, 201, 8.8, on ? c.accent2 : c.muted, on ? `${s.noisy} / s` : "quiet", MONO);
    if (s.limit) {
      out += box(COL.gate, 92, 104, 92) + tx(COL.gate + 10, 110, 11, c.ink, "Gateway", 'font-weight="600"') + tx(COL.gate + 10, 123, 8.4, c.muted, "one client’s", MONO);
      const cells = 20;
      const full = Math.round((sn.tokens / s.burst) * cells);
      for (let i = 0; i < cells; i++) out += `<rect x="${COL.gate + 10 + (i % 10) * 8.5}" y="${130 + Math.floor(i / 10) * 9}" width="6.5" height="6.5" rx="3.2" fill="${i < full ? c.accent : c.lane}"/>`;
      out += tx(COL.gate + 10, 163, 8.6, sn.tokens < 1 ? c.bad : c.ink, `${Math.floor(sn.tokens)} of ${s.burst} tokens`, MONO) + tx(COL.gate + 10, 175, 8.4, c.muted, `+${s.limit} a second`, MONO);
    }
    out += box(COL.lb, 106, 110, 64, c.accent) + tx(COL.lb + 10, 126, 11, c.ink, "Load balancer", 'font-weight="600"') + tx(COL.lb + 10, 141, 8.8, c.muted, s.algo === "least" ? "fewest in flight" : "takes turns", MONO);
    if (s.kill !== null) out += tx(COL.lb + 10, 156, 8.4, c.muted, `check: ${s.checkS} s × ${s.checks}`, MONO);
    else out += tx(COL.lb + 10, 156, 8.4, c.muted, s.algo === "least" ? "least connections" : "round robin", MONO);
    const total = this.run.reqs;
    for (let i = 0; i < SERVERS; i++) {
      const y = srvY(i);
      const dead = i === s.kill && on;
      const gone = sn.removed[i];
      const slow = i === s.slow && on;
      const overloaded = sn.waiting[i] > 5;
      const bad = dead || slow || overloaded;
      out += `<g${gone ? ' opacity="0.55"' : ""}>` + box(COL.srv, y, 264, 44, bad ? c.bad : c.line, bad ? 1.8 : 1.3);
      out += tx(COL.srv + 10, y + 18, 11, c.ink, `Server ${i + 1}`, 'font-weight="600"');
      const note = gone ? "removed" : dead ? "still gets traffic" : slow ? "1 s each" : "0.1 s each";
      out += tx(COL.srv + 10, y + 33, 8.6, bad ? c.bad : c.muted, note, MONO);
      if (!dead) for (let k = 0; k < SLOTS; k++) out += `<rect x="${COL.srv + 92 + k * 15}" y="${y + 9}" width="12" height="12" rx="3" fill="${k < sn.inflight[i] ? (slow ? c.bad : c.accent) : c.lane}"/>`;
      if (!dead) out += tx(COL.srv + 92, y + 35, 8.6, overloaded ? c.bad : c.muted, sn.waiting[i] ? `${sn.waiting[i]} waiting` : "nobody waits", MONO);
      const t0 = this.now - 1000;
      const rate = total.reduce((m, q) => m + (q.server === i && q.t > t0 && q.t <= this.now ? 1 : 0), 0);
      out += tx(COL.srv + 254, y + 26, 10.5, c.ink, `${rate}/s`, `text-anchor="end" ${MONO}`) + "</g>";
    }
    return out;
  }

  private chart(c: Theme): string {
    const s = this.s;
    const x0 = 104;
    const w = 704 - x0;
    const secs = this.run.secs;
    const bw = w / secs.length;
    const t = this.now / 1000;
    const px = (v: number) => r(x0 + (v / secs.length) * w);
    const two = s.noisy > 0;
    let out = `<path d="M8 258 H712" stroke="${c.line}" stroke-width="1"/>`;
    if (this.hasIncident) {
      out += `<rect x="${px(s.window[0])}" y="266" width="${r(px(s.window[1]) - px(s.window[0]))}" height="130" fill="${c.warn}" fill-opacity="0.12"/>`;
    }
    const row = (label: string, base: number, h: number, max: number, get: (x: Sec) => Array<[number, string]>) => {
      out += `<text x="10" y="${base - h / 2 + 3}" font-size="10" fill="${c.ink}">${esc(label)}</text>`;
      secs.forEach((x, i) => {
        if (i > t - 0.2) return;
        let y = base;
        for (const [n, col] of get(x)) {
          if (!n) continue;
          const hh = r(Math.min(h, (n / max) * h));
          y = r(y - hh);
          out += `<rect x="${r(x0 + i * bw + 1)}" y="${y}" width="${r(bw - 2)}" height="${hh}" fill="${col}"/>`;
        }
      });
    };
    if (two) {
      row("Customers", 322, 46, s.rps * 1.35, (x) => [[x.ok, c.ok], [x.failed + x.limited, c.bad]]);
      row("Noisy client", 392, 56, s.noisy * 1.25, (x) => [[x.noisyOk, c.ok], [x.noisyFailed, c.bad], [x.noisyLimited, c.muted]]);
      if (s.limit) out += `<text x="704" y="276" text-anchor="end" font-size="8.8" ${MONO} fill="${c.muted}">grey = 429, turned away</text>`;
    } else {
      row("Customers", 392, 108, s.rps * 1.35, (x) => [[x.ok, c.ok], [x.failed, c.bad]]);
      const nt = this.run.noticedAt;
      if (nt !== null && t * 1000 >= nt) out += `<path d="M${px(nt / 1000)} 270 V392" stroke="${c.ink}" stroke-width="1.1" stroke-dasharray="3 3"/><text x="${r(px(nt / 1000) + 5)}" y="278" font-size="8.8" ${MONO} fill="${c.ink}">health check removes it</text>`;
    }
    out += `<path d="M${px(t)} 268 V396" stroke="${c.ink}" stroke-width="1.2"/>`;
    for (let k = 0; k <= secs.length; k += 5) out += `<text x="${px(k)}" y="409" text-anchor="${k === 0 ? "start" : k === secs.length ? "end" : "middle"}" font-size="8.8" ${MONO} fill="${c.muted}">${k} s</text>`;
    return out;
  }

  private drawTable(c: Theme): string {
    const tb = this.s.table!;
    const x = [14, 140, 420];
    let out = `<path d="M8 262 H712" stroke="${c.line}" stroke-width="1"/>`;
    tb.head.forEach((h, i) => (out += `<text x="${x[i]}" y="284" font-size="10.5" font-weight="650" fill="${c.ink}">${esc(h)}</text>`));
    const rowH = clamp(116 / tb.rows.length, 18, 28);
    tb.rows.forEach((row, ri) => row.forEach((cell, i) => (out += `<text x="${x[i]}" y="${r(306 + ri * rowH)}" font-size="10.2" fill="${i === 0 ? c.muted : c.ink}">${esc(cell)}</text>`)));
    return out;
  }
}
