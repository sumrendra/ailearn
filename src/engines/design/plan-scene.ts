/** Explain diagram for the 90 minutes of a machine coding round: what you do when, and from when on something runs. */
import { MONO, esc, r, safeTheme, wrapText } from "../sequence.ts";
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { planOf } from "./problems.ts";

export interface PlanState {
  first: "classes" | "server" | "core";
  ask: "none" | "five";
}
/** Everything takes a bit longer than you think. */
const PACE = 1.1;
const LIMIT = 90;
const AXIS = 150;
const X0 = 330;
const X1 = 690;
const px = (min: number): number => X0 + ((X1 - X0) * Math.min(min, AXIS)) / AXIS;

export class PlanScene implements Engine<PlanState> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private st: PlanState = { first: "classes", ask: "none" };
  private t = 0;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
  }
  setState(st: Partial<PlanState>): void {
    this.st = { first: st.first ?? "classes", ask: st.ask ?? "none" };
    this.t = 0;
  }
  update(dt: number): void {
    if (Number.isFinite(dt) && dt > 0) this.t += dt;
  }
  private tasks() {
    let at = 0;
    return planOf({ ...this.st }).map((x) => {
      const from = at;
      at += Math.round(x.min * PACE);
      return { ...x, from, to: at };
    });
  }
  metrics(): { minute: number; runsAt: number | null; done: number; of: number; over: boolean } {
    const all = this.tasks();
    const runs = all.find((x) => x.runs)!.to;
    const minute = this.reduced ? LIMIT : Math.min(LIMIT, this.t * 15);
    return { minute: Math.round(minute), runsAt: runs <= LIMIT ? runs : null, done: all.filter((x) => x.to <= minute).length, of: all.length, over: minute >= LIMIT };
  }

  render(theme: Theme): string {
    const c = safeTheme(theme);
    const m = this.metrics();
    const now = this.reduced ? LIMIT : Math.min(LIMIT, this.t * 15);
    const all = this.tasks();
    const bottom = 78 + all.length * 40;
    let out = `<text x="20" y="22" font-size="11.6" font-weight="600" fill="${c.ink}">90 minutes, step by step. Everything takes a little longer than planned.</text>`;
    // from when on there is something to show
    if (m.runsAt !== null) out += `<rect x="${r(px(m.runsAt))}" y="44" width="${r(px(LIMIT) - px(m.runsAt))}" height="${bottom - 48}" fill="${c.ok}" fill-opacity="0.12"/><text x="${r(px(m.runsAt) + 5)}" y="56" font-size="9.6" fill="${c.ok}">you can show it</text>`;
    for (const min of [0, 30, 60, 90, 120, 150]) {
      out += `<line x1="${r(px(min))}" y1="62" x2="${r(px(min))}" y2="${bottom - 4}" stroke="${min === LIMIT ? c.bad : c.line}" stroke-width="${min === LIMIT ? 1.6 : 1}"/><text x="${r(px(min))}" y="${bottom + 9}" text-anchor="middle" font-size="9" ${MONO} fill="${min === LIMIT ? c.bad : c.muted}">${min}</text>`;
    }
    out += `<text x="${r(px(LIMIT) + 5)}" y="${bottom + 22}" font-size="9.6" fill="${c.bad}">time is up</text>`;
    all.forEach((x, i) => {
      const y = 70 + i * 40;
      const lines = wrapText(x.text, 50, 2);
      lines.forEach((l, k) => (out += `<text x="20" y="${y + (lines.length === 1 ? 15 : 9 + k * 13)}" font-size="10.8" fill="${x.from < LIMIT ? c.ink : c.muted}">${esc(l)}</text>`));
      const full = px(x.to) - px(x.from);
      const part = px(Math.min(Math.max(now, x.from), Math.min(x.to, LIMIT))) - px(x.from);
      out += `<rect x="${r(px(x.from))}" y="${y}" width="${r(full)}" height="22" rx="5" fill="${c.lane}" stroke="${c.line}"/>`;
      if (part > 0) out += `<rect x="${r(px(x.from))}" y="${y}" width="${r(part)}" height="22" rx="5" fill="${x.runs ? c.ok : c.accent}"/>`;
      const late = px(x.to) > 640;
      if (x.runs) out += `<text x="${r(late ? px(x.from) - 6 : px(x.to) + 6)}" y="${y + 15}"${late ? ' text-anchor="end"' : ""} font-size="9.8" font-weight="600" fill="${x.to <= LIMIT ? c.ok : c.bad}">it runs</text>`;
    });
    const v = wrapText(this.verdict(m.runsAt), 118, 2);
    out += `<rect x="20" y="356" width="680" height="50" rx="10" fill="${c.surface}" stroke="${m.over && m.runsAt === null ? c.bad : c.line}"/>`;
    v.forEach((l, i) => (out += `<text x="34" y="${v.length === 1 ? 385 : 377 + i * 16}" font-size="11" fill="${c.ink}">${esc(l)}</text>`));
    return out;
  }
  private verdict(runsAt: number | null): string {
    if (this.st.first === "server") return "Half an hour of set-up before the first line of the problem. When time is up there’s a web server, and nothing that parks a car.";
    if (runsAt === null) return "main() comes last, so the first run comes last, too. When time is up there are many classes, and nobody knows if they work together.";
    return `From minute ${runsAt} on there is always something that runs. Each later step adds to it, so you can stop at any moment, even when a step takes twice as long.`;
  }
  describe(): string {
    const m = this.metrics();
    return `A plan for 90 minutes with ${m.of} steps. ${m.runsAt === null ? "Nothing runs before time is up." : `Something runs from minute ${m.runsAt} on.`} ${this.verdict(m.runsAt)}`;
  }
}
