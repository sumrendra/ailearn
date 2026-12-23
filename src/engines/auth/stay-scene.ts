/** Explain diagram for logging out (`viewBox="0 0 720 420"`): how long a thief stays inside after "log out everywhere", and what each way costs. */
import { clamp, esc, r, safeTheme } from "../sequence.ts";
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { ASK_MS, LIFE_MIN, REFRESH_DAYS } from "./sim.ts";

export type Way = "screen" | "day" | "short" | "list" | "ask";
export interface StayState {
  /** The rows to show, in order. The last one is the one this step is about. */
  ways: Way[];
}
export interface StayMetrics {
  /** Minutes, for the last row. */
  stay: number;
  rows: number;
}
export const WAYS: Readonly<Record<Way, { title: string; note: string; min: number; until: string; wait: string; down: string }>> = {
  screen: { title: "Delete the tokens on this screen", note: "the stolen phone keeps its own", min: REFRESH_DAYS * 1440, until: "30 days", wait: "nothing", down: "keeps working" },
  day: { title: "End the login on the server", note: "access tokens live for 24 hours", min: LIFE_MIN.day, until: "up to 24 hours", wait: "nothing", down: "keeps working" },
  short: { title: "The same, with 5-minute tokens", note: "a new one every 5 minutes", min: LIFE_MIN.short, until: "up to 5 minutes", wait: "nothing", down: "5 more minutes" },
  list: { title: "And a list of ended logins", note: "at the gateway, in memory", min: 0, until: "out at once", wait: "1 ms", down: "5 more minutes" },
  ask: { title: "Ask the login server every time", note: "no checks of our own", min: 0, until: "out at once", wait: `${ASK_MS} ms`, down: "nothing works" },
};
const X = 236;
const W = 262;
const RUN_S = 2.4;
const HOLD_S = 5;
const TICKS: ReadonlyArray<readonly [number, string]> = [[1, "1 min"], [5, "5 min"], [60, "1 h"], [1440, "1 day"], [43_200, "30 days"]];
const scale = (min: number) => clamp(Math.log10(Math.max(min, 0.3) / 0.3) / Math.log10(43_200 / 0.3), 0, 1);

export class StayScene implements Engine<StayState> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private ways: Way[] = ["screen"];
  private clock = 0;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
  }
  setState(st: Partial<StayState>): void {
    this.ways = st.ways?.length ? st.ways : ["screen"];
    this.clock = 0;
  }
  update(dt: number): void {
    if (Number.isFinite(dt) && dt > 0) this.clock = (this.clock + dt) % (RUN_S + HOLD_S);
  }
  metrics(): StayMetrics {
    return { stay: WAYS[this.ways[this.ways.length - 1]].min, rows: this.ways.length };
  }

  render(theme: Theme): string {
    const c = safeTheme(theme);
    const p = this.reduced ? 1 : clamp(this.clock / RUN_S, 0, 1);
    const x = (min: number) => r(X + scale(min) * W);
    let out = `<text x="20" y="24" font-size="12.5" font-weight="600" fill="${c.ink}">A phone is stolen, and Ann presses “log out everywhere”</text>`;
    out += `<text x="20" y="56" font-size="10" fill="${c.muted}">What that button does</text><text x="${X}" y="56" font-size="10" fill="${c.muted}">How long the thief stays inside</text><text x="522" y="50" font-size="10" fill="${c.muted}">Added to</text><text x="522" y="62" font-size="10" fill="${c.muted}">each request</text><text x="606" y="50" font-size="10" fill="${c.muted}">Login server</text><text x="606" y="62" font-size="10" fill="${c.muted}">is down</text>`;
    const bottom = 76 + this.ways.length * 58;
    for (const [min, label] of TICKS) out += `<line x1="${x(min)}" y1="72" x2="${x(min)}" y2="${bottom}" stroke="${c.line}"/><text x="${x(min)}" y="${bottom + 14}" text-anchor="${min === 43_200 ? "end" : "middle"}" font-size="9.4" fill="${c.muted}">${label}</text>`;
    this.ways.forEach((id, i) => {
      const w = WAYS[id];
      const y = 78 + i * 58;
      const now = i === this.ways.length - 1;
      const col = w.min === 0 ? c.ok : w.min <= 5 ? c.warn : c.bad;
      const len = w.min ? scale(w.min) * W * (now ? p : 1) : 0;
      if (now) out += `<rect x="12" y="${y - 2}" width="696" height="52" rx="8" fill="${c.accentSoft}"/>`;
      out += `<text x="20" y="${y + 20}" font-size="11.2" font-weight="${now ? 700 : 500}" fill="${c.ink}">${esc(w.title)}</text><text x="20" y="${y + 36}" font-size="9.8" fill="${c.muted}">${esc(w.note)}</text>`;
      if (w.min) out += `<rect x="${X}" y="${y + 6}" width="${r(Math.max(2, len))}" height="18" rx="4" fill="${col}"/>`;
      else out += `<circle cx="${X + 7}" cy="${y + 15}" r="7" fill="${col}"/>`;
      if (!now || p === 1) out += `<text x="${X}" y="${y + 40}" font-size="10.6" font-weight="700" fill="${col}">${w.until}</text>`;
      out += `<text x="522" y="${y + 24}" font-size="10.8" font-weight="${id === "ask" ? 700 : 400}" fill="${id === "ask" ? c.bad : c.ink}">${w.wait}</text><text x="606" y="${y + 24}" font-size="10.8" font-weight="${id === "ask" ? 700 : 400}" fill="${id === "ask" ? c.bad : c.ink}">${w.down}</text>`;
    });
    return out + `<text x="20" y="404" font-size="10" fill="${c.muted}">The scale isn’t even: each step to the right is several times longer than the one before.</text>`;
  }

  describe(): string {
    return `How long a thief stays after a log-out: ${this.ways.map((id) => `${WAYS[id].title}: ${WAYS[id].until}, adds ${WAYS[id].wait} to a request`).join("; ")}.`;
  }
}
