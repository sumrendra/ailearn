/**
 * "Splitting and talking" and "When a service is slow" Explain diagram (`viewBox="0 0 720 420"`): replays a short run of
 * `simulate()`. Shows the Order service's threads and what each one waits for, the services it calls, breaker state,
 * and the share of requests that work, second by second.
 */
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { MONO, clamp, esc, r, safeTheme } from "../sequence.ts";
import { BULKHEAD, DEFAULT_CONFIG, DEP_NAME, NO_FAULTS, THREADS, fmtMs, simulate, type Dep, type Faults, type Hop, type MicroConfig, type MicroResult, type Sample } from "./sim.ts";

export interface LiveTable {
  head: string[];
  rows: string[][];
  /** Column to highlight. */
  on?: number;
}

export interface LiveSceneState {
  config: Partial<MicroConfig>;
  faults: Partial<Faults>;
  layout: "monolith" | "services";
  /** One database for everyone, or one per service. */
  dbs: "shared" | "own";
  /** Shown instead of the traffic chart. */
  table: LiveTable | null;
  /** Simulated seconds per real second. */
  speed: number;
  /** Replay length and the incident window, in simulated seconds. */
  durationS: number;
  window: [number, number];
}

export interface LiveMetrics {
  t: number;
  layout: "monolith" | "services";
  dbs: "shared" | "own";
  table: boolean;
  /** Over the last 3 simulated seconds. */
  checkoutOk: number;
  viewsOk: number;
  threads: number;
  waiting: number;
  breakerOpen: boolean;
}

const DEPS: readonly Dep[] = ["loyalty", "inventory", "payment", "shipping", "email"];
const SAMPLE_MS = 100;
const HOLD_S = 2.5;
/** Shortest time a moving dot stays on screen, in real seconds. */
const DOT_S = 0.5;

const ORDER = { x: 208, y: 34, w: 222, h: 224 };
const DEP_X = 524;
const depY = (i: number) => 34 + i * 45 + 22;

const IDLE: Sample = { t: 0, threads: 0, waiting: 0, payBusy: 0, payWaiting: 0, inflight: { loyalty: 0, inventory: 0, payment: 0, shipping: 0, email: 0 }, breakers: {} };

export class LiveScene implements Engine<LiveSceneState> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private cfg: MicroConfig = DEFAULT_CONFIG;
  private faults: Faults = NO_FAULTS;
  private layout: "monolith" | "services" = "services";
  private dbs: "shared" | "own" = "own";
  private table: LiveTable | null = null;
  private speed = 2;
  private durationS = 30;
  private win: [number, number] = [5, 17];
  private run!: MicroResult;
  private hops: Hop[] = [];
  private clock = 0;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
    this.setState({});
  }

  setState(s: Partial<LiveSceneState>): void {
    this.cfg = { ...DEFAULT_CONFIG, gatewayRetry: false, retry: "off", email: "event", ...s.config };
    this.faults = { ...NO_FAULTS, ...s.faults };
    this.layout = s.layout ?? "services";
    this.dbs = s.dbs ?? (this.layout === "monolith" ? "shared" : "own");
    this.table = s.table ?? null;
    this.speed = s.speed && s.speed > 0 ? s.speed : 2;
    this.durationS = s.durationS ?? 30;
    this.win = s.window ?? [5, 17];
    this.run = simulate(this.cfg, this.faults, { durationS: this.durationS, window: this.win, sampleMs: SAMPLE_MS });
    // Show a thinned-out set of messages when time runs fast, so single dots can still be followed.
    const stride = Math.max(1, Math.round(this.speed * 2.5));
    this.hops = [...this.run.hops].sort((a, b) => a.t0 - b.t0).filter((_, i) => i % stride === 0);
    // With reduced motion the diagram stands still: show the end of the incident, when the effect is largest.
    this.clock = this.reduced ? (this.run.window ? this.win[1] - 1 : this.durationS / 2) / this.speed : 0.4 / this.speed;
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

  private get incident(): boolean {
    const t = this.now / 1000;
    return this.run.window !== null && t >= this.win[0] && t < this.win[1];
  }

  metrics(): LiveMetrics {
    const s = this.sample();
    const i = Math.min(this.run.seconds.length - 1, Math.floor(this.now / 1000));
    const recent = this.run.seconds.slice(Math.max(0, i - 2), i + 1);
    const sum = (f: (x: (typeof recent)[number]) => number) => recent.reduce((n, x) => n + f(x), 0);
    const ok = sum((x) => x.ok);
    const views = sum((x) => x.viewsOk);
    return {
      t: this.now / 1000,
      layout: this.layout,
      dbs: this.dbs,
      table: this.table !== null,
      checkoutOk: ok / Math.max(1, ok + sum((x) => x.failed)),
      viewsOk: views / Math.max(1, views + sum((x) => x.viewsFailed)),
      threads: s.threads,
      waiting: s.waiting,
      breakerOpen: Object.values(s.breakers).includes("open"),
    };
  }

  describe(): string {
    const m = this.run.metrics;
    if (this.layout === "monolith") return "One app: every part runs in the same process and shares one database. A call between parts is a function call.";
    if (this.table) return this.dbs === "shared" ? "Six services that all read and write the same database." : "Six services, each with its own database. They talk over the network.";
    const f = this.faults;
    const what = f.bankSlowMs ? `Payment’s bank takes ${fmtMs(f.bankSlowMs)} longer` : f.paymentBrownout ? `Payment loses ${Math.round(f.paymentBrownout * 100)}% of its capacity` : f.loyaltySlowMs ? `Loyalty takes ${fmtMs(f.loyaltySlowMs)} longer` : f.emailDown ? "Email is down" : "Nothing is wrong";
    const when = this.run.window ? ` from ${this.win[0]} s to ${this.win[1]} s` : "";
    return `${what}${when}. Over the whole ${this.durationS} s, ${Math.round(m.checkoutOk * 100)}% of checkouts and ${Math.round(m.viewsOk * 100)}% of history pages work. At the worst moment ${m.maxThreads} of ${THREADS} threads are busy.`;
  }

  /* ---------------- drawing ---------------- */
  render(theme: Theme): string {
    const c = safeTheme(theme);
    const mono = this.layout === "monolith";
    let out = "";
    if (mono) {
      out += `<rect x="196" y="22" width="516" height="244" rx="14" fill="${c.accentSoft}" stroke="${c.accent}" stroke-width="1.4"/>`;
    }
    out += this.header(c);
    // dots go under the boxes, so they never cover a label
    out += this.links(c) + this.dots(c) + this.left(c) + this.orderBox(c) + this.deps(c);
    return out + (this.table ? this.drawTable(this.table, c) : this.chart(c));
  }

  private header(c: Theme): string {
    const f = this.faults;
    if (this.table || !this.run.window) return "";
    const on = this.incident;
    const past = this.now / 1000 >= this.win[1];
    const what = f.bankSlowMs ? (f.bankSlowMs >= 5000 ? "Payment’s bank hangs" : "Payment’s bank is slow") : f.paymentBrownout ? "Payment is overloaded" : f.loyaltySlowMs ? "Loyalty is slow" : f.emailDown ? "Email is down" : "Incident";
    const text = on ? what : past ? `${what.replace(/ is | hangs/, (x) => (x === " hangs" ? " hung" : " was "))}; now it’s healthy again` : "All healthy";
    const w = Math.round(text.length * 5.1 + 20);
    return (
      `<text x="14" y="19" font-size="9.5" ${MONO} fill="${c.muted}">${(this.now / 1000).toFixed(0)} s</text>` +
      `<rect x="${704 - w}" y="5" width="${w}" height="18" rx="9" fill="${on ? c.bad : c.lane}"/>` +
      `<text x="${r(704 - w / 2)}" y="17.2" text-anchor="middle" font-size="9.6" font-weight="600" fill="${on ? c.surface : c.muted}">${esc(text)}</text>`
    );
  }

  private left(c: Theme): string {
    const box = (x: number, w: number, title: string, sub: string) =>
      `<rect x="${x}" y="122" width="${w}" height="46" rx="8" fill="${c.surface}" stroke="${c.line}" stroke-width="1.3"/>` +
      `<text x="${x + w / 2}" y="142" text-anchor="middle" font-size="11" font-weight="600" fill="${c.ink}">${esc(title)}</text>` +
      `<text x="${x + w / 2}" y="156" text-anchor="middle" font-size="8.4" ${MONO} fill="${c.muted}">${esc(sub)}</text>`;
    return box(8, 76, "Customers", "20 / s") + (this.layout === "monolith" ? "" : box(104, 80, "Gateway", this.cfg.gatewayRetry ? "retries ×3" : "one address"));
  }

  private links(c: Theme): string {
    const mono = this.layout === "monolith";
    let out = `<path d="M84 145 H${mono ? 208 : 104}" stroke="${c.line}" stroke-width="1.6"/>`;
    if (!mono) out += `<path d="M184 145 H208" stroke="${c.line}" stroke-width="1.6"/>`;
    DEPS.forEach((_, i) => {
      out += `<path d="M430 ${depY(i)} H${DEP_X}" stroke="${mono ? c.accent : c.line}" stroke-width="1.6"${mono ? ' stroke-dasharray="2 4"' : ""}/>`;
    });
    if (mono) out += `<text x="477" y="${depY(0) - 6}" text-anchor="middle" font-size="8.4" ${MONO} fill="${c.muted}">function calls</text>`;
    return out;
  }

  private orderBox(c: Theme): string {
    const { x, y, w, h } = ORDER;
    const mono = this.layout === "monolith";
    const s = this.sample();
    const full = !mono && s.threads >= THREADS;
    let out = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${c.surface}" stroke="${full ? c.bad : c.line}" stroke-width="${full ? 2 : 1.3}"/>`;
    const text = (tx: number, ty: number, size: number, fill: string, str: string, extra = "") => `<text x="${tx}" y="${ty}" font-size="${size}" fill="${fill}" ${extra}>${esc(str)}</text>`;
    out += text(x + 12, y + 20, 12.5, c.ink, mono ? "Orders" : "Order service", 'font-weight="650"');
    if (mono || this.table) {
      const lines = mono
        ? ["loyalty.points(customer)", "inventory.reserve(items)", "payment.charge(card)", "shipping.book(address)", "email.send(receipt)", "", "db.commit()   // all or nothing"]
        : ["GET  http://loyalty/points", "POST http://inventory/reserve", "POST http://payment/charges", "POST http://shipping/parcels", "POST http://email/messages"];
      out += text(x + 12, y + 37, 9.6, c.muted, "checkout and order history");
      out += text(x + 12, y + 72, 10, c.ink, "checkout() {", MONO);
      lines.forEach((l, i) => (out += text(x + 22, y + 90 + i * 16, 9.4, c.muted, l, MONO)));
      out += text(x + 12, y + 90 + lines.length * 16, 10, c.ink, "}", MONO);
      return out + (this.dbs === "own" ? this.cylinder(x + w - 26, y + h - 34, "", c, 1) : "");
    }
    const cfg = this.cfg;
    const chips = [cfg.timeout ? `timeout ${fmtMs(cfg.timeout)}` : "no timeout", cfg.retry === "off" ? "" : cfg.retry === "immediate" ? "retries ×3" : "backoff ×3", cfg.breaker === "off" ? "" : "breaker", cfg.bulkhead ? `bulkhead ${BULKHEAD}` : "", cfg.fallback && this.faults.loyaltySlowMs ? "fallback" : ""].filter(Boolean).join(" · ");
    out += text(x + 12, y + 35, 8.6, c.muted, chips, MONO);

    // one square per worker thread, coloured by what it waits for
    const kinds: Array<[string, string, number]> = [
      ["Payment", c.accent2, s.inflight.payment],
      ["Loyalty", c.accent, s.inflight.loyalty],
      ["other services", c.muted, s.inflight.inventory + s.inflight.shipping + s.inflight.email],
    ];
    const cells: string[] = [];
    for (const [, col, n] of kinds) for (let i = 0; i < n && cells.length < THREADS; i++) cells.push(col);
    while (cells.length < Math.min(THREADS, s.threads)) cells.push(c.ink);
    const gx = x + 12;
    const gy = y + 48;
    for (let i = 0; i < THREADS; i++) {
      const col = cells[i];
      out += `<rect x="${gx + (i % 10) * 20}" y="${gy + Math.floor(i / 10) * 17}" width="17" height="14" rx="3" fill="${col ?? c.lane}"${col ? "" : ` stroke="${c.line}" stroke-width="0.8"`}/>`;
    }
    out += text(gx, gy + 66, 9.6, full ? c.bad : c.ink, `${s.threads} of ${THREADS} threads busy`, 'font-weight="600"');
    kinds.forEach(([label, col], i) => {
      const lx = gx + [0, 58, 116][i];
      out += `<rect x="${lx}" y="${gy + 73}" width="8" height="8" rx="2" fill="${col}"/>` + text(lx + 11, gy + 80.5, 8.6, c.muted, label === "other services" ? "other" : label);
    });
    // requests that can't get a thread
    const q = s.waiting;
    out += text(gx, gy + 100, 9.6, q ? c.bad : c.muted, q ? `${q} requests wait for a thread` : "nobody waits for a thread", q ? 'font-weight="600"' : "");
    out += `<rect x="${gx}" y="${gy + 106}" width="197" height="6" rx="3" fill="${c.lane}"/>`;
    if (q) out += `<rect x="${gx}" y="${gy + 106}" width="${r(Math.max(3, Math.min(1, q / 100) * 197))}" height="6" rx="3" fill="${c.bad}"/>`;
    out += text(gx, gy + 134, 9, c.muted, "History pages only need a thread");
    out += text(gx, gy + 146, 9, c.muted, "and this service’s own database.");
    if (this.dbs === "own") out += this.cylinder(x + w - 26, y + h - 34, "", c, 1);
    return out;
  }

  private cylinder(cx: number, cy: number, label: string, c: Theme, tone: 0 | 1): string {
    const col = tone ? c.accent : c.ink;
    return (
      `<g fill="${c.surface}" stroke="${col}" stroke-width="1.2"><path d="M${cx - 9} ${cy} V${cy + 12} A9 3.5 0 0 0 ${cx + 9} ${cy + 12} V${cy}"/><ellipse cx="${cx}" cy="${cy}" rx="9" ry="3.5"/></g>` +
      (label ? `<text x="${cx}" y="${cy + 28}" text-anchor="middle" font-size="8.6" ${MONO} fill="${c.muted}">${esc(label)}</text>` : "")
    );
  }

  private deps(c: Theme): string {
    const mono = this.layout === "monolith";
    const shared = this.dbs === "shared";
    const s = this.sample();
    const f = this.faults;
    const on = this.incident;
    const bw = shared ? 112 : 180;
    let out = "";
    DEPS.forEach((d, i) => {
      const y = depY(i) - 19;
      const sick = !mono && on && ((d === "payment" && (f.bankSlowMs > 0 || f.paymentBrownout > 0)) || (d === "loyalty" && f.loyaltySlowMs > 0) || (d === "email" && f.emailDown));
      const overloaded = d === "payment" && s.payWaiting > 20;
      const sub = mono
        ? "module"
        : sick
          ? d === "email" ? "down" : d === "loyalty" ? `+${fmtMs(f.loyaltySlowMs)} per call` : f.bankSlowMs ? `bank: +${fmtMs(f.bankSlowMs)} per call` : `${Math.round((1 - f.paymentBrownout) * 100)}% capacity · ${s.payWaiting} queued`
          : overloaded
            ? `healthy, but ${s.payWaiting} calls queued`
            : d === "payment" ? "25 calls/s at most" : d === "loyalty" ? "points: optional" : d === "inventory" ? "reserve stock" : d === "shipping" ? "book the parcel" : "send the receipt";
      const col = sick || overloaded ? c.bad : c.line;
      out += `<rect x="${DEP_X}" y="${y}" width="${bw}" height="38" rx="8" fill="${c.surface}" stroke="${col}" stroke-width="${sick || overloaded ? 2 : 1.3}"/>`;
      out += `<text x="${DEP_X + 10}" y="${y + 16}" font-size="11" font-weight="600" fill="${c.ink}">${DEP_NAME[d]}</text>`;
      out += `<text x="${DEP_X + 10}" y="${y + 29}" font-size="8.8" ${MONO} fill="${sick || overloaded ? c.bad : c.muted}">${esc(shared && !mono ? "" : sub)}</text>`;
      if (!shared) out += this.cylinder(DEP_X + bw - 18, y + 13, "", c, 1);
      if (shared) out += `<path d="M${DEP_X + bw} ${depY(i)} H660" stroke="${mono ? c.accent : c.bad}" stroke-width="1.3"/>`;
      // breaker on the link
      const st = s.breakers[d];
      if (!mono && !this.table && st) {
        const open = st !== "closed";
        out += `<circle cx="456" cy="${depY(i)}" r="8" fill="${open ? c.bad : c.surface}" stroke="${open ? c.bad : c.ok}" stroke-width="1.4"/>`;
        out += `<text x="456" y="${depY(i) + 3.4}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${open ? c.surface : c.ok}">${st === "open" ? "✕" : st === "half-open" ? "?" : "✓"}</text>`;
      }
      if (d === "email" && this.cfg.email === "event" && !mono && !this.table) {
        const waiting = this.emailBacklog();
        const x = 448;
        out += `<rect x="${x}" y="${depY(i) - 13}" width="56" height="26" rx="6" fill="${c.accentSoft}" stroke="${c.accent}" stroke-width="1.2"/>`;
        out += `<text x="${x + 28}" y="${depY(i) - 1.5}" text-anchor="middle" font-size="9" font-weight="600" fill="${c.ink}">Kafka</text>`;
        out += `<text x="${x + 28}" y="${depY(i) + 8.5}" text-anchor="middle" font-size="7.8" ${MONO} fill="${c.muted}">${waiting} wait</text>`;
      }
    });
    if (shared) {
      out += `<rect x="660" y="36" width="42" height="218" rx="8" fill="${c.surface}" stroke="${mono ? c.accent : c.bad}" stroke-width="1.4"/>`;
      out += `<text x="684" y="145" transform="rotate(-90 684 145)" text-anchor="middle" font-size="10.5" font-weight="600" fill="${c.ink}">one database</text>`;
    }
    if (mono) out += `<text x="704" y="17" text-anchor="end" font-size="9.6" font-weight="600" fill="${c.accent}">one app, one process, one deploy</text>`;
    return out;
  }

  /** Confirmed orders whose email hasn't gone out yet. */
  private emailBacklog(): number {
    const t = this.now;
    let n = 0;
    for (const o of this.run.orders) {
      if (o.at > t) break;
      const queued = o.steps.find((x) => x.to === "kafka" && x.label === "OrderConfirmed");
      if (!queued || o.at + queued.t > t) continue;
      const sent = o.spans.find((x) => x.svc === "email" && x.status === "ok");
      if (!sent || o.at + sent.end > t) n++;
    }
    return n;
  }

  private dots(c: Theme): string {
    if (this.reduced) return "";
    const t = this.now;
    if (t >= this.durationS * 1000) return "";
    const minMs = DOT_S * this.speed * 1000;
    let out = "";
    for (const h of this.hops) {
      if (h.t0 > t) break;
      const life = Math.max(minMs, h.t1 - h.t0);
      if (t > h.t0 + life) continue;
      const p = (t - h.t0) / life;
      const leg = Math.min(0.4, (minMs * 0.5) / life);
      const pos = p < leg ? p / leg : p > 1 - leg ? (1 - p) / leg : 1;
      const back = p > 1 - leg;
      let x: number;
      let y: number;
      if (h.from === "gateway") {
        x = 84 + (ORDER.x - 84) * pos;
        y = 145;
      } else {
        const i = DEPS.indexOf(h.to as Dep);
        if (i < 0) continue;
        const x0 = h.from === "kafka" ? 504 : 430;
        x = x0 + (DEP_X - x0) * pos;
        y = depY(i);
      }
      out += `<circle cx="${r(x)}" cy="${y}" r="3.4" fill="${back ? (h.ok ? c.ok : c.bad) : c.accent}"/>`;
    }
    return out;
  }

  private chart(c: Theme): string {
    const x0 = 84;
    const w = 704 - x0;
    const secs = this.run.seconds;
    const bw = w / secs.length;
    const t = this.now / 1000;
    const px = (s: number) => r(x0 + (s / secs.length) * w);
    let out = `<path d="M8 272 H712" stroke="${c.line}" stroke-width="1"/>`;
    if (this.run.window) {
      out += `<rect x="${px(this.win[0])}" y="280" width="${r(px(this.win[1]) - px(this.win[0]))}" height="116" fill="${c.warn}" fill-opacity="0.12"/>`;
      out += `<text x="${r((px(this.win[0]) + px(this.win[1])) / 2)}" y="291" text-anchor="middle" font-size="8.8" ${MONO} fill="${c.warn}">incident</text>`;
    }
    out += `<text x="10" y="338" font-size="10" fill="${c.ink}">Checkouts</text><text x="10" y="379" font-size="10" fill="${c.ink}">History</text>`;
    const unit = 50 / 12;
    secs.forEach((s, i) => {
      if (i > t - 0.2) return;
      const x = r(x0 + i * bw + 1);
      const bwi = r(bw - 2);
      out += `<rect x="${x}" y="${r(350 - s.ok * unit)}" width="${bwi}" height="${r(s.ok * unit)}" fill="${c.ok}"/>`;
      if (s.failed) out += `<rect x="${x}" y="${r(350 - (s.ok + s.failed) * unit)}" width="${bwi}" height="${r(s.failed * unit)}" fill="${c.bad}"/>`;
      const n = Math.max(1, s.viewsOk + s.viewsFailed);
      const hv = (s.viewsFailed / n) * 22;
      out += `<rect x="${x}" y="${r(386 - 22 + hv)}" width="${bwi}" height="${r(22 - hv)}" fill="${c.ok}"/>`;
      if (hv) out += `<rect x="${x}" y="364" width="${bwi}" height="${r(hv)}" fill="${c.bad}"/>`;
      if (s.open) out += `<rect x="${r(x - 1)}" y="354" width="${r(bw)}" height="3.5" fill="${c.accent}"/>`;
    });
    out += `<path d="M${px(Math.min(t, secs.length))} 296 V396" stroke="${c.ink}" stroke-width="1.2"/>`;
    for (let s = 0; s <= secs.length; s += 5) out += `<text x="${px(s)}" y="409" text-anchor="${s === 0 ? "start" : s === secs.length ? "end" : "middle"}" font-size="8.8" ${MONO} fill="${c.muted}">${s} s</text>`;
    if (secs.some((s) => s.open)) out += `<text x="10" y="359" font-size="8.6" fill="${c.accent}">breaker open</text>`;
    return out;
  }

  private drawTable(tb: LiveTable, c: Theme): string {
    const cols = tb.head.length;
    const x0 = 12;
    const w0 = 150;
    const cw = (696 - w0) / Math.max(1, cols - 1);
    const colX = (i: number) => (i === 0 ? x0 : x0 + w0 + (i - 1) * cw);
    const rowH = Math.min(26, 108 / tb.rows.length);
    let out = `<path d="M8 276 H712" stroke="${c.line}" stroke-width="1"/>`;
    if (tb.on !== undefined) out += `<rect x="${r(colX(tb.on) - 6)}" y="281" width="${r(cw - 4)}" height="${r(22 + rowH * tb.rows.length + 4)}" rx="7" fill="${c.accentSoft}"/>`;
    tb.head.forEach((h, i) => (out += `<text x="${r(colX(i))}" y="296" font-size="10.5" font-weight="650" fill="${i === tb.on ? c.accent : c.ink}">${esc(h)}</text>`));
    tb.rows.forEach((row, ri) => {
      const y = r(303 + rowH * (ri + 0.68));
      row.forEach((cell, i) => (out += `<text x="${r(colX(i))}" y="${y}" font-size="10.2" fill="${i === 0 ? c.muted : c.ink}">${esc(cell)}</text>`));
    });
    return out;
  }
}

/** Percent for the stats bar. */
export const pctLabel = (v: number): string => `${Math.round(clamp(v, 0, 1) * 100)}%`;
