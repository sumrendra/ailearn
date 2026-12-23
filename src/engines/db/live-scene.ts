/**
 * Explain diagram for the whole database over 60 seconds (`viewBox="0 0 720 420"`): the four cores, what sessions do or
 * wait for, and how requests, locks and dead rows develop. It replays the same simulation as the lab.
 */
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { MONO, clamp, esc, r, safeTheme } from "../sequence.ts";
import { SAFE } from "./lab.ts";
import { big, fmtMs } from "./plan.ts";
import { CORES, DURATION_S, NO_FAULTS, simulate, type DbConfig, type DbResult, type Doing, type Faults } from "./sim.ts";

export interface DbLiveState {
  config: Partial<DbConfig>;
  faults: Partial<Faults>;
  /** The curve under the requests. */
  line: "dead" | "backlog" | "lock" | "cpu";
}
export interface DbLiveMetrics {
  t: number;
  ok: number;
  cpu: number;
  waiting: number;
  line: DbLiveState["line"];
  now: number;
}

const LINE: Record<DbLiveState["line"], { label: string; fmt: (v: number) => string; min: number }> = {
  dead: { label: "dead rows in the job table", fmt: big, min: 30_000 },
  backlog: { label: "jobs that wait", fmt: big, min: 100 },
  lock: { label: "longest wait for a lock", fmt: fmtMs, min: 500 },
  cpu: { label: "cores in use", fmt: (v) => `${Math.round(v * 100)}%`, min: 1 },
};
const DOING: ReadonlyArray<{ key: Doing; label: string }> = [
  { key: "needed", label: "useful work" },
  { key: "wasted", label: "work an index or a setting would save" },
  { key: "core", label: "waits for a core" },
  { key: "lock", label: "waits for a lock" },
  { key: "app", label: "waits for the app" },
];
const SPEED = 3;
const HOLD_S = 3;
const X0 = 20;
const W = 680;

const cache = new Map<string, DbResult>();
function replay(config: Partial<DbConfig>, faults: Partial<Faults>): DbResult {
  const key = JSON.stringify([config, faults]);
  let res = cache.get(key);
  if (!res) {
    if (cache.size > 12) cache.clear();
    cache.set(key, (res = simulate({ ...SAFE, ...config }, { ...NO_FAULTS, ...faults })));
  }
  return res;
}

export class DbLiveScene implements Engine<DbLiveState> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private clock = 0;
  private line: DbLiveState["line"] = "cpu";
  private res: DbResult = replay({}, {});

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
  }

  setState(st: Partial<DbLiveState>): void {
    this.line = st.line ?? "cpu";
    this.res = replay(st.config ?? {}, st.faults ?? {});
    this.clock = 0;
  }
  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.clock = (this.clock + dt * SPEED) % (DURATION_S + HOLD_S * SPEED);
  }
  private now(): number {
    return this.reduced ? DURATION_S : Math.min(DURATION_S, this.clock);
  }
  private values(): number[] {
    return this.res.seconds.map((s) => (this.line === "lock" ? s.lockWait : s[this.line]));
  }

  render(theme: Theme): string {
    const c = safeTheme(theme);
    const t = this.now();
    // the busiest moment of the last second reads better than a random instant
    const at = Math.min(this.res.samples.length - 1, Math.floor(t * 4));
    const m = this.res.samples[at];
    const color: Record<Doing, string> = { needed: c.ok, wasted: c.warn, core: c.muted, lock: c.bad, app: c.accent };
    let out = `<text x="20" y="22" font-size="11" font-weight="600" fill="${c.ink}">The four cores</text><text x="190" y="22" font-size="11" font-weight="600" fill="${c.ink}">Sessions right now: ${Object.values(m.doing).reduce((a, b) => a + b, 0)}</text>`;
    const cores: Doing[] = [...Array<Doing>(m.doing.wasted).fill("wasted"), ...Array<Doing>(m.doing.needed).fill("needed")].slice(0, CORES);
    for (let i = 0; i < CORES; i++) {
      const d = cores[i];
      out += `<rect x="${20 + i * 38}" y="32" width="32" height="32" rx="6" fill="${d ? color[d] : c.lane}" stroke="${d ? "none" : c.line}"/>`;
    }
    out += `<text x="20" y="82" font-size="9.5" ${MONO} fill="${c.muted}">${Math.round(this.res.seconds[Math.min(DURATION_S - 1, Math.floor(t))].cpu * 100)}% in use</text>`;
    // one dot per session, up to 120
    const dots: Doing[] = DOING.flatMap(({ key }) => Array<Doing>(m.doing[key]).fill(key));
    dots.slice(0, 120).forEach((d, i) => (out += `<circle cx="${r(195 + (i % 40) * 12.8)}" cy="${38 + Math.floor(i / 40) * 13}" r="4.6" fill="${color[d]}"/>`));
    if (dots.length > 120) out += `<text x="700" y="82" text-anchor="end" font-size="9.5" fill="${c.muted}">and ${dots.length - 120} more</text>`;
    let lx = 20;
    for (const d of DOING) {
      out += `<circle cx="${lx + 4}" cy="103" r="4" fill="${color[d.key]}"/><text x="${lx + 12}" y="106.5" font-size="9.4" fill="${c.muted}">${d.label}</text>`;
      lx += d.label.length * 4.9 + 34;
    }
    return out + this.requests(c, t) + this.curve(c, t);
  }

  private x(t: number): number {
    return X0 + (t / DURATION_S) * W;
  }

  private requests(c: Theme, t: number): string {
    const top = 138;
    const h = 84;
    const peak = Math.max(1, ...this.res.seconds.map((s) => s.ok + s.failed));
    let out = `<text x="20" y="${top - 6}" font-size="10.5" font-weight="600" fill="${c.ink}">Requests per second</text><text x="700" y="${top - 6}" text-anchor="end" font-size="9.4" fill="${c.muted}">green: in time · red: failed or late</text>`;
    const w = W / DURATION_S;
    this.res.seconds.forEach((s, i) => {
      if (i >= t) return;
      const good = (s.ok / peak) * h;
      const bad = (s.failed / peak) * h;
      out += `<rect x="${r(this.x(i) + 0.8)}" y="${r(top + h - good)}" width="${r(w - 1.6)}" height="${r(good)}" fill="${c.ok}"/>`;
      if (bad) out += `<rect x="${r(this.x(i) + 0.8)}" y="${r(top + h - good - bad)}" width="${r(w - 1.6)}" height="${r(bad)}" fill="${c.bad}"/>`;
    });
    return out + `<line x1="20" y1="${top + h}" x2="700" y2="${top + h}" stroke="${c.line}"/>`;
  }

  private curve(c: Theme, t: number): string {
    const top = 262;
    const h = 84;
    const L = LINE[this.line];
    const v = this.values();
    const max = Math.max(L.min, ...v);
    const upto = Math.min(DURATION_S, Math.floor(t));
    const now = v[Math.max(0, upto - 1)];
    let out = `<text x="20" y="${top - 8}" font-size="10.5" font-weight="600" fill="${c.ink}">${L.label[0].toUpperCase() + L.label.slice(1)}</text><text x="700" y="${top - 8}" text-anchor="end" font-size="11" font-weight="600" ${MONO} fill="${c.ink}">${esc(L.fmt(now))}</text>`;
    if (upto > 0) {
      const pts = v.slice(0, upto).map((y, i) => `${r(this.x(i + 0.5))},${r(top + h - clamp(y / max, 0, 1) * h)}`);
      out += `<path d="M${this.x(0.5)},${top + h} L${pts.join(" L")} L${r(this.x(upto - 0.5))},${top + h} Z" fill="${c.accentSoft}"/><path d="M${pts.join(" L")}" fill="none" stroke="${c.accent}" stroke-width="2"/>`;
    }
    out += `<line x1="20" y1="${top + h}" x2="700" y2="${top + h}" stroke="${c.line}"/>`;
    // what happens when, one row each
    let row = 0;
    let lastEnd = -1;
    for (const m of this.res.marks) {
      if (m.from < lastEnd) row++;
      lastEnd = Math.max(lastEnd, m.to);
      if (m.from > t) continue;
      const x1 = this.x(m.from);
      const x2 = Math.max(x1 + 4, this.x(Math.min(m.to, t)));
      const y = 354 + Math.min(row, 2) * 15;
      const right = x1 > 480;
      out += `<rect x="${r(x1)}" y="${y}" width="${r(x2 - x1)}" height="5" rx="2" fill="${c.warn}"/><text x="${r(right ? 700 : x1)}" y="${y + 13}" text-anchor="${right ? "end" : "start"}" font-size="9" fill="${c.warn}">${esc(m.label)}</text>`;
    }
    for (const s of [0, 15, 30, 45, 60]) out += `<text x="${r(this.x(s))}" y="414" text-anchor="${s === 0 ? "start" : s === 60 ? "end" : "middle"}" font-size="9" fill="${c.muted}">${s} s</text>`;
    const px = r(this.x(t));
    return out + `<line x1="${px}" y1="134" x2="${px}" y2="400" stroke="${c.ink}" stroke-width="1" opacity="0.45"/>`;
  }

  metrics(): DbLiveMetrics {
    const t = this.now();
    const upto = Math.max(1, Math.floor(t));
    const seen = this.res.seconds.slice(0, upto);
    const all = seen.reduce((a, s) => a + s.ok + s.failed, 0);
    const m = this.res.samples[Math.min(this.res.samples.length - 1, Math.floor(t * 4))];
    return { t, ok: all ? seen.reduce((a, s) => a + s.ok, 0) / all : 1, cpu: seen[seen.length - 1].cpu, waiting: m.doing.core + m.doing.lock, line: this.line, now: this.values()[upto - 1] };
  }

  describe(): string {
    const m = this.res.metrics;
    const L = LINE[this.line];
    const events = this.res.marks.map((x) => `${x.label} from ${Math.round(x.from)} to ${Math.round(x.to)} s`).join(", ");
    return `60 seconds of traffic: ${Math.floor(m.ok * 1000) / 10}% done in time, the cores ${Math.round(m.cpu * 100)}% busy. ${L.label[0].toUpperCase() + L.label.slice(1)}: at most ${L.fmt(Math.max(...this.values()))}.${events ? ` Also: ${events}.` : ""}`;
  }
}
