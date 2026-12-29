/** Three pictures of time: how response times are spread, p99 over several servers, and one request as a trace. */
import { MONO, clamp, esc, r, safeTheme, wrapText } from "../sequence.ts";
import type { Engine, EngineOptions, Theme } from "../types.ts";

export type BarsId = "mean-first" | "mean" | "servers" | "trace-first" | "trace";
export const BARS_IDS: readonly BarsId[] = ["mean-first", "mean", "servers", "trace-first", "trace"];

/** 1,000 bookings by how long they took: from, to (ms), how many. */
export const SPREAD: ReadonlyArray<readonly [number, number, number]> = [
  [0, 50, 240], [50, 100, 560], [100, 150, 165], [500, 1000, 6], [1000, 1500, 12], [1500, 2000, 12], [2000, 2500, 5],
];
const COUNT = SPREAD.reduce((n, b) => n + b[2], 0);
export const MEAN = SPREAD.reduce((n, [a, b, k]) => n + ((a + b) / 2) * k, 0) / COUNT;
/** The same estimate that Prometheus makes: straight through the bucket in which the wanted request lies. */
export function quantile(q: number, buckets: ReadonlyArray<readonly [number, number, number]>): number {
  const all = buckets.reduce((n, b) => n + b[2], 0);
  let seen = 0;
  for (const [from, to, k] of buckets) {
    if (seen + k >= q * all) return from + ((to - from) * (q * all - seen)) / k;
    seen += k;
  }
  return NaN;
}
const EDGES = [[0, 100], [100, 500], [500, 3000]] as const;
export const SERVERS: ReadonlyArray<{ name: string; counts: readonly [number, number, number] }> = [
  { name: "Server 1", counts: [995, 5, 0] },
  { name: "Server 2", counts: [995, 5, 0] },
  { name: "Server 3", counts: [700, 0, 300] },
];
export const p99Of = (counts: readonly number[]): number => quantile(0.99, EDGES.map(([a, b], i) => [a, b, counts[i]] as const));
export const TOTAL = [0, 1, 2].map((i) => SERVERS.reduce((n, s) => n + s.counts[i], 0));
const secs = (ms: number): string => (ms < 450 ? `${Math.round(ms / 10) * 10} ms` : `${(ms / 1000).toFixed(1)} s`);

const SPANS: ReadonlyArray<{ who: string; what: string; from: number; to: number; depth: number; wait?: boolean }> = [
  { who: "Gateway", what: "POST /bookings", from: 0, to: 2400, depth: 0 },
  { who: "Booking", what: "book()", from: 10, to: 2390, depth: 1 },
  { who: "Booking", what: "waits for a free connection", from: 20, to: 1920, depth: 2, wait: true },
  { who: "Database", what: "SELECT seats", from: 1920, to: 1960, depth: 2 },
  { who: "Payment", what: "POST /charge", from: 1970, to: 2350, depth: 2 },
  { who: "Database", what: "INSERT booking", from: 2355, to: 2385, depth: 2 },
];

const TEXT: Readonly<Record<BarsId, readonly [string, string]>> = {
  "mean-first": ["The dashboard on Friday evening", "It hasn’t moved all evening. At the same time, support has 40 mails from people who waited for two seconds."],
  mean: ["The same 1,000 bookings, by how long they took", "800 were done within 100 ms, and 35 took about ten times as long as the rest. The average mixes both groups, and shows neither."],
  servers: ["Three servers, 1,000 bookings each. One of them is ill", "The average of the three p99s is 1.0 s, and no customer has waited for that. Add up the buckets first, then look for p99 in the sum."],
  "trace-first": ["One slow booking: 2.4 seconds, and each line is one piece of work", "The two queries take 70 ms, Payment 380 ms. And before the first query there’s a long time in which nothing happens."],
  trace: ["The same booking, with the waiting shown", "Every query is fast. But all 20 connections were taken, so this booking stood in line for 1.9 seconds before it could ask."],
};

export class ProdBarsScene implements Engine<{ bars: BarsId }> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private view: BarsId = "mean";
  private t = 0;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
  }
  setState(st: Partial<{ bars: BarsId }>): void {
    this.view = st.bars && TEXT[st.bars] ? st.bars : "mean";
    this.t = 0;
  }
  update(dt: number): void {
    if (Number.isFinite(dt) && dt > 0) this.t += dt;
  }
  private get grown(): number {
    return this.reduced ? 1 : 1 - (1 - clamp(this.t / 1.6, 0, 1)) ** 3;
  }

  render(theme: Theme): string {
    const c = safeTheme(theme);
    const [title, verdict] = TEXT[this.view];
    let out = `<text x="20" y="18" font-size="11.6" font-weight="600" fill="${c.ink}">${esc(title)}</text>`;
    out += this.view === "mean-first" ? this.dashboard(c) : this.view === "mean" ? this.spread(c) : this.view === "servers" ? this.servers(c) : this.trace(c, this.view === "trace");
    const v = wrapText(verdict, 118, 2);
    out += `<rect x="20" y="356" width="680" height="50" rx="10" fill="${c.surface}" stroke="${c.line}"/>`;
    v.forEach((l, i) => (out += `<text x="34" y="${v.length === 1 ? 385 : 377 + i * 16}" font-size="11" fill="${c.ink}">${esc(l)}</text>`));
    return out;
  }

  private dashboard(c: Theme): string {
    const n = Math.round(60 * this.grown);
    const pts = Array.from({ length: n + 1 }, (_, i) => `${r(60 + i * 10)},${r(262 + 5 * Math.sin(i * 0.9) + 3 * Math.sin(i * 2.3))}`);
    return (
      `<rect x="40" y="50" width="640" height="270" rx="12" fill="${c.surface}" stroke="${c.line}"/><text x="60" y="82" font-size="11" fill="${c.muted}">Average response time, all servers</text>` +
      `<text x="60" y="128" font-size="38" font-weight="600" fill="${c.ink}">${Math.round(MEAN)} ms</text><circle cx="222" cy="116" r="5" fill="${c.ok}"/><text x="234" y="120" font-size="11" fill="${c.ok}">normal</text>` +
      `<line x1="60" y1="190" x2="660" y2="190" stroke="${c.ink}" stroke-dasharray="4 4"/><text x="660" y="184" text-anchor="end" font-size="9.8" fill="${c.ink}">alert above 500 ms</text><polyline points="${pts.join(" ")}" fill="none" stroke="${c.accent}" stroke-width="2.2"/>` +
      `<text x="60" y="304" font-size="9.6" ${MONO} fill="${c.muted}">19:00</text><text x="660" y="304" text-anchor="end" font-size="9.6" ${MONO} fill="${c.muted}">20:00</text>`
    );
  }

  private spread(c: Theme): string {
    let out = "";
    const base = 300;
    const w = 72;
    // the empty stretch between 150 and 500 ms gets a gap
    const at = (i: number): number => 40 + i * 90 + (i > 2 ? 30 : 0);
    SPREAD.forEach(([a, b, k], i) => {
      const h = Math.max(3, (k / 560) * 200) * this.grown;
      const slow = a >= 500;
      const name = slow ? `${a / 1000}–${b / 1000} s` : `${a}–${b} ms`;
      out += `<rect x="${at(i)}" y="${r(base - h)}" width="${w}" height="${r(h)}" rx="3" fill="${slow ? c.bad : c.accent}" opacity=".85"/><text x="${at(i) + w / 2}" y="${r(base - h - 6)}" text-anchor="middle" font-size="11" font-weight="600" fill="${slow ? c.bad : c.ink}">${k}</text><text x="${at(i) + w / 2}" y="${base + 16}" text-anchor="middle" font-size="9.4" ${MONO} fill="${c.muted}">${name}</text>`;
    });
    out += `<line x1="30" y1="${base}" x2="696" y2="${base}" stroke="${c.line}"/>`;
    const facts = [["half are faster than (p50)", secs(quantile(0.5, SPREAD)), c.ink], ["average", secs(MEAN), c.ink], ["one in a hundred is slower than (p99)", secs(quantile(0.99, SPREAD)), c.bad]] as const;
    facts.forEach(([l, n, col], i) => (out += `<text x="610" y="${70 + i * 28}" text-anchor="end" font-size="11" fill="${c.muted}">${l}</text><text x="696" y="${70 + i * 28}" text-anchor="end" font-size="15" font-weight="600" fill="${col}">${n}</text>`));
    return out;
  }

  private servers(c: Theme): string {
    const cols = [230, 340, 450, 660];
    let out = ["up to 100 ms", "up to 500 ms", "up to 3 s", "p99"].map((h, i) => `<text x="${cols[i]}" y="58" text-anchor="end" font-size="10.4" fill="${c.muted}">${h}</text>`).join("");
    const row = (name: string, counts: readonly number[], y: number, strong: boolean) => {
      const p = p99Of(counts);
      const bad = p > 450;
      out += `<text x="40" y="${y}" font-size="12" font-weight="600" fill="${c.ink}">${name}</text>`;
      counts.forEach((n, i) => (out += `<text x="${cols[i]}" y="${y}" text-anchor="end" font-size="13" ${MONO} font-weight="${strong ? 600 : 400}" fill="${n && i === 2 ? c.bad : c.ink}">${n.toLocaleString("en-US")}</text>`));
      const w = clamp(p / 3000, 0.02, 1) * 120 * this.grown;
      out += `<rect x="478" y="${y - 11}" width="${r(w)}" height="14" rx="3" fill="${bad ? c.bad : c.accent}" opacity=".85"/><text x="${cols[3]}" y="${y}" text-anchor="end" font-size="13" font-weight="600" fill="${bad ? c.bad : c.ink}">${secs(p)}</text>`;
    };
    SERVERS.forEach((s, i) => row(s.name, s.counts, 90 + i * 34, false));
    const mean = SERVERS.reduce((n, s) => n + p99Of(s.counts), 0) / 3;
    out += `<text x="40" y="206" font-size="12" fill="${c.muted}">Average of the three</text><text x="${cols[3]}" y="206" text-anchor="end" font-size="13" fill="${c.muted}" text-decoration="line-through">${secs(mean)}</text><text x="478" y="206" font-size="10.4" fill="${c.muted}">means nothing</text>`;
    out += `<rect x="24" y="236" width="672" height="64" rx="10" fill="${c.accentSoft}" stroke="${c.accent}"/>`;
    row("All buckets added", TOTAL, 273, true);
    return out;
  }

  private trace(c: Theme, shown: boolean): string {
    const X = 250;
    const W = 440;
    const px = (ms: number): number => X + (W * ms) / 2400;
    const till = 2400 * this.grown;
    let out = "";
    for (const ms of [0, 600, 1200, 1800, 2400]) out += `<line x1="${r(px(ms))}" y1="50" x2="${r(px(ms))}" y2="330" stroke="${c.line}"/><text x="${r(px(ms))}" y="44" text-anchor="${ms === 2400 ? "end" : "middle"}" font-size="9.6" ${MONO} fill="${c.muted}">${ms ? `${ms / 1000} s` : "0"}</text>`;
    let y = 66;
    for (const s of SPANS) {
      if (s.wait && !shown) continue;
      const w = Math.max(3, px(Math.min(s.to, till)) - px(s.from));
      out += `<text x="${24 + s.depth * 12}" y="${y + 8}" font-size="11" font-weight="600" fill="${s.wait ? c.bad : c.ink}">${s.who}</text><text x="${24 + s.depth * 12}" y="${y + 22}" font-size="9.6" ${MONO} fill="${c.muted}">${s.what}</text>`;
      if (s.from <= till) out += `<rect x="${r(px(s.from))}" y="${y}" width="${r(w)}" height="18" rx="3" fill="${s.wait ? c.bad : s.depth === 2 ? c.accent : c.muted}" opacity="${s.depth === 2 ? 0.9 : 0.35}"/>`;
      if (s.wait && this.grown > 0.9) out += `<text x="${r(px((s.from + s.to) / 2))}" y="${y + 13}" text-anchor="middle" font-size="10.4" font-weight="600" fill="${c.surface}">1.9 s in line, 20 of 20 taken</text>`;
      y += 45;
    }
    return out;
  }

  describe(): string {
    const [title, verdict] = TEXT[this.view];
    return `${title}. ${verdict}`;
  }
}
