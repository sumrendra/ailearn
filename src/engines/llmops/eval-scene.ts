/** Explain diagram for testing answers (`viewBox="0 0 720 420"`): a golden set, two prompts side by side, a judge with a habit, and the way to a release. */
import { MONO, clamp, esc, r, safeTheme } from "../sequence.ts";
import type { Engine, EngineOptions, Theme } from "../types.ts";

export interface EvalState {
  view: "set" | "compare" | "judge" | "release" | "latest";
  /** Look at the total only, or at every kind of question. */
  by: "total" | "kind";
}
export interface EvalMetrics {
  view: EvalState["view"];
  done: boolean;
  a: number;
  b: number;
  blocked: boolean;
  flips: number;
}
const KINDS = ["General", "Fees", "Refunds", "Disputes"] as const;
/** Which of the ten questions of each kind a prompt gets wrong. */
const WRONG_1: number[][] = [[], [3, 8], [6], [1, 4, 7]];
const WRONG_2: number[][] = [[], [], [1, 3, 5, 6, 9], []];
export const SCORE_1 = 40 - WRONG_1.flat().length;
export const SCORE_2 = 40 - WRONG_2.flat().length;
/** The judge's choice when A comes first, and when B comes first. */
const PAIRS: Array<["A" | "B", "A" | "B"]> = [["A", "A"], ["A", "B"], ["B", "B"], ["A", "A"], ["A", "B"], ["B", "B"], ["A", "A"], ["A", "B"]];
/** Customers who get a wrong answer from the worse prompt in the lab’s “bad-release” challenge (scene.test.ts checks them). */
export const RELEASE_WRONG = { none: 29, canary: 1, golden: 0 } as const;
/** Complaints per hour from nine to eight, invented. */
const COMPLAINTS = [2, 1, 2, 3, 1, 2, 7, 9, 10, 9, 11, 10];
const RUN_S = 7;
const HOLD_S = 5;

export class EvalScene implements Engine<EvalState> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private st: EvalState = { view: "set", by: "kind" };
  private clock = 0;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
  }
  setState(st: Partial<EvalState>): void {
    this.st = { view: "set", by: "kind", ...st };
    this.clock = 0;
  }
  update(dt: number): void {
    if (Number.isFinite(dt) && dt > 0) this.clock = (this.clock + dt) % (RUN_S + HOLD_S);
  }
  private get p(): number {
    return this.reduced ? 1 : clamp(this.clock / RUN_S, 0, 1);
  }
  private right(wrong: number[][], kind?: number): number {
    const seen = Math.floor(this.p * 40);
    let n = 0;
    for (let i = 0; i < seen; i++) if ((kind === undefined || i % 4 === kind) && !wrong[i % 4].includes(Math.floor(i / 4))) n++;
    return n;
  }
  metrics(): EvalMetrics {
    const done = this.p >= 1;
    return { view: this.st.view, done, a: this.right(WRONG_1), b: this.right(WRONG_2), blocked: done && this.st.view === "compare" && this.st.by === "kind", flips: PAIRS.slice(0, Math.floor(this.p * PAIRS.length)).filter(([x, y]) => x !== y).length };
  }
  render(theme: Theme): string {
    const c = safeTheme(theme);
    switch (this.st.view) {
      case "set": return this.set(c);
      case "compare": return this.compare(c);
      case "judge": return this.judge(c);
      default: return this.release(c);
    }
  }

  private grid(c: Theme, x: number, wrong: number[][], size: number, labels: boolean): string {
    const seen = Math.floor(this.p * 40);
    let out = "";
    KINDS.forEach((k, row) => {
      const y = 96 + row * 52;
      if (labels) out += `<text x="20" y="${y + size / 2 + 4}" font-size="11.4" fill="${c.ink}">${k}</text>`;
      for (let i = 0; i < 10; i++) {
        const on = i * 4 + row < seen;
        const bad = wrong[row].includes(i);
        const cx = x + i * (size + 4);
        out += `<rect x="${r(cx)}" y="${y}" width="${size}" height="${size}" rx="5" fill="${!on ? c.lane : bad ? c.bad : c.ok}" fill-opacity="${on && !bad ? 0.85 : 1}" stroke="${on ? "none" : c.line}"/>`;
        if (on) out += `<text x="${r(cx + size / 2)}" y="${r(y + size / 2 + 4)}" text-anchor="middle" font-size="${size > 24 ? 12 : 10}" font-weight="700" fill="${c.surface}">${bad ? "✕" : "✓"}</text>`;
      }
    });
    return out;
  }
  private set(c: Theme): string {
    let out = `<text x="20" y="26" font-size="12.4" font-weight="600" fill="${c.ink}">40 real questions with answers you know are right</text><text x="20" y="44" font-size="10.4" fill="${c.muted}">Run them all, compare each answer, count.</text>`;
    out += this.grid(c, 110, WRONG_1, 32, true);
    KINDS.forEach((_, i) => (out += `<text x="490" y="${117 + i * 52}" font-size="15" font-weight="700" ${MONO} fill="${c.ink}">${this.right(WRONG_1, i)}/10</text>`));
    out += `<text x="570" y="180" font-size="11" fill="${c.muted}">score</text><text x="570" y="214" font-size="34" font-weight="700" fill="${c.ink}">${this.right(WRONG_1)}</text><text x="570" y="234" font-size="11" fill="${c.muted}">of 40</text>`;
    return out + this.foot(c, this.p >= 1 ? "Now you have a number, and can tell whether the next change makes it better or worse." : "…", c.line, c.ink);
  }
  private compare(c: Theme): string {
    const m = this.metrics();
    const kinds = this.st.by === "kind";
    let out = `<text x="110" y="26" font-size="12.4" font-weight="600" fill="${c.ink}">Prompt 1, live today</text><text x="410" y="26" font-size="12.4" font-weight="600" fill="${c.ink}">Prompt 2, friendlier</text>`;
    out += `<text x="110" y="60" font-size="22" font-weight="700" fill="${c.ink}">${m.a} of 40</text><text x="410" y="60" font-size="22" font-weight="700" fill="${m.done ? c.ok : c.ink}">${m.b} of 40</text>`;
    out += this.grid(c, 110, WRONG_1, 21, true) + this.grid(c, 410, WRONG_2, 21, false);
    if (kinds)
      KINDS.forEach((_, i) => {
        const d = this.right(WRONG_2, i) - this.right(WRONG_1, i);
        if (m.done) out += `<text x="672" y="${113 + i * 52}" font-size="14" font-weight="700" ${MONO} fill="${d < 0 ? c.bad : d ? c.ok : c.muted}">${d > 0 ? "+" : ""}${d}</text>`;
      });
    if (!m.done) return out + this.foot(c, "…", c.line, c.muted);
    return out + (kinds ? this.foot(c, "✕ Blocked: refunds fell from 9 to 5 of 10, whatever the total says.", c.bad, c.bad) : this.foot(c, "One better in total. Do you release it?", c.line, c.ink));
  }
  private judge(c: Theme): string {
    const seen = Math.floor(this.p * PAIRS.length);
    let out = `<text x="20" y="26" font-size="12.4" font-weight="600" fill="${c.ink}">Another model picks the better of two answers. Then we swap them and ask again.</text>`;
    out += `<text x="150" y="56" font-size="10.4" fill="${c.muted}">A shown first</text><text x="330" y="56" font-size="10.4" fill="${c.muted}">B shown first</text><text x="510" y="56" font-size="10.4" fill="${c.muted}">what we count</text>`;
    PAIRS.forEach(([x, y], i) => {
      const top = 66 + i * 34;
      const on = i < seen;
      const flip = x !== y;
      out += `<text x="20" y="${top + 18}" font-size="11" fill="${c.ink}">Question ${i + 1}</text>`;
      [x, y].forEach((v, j) => (out += `<rect x="${150 + j * 180}" y="${top}" width="150" height="27" rx="6" fill="${on ? c.surface : c.lane}" stroke="${on && flip ? c.warn : c.line}"/>${on ? `<text x="${225 + j * 180}" y="${top + 18}" text-anchor="middle" font-size="11.4" font-weight="600" fill="${c.ink}">${v} is better</text>` : ""}`));
      if (on) out += `<text x="510" y="${top + 18}" font-size="11.4" font-weight="600" fill="${flip ? c.warn : c.ok}">${flip ? "a tie: it chose the first one" : `${x} wins`}</text>`;
    });
    const f = this.metrics().flips;
    return out + this.foot(c, seen < PAIRS.length ? "…" : `${f} of ${PAIRS.length} choices depended only on the order.`, c.line, c.ink);
  }
  private release(c: Theme): string {
    const latest = this.st.view === "latest";
    const boxes: Array<[string, string[]]> = latest
      ? [["Your code", ["asks for the model", "“latest”"]], ["Golden set", ["runs on a release;", "there is no release"]], ["10% of customers", ["runs on a release;", "there is no release"]], ["Everybody", ["gets the new version,", "all at once"]]]
      : [["Prompt 2", ["a change to the text,", "model or settings"]], ["Golden set", ["blocks what is worse", "on known questions"]], ["10% of customers", ["watch: thumbs down,", "asks a person, repeats"]], ["Everybody", ["keep prompt 1 ready:", "back in one minute"]]];
    const at = this.p * 4;
    const T = latest ? 78 : 44;
    let out = `<text x="20" y="26" font-size="12.4" font-weight="600" fill="${c.ink}">${latest ? "The provider moves the name “latest” to a new version" : "How a change reaches every customer"}</text>`;
    boxes.forEach(([title, sub], i) => {
      const x = 20 + i * 174;
      const skipped = latest && (i === 1 || i === 2);
      const on = at >= i + 0.4 || this.p >= 1;
      const col = !on ? c.line : skipped ? c.muted : latest && i === 3 ? c.bad : c.ok;
      out += `<rect x="${x}" y="${T}" width="158" height="112" rx="10" fill="${on && !skipped ? c.accentSoft : c.surface}" stroke="${col}" stroke-width="1.6"${skipped ? ' stroke-dasharray="5 4"' : ""}/><text x="${x + 79}" y="${T + 28}" text-anchor="middle" font-size="12.4" font-weight="600" fill="${skipped ? c.muted : c.ink}">${title}</text>`;
      sub.forEach((s, j) => (out += `<text x="${x + 79}" y="${T + 52 + j * 15}" text-anchor="middle" font-size="10.2" fill="${c.muted}">${s}</text>`));
      out += `<text x="${x + 79}" y="${T + 100}" text-anchor="middle" font-size="13" font-weight="700" fill="${col}">${!on ? "" : skipped ? "skipped" : latest && i === 3 ? "✕" : "✓"}</text>`;
      if (i < 3 && !latest) out += `<path d="M${x + 159} ${T + 56} h9" stroke="${c.muted}" stroke-width="1.8"/><polygon points="${x + 167},${T + 52} ${x + 173},${T + 56} ${x + 167},${T + 60}" fill="${c.muted}"/>`;
    });
    if (latest) out += `<path d="M99 ${T - 4} C 99 ${T - 40}, 621 ${T - 40}, 621 ${T - 8}" fill="none" stroke="${c.bad}" stroke-width="2" stroke-dasharray="5 4"/><polygon points="616,${T - 10} 626,${T - 10} 621,${T - 2}" fill="${c.bad}"/>`;
    if (latest) {
      out += `<text x="20" y="224" font-size="11.4" font-weight="600" fill="${c.ink}">Complaints per hour</text>`;
      COMPLAINTS.forEach((n, i) => {
        const x = 20 + i * 57;
        const on = this.p * COMPLAINTS.length >= i + 1 || this.p >= 1;
        const h = on ? n * 7 : 0;
        out += `<rect x="${x}" y="${318 - h}" width="50" height="${h}" rx="3" fill="${i >= 6 ? c.bad : c.muted}"/><text x="${x + 25}" y="334" text-anchor="middle" font-size="9.6" ${MONO} fill="${c.muted}">${9 + i}:00</text>`;
      });
      out += `<line x1="20" y1="318" x2="700" y2="318" stroke="${c.line}"/>`;
    } else {
      out += `<text x="20" y="200" font-size="11.4" font-weight="600" fill="${c.ink}">A worse prompt in the lab: how many customers get a wrong answer from it?</text>`;
      const rows: Array<[string, number]> = [["No gate", RELEASE_WRONG.none], ["10% of customers first", RELEASE_WRONG.canary], ["Golden set first", RELEASE_WRONG.golden]];
      rows.forEach(([label, n], i) => {
        const y = 216 + i * 38;
        const w = (n / RELEASE_WRONG.none) * 460 * clamp(this.p * 1.4, 0, 1);
        out += `<text x="20" y="${y + 16}" font-size="11" fill="${c.ink}">${label}</text><rect x="170" y="${y}" width="460" height="24" rx="5" fill="${c.lane}"/><rect x="170" y="${y}" width="${r(w)}" height="24" rx="5" fill="${c.bad}"/><text x="644" y="${y + 17}" font-size="13" font-weight="700" ${MONO} fill="${n ? c.bad : c.ok}">${this.p >= 0.72 ? n : ""}</text>`;
      });
    }
    return out + this.foot(c, this.p < 1 ? "…" : latest ? "No deploy, no test, no error in the logs. Only worse answers." : "Each gate lets fewer mistakes through, and each mistake costs more than the last.", c.line, latest && this.p >= 1 ? c.bad : c.ink);
  }
  private foot(c: Theme, text: string, stroke: string, fill: string): string {
    return `<rect x="20" y="352" width="680" height="46" rx="8" fill="${c.surface}" stroke="${stroke}"/><text x="360" y="379.6" text-anchor="middle" font-size="12" font-weight="600" fill="${fill}">${esc(text)}</text>`;
  }

  describe(): string {
    switch (this.st.view) {
      case "set": return `A golden set of 40 questions in four kinds. The prompt gets ${SCORE_1} of them right.`;
      case "compare": return this.st.by === "kind" ? `Prompt 2 scores ${SCORE_2} and prompt 1 ${SCORE_1}, but refunds fell from 9 to 5 of 10, so the release is blocked.` : `Prompt 1 scores ${SCORE_1} of 40, prompt 2 scores ${SCORE_2}.`;
      case "judge": return "A judge model compares eight pairs of answers in both orders. In three pairs it always chose the one shown first.";
      case "release": return "A change passes the golden set, then 10% of customers, then everybody.";
      case "latest": return "A new model version behind the name “latest” reaches every customer without passing any test.";
    }
  }
}
