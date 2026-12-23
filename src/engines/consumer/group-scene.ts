/**
 * Explain diagram for a consumer group over time (`viewBox="0 0 720 420"`): what each instance does, how many payments
 * were handled in time, and the lag. It replays the same simulation as the Consumer Lab.
 */
import { MONO, clamp, esc, r, safeTheme } from "../sequence.ts";
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { SAFE } from "./lab.ts";
import { BIN_S, DURATION_S, LATE_S, NO_FAULTS, clock, simulate, type Doing, type Faults, type PipeConfig, type PipeResult } from "./sim.ts";

export interface GroupState {
  config: Partial<PipeConfig>;
  faults: Partial<Faults>;
  /** The part of the 20 minutes to show, in seconds. */
  from: number;
  to: number;
}
export interface GroupMetrics {
  t: number;
  /** Share of the payments up to now that went well. */
  ok: number;
  lag: number;
  working: number;
  instances: number;
  rebalances: number;
}

export const DOING_LABEL: Readonly<Record<Doing, string>> = {
  work: "works",
  idle: "nothing to do",
  rebalance: "waits for the group",
  load: "gets ready",
  retry: "fails, tries again",
  out: "out of the group, still working",
  down: "down",
};
/** The replay takes about this long, whatever part it shows. */
const LOOP_S = 16;
const HOLD_S = 4;
const X0 = 92;
const X1 = 700;

const cache = new Map<string, PipeResult>();
function replay(config: Partial<PipeConfig>, faults: Partial<Faults>): PipeResult {
  const key = JSON.stringify([config, faults]);
  let res = cache.get(key);
  if (!res) {
    if (cache.size > 12) cache.clear();
    cache.set(key, (res = simulate({ ...SAFE, ...config }, { ...NO_FAULTS, ...faults })));
  }
  return res;
}

export class GroupScene implements Engine<GroupState> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private clock = 0;
  private from = 0;
  private to = DURATION_S;
  private res: PipeResult = replay({}, {});

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
  }

  setState(st: Partial<GroupState>): void {
    this.res = replay(st.config ?? {}, st.faults ?? {});
    this.from = clamp(st.from ?? 0, 0, DURATION_S - 60);
    this.to = clamp(st.to ?? DURATION_S, this.from + 60, DURATION_S);
    this.clock = 0;
  }
  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.clock = (this.clock + dt) % (LOOP_S + HOLD_S);
  }
  private now(): number {
    return this.reduced ? this.to : this.from + Math.min(1, this.clock / LOOP_S) * (this.to - this.from);
  }
  private x(t: number): number {
    return X0 + ((clamp(t, this.from, this.to) - this.from) / (this.to - this.from)) * (X1 - X0);
  }
  /** The bins shown so far, with their number. */
  private shown(t: number): Array<[number, PipeResult["bins"][number]]> {
    return this.res.bins.flatMap((b, i) => (i * BIN_S >= this.from && (i + 1) * BIN_S <= t + 1e-6 ? [[i, b] as [number, PipeResult["bins"][number]]] : []));
  }

  render(theme: Theme): string {
    const c = safeTheme(theme);
    const t = this.now();
    const color: Record<Doing, string> = { work: c.ok, idle: c.lane, rebalance: c.bad, load: c.accent, retry: c.warn, out: c.ink, down: c.muted };
    const rows = this.res.instances;
    const pitch = Math.min(20, 126 / rows.length);
    let out = `<text x="20" y="20" font-size="11" font-weight="600" fill="${c.ink}">What each instance does</text>`;
    // only the states that occur in this part
    const used = (Object.keys(DOING_LABEL) as Doing[]).filter((d) => rows.some((l) => l.some((s) => s.doing === d && s.to > this.from && s.from < this.to)));
    let lx = 170;
    for (const d of used) {
      out += `<rect x="${r(lx)}" y="12" width="9" height="9" rx="2" fill="${color[d]}" stroke="${d === "idle" ? c.line : "none"}"/><text x="${r(lx + 13)}" y="20" font-size="9.4" fill="${c.muted}">${DOING_LABEL[d]}</text>`;
      lx += DOING_LABEL[d].length * 4.75 + 26;
    }
    rows.forEach((list, i) => {
      const y = 32 + i * pitch;
      if (pitch >= 9 || i % 4 === 0) out += `<text x="${X0 - 8}" y="${r(y + pitch / 2 + 3)}" text-anchor="end" font-size="9.4" fill="${c.muted}">instance ${i + 1}</text>`;
      out += `<rect x="${X0}" y="${r(y)}" width="${X1 - X0}" height="${r(pitch * 0.76)}" rx="2" fill="${c.lane}" opacity="0.45"/>`;
      for (const s of list) {
        if (s.to <= this.from || s.from >= t) continue;
        const a = this.x(s.from);
        const b = this.x(Math.min(s.to, t));
        if (b - a > 0.05) out += `<rect x="${r(a)}" y="${r(y)}" width="${r(b - a)}" height="${r(pitch * 0.76)}" fill="${color[s.doing]}"/>`;
      }
    });
    return out + this.payments(c, t) + this.lag(c, t) + this.axis(c, t);
  }

  private payments(c: Theme, t: number): string {
    const top = 192;
    const h = 62;
    const all = this.res.bins.slice(Math.floor(this.from / BIN_S), Math.ceil(this.to / BIN_S));
    // a backlog at the start would flatten everything else
    const peak = Math.max(1, ...all.slice(1).map((b) => b.ok + b.bad));
    let out = `<text x="20" y="${top - 9}" font-size="11" font-weight="600" fill="${c.ink}">Payments, by when they arrived</text><text x="700" y="${top - 9}" text-anchor="end" font-size="9.4" fill="${c.muted}">green: went well · red: late, lost, twice or in the wrong order</text>`;
    const w = (BIN_S / (this.to - this.from)) * (X1 - X0);
    for (const [i, b] of this.shown(t)) {
      const k = Math.min(1, peak / Math.max(1, b.ok + b.bad));
      const good = (b.ok / peak) * h * k;
      const bad = (b.bad / peak) * h * k;
      const x = this.x(i * BIN_S);
      if (good) out += `<rect x="${r(x + 0.4)}" y="${r(top + h - good)}" width="${r(w - 0.8)}" height="${r(good)}" fill="${c.ok}"/>`;
      if (bad) out += `<rect x="${r(x + 0.4)}" y="${r(top + h - good - bad)}" width="${r(w - 0.8)}" height="${r(bad)}" fill="${c.bad}"/>`;
    }
    return out + `<line x1="${X0}" y1="${top + h}" x2="${X1}" y2="${top + h}" stroke="${c.line}"/>`;
  }

  private lag(c: Theme, t: number): string {
    const top = 286;
    const h = 66;
    const list = this.shown(t);
    const max = Math.max(200, ...this.res.bins.slice(Math.floor(this.from / BIN_S), Math.ceil(this.to / BIN_S)).map((b) => b.lag));
    const now = list[list.length - 1]?.[1].lag ?? 0;
    let out = `<text x="20" y="${top - 9}" font-size="11" font-weight="600" fill="${c.ink}">Lag: payments that wait</text><text x="700" y="${top - 9}" text-anchor="end" font-size="11" font-weight="600" ${MONO} fill="${c.ink}">${now.toLocaleString("en-US")}</text>`;
    if (list.length > 1) {
      const pts = list.map(([i, b]) => `${r(this.x((i + 1) * BIN_S))},${r(top + h - clamp(b.lag / max, 0, 1) * h)}`);
      const first = r(this.x((list[0][0] + 1) * BIN_S));
      const last = r(this.x((list[list.length - 1][0] + 1) * BIN_S));
      out += `<path d="M${first},${top + h} L${pts.join(" L")} L${last},${top + h} Z" fill="${c.accentSoft}"/><path d="M${pts.join(" L")}" fill="none" stroke="${c.accent}" stroke-width="2"/>`;
    }
    out += `<text x="${X0 - 8}" y="${top + 8}" text-anchor="end" font-size="9" fill="${c.muted}">${max.toLocaleString("en-US")}</text>`;
    return out + `<line x1="${X0}" y1="${top + h}" x2="${X1}" y2="${top + h}" stroke="${c.line}"/>`;
  }

  private axis(c: Theme, t: number): string {
    let out = "";
    let row = 0;
    let end = -1;
    for (const m of this.res.marks) {
      if (m.to <= this.from || m.from >= this.to) continue;
      if (m.from < end) row++;
      else row = 0;
      end = Math.max(end, m.to, m.from + (this.to - this.from) * 0.16);
      if (m.from > t) continue;
      const x1 = this.x(m.from);
      const x2 = Math.max(x1 + 4, this.x(Math.min(m.to, t)));
      const y = 360 + Math.min(row, 2) * 15;
      const right = x1 > 470;
      out += `<rect x="${r(x1)}" y="${y}" width="${r(x2 - x1)}" height="4" rx="2" fill="${c.warn}"/><text x="${r(right ? 700 : x1)}" y="${y + 12}" text-anchor="${right ? "end" : "start"}" font-size="9" fill="${c.warn}">${esc(m.label)}</text>`;
    }
    for (let k = 0; k <= 4; k++) {
      const s = this.from + ((this.to - this.from) * k) / 4;
      out += `<text x="${r(this.x(s))}" y="414" text-anchor="${k === 0 ? "start" : k === 4 ? "end" : "middle"}" font-size="9" fill="${c.muted}">${clock(s)}</text>`;
    }
    const px = r(this.x(t));
    return out + `<line x1="${px}" y1="28" x2="${px}" y2="402" stroke="${c.ink}" stroke-width="1" opacity="0.45"/>`;
  }

  metrics(): GroupMetrics {
    const t = this.now();
    const list = this.shown(t).map(([, b]) => b);
    const all = list.reduce((a, b) => a + b.ok + b.bad, 0);
    const at = Math.min(t, this.to - 0.5);
    const doing = this.res.instances.map((l) => l.find((s) => s.from <= at && at < s.to)?.doing);
    return { t, ok: all ? list.reduce((a, b) => a + b.ok, 0) / all : 1, lag: list[list.length - 1]?.lag ?? 0, working: doing.filter((d) => d === "work").length, instances: doing.length, rebalances: this.res.metrics.rebalances };
  }

  describe(): string {
    const m = this.res.metrics;
    const parts = [
      `${this.res.instances.length} instances over ${Math.round((this.to - this.from) / 60)} minutes. ${Math.floor(m.ok * 1000) / 10}% of the payments went well.`,
      `The lag was at most ${m.lagMax}, and ${m.lagEnd} at the end.`,
    ];
    if (m.rebalances) parts.push(`${m.rebalances} rebalances${m.stopped ? `; all instances stood still for ${m.stopped} seconds` : ""}.`);
    if (m.kicks) parts.push(`${m.kicks} times an instance was thrown out for not polling.`);
    if (m.late) parts.push(`${m.late} payments waited longer than ${LATE_S} seconds.`);
    return parts.join(" ");
  }
}
