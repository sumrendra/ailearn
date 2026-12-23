/**
 * Explain diagram for one order of the threads (`viewBox="0 0 720 420"`): the code with a marker for each thread, what is
 * in shared memory, and what each thread knows. It runs the same programs as the Threads Lab.
 */
import { MONO, clamp, esc, r, safeTheme, truncate, wrapText } from "../sequence.ts";
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { orderOf, report } from "./lab.ts";
import { scenario, startCfg, type Cfg } from "./programs.ts";
import { Machine, show, type Bad, type CodeLine, type ThreadView, type TraceStep } from "./vm.ts";

export interface RunState {
  program: string;
  cfg: Cfg;
  /** Which order: a number, or the shortest one that goes wrong (in this way). Order 1 when none does. */
  order: number | string;
  stepS: number;
  holdS: number;
}
export interface RunMetrics {
  step: number;
  steps: number;
  done: boolean;
  ok: boolean;
  /** Of the 240 random orders, how many go wrong. */
  broken: number;
}
interface Frame {
  threads: ThreadView[];
  memory: ReturnType<Machine["memory"]>;
  last: TraceStep | null;
}
interface Film {
  code: readonly CodeLine[];
  frames: Frame[];
  bad: Bad | null;
  broken: number;
}

const films = new Map<string, Film>();
function film(program: string, cfg: Partial<Cfg>, order: number | string | undefined): Film {
  const key = JSON.stringify([program, cfg, order]);
  const had = films.get(key);
  if (had) return had;
  const s = scenario(program);
  const full = { ...startCfg(s), ...cfg } as Cfg;
  const rep = report(s.id, full);
  const seed = typeof order === "number" ? order : ((order ? rep.troubles.find((t) => t.type === order) : rep.troubles[0])?.seed ?? 1);
  const p = s.build(full);
  const m = new Machine(p, true);
  const snap = (): Frame => ({ threads: m.view(), memory: m.memory(), last: m.trace[m.trace.length - 1] ?? null });
  const frames = [snap()];
  for (const c of orderOf(s.id, full, seed)) {
    m.step(c);
    frames.push(snap());
  }
  const f: Film = { code: p.code, frames, bad: m.result(), broken: rep.broken };
  if (films.size > 24) films.clear();
  films.set(key, f);
  return f;
}

const TOP = 24;
const CODE_X = 14;
const CODE_W = 414;
const SIDE_X = 440;
const SIDE_W = 266;
const BOTTOM = 372;

export class RunScene implements Engine<RunState> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private f: Film = film("count", {}, undefined);
  private clock = 0;
  private stepS = 1.2;
  private holdS = 5;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
  }

  setState(st: Partial<RunState>): void {
    this.f = film(st.program ?? "count", st.cfg ?? {}, st.order);
    // long orders play faster, so that every loop stays watchable
    this.stepS = st.stepS ?? clamp(26 / this.f.frames.length, 0.55, 1.5);
    this.holdS = st.holdS ?? 5;
    this.clock = 0;
  }
  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.clock = (this.clock + dt) % (this.f.frames.length * this.stepS + this.holdS);
  }
  private at(): number {
    const last = this.f.frames.length - 1;
    return this.reduced ? last : Math.min(last, Math.floor(this.clock / this.stepS + 1e-9));
  }

  render(theme: Theme): string {
    const c = safeTheme(theme);
    const i = this.at();
    const now = this.f.frames[i];
    const before = this.f.frames[Math.max(0, i - 1)];
    return this.code(c, now) + this.side(c, now, before) + this.foot(c, i, now);
  }

  private code(c: Theme, f: Frame): string {
    const lines = this.f.code;
    const longest = Math.max(40, ...lines.map((l) => l.text.length));
    const gutter = 12 + Math.max(1, ...lines.map((l) => f.threads.filter((t) => t.line === l.id && l.id).length)) * 13;
    const g = Math.max(38, gutter);
    const size = r(Math.min(11.6, (CODE_W - g - 12) / (longest * 0.612)));
    const pitch = Math.min(24, (BOTTOM - TOP - 20) / lines.length);
    let out = `<text x="${CODE_X}" y="15" font-size="11" font-weight="600" fill="${c.ink}">The code</text><text x="${CODE_X + CODE_W}" y="15" text-anchor="end" font-size="9.4" fill="${c.muted}">a number marks the line a thread runs next</text>`;
    out += `<rect x="${CODE_X}" y="${TOP}" width="${CODE_W}" height="${BOTTOM - TOP - 8}" rx="8" fill="${c.surface}" stroke="${c.line}"/>`;
    const just = f.last?.who != null ? f.last.line : null;
    lines.forEach((l, i) => {
      const y = TOP + 10 + i * pitch;
      if (l.id && l.id === just) out += `<rect x="${CODE_X + 1}" y="${r(y)}" width="${CODE_W - 2}" height="${r(pitch)}" fill="${c.accentSoft}"/>`;
      out += `<text x="${CODE_X + g}" y="${r(y + pitch / 2 + size * 0.34)}" font-size="${size}" ${MONO} fill="${l.text.trim().startsWith("//") ? c.muted : c.ink}" xml:space="preserve">${esc(l.text)}</text>`;
      if (!l.id) return;
      f.threads.forEach((t, k) => {
        if (t.line !== l.id) return;
        const at = f.threads.slice(0, k).filter((x) => x.line === l.id).length;
        out += this.chip(c, CODE_X + 13 + at * 13, y + pitch / 2, k, t, f.last?.who === k);
      });
    });
    return out;
  }

  private chip(c: Theme, x: number, y: number, k: number, t: ThreadView, moved: boolean): string {
    const stuck = t.status === "blocked" || t.status === "waiting" || t.status === "sleeping" || t.status === "idle";
    const fill = t.status === "failed" ? c.bad : stuck ? c.surface : moved ? c.accent : c.muted;
    return `<circle cx="${r(x)}" cy="${r(y)}" r="5.9" fill="${fill}" stroke="${stuck ? c.bad : fill}" stroke-width="1.2"/><text x="${r(x)}" y="${r(y + 3)}" text-anchor="middle" font-size="8.4" font-weight="700" fill="${stuck ? c.bad : c.surface}">${k + 1}</text>`;
  }

  private side(c: Theme, f: Frame, before: Frame): string {
    let out = `<text x="${SIDE_X}" y="15" font-size="11" font-weight="600" fill="${c.ink}">Shared memory</text>`;
    const h = 15;
    let y = TOP;
    if (f.memory.length) {
      out += `<rect x="${SIDE_X}" y="${y}" width="${SIDE_W}" height="${f.memory.length * h + 8}" rx="8" fill="${c.lane}"/>`;
      f.memory.forEach((m, i) => {
        const changed = before.memory[i]?.value !== m.value;
        const yy = y + 4 + i * h;
        if (changed) out += `<rect x="${SIDE_X + 3}" y="${yy}" width="${SIDE_W - 6}" height="${h}" rx="4" fill="${c.accentSoft}"/>`;
        out += `<text x="${SIDE_X + 9}" y="${yy + 10.8}" font-size="9.4" ${MONO} fill="${c.muted}">${esc(m.name)}</text><text x="${SIDE_X + SIDE_W - 9}" y="${yy + 10.8}" text-anchor="end" font-size="9.6" font-weight="600" ${MONO} fill="${m.bad ? c.bad : c.ink}">${esc(m.value)}</text>`;
      });
      y += f.memory.length * h + 8;
    } else {
      out += `<text x="${SIDE_X}" y="${y + 12}" font-size="9.6" fill="${c.muted}">Nothing: these threads share no data.</text>`;
      y += 18;
    }
    y += 20;
    out += `<text x="${SIDE_X}" y="${y}" font-size="11" font-weight="600" fill="${c.ink}">Threads</text>`;
    y += 8;
    const n = f.threads.length;
    const room = (BOTTOM - 8 - y) / n;
    const ch = Math.min(52, room - 5);
    f.threads.forEach((t, k) => {
      const yy = y + k * Math.min(57, room);
      const moved = f.last?.who === k;
      const bad = t.status === "blocked" || t.status === "failed" || t.status === "waiting";
      const kept = t.stale.filter((x) => x.mine).map((x) => x.v);
      const known = [...Object.entries(t.locals).filter(([, v]) => v !== null).map(([a, v]) => (v === true ? a : `${a} = ${show(v)}`)), ...t.stale.filter((x) => !x.mine).map((x) => `still sees ${x.v} = ${show(x.value)}`), ...(kept.length ? [`others can’t see yet: ${kept.join(", ")}`] : [])].join(", ");
      const word = { ready: "can go on", idle: "idle", blocked: "blocked", waiting: "waiting", sleeping: "sleeping", done: "done", failed: "crashed" }[t.status];
      out += `<rect x="${SIDE_X}" y="${r(yy)}" width="${SIDE_W}" height="${r(ch)}" rx="8" fill="${c.surface}" stroke="${bad ? c.bad : moved ? c.accent : c.line}" stroke-width="${moved || bad ? 1.6 : 1}"/>`;
      out += this.chip(c, SIDE_X + 14, yy + 13, k, t, moved);
      out += `<text x="${SIDE_X + 26}" y="${r(yy + 16.4)}" font-size="10.4" font-weight="600" fill="${c.ink}">${esc(t.name)}</text><text x="${SIDE_X + SIDE_W - 10}" y="${r(yy + 16.4)}" text-anchor="end" font-size="9.4" fill="${bad ? c.bad : t.status === "done" ? c.ok : c.muted}">${word}</text>`;
      const detail = t.why ?? known;
      if (detail && ch >= 28) out += `<text x="${SIDE_X + 10}" y="${r(yy + Math.min(33, ch - 6))}" font-size="9.2" ${t.why ? "" : MONO} fill="${t.why || t.stale.length ? c.bad : c.muted}">${esc(truncate(detail, t.why ? 54 : 44))}</text>`;
    });
    return out;
  }

  private foot(c: Theme, i: number, f: Frame): string {
    const last = this.f.frames.length - 1;
    const done = i >= last;
    const bad = this.f.bad;
    const name = f.last?.who != null ? f.threads[f.last.who].name : "Memory";
    let out = `<rect x="${CODE_X}" y="${BOTTOM}" width="692" height="42" rx="8" fill="${c.surface}" stroke="${done && bad ? c.bad : done ? c.ok : c.line}" stroke-width="1.2"/>`;
    if (!done) {
      const text = f.last ? `${name} ${f.last.text}` : "Nobody has started yet.";
      return out + `<text x="26" y="${BOTTOM + 25}" font-size="11" fill="${f.last?.kind === "fail" ? c.bad : c.ink}">${esc(truncate(text, 108))}</text><text x="696" y="${BOTTOM + 25}" text-anchor="end" font-size="9.4" ${MONO} fill="${c.muted}">step ${i} of ${last}</text>`;
    }
    const text = bad?.text ?? "In this order everything is right.";
    const lines = wrapText(text, 104, 2);
    out += `<rect x="24" y="${BOTTOM + 12}" width="50" height="18" rx="9" fill="${bad ? c.bad : c.ok}"/><text x="49" y="${BOTTOM + 24.4}" text-anchor="middle" font-size="9.6" font-weight="600" fill="${c.surface}">${bad ? "Wrong" : "Right"}</text>`;
    lines.forEach((l, k) => (out += `<text x="84" y="${lines.length === 1 ? BOTTOM + 25 : BOTTOM + 18 + k * 14}" font-size="10.6" fill="${bad ? c.bad : c.ink}">${esc(l)}</text>`));
    return out;
  }

  metrics(): RunMetrics {
    const i = this.at();
    const steps = this.f.frames.length - 1;
    return { step: i, steps, done: i >= steps, ok: !this.f.bad, broken: this.f.broken };
  }
  describe(): string {
    const f = this.f.frames[this.at()];
    return `One order of ${f.threads.map((t) => t.name).join(", ")}. ${this.f.bad ? `It goes wrong: ${this.f.bad.text}` : "It ends well."}`;
  }
}
