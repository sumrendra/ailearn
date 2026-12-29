/** The line graphs of the production course. All values are computed here, from the same rules as the lab. */
import { MONO, clamp, esc, r, safeTheme, wrapText } from "../sequence.ts";
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { evening } from "./act.ts";
import { budgetUsed } from "./kit.ts";

type Tone = "accent" | "accent2" | "bad" | "ok" | "muted";
interface Series {
  label: string;
  tone: Tone;
  dash?: boolean;
  /** x and y, both in the units of the axes. */
  points: ReadonlyArray<readonly [number, number]>;
}
interface Graph {
  title: string;
  x: { from: number; to: number; ticks: ReadonlyArray<readonly [number, string]> };
  y: { top: number; ticks: ReadonlyArray<readonly [number, string]> };
  line?: { at: number; label: string };
  marks?: ReadonlyArray<{ x: number; label: string; tone: Tone; row?: number }>;
  series: readonly Series[];
  verdict: string;
}

const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
/** Hours after 20:00 (in minutes) as a time of day. */
const evenings = (step: number, to: number): Array<readonly [number, string]> => range(to / step + 1).map((i) => [i * step, `${20 + Math.floor((i * step) / 60)}:${String((i * step) % 60).padStart(2, "0")}`] as const);

/* ---- the budget over a month */
const DAYS = [0, 5, 10, 15, 20, 25, 30].map((d) => [d, `day ${d}`] as const);
const EVEN: Series = { label: "used evenly", tone: "muted", dash: true, points: [[0, 1], [30, 0]] };
interface Trouble {
  day: number;
  share: number;
  minutes: number;
}
const MONTH: readonly Trouble[] = [
  { day: 6, share: 0.08, minutes: 30 },
  { day: 14, share: 1, minutes: 12 },
  { day: 22, share: 0.01, minutes: 600 },
];
const BAD_MONTH: readonly Trouble[] = [
  { day: 5, share: 1, minutes: 15 },
  { day: 11, share: 0.08, minutes: 120 },
  { day: 19, share: 1, minutes: 20 },
];
export const leftAfter = (list: readonly Trouble[]): number => 1 - list.reduce((n, t) => n + budgetUsed(t.share, t.minutes), 0);
function budgetLine(list: readonly Trouble[], to = 30): Array<readonly [number, number]> {
  const out: Array<readonly [number, number]> = [[0, 1]];
  list.forEach((t, i) => {
    out.push([t.day, leftAfter(list.slice(0, i))], [t.day + t.minutes / 1440, Math.max(0, leftAfter(list.slice(0, i + 1)))]);
  });
  out.push([to, Math.max(0, leftAfter(list))]);
  return out;
}

/* ---- two nights: a report that works hard, and a partner that is down */
const NIGHTS = range(97);
const cpuAt = (q: number): number => (q >= 12 && q < 20 ? 95 : q >= 64 && q < 74 ? 6 : 30 + 6 * Math.sin(q / 3));
const failAt = (q: number): number => (q >= 64 && q < 74 ? 100 : 0);

/* ---- a normal night, five minutes at a time */
const HICCUPS: Readonly<Record<number, number>> = { 9: 0.24, 21: 0.16, 34: 0.42, 47: 0.13, 58: 0.3, 70: 0.18, 81: 0.22 };
const noise = range(97).map((i) => [i * 5, HICCUPS[i] ?? 0.02 + 0.015 * Math.abs(Math.sin(i * 1.7))] as const);
export const rings = noise.filter(([, y]) => y > 0.1).length;

/* ---- 5% of bookings fail from 20:00 to 20:40, seen through a long and a short window */
const FAIL_TO = 40;
export const burnSeen = (t: number, window: number): number => (50 * Math.max(0, Math.min(t, FAIL_TO) - Math.max(0, t - window))) / window;
export const PAGE_AT = 14.4;

/* ---- one version beside the other, on a Friday that gets worse by itself */
const friday = (m: number): number => 0.8 + m / 75 + 0.08 * Math.sin(m / 2.3);

const storm = (bad: boolean, to = 240) => {
  const e = evening(bad ? { tries: "three", queue: "all", move: "none" } : { tries: "budget", queue: "drop", move: "none" }).slice(0, to);
  return {
    booked: e.map((m, i) => [i / 12, m.served * 800] as const),
    load: e.map((m, i) => [i / 12, m.load] as const),
  };
};
const stormGraph = (bad: boolean, to?: number) => {
  const e = storm(bad, to);
  return {
    x: { from: 0, to: 20, ticks: evenings(4, 20) },
    y: { top: 3500, ticks: [[0, "0"], [1000, "1,000"], [2000, "2,000"], [3000, "3,000"]] as const },
    line: { at: 1000, label: "what the servers can do" },
    series: [
      { label: "requests a second", tone: "accent2", dash: true, points: e.load },
      { label: "customers who can book, a second", tone: bad ? "bad" : "ok", points: e.booked },
    ] satisfies Series[],
  };
};

const GRAPHS = {
  "budget-first": {
    title: "The promise: 99.9% of requests go well, over 30 days",
    x: { from: 0, to: 30, ticks: DAYS },
    y: { top: 1, ticks: [[0, "nothing"], [0.5, "half"], [1, "all"]] },
    series: [EVEN],
    verdict: "0.1% may go wrong. That’s an amount you can spend, a little every day or all at once. How long could everything be down?",
  },
  budget: {
    title: "The error budget: 43 minutes of a full outage in 30 days",
    x: { from: 0, to: 30, ticks: DAYS },
    y: { top: 1, ticks: [[0, "0 min"], [0.5, "22 min"], [1, "43 min"]] },
    marks: [
      { x: 6, label: "8% fail, 30 min", tone: "bad" },
      { x: 14, label: "all fail, 12 min", tone: "bad" },
      { x: 22, label: "1% fail, 10 hours", tone: "bad" },
    ],
    series: [EVEN, { label: "budget left", tone: "accent", points: budgetLine(MONTH) }],
    verdict: `At the end of the month, ${Math.round(leftAfter(MONTH) * 100)}% is left. Ten hours with 1% of errors cost half as much as twelve minutes without anything.`,
  },
  spent: {
    title: "A bad month: on day 19 the budget is used up",
    x: { from: 0, to: 30, ticks: DAYS },
    y: { top: 1, ticks: [[0, "0 min"], [0.5, "22 min"], [1, "43 min"]] },
    marks: [
      { x: 5, label: "all fail, 15 min", tone: "bad" },
      { x: 11, label: "8% fail, 2 hours", tone: "bad" },
      { x: 19, label: "all fail, 20 min", tone: "bad" },
      { x: 19, label: "from here on: only repairs go out", tone: "accent", row: 1 },
    ],
    series: [EVEN, { label: "budget left", tone: "accent", points: budgetLine(BAD_MONTH) }],
    verdict: "No new features until there’s budget again. That was agreed beforehand, so nobody has to argue about it now.",
  },
  "cpu-first": {
    title: "The first night. An alert rings when the CPU is above 80%",
    x: { from: 0, to: 24, ticks: [[0, "00:00"], [3, "03:00"], [12, "12:00"], [16, "16:00"], [24, "24:00"]] },
    y: { top: 110, ticks: [[0, "0%"], [50, "50%"], [100, "100%"]] },
    line: { at: 80, label: "alert" },
    marks: [{ x: 3, label: "rings", tone: "accent" }],
    series: [{ label: "CPU", tone: "accent", points: NIGHTS.slice(0, 33).map((q) => [q / 4, cpuAt(q)] as const) }],
    verdict: "At 03:00 it wakes somebody. It’s the nightly report, and no customer notices. At 16:00 the payment service will go down.",
  },
  cpu: {
    title: "The CPU has never been so bored as during the outage",
    x: { from: 0, to: 24, ticks: [[0, "00:00"], [3, "03:00"], [12, "12:00"], [16, "16:00"], [24, "24:00"]] },
    y: { top: 110, ticks: [[0, "0%"], [50, "50%"], [100, "100%"]] },
    line: { at: 80, label: "alert" },
    marks: [
      { x: 3, label: "rings for nothing", tone: "accent" },
      { x: 16, label: "nobody is called", tone: "bad" },
    ],
    series: [
      { label: "CPU", tone: "accent", points: NIGHTS.map((q) => [q / 4, cpuAt(q)] as const) },
      { label: "failed bookings", tone: "bad", dash: true, points: NIGHTS.map((q) => [q / 4, failAt(q)] as const) },
    ],
    verdict: "Servers that wait don’t work. A full CPU is a possible cause, and one of hundreds. Failed bookings are what matters, whatever the cause.",
  },
  "noise-first": {
    title: "Failed bookings on a quiet night",
    x: { from: 0, to: 480, ticks: [[0, "22:00"], [120, "00:00"], [240, "02:00"], [360, "04:00"], [480, "06:00"]] },
    y: { top: 0.5, ticks: [[0, "0%"], [0.1, "0.1%"], [0.3, "0.3%"], [0.5, "0.5%"]] },
    series: [{ label: "failed, in five minutes", tone: "accent", points: noise }],
    verdict: "Now and then a connection breaks, and a few bookings fail. The alert would ring as soon as more than 0.1% fail within five minutes.",
  },
  noise: {
    title: `It rings ${rings} times, and the promise was never in danger`,
    x: { from: 0, to: 480, ticks: [[0, "22:00"], [120, "00:00"], [240, "02:00"], [360, "04:00"], [480, "06:00"]] },
    y: { top: 0.5, ticks: [[0, "0%"], [0.3, "0.3%"], [0.5, "0.5%"]] },
    line: { at: 0.1, label: "alert at 0.1%" },
    marks: noise.filter(([, y]) => y > 0.1).map(([x]) => ({ x, label: "", tone: "bad" as const })),
    series: [{ label: "failed, in five minutes", tone: "accent", points: noise }],
    verdict: `All ${rings} together took ${(noise.filter(([, y]) => y > 0.1).reduce((n, [, y]) => n + budgetUsed(y / 100, 5), 0) * 100).toFixed(1)}% of the month’s budget. After a week of such nights, nobody gets up any more.`,
  },
  burn: {
    title: "Burn rate: how many times too fast is the budget going?",
    x: { from: 0, to: 30, ticks: DAYS },
    y: { top: 1, ticks: [[0, "0%"], [0.5, "50%"], [1, "100%"]] },
    series: [
      { label: "1×: 30 days", tone: "ok", points: [[0, 1], [30, 0]] },
      { label: "2×: 15 days", tone: "muted", dash: true, points: [[0, 1], [15, 0]] },
      { label: "6×: 5 days", tone: "accent2", points: [[0, 1], [5, 0]] },
      { label: "14.4×: 50 hours", tone: "bad", points: [[0, 1], [30 / 14.4, 0]] },
    ],
    verdict: "At 1× the budget lasts exactly 30 days. At 14.4× it’s gone in 50 hours, and one hour of that takes 2%. That’s worth getting up for.",
  },
  windows: {
    title: "5% of bookings fail from 20:00 to 20:40",
    x: { from: 0, to: 100, ticks: evenings(20, 100) },
    y: { top: 60, ticks: [[0, "0×"], [30, "30×"], [60, "60×"]] },
    line: { at: PAGE_AT, label: "14.4×" },
    marks: [
      { x: 17.3, label: "20:17 rings", tone: "bad" },
      { x: 43.6, label: "20:44 stops", tone: "ok" },
      { x: 82.7, label: "21:22 long one alone", tone: "muted" },
    ],
    series: [
      { label: "over the last hour", tone: "accent", points: range(101).map((t) => [t, burnSeen(t, 60)] as const) },
      { label: "over the last 5 minutes", tone: "accent2", dash: true, points: range(201).map((t) => [t / 2, burnSeen(t / 2, 5)] as const) },
    ],
    verdict: "It rings while both are above the line. The long window says that it matters, the short one that it’s still going on.",
  },
  "storm-first": {
    title: "The database hangs for one minute, from 20:03 to 20:04",
    ...stormGraph(true, 48),
    marks: [{ x: 4, label: "20:04 healthy again", tone: "ok" }],
    verdict: "800 customers a second want to book, and the servers can do 1,000. After an error, the app tries again at once, up to three times.",
  },
  storm: {
    title: "The database is healthy, and nobody can book",
    ...stormGraph(true),
    marks: [{ x: 4, label: "20:04 healthy again", tone: "ok" }],
    verdict: "Each customer now sends four requests. 3,200 a second come in, the servers drown, everything fails, and so everybody tries again.",
  },
  calm: {
    title: "The same minute, with fewer repeats and an early no",
    ...stormGraph(false),
    marks: [
      { x: 4, label: "20:04 healthy again", tone: "ok" },
      { x: 13, label: "20:13 healthy again", tone: "ok" },
    ],
    verdict: "One extra request per ten at most, and a quick 503 for what can’t be served in time. Now it gets up by itself, also the second time.",
  },
  canary: {
    title: "One request in ten goes to version 42, on a Friday that gets busier",
    x: { from: 0, to: 60, ticks: evenings(15, 60) },
    y: { top: 5, ticks: [[0, "0%"], [2, "2%"], [4, "4%"]] },
    marks: [{ x: 14, label: "20:14 goes back by itself", tone: "bad" }],
    series: [
      { label: "version 42, now", tone: "bad", points: range(15).map((m) => [m, m < 3 ? friday(m) + m * 0.7 : friday(m) + 2.2 + 0.15 * Math.sin(m)] as const) },
      { label: "version 41, now", tone: "accent", points: range(61).map((m) => [m, friday(m)] as const) },
      { label: "version 41, yesterday", tone: "muted", dash: true, points: range(61).map((m) => [m, 0.4 + 0.05 * Math.sin(m / 3)] as const) },
    ],
    verdict: "Compared with yesterday, both look bad. Compared with each other, only 42 does. It reached one request in ten, for 14 minutes.",
  },
} satisfies Record<string, Graph>;

export type GraphId = keyof typeof GRAPHS;
export const GRAPH_IDS = Object.keys(GRAPHS) as GraphId[];

const X0 = 74;
const X1 = 696;
const Y0 = 316;
const Y1 = 78;
const DRAW_S = 2.4;

export class ProdGraphScene implements Engine<{ graph: GraphId }> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private g: Graph = GRAPHS.budget;
  private t = 0;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
  }
  setState(st: Partial<{ graph: GraphId }>): void {
    this.g = GRAPHS[st.graph ?? "budget"] ?? GRAPHS.budget;
    this.t = 0;
  }
  update(dt: number): void {
    if (Number.isFinite(dt) && dt > 0) this.t += dt;
  }

  render(theme: Theme): string {
    const c = safeTheme(theme);
    const g = this.g;
    const px = (x: number): number => X0 + ((X1 - X0) * (x - g.x.from)) / (g.x.to - g.x.from);
    const py = (y: number): number => Y0 - (Y0 - Y1) * clamp(y / g.y.top, 0, 1);
    const upTo = g.x.from + (g.x.to - g.x.from) * (this.reduced ? 1 : clamp(this.t / DRAW_S, 0, 1));
    let out = `<text x="20" y="18" font-size="11.6" font-weight="600" fill="${c.ink}">${esc(g.title)}</text>`;
    let lx = 20;
    for (const s of g.series) {
      out += `<line x1="${r(lx)}" y1="35" x2="${r(lx + 20)}" y2="35" stroke="${c[s.tone]}" stroke-width="2.4"${s.dash ? ' stroke-dasharray="5 3"' : ""}/><text x="${r(lx + 26)}" y="38.5" font-size="10" fill="${c.ink}">${esc(s.label)}</text>`;
      lx += 26 + s.label.length * 5.5 + 18;
    }
    for (const [y, label] of g.y.ticks) out += `<line x1="${X0}" y1="${r(py(y))}" x2="${X1}" y2="${r(py(y))}" stroke="${c.line}"/><text x="${X0 - 8}" y="${r(py(y) + 3.5)}" text-anchor="end" font-size="9.6" ${MONO} fill="${c.muted}">${esc(label)}</text>`;
    g.x.ticks.forEach(([x, label], i) => {
      const anchor = i === g.x.ticks.length - 1 ? "end" : i === 0 ? "start" : "middle";
      out += `<text x="${r(px(x))}" y="${Y0 + 16}" text-anchor="${anchor}" font-size="9.6" ${MONO} fill="${c.muted}">${esc(label)}</text>`;
    });
    if (g.line) out += `<line x1="${X0}" y1="${r(py(g.line.at))}" x2="${X1}" y2="${r(py(g.line.at))}" stroke="${c.ink}" stroke-dasharray="4 4"/><text x="${X1}" y="${r(py(g.line.at) - 5)}" text-anchor="end" font-size="9.8" font-weight="600" fill="${c.ink}">${esc(g.line.label)}</text>`;
    for (const m of g.marks ?? []) {
      if (m.x > upTo) continue;
      const x = px(m.x);
      const w = m.label.length * 5.4;
      const end = x + 6 + w > X1;
      const y = Y1 - 14 + (m.row ?? 0) * 15;
      out += `<line x1="${r(x)}" y1="${m.label ? y - 8 : Y1}" x2="${r(x)}" y2="${Y0}" stroke="${c[m.tone]}" stroke-width="1" stroke-dasharray="2 3"/>`;
      if (m.label) out += `<text x="${r(end ? x - 6 : x + 6)}" y="${y}" text-anchor="${end ? "end" : "start"}" font-size="9.8" font-weight="600" fill="${c[m.tone]}">${esc(m.label)}</text>`;
      else out += `<circle cx="${r(x)}" cy="${Y1 - 8}" r="4" fill="${c[m.tone]}"/>`;
    }
    for (const s of g.series) {
      const pts: string[] = [];
      let last: readonly [number, number] | null = null;
      for (const p of s.points) {
        if (p[0] <= upTo) pts.push(`${r(px(p[0]))},${r(py(p[1]))}`);
        else {
          if (last) pts.push(`${r(px(upTo))},${r(py(last[1] + ((p[1] - last[1]) * (upTo - last[0])) / (p[0] - last[0])))}`);
          break;
        }
        last = p;
      }
      out += `<polyline points="${pts.join(" ")}" fill="none" stroke="${c[s.tone]}" stroke-width="2.2" stroke-linejoin="round"${s.dash ? ' stroke-dasharray="5 3"' : ""}/>`;
    }
    const v = wrapText(g.verdict, 118, 2);
    out += `<rect x="20" y="356" width="680" height="50" rx="10" fill="${c.surface}" stroke="${c.line}"/>`;
    v.forEach((l, i) => (out += `<text x="34" y="${v.length === 1 ? 385 : 377 + i * 16}" font-size="11" fill="${c.ink}">${esc(l)}</text>`));
    return out;
  }
  describe(): string {
    return `${this.g.title}. ${this.g.verdict}`;
  }
}
