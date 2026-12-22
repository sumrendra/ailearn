/**
 * Explain diagram for threads, connections and memory (`viewBox="0 0 720 420"`): replays a short run of `simulate()`.
 * Every square is a thread, every slot a connection, coloured by what its request is doing right now. The memory view
 * shows the pod's container filling up instead.
 */
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { MONO, clamp, esc, r, safeTheme } from "../sequence.ts";
import { CONTAINER_MB, CORES, DB_CORES, NO_FAULTS, fmtMs, heapMb, simulate, type Counts, type Doing, type Faults, type Sample, type SpringConfig, type SpringResult } from "./sim.ts";
import { SAFE } from "./lab.ts";

export interface LiveSceneState {
  /** On top of a well-built service. */
  config: Partial<SpringConfig>;
  faults: Partial<Faults>;
  view: "pools" | "memory";
  /** Simulated seconds per real second. */
  speed: number;
  durationS: number;
  window: [number, number];
}

export interface LiveMetrics {
  t: number;
  view: "pools" | "memory";
  up: boolean;
  /** Over the last 3 simulated seconds. */
  ok: number;
  threads: number;
  /** null = no limit. */
  threadMax: number | null;
  conns: number;
  connMax: number;
  connWait: number;
  live: number;
  heap: number;
  gcShare: number;
}

const SAMPLE_MS = 100;
const HOLD_S = 2.5;
const EMPTY: Counts = { thread: 0, core: 0, cpu: 0, gc: 0, conn: 0, query: 0, lock: 0, payment: 0 };
const IDLE: Sample = { t: 0, up: true, threads: 0, threadWait: 0, threadDoing: EMPTY, conns: 0, connWait: 0, connDoing: EMPTY, dbActive: 0, heapUsed: 0, live: 0, rss: 0, offHeap: 0, gc: false, pinned: 0 };

const THREADS = { x: 8, y: 32, w: 262, h: 228 };
const POOL = { x: 318, y: 32, w: 130, h: 166 };
const RIGHT = { x: 524, w: 188 };
const PAY_Y = 212;

export class LiveScene implements Engine<LiveSceneState> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private cfg: SpringConfig = SAFE;
  private faults: Faults = NO_FAULTS;
  private view: "pools" | "memory" = "pools";
  private speed = 2;
  private durationS = 30;
  private win: [number, number] = [5, 17];
  private run!: SpringResult;
  private clock = 0;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
    this.setState({});
  }

  setState(s: Partial<LiveSceneState>): void {
    this.cfg = { ...SAFE, ...s.config };
    this.faults = { ...NO_FAULTS, ...s.faults };
    this.view = s.view ?? "pools";
    this.speed = s.speed && s.speed > 0 ? s.speed : 2;
    this.durationS = s.durationS ?? 30;
    this.win = s.window ?? [5, 17];
    this.run = simulate(this.cfg, this.faults, { durationS: this.durationS, window: this.win, sampleMs: SAMPLE_MS });
    // With reduced motion the diagram stands still: show the end of the rush, when the effect is largest.
    this.clock = this.reduced ? (this.run.window ? this.win[1] - 1 : this.durationS * 0.7) / this.speed : 0.3 / this.speed;
  }

  update(dt: number): void {
    if (this.reduced || !Number.isFinite(dt) || dt <= 0) return;
    this.clock += dt;
    if (this.clock >= this.durationS / this.speed + HOLD_S) this.clock = 0;
  }

  /** Simulated ms. */
  private get now(): number {
    return Math.min(this.clock * this.speed, this.durationS) * 1000;
  }
  private sample(): Sample {
    const s = this.run.samples;
    return s[Math.min(s.length - 1, Math.floor(this.now / SAMPLE_MS))] ?? IDLE;
  }

  metrics(): LiveMetrics {
    const s = this.sample();
    const i = Math.min(this.run.seconds.length - 1, Math.floor(this.now / 1000));
    const recent = this.run.seconds.slice(Math.max(0, i - 2), i + 1);
    const sum = (f: (x: (typeof recent)[number]) => number) => recent.reduce((n, x) => n + f(x), 0);
    return {
      t: this.now / 1000,
      view: this.view,
      up: s.up,
      ok: sum((x) => x.ok) / Math.max(1, sum((x) => x.ok + x.failed)),
      threads: s.threads,
      threadMax: this.cfg.threads === "virtual" ? null : this.cfg.threads,
      conns: s.conns,
      connMax: this.cfg.pool,
      connWait: s.connWait,
      live: s.live,
      heap: heapMb(this.cfg),
      gcShare: sum((x) => x.gcMs) / (1000 * Math.max(1, recent.length)),
    };
  }

  describe(): string {
    const m = this.run.metrics;
    const c = this.cfg;
    if (this.view === "memory") {
      const why = this.run.crashes[0]?.why;
      const end = why === "oom" ? `It runs out of heap ${this.run.crashes.length === 1 ? "once" : `${this.run.crashes.length} times`}.` : why === "killed" ? `The container is killed ${this.run.crashes.length === 1 ? "once" : `${this.run.crashes.length} times`}.` : "It stays up.";
      return `A pod with ${CONTAINER_MB} MB and a heap of ${heapMb(c)} MB, for ${this.durationS} s. ${end} ${Math.round(m.gcShare * 100)}% of the time goes to garbage collection.`;
    }
    const threads = c.threads === "virtual" ? `up to ${m.maxThreads} virtual threads` : `${m.maxThreads} of ${c.threads} threads`;
    return `One pod over ${this.durationS} s. At the worst moment ${threads} and ${m.maxConns} of ${c.pool} connections are in use. ${Math.round(m.ok * 100)}% of requests are answered; the longest wait for a connection is ${fmtMs(m.connWaitMax)}.`;
  }

  /* ---------------- drawing ---------------- */
  render(theme: Theme): string {
    const c = safeTheme(theme);
    return this.header(c) + (this.view === "memory" ? this.memory(c) : this.pools(c)) + this.chart(c);
  }

  private text(x: number, y: number, size: number, fill: string, str: string, extra = ""): string {
    return `<text x="${r(x)}" y="${r(y)}" font-size="${size}" fill="${fill}" ${extra}>${esc(str)}</text>`;
  }

  private header(c: Theme): string {
    const f = this.faults;
    const t = this.now / 1000;
    let out = this.text(12, 19, 9.5, c.muted, `${t.toFixed(0)} s`, MONO);
    if (!this.run.window) return out;
    const on = t >= this.win[0] && t < this.win[1];
    const what = f.paymentSlowMs ? `Payment takes ${fmtMs(300 + f.paymentSlowMs)}` : `The rush: ${f.burst}× the traffic`;
    const label = on ? what : t >= this.win[1] ? "Back to normal traffic" : "Normal traffic";
    const w = Math.round(label.length * 5.2 + 20);
    out += `<rect x="${712 - w}" y="5" width="${w}" height="18" rx="9" fill="${on ? c.warn : c.lane}"/>`;
    return out + this.text(712 - w / 2, 17.2, 9.6, on ? c.surface : c.muted, label, 'text-anchor="middle" font-weight="600"');
  }

  private groups(c: Theme): Array<{ label: string; doing: Doing[]; color: string }> {
    return [
      { label: "working", doing: ["cpu", "query"], color: c.ok },
      { label: "waits for Payment", doing: ["payment"], color: c.accent },
      { label: "waits for a connection", doing: ["conn"], color: c.bad },
      { label: "waits for something else", doing: ["lock", "core", "gc"], color: c.muted },
    ];
  }
  private cells(counts: Counts, c: Theme): string[] {
    return this.groups(c).flatMap((g) => Array.from({ length: g.doing.reduce((n, d) => n + counts[d], 0) }, () => g.color));
  }

  private pools(c: Theme): string {
    const s = this.sample();
    const cfg = this.cfg;
    const virtual = cfg.threads === "virtual";
    const max = virtual ? 200 : (cfg.threads as number);
    const full = !virtual && s.threads >= max;
    let out = "";
    /* links, under the boxes */
    const flow = (x1: number, x2: number, y: number, n: number, col: string) => {
      const off = this.reduced ? 0 : -((this.clock * 28) % 12);
      return `<path d="M${x1} ${y} H${x2}" stroke="${c.line}" stroke-width="1.6"/>` + (n ? `<path d="M${x1} ${y} H${x2}" stroke="${col}" stroke-width="2.4" stroke-dasharray="4 8" stroke-dashoffset="${r(off)}"/>` : "");
    };
    out += flow(THREADS.x + THREADS.w, POOL.x, 112, s.conns + s.connWait, s.connWait ? c.bad : c.ok);
    out += flow(POOL.x + POOL.w, RIGHT.x, 112, s.dbActive, c.ok);
    out += flow(THREADS.x + THREADS.w, RIGHT.x, PAY_Y + 23, s.threadDoing.payment, c.accent);

    /* threads */
    const { x, y, w, h } = THREADS;
    out += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${c.surface}" stroke="${full ? c.bad : c.line}" stroke-width="${full ? 2 : 1.3}"/>`;
    out += this.text(x + 12, y + 20, 12.5, c.ink, virtual ? "Virtual threads" : "Tomcat threads", 'font-weight="650"');
    out += this.text(x + w - 12, y + 20, 9.6, full ? c.bad : c.muted, virtual ? `${s.threads}, no limit` : `${s.threads} of ${max}`, `text-anchor="end" ${MONO}${full ? ' font-weight="600"' : ""}`);
    const cols = 25;
    const total = virtual ? Math.min(300, s.threads) : 200;
    const cells = this.cells(s.threadDoing, c);
    const step = 9.55;
    for (let i = 0; i < total; i++) {
      const cx = x + 12 + (i % cols) * step;
      const cy = y + 30 + Math.floor(i / cols) * step;
      const col = cells[i];
      out += virtual
        ? `<circle cx="${r(cx + 3.6)}" cy="${r(cy + 3.6)}" r="3.4" fill="${col ?? c.lane}"/>`
        : `<rect x="${r(cx)}" y="${r(cy)}" width="7.6" height="7.6" rx="1.6" fill="${col ?? c.lane}"/>`;
    }
    const ly = y + 30 + (virtual ? 12 : 8) * step + 13;
    this.groups(c).forEach((g, i) => {
      const lx = x + 12 + (i % 2) * 124;
      const gy = ly + Math.floor(i / 2) * 14;
      out += `<rect x="${lx}" y="${r(gy - 7)}" width="8" height="8" rx="2" fill="${g.color}"/>` + this.text(lx + 12, gy, 8.8, c.muted, g.label);
    });
    if (virtual) {
      const by = y + h - 24;
      out += this.text(x + 12, by + 10, 9, c.muted, "carriers");
      for (let i = 0; i < CORES; i++) {
        const pin = i < s.pinned;
        out += `<rect x="${x + 58 + i * 48}" y="${by - 2}" width="44" height="17" rx="4" fill="${pin ? c.accent2 : c.lane}"/>` + this.text(x + 80 + i * 48, by + 9.6, 8.6, pin ? c.surface : c.muted, pin ? "pinned" : "free", 'text-anchor="middle"');
      }
    } else {
      const q = s.threadWait;
      const qy = ly + 36;
      out += this.text(x + 12, qy, 9.6, q ? c.bad : c.muted, !s.up ? "The app is restarting" : q ? `${q} requests wait for a thread` : "nobody waits for a thread", q ? 'font-weight="600"' : "");
      out += `<rect x="${x + 12}" y="${r(qy + 6)}" width="${w - 24}" height="6" rx="3" fill="${c.lane}"/>`;
      if (q) out += `<rect x="${x + 12}" y="${r(qy + 6)}" width="${r(clamp(q / 300, 0.02, 1) * (w - 24))}" height="6" rx="3" fill="${c.bad}"/>`;
      out += this.text(x + 12, qy + 30, 9, c.muted, "Product pages only need a thread.");
      out += this.text(x + 12, qy + 42, 9, c.muted, "If they fail, the threads are gone.");
    }

    /* connection pool */
    const pf = s.conns >= cfg.pool;
    out += `<rect x="${POOL.x}" y="${POOL.y}" width="${POOL.w}" height="${POOL.h}" rx="10" fill="${c.surface}" stroke="${pf && s.connWait ? c.bad : c.line}" stroke-width="${pf && s.connWait ? 2 : 1.3}"/>`;
    out += this.text(POOL.x + 11, POOL.y + 20, 12, c.ink, "Connections", 'font-weight="650"');
    out += this.text(POOL.x + 11, POOL.y + 34, 8.8, c.muted, `${s.conns} of ${cfg.pool} in use`, MONO);
    const slots = this.cells(s.connDoing, c);
    const few = cfg.pool <= 20;
    const pc = few ? 5 : 10;
    const size = few ? 18 : 9;
    const gap = few ? 4 : 1.8;
    for (let i = 0; i < cfg.pool; i++) {
      out += `<rect x="${r(POOL.x + 11 + (i % pc) * (size + gap))}" y="${r(POOL.y + 43 + Math.floor(i / pc) * (few ? 20 : 9.2))}" width="${size}" height="${few ? 16 : 7.4}" rx="${few ? 4 : 2}" fill="${slots[i] ?? c.lane}"/>`;
    }
    out += this.text(POOL.x + 11, POOL.y + POOL.h - 12, 9.6, s.connWait ? c.bad : c.muted, s.connWait ? `${s.connWait} wait for one` : "nobody waits", s.connWait ? 'font-weight="600"' : "");

    /* database and Payment */
    const busy = Math.min(DB_CORES, s.dbActive);
    const over = s.dbActive > 3 * DB_CORES;
    out += `<rect x="${RIGHT.x}" y="${POOL.y}" width="${RIGHT.w}" height="${POOL.h}" rx="10" fill="${c.surface}" stroke="${over ? c.bad : c.line}" stroke-width="${over ? 2 : 1.3}"/>`;
    out += this.text(RIGHT.x + 12, POOL.y + 20, 12, c.ink, "Database", 'font-weight="650"');
    out += this.text(RIGHT.x + 12, POOL.y + 34, 8.8, c.muted, `${this.faults.dbRttMs} ms away`, MONO);
    for (let i = 0; i < DB_CORES; i++) {
      out += `<rect x="${RIGHT.x + 12 + i * 42}" y="${POOL.y + 46}" width="38" height="26" rx="5" fill="${i < busy ? c.ok : c.lane}"/>` + this.text(RIGHT.x + 31 + i * 42, POOL.y + 62, 8.6, i < busy ? c.surface : c.muted, "core", 'text-anchor="middle"');
    }
    out += this.text(RIGHT.x + 12, POOL.y + 92, 9.6, over ? c.bad : c.muted, `${s.dbActive} ${s.dbActive === 1 ? "query" : "queries"} at once`, over ? 'font-weight="600"' : "");
    if (over) out += this.text(RIGHT.x + 12, POOL.y + 106, 9, c.bad, "they slow each other down");
    out += this.text(RIGHT.x + 12, POOL.y + POOL.h - 24, 9, c.muted, cfg.fetch === "lazy" ? "order list: 51 queries" : "order list: 1 query", MONO);
    out += this.text(RIGHT.x + 12, POOL.y + POOL.h - 11, 9, c.muted, "checkout: 5 queries", MONO);
    const slow = this.faults.paymentSlowMs > 0 && this.now >= this.win[0] * 1000 && this.now < this.win[1] * 1000;
    out += `<rect x="${RIGHT.x}" y="${PAY_Y}" width="${RIGHT.w}" height="48" rx="10" fill="${c.surface}" stroke="${slow ? c.warn : c.line}" stroke-width="${slow ? 2 : 1.3}"/>`;
    out += this.text(RIGHT.x + 12, PAY_Y + 20, 12, c.ink, "Payment", 'font-weight="650"');
    out += this.text(RIGHT.x + 12, PAY_Y + 35, 8.8, slow ? c.warn : c.muted, `${fmtMs(300 + (slow ? this.faults.paymentSlowMs : 0))} per card · ${s.threadDoing.payment} calls open`, MONO);
    return out;
  }

  /** The container as a glass that fills up: what isn’t heap at the left, the heap beside it. */
  private memory(c: Theme): string {
    const s = this.sample();
    const max = heapMb(this.cfg);
    const x0 = 30;
    const unit = 660 / 1240;
    const w = (mb: number) => r(mb * unit);
    const y = 92;
    const h = 62;
    const limit = r(x0 + CONTAINER_MB * unit);
    let out = this.text(x0, 48, 12.5, c.ink, "One pod", 'font-weight="650"');
    out += this.text(x0, 63, 9.4, c.muted, `limit ${CONTAINER_MB} MB · heap up to ${max} MB (${this.cfg.heap}%)`, MONO);
    out += `<rect x="${x0}" y="${y}" width="${r(limit - x0)}" height="${h}" rx="6" fill="${c.lane}"/>`;
    out += `<path d="M${limit} ${y - 12} V${y + h + 12}" stroke="${c.bad}" stroke-width="2"/>` + this.text(limit, y - 17, 9.6, c.bad, "limit", 'text-anchor="middle" font-weight="600"');
    if (!s.up) {
      const why = [...this.run.crashes].reverse().find((k) => k.t <= this.now + SAMPLE_MS)?.why;
      out += this.text((x0 + limit) / 2, y + 28, 14, c.bad, why === "killed" ? "OOMKilled · exit code 137" : "java.lang.OutOfMemoryError: Java heap space", 'text-anchor="middle" font-weight="650"');
      return out + this.text((x0 + limit) / 2, y + 46, 10, c.muted, "restarting…", 'text-anchor="middle"');
    }
    // committed heap stays claimed even after a collection
    const committed = Math.max(0, s.rss - s.offHeap);
    // What isn't heap comes first, so the dashed line shows how far both can go together.
    const hx0 = r(x0 + s.offHeap * unit);
    out += `<rect x="${x0}" y="${y}" width="${w(s.offHeap)}" height="${h}" rx="6" fill="${c.accent2}" fill-opacity="0.75"/>`;
    out += `<rect x="${hx0}" y="${y}" width="${w(committed)}" height="${h}" rx="6" fill="${c.accentSoft}"/>`;
    out += `<rect x="${hx0}" y="${y}" width="${w(Math.max(s.live, s.heapUsed))}" height="${h}" rx="6" fill="${c.accent}" fill-opacity="0.35"/>`;
    out += `<rect x="${hx0}" y="${y}" width="${w(s.live)}" height="${h}" rx="6" fill="${c.accent}"/>`;
    const hx = r(hx0 + max * unit);
    out += `<path d="M${hx} ${y - 6} V${y + h + 6}" stroke="${c.accent}" stroke-width="1.6" stroke-dasharray="4 3"/>` + this.text(clamp(hx, 90, 655), y + h + 18, 9.4, c.accent, "heap may grow to here", 'text-anchor="middle"');
    const facts: Array<[string, string, string]> = [
      [c.accent, "still in use after GC", `${Math.round(s.live)} MB`],
      [`${c.accent}" fill-opacity="0.35`, "garbage, until the next GC", `${Math.round(Math.max(0, s.heapUsed - s.live))} MB`],
      [c.accent2, "not heap: stacks, metaspace, buffers", `${Math.round(s.offHeap)} MB`],
    ];
    facts.forEach(([col, label, v], i) => {
      const fx = x0 + [0, 190, 390][i];
      out += `<rect x="${fx}" y="196" width="10" height="10" rx="2" fill="${col}"/>` + this.text(fx + 15, 205, 10, c.muted, label) + this.text(fx + 15, 221, 12, c.ink, v, `font-weight="600" ${MONO}`);
    });
    const gc = this.metrics().gcShare;
    out += this.text(x0, 250, 10.5, gc > 0.15 ? c.bad : c.muted, `${Math.round(gc * 100)}% of the time goes to garbage collection`, gc > 0.15 ? 'font-weight="600"' : "");
    if (s.gc) out += `<rect x="600" y="237" width="90" height="19" rx="9.5" fill="${c.warn}"/>` + this.text(645, 250, 9.6, c.surface, "GC pause", 'text-anchor="middle" font-weight="600"');
    return out;
  }

  private chart(c: Theme): string {
    const x0 = 84;
    const w = 704 - x0;
    const secs = this.run.seconds;
    const bw = w / secs.length;
    const t = this.now / 1000;
    const px = (s: number) => r(x0 + (s / secs.length) * w);
    const memory = this.view === "memory";
    let out = `<path d="M8 272 H712" stroke="${c.line}" stroke-width="1"/>`;
    if (this.run.window) {
      out += `<rect x="${px(this.win[0])}" y="280" width="${r(px(this.win[1]) - px(this.win[0]))}" height="116" fill="${c.warn}" fill-opacity="0.12"/>`;
      out += this.text((px(this.win[0]) + px(this.win[1])) / 2, 291, 8.8, c.warn, "rush", `text-anchor="middle" ${MONO}`);
    }
    const H = memory ? 30 : 48;
    const base = memory ? 326 : 350;
    out += this.text(10, base - 12, 10, c.ink, "Requests");
    out += this.text(10, memory ? 372 : 379, 10, c.ink, memory ? "Heap" : "Product page");
    const peak = Math.max(1, ...secs.map((s) => s.ok + s.failed));
    const max = heapMb(this.cfg);
    if (memory) out += `<path d="M${x0} 338 H704" stroke="${c.accent}" stroke-width="1" stroke-dasharray="4 3"/>`;
    const products = this.faults.products * 1.2;
    secs.forEach((s, i) => {
      if (i > t - 0.2) return;
      const x = r(x0 + i * bw + 1);
      const bwi = r(bw - 2);
      const okH = (s.ok / peak) * H;
      const badH = (s.failed / peak) * H;
      out += `<rect x="${x}" y="${r(base - okH)}" width="${bwi}" height="${r(okH)}" fill="${c.ok}"/>`;
      if (badH) out += `<rect x="${x}" y="${r(base - okH - badH)}" width="${bwi}" height="${r(badH)}" fill="${c.bad}"/>`;
      if (memory) {
        const mh = (mb: number) => r((Math.min(mb, max) / max) * 56);
        if (s.up) out += `<rect x="${r(x - 1)}" y="${r(394 - mh(s.heapUsed))}" width="${r(bw)}" height="${mh(s.heapUsed)}" fill="${c.accent}" fill-opacity="0.22"/><rect x="${r(x - 1)}" y="${r(394 - mh(s.live))}" width="${r(bw)}" height="${mh(s.live)}" fill="${c.accent}"/>`;
        else out += `<rect x="${r(x - 1)}" y="338" width="${r(bw)}" height="56" fill="${c.bad}" fill-opacity="0.25"/>`;
      } else {
        const hv = r(clamp(s.productFailed / Math.max(1, products), 0, 1) * 22);
        out += `<rect x="${x}" y="${r(364 + hv)}" width="${bwi}" height="${r(22 - hv)}" fill="${c.ok}"/>`;
        if (hv) out += `<rect x="${x}" y="364" width="${bwi}" height="${hv}" fill="${c.bad}"/>`;
      }
    });
    out += `<path d="M${px(Math.min(t, secs.length))} 296 V396" stroke="${c.ink}" stroke-width="1.2"/>`;
    for (let s = 0; s <= secs.length; s += 5) out += this.text(px(s), 409, 8.8, c.muted, `${s} s`, `text-anchor="${s === 0 ? "start" : s === secs.length ? "end" : "middle"}" ${MONO}`);
    return out;
  }
}
