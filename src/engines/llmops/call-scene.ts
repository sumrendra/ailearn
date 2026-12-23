/** Explain diagram for one or two model calls on a time line (`viewBox="0 0 720 420"`): when the model has its words, when the customer sees them, what it costs. */
import { MONO, clamp, esc, r, safeTheme } from "../sequence.ts";
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { callCost } from "./sim.ts";

export interface CallSpec {
  title: string;
  model: "small" | "large";
  /** Prompt tokens at full price, and tokens read from the prompt cache. */
  fresh: number;
  cached?: number;
  out: number;
  stream: boolean;
  /** Split the bill into input and output. Off until the step that asks about it. */
  bill?: boolean;
}
export interface CallState {
  calls: CallSpec[];
}
export interface CallMetrics {
  firstS: number;
  lastS: number;
  cents: number;
}
const REPLY =
  "Yes, you get both back. The first charge was a deposit, and the hotel releases it within seven days. The second one is the real payment, so it stays. If the deposit is still there next Friday, open a dispute here in the app, and we will ask the hotel for you.";
const HOLD_S = 3;
const X0 = 92;
const X1 = 696;
const num = (n: number) => n.toLocaleString("en-US");
const cents = (d: number) => `${(d * 100).toFixed(2)}¢`;

export class CallScene implements Engine<CallState> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private calls: CallSpec[] = [];
  private clock = 0;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
  }
  setState(st: Partial<CallState>): void {
    this.calls = (st.calls ?? []).slice(0, 2);
    this.clock = 0;
  }
  private cost(c: CallSpec) {
    return callCost(c.model, { fresh: c.fresh, cached: c.cached, out: c.out });
  }
  private get end(): number {
    return Math.max(1, ...this.calls.map((c) => this.cost(c).totalS));
  }
  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.clock = (this.clock + dt) % (this.end + HOLD_S);
  }
  private get now(): number {
    return this.reduced ? this.end : Math.min(this.clock, this.end);
  }
  /** Of the last call drawn: it is the one the step is about. */
  metrics(): CallMetrics {
    const c = this.calls[this.calls.length - 1];
    if (!c) return { firstS: 0, lastS: 0, cents: 0 };
    const k = this.cost(c);
    return { firstS: c.stream ? k.firstS : k.totalS, lastS: k.totalS, cents: k.dollars * 100 };
  }

  render(theme: Theme): string {
    const t = safeTheme(theme);
    const max = this.end * 1.04;
    const x = (s: number) => r(X0 + (clamp(s, 0, max) / max) * (X1 - X0));
    const now = this.now;
    let out = "";
    const rowH = this.calls.length === 1 ? 200 : 176;
    const top = this.calls.length === 1 ? 96 : 14;
    this.calls.forEach((c, i) => {
      const y = top + i * rowH;
      const k = this.cost(c);
      const seen = c.stream ? k.firstS : k.totalS;
      const tokens = c.fresh + (c.cached ?? 0);
      out += `<text x="20" y="${y + 12}" font-size="12.4" font-weight="600" fill="${t.ink}">${esc(c.title)}</text>`;
      // the model's line
      out += `<text x="20" y="${y + 38}" font-size="10" fill="${t.muted}">Model</text><rect x="${X0}" y="${y + 23}" width="${X1 - X0}" height="22" rx="5" fill="${t.lane}"/>`;
      const read = Math.min(now, k.firstS);
      out += `<rect x="${X0}" y="${y + 23}" width="${r(x(read) - X0)}" height="22" rx="5" fill="${t.warn}" fill-opacity="0.75"/>`;
      if (now > k.firstS) out += `<rect x="${x(k.firstS)}" y="${y + 23}" width="${r(x(Math.min(now, k.totalS)) - x(k.firstS))}" height="22" rx="5" fill="${t.accent}"/>`;
      const wrote = Math.round(clamp((now - k.firstS) / (k.totalS - k.firstS), 0, 1) * c.out);
      const label = now < k.firstS ? `reads ${num(tokens)} tokens` : `writes ${num(wrote)} of ${num(c.out)} tokens`;
      const inside = now > k.firstS && x(now) - x(k.firstS) > 190;
      out += `<text x="${inside ? r(x(k.firstS) + 8) : r(x(Math.min(now, k.totalS)) + 8)}" y="${y + 37.6}" font-size="10" ${MONO} fill="${inside ? t.surface : t.ink}">${label}</text>`;
      // the customer's line
      out += `<text x="20" y="${y + 66}" font-size="10" fill="${t.muted}">Customer</text><rect x="${X0}" y="${y + 51}" width="${X1 - X0}" height="22" rx="5" fill="${t.lane}"/>`;
      out += `<rect x="${X0}" y="${y + 51}" width="${r(x(Math.min(now, seen)) - X0)}" height="22" rx="5" fill="${t.bad}" fill-opacity="0.22"/>`;
      if (now >= seen) out += `<rect x="${x(seen)}" y="${y + 51}" width="${Math.max(3, r(x(Math.min(now, k.totalS)) - x(seen)))}" height="22" rx="4" fill="${t.ok}"/>`;
      const waits = x(Math.min(now, seen)) - X0 > 150;
      if (waits) out += `<text x="${X0 + 8}" y="${y + 65.6}" font-size="10" ${MONO} fill="${t.ink}">sees a spinner: ${Math.min(now, seen).toFixed(1)} s</text>`;
      // what is on the screen
      const share = now < seen ? 0 : c.stream ? clamp((now - k.firstS) / (k.totalS - k.firstS), 0.02, 1) : 1;
      const words = REPLY.slice(0, Math.round(REPLY.length * share));
      out += `<rect x="${X0}" y="${y + 80}" width="${X1 - X0}" height="50" rx="7" fill="${t.surface}" stroke="${t.line}"/>`;
      if (!share) out += `<text x="${X0 + 12}" y="${y + 109}" font-size="10.4" fill="${t.muted}">…</text>`;
      lines(words, 104, 3).forEach((l, j) => (out += `<text x="${X0 + 12}" y="${y + 95 + j * 14}" font-size="10.4" fill="${t.ink}">${esc(l)}</text>`));
      // the bill
      const input = callCost(c.model, { fresh: c.fresh, cached: c.cached, out: 0 }).dollars;
      const bill = `${num(tokens)} tokens in: ${cents(input)}${c.cached ? ` (${num(c.cached)} cached)` : ""}  +  ${num(c.out)} tokens out: ${cents(k.dollars - input)}  =  ${cents(k.dollars)}`;
      if (c.bill) out += `<text x="${X0}" y="${y + 148}" font-size="10.4" ${MONO} fill="${t.muted}">${bill}</text>`;
    });
    // seconds
    const yAxis = top + this.calls.length * rowH - 10;
    const step = max > 16 ? 4 : max > 7 ? 2 : 1;
    out += `<line x1="${X0}" y1="${yAxis}" x2="${X1}" y2="${yAxis}" stroke="${t.line}"/>`;
    for (let s = 0; s <= max; s += step) out += `<line x1="${x(s)}" y1="${yAxis}" x2="${x(s)}" y2="${yAxis + 5}" stroke="${t.line}"/><text x="${x(s)}" y="${yAxis + 17}" text-anchor="middle" font-size="9.4" ${MONO} fill="${t.muted}">${s} s</text>`;
    return out;
  }

  describe(): string {
    return this.calls
      .map((c) => {
        const k = this.cost(c);
        return `${c.title}: the customer sees the first words after ${(c.stream ? k.firstS : k.totalS).toFixed(1)} s and the last after ${k.totalS.toFixed(1)} s, for ${cents(k.dollars)}.`;
      })
      .join(" ");
  }
}

/** Fills lines from the start, so that words never jump while the text grows. */
function lines(text: string, width: number, max: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const w of text.split(" ")) {
    if (cur && (cur + " " + w).length > width) {
      out.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) out.push(cur);
  return out.slice(0, max);
}
