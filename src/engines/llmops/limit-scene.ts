/** Explain diagram for tokens per minute (`viewBox="0 0 720 420"`): a bucket that refills all the time, and what a burst, retries and a background job do to it. */
import { MONO, r, safeTheme } from "../sequence.ts";
import type { Engine, EngineOptions, Theme } from "../types.ts";

export interface LimitState {
  /** calm: one call every 4 s; burst: 52 more calls between second 10 and 15. */
  traffic: "calm" | "burst";
  retry: "none" | "now" | "backoff";
  /** Prompt tokens that count towards the limit, per call. */
  tokens: number;
  job: "none" | "live" | "batch";
}
export interface LimitMetrics {
  t: number;
  left: number;
  answered: number;
  rejected: number;
  gaveUp: number;
}
interface Mark {
  t: number;
  kind: "ok" | "429" | "error";
}
const LIMIT = 240_000;
const END = 60;
const HOLD_S = 5;
/** Simulated seconds per second on the screen. */
const SPEED = 6;
const luck = (n: number) => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

export function playLimit(s: LimitState): { level: number[]; marks: Mark[] } {
  const marks: Mark[] = [];
  const level: number[] = [];
  let left = LIMIT;
  const due: Array<{ t: number; n: number; id: number }> = [];
  let id = 0;
  for (let t = 2; t < END; t += 4) due.push({ t, n: 0, id: id++ });
  if (s.traffic === "burst") for (let i = 0; i < 52; i++) due.push({ t: 10 + i / 10.4, n: 0, id: id++ });
  const tries = s.retry === "none" ? 0 : s.retry === "now" ? 3 : 5;
  for (let k = 0; k <= END * 10; k++) {
    const t = k / 10;
    left = Math.min(LIMIT, left + (k ? LIMIT / 600 : 0));
    if (s.job === "live" && t >= 5) while (left >= 400) left -= 400;
    due.sort((a, b) => a.t - b.t);
    while (due.length && due[0].t <= t + 1e-9) {
      const c = due.shift()!;
      if (left >= s.tokens) {
        left -= s.tokens;
        marks.push({ t, kind: "ok" });
      } else {
        marks.push({ t, kind: "429" });
        if (c.n >= tries) marks.push({ t, kind: "error" });
        else due.push({ ...c, n: c.n + 1, t: t + (s.retry === "now" ? 0.2 : 2 ** (c.n + 1) * (0.5 + 0.5 * luck(c.id * 7 + c.n))) });
      }
    }
    level.push(left);
  }
  return { level, marks };
}

export class LimitScene implements Engine<LimitState> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private st: LimitState = { traffic: "calm", retry: "none", tokens: 7000, job: "none" };
  private run = playLimit(this.st);
  private clock = 0;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
  }
  setState(st: Partial<LimitState>): void {
    this.st = { traffic: "calm", retry: "none", tokens: 7000, job: "none", ...st };
    this.run = playLimit(this.st);
    this.clock = 0;
  }
  update(dt: number): void {
    if (Number.isFinite(dt) && dt > 0) this.clock = (this.clock + dt) % (END / SPEED + HOLD_S);
  }
  private get t(): number {
    return this.reduced ? END : Math.min(END, this.clock * SPEED);
  }
  metrics(): LimitMetrics {
    const t = this.t;
    const n = (k: Mark["kind"]) => this.run.marks.filter((m) => m.t <= t && m.kind === k).length;
    return { t, left: this.run.level[Math.floor(t * 10)] ?? 0, answered: n("ok"), rejected: n("429"), gaveUp: n("error") };
  }

  render(theme: Theme): string {
    const c = safeTheme(theme);
    const m = this.metrics();
    const X = 150;
    const W = 470;
    const x = (t: number) => r(X + (t / END) * W);
    const y = (v: number) => r(196 - (v / LIMIT) * 140);
    let out = `<text x="20" y="22" font-size="12" font-weight="600" fill="${c.ink}">Tokens you may still use</text><text x="20" y="38" font-size="10" fill="${c.muted}">The limit is 240,000 a minute. It refills all the time: 4,000 every second. Each call takes ${this.st.tokens.toLocaleString("en-US")}.</text>`;
    out += `<rect x="${X}" y="56" width="${W}" height="140" fill="${c.lane}"/>`;
    for (const v of [LIMIT, LIMIT / 2, 0]) out += `<line x1="${X}" y1="${y(v)}" x2="${X + W}" y2="${y(v)}" stroke="${c.line}"/><text x="${X - 8}" y="${r(y(v) + 3.4)}" text-anchor="end" font-size="9.6" ${MONO} fill="${c.muted}">${v ? `${v / 1000}k` : "0"}</text>`;
    const pts: string[] = [];
    for (let i = 0; i <= Math.floor(m.t * 10); i += 2) pts.push(`${x(i / 10)},${y(this.run.level[i])}`);
    if (pts.length > 1) out += `<polygon points="${X},196 ${pts.join(" ")} ${x(m.t)},196" fill="${c.accent}" fill-opacity="0.2"/><polyline points="${pts.join(" ")}" fill="none" stroke="${c.accent}" stroke-width="2"/>`;
    if (this.st.job !== "none") out += `<text x="${X + W - 6}" y="70" text-anchor="end" font-size="10" fill="${this.st.job === "live" ? c.bad : c.ok}">${this.st.job === "live" ? "a job with 4,500 messages starts at second 5" : "the job runs in the batch API, with its own limit"}</text>`;
    // the calls
    const rows: Array<[Mark["kind"], string, string, number]> = [
      ["ok", "Answered", c.ok, m.answered],
      ["429", "429 from the provider", c.warn, m.rejected],
      ["error", "Customer sees an error", c.bad, m.gaveUp],
    ];
    rows.forEach(([kind, label, col, n], i) => {
      const top = 216 + i * 46;
      out += `<text x="20" y="${top + 22}" font-size="10.6" fill="${c.ink}">${label}</text><rect x="${X}" y="${top}" width="${W}" height="38" rx="5" fill="${c.surface}" stroke="${c.line}"/>`;
      const slot = new Map<number, number>();
      for (const k of this.run.marks) {
        if (k.kind !== kind || k.t > m.t) continue;
        const col8 = Math.floor((k.t / END) * (W / 7 - 1));
        const h = slot.get(col8) ?? 0;
        slot.set(col8, h + 1);
        if (h < 5) out += `<rect x="${r(X + 3 + col8 * 7)}" y="${r(top + 30.5 - h * 6.6)}" width="5.4" height="5" rx="1.4" fill="${col}"/>`;
      }
      out += `<text x="634" y="${top + 26}" font-size="19" font-weight="700" fill="${n && kind !== "ok" ? col : c.ink}">${n}</text>`;
    });
    for (let s = 0; s <= END; s += 10) out += `<text x="${x(s)}" y="368" text-anchor="middle" font-size="9.4" ${MONO} fill="${c.muted}">${s} s</text>`;
    out += `<line x1="${x(m.t)}" y1="56" x2="${x(m.t)}" y2="354" stroke="${c.ink}" stroke-width="1" stroke-dasharray="3 3"/>`;
    const total = this.st.traffic === "burst" ? 67 : 15;
    const text = m.t < END ? "…" : m.gaveUp ? `${m.gaveUp} of ${total} customers got an error.` : m.rejected ? "Nobody got an error. The last ones waited for half a minute." : `All ${total} calls went through.`;
    return out + `<text x="${X}" y="398" font-size="12" font-weight="600" fill="${m.t < END ? c.muted : m.gaveUp ? c.bad : c.ok}">${text}</text>`;
  }

  describe(): string {
    const n = (k: Mark["kind"]) => this.run.marks.filter((m) => m.kind === k).length;
    return `One minute of calls against a limit of 240,000 tokens a minute: ${n("ok")} answered, ${n("429")} times 429, ${n("error")} customers with an error.`;
  }
}
