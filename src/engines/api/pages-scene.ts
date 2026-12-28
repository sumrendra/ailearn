/** Explain diagram: a list of orders is read page by page while a new order comes in. By OFFSET, or from a cursor. */
import { MONO, clamp, esc, r, safeTheme, wrapText } from "../sequence.ts";
import type { Engine, EngineOptions, Theme } from "../types.ts";

export interface PagesState {
  way: "offset" | "cursor";
  /** Stop before the second page is read. */
  stop: boolean;
}
const PAGE = 4;
const FIRST = 7714;
const NEW = FIRST + 1;
const ROW = 32;
const TOP = 62;
/** When the new order comes in, when page 2 is read, and when it starts again. */
const COMES = 1.8;
const SECOND = 3.4;
const END = 9;

export const pageTwo = (way: PagesState["way"]): number[] => (way === "offset" ? [0, 1, 2, 3] : [1, 2, 3, 4]).map((i) => FIRST - (PAGE - 1) - i);

export class PagesScene implements Engine<PagesState> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private st: PagesState = { way: "offset", stop: false };
  private t = 0;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
  }
  setState(st: Partial<PagesState>): void {
    this.st = { way: st.way === "cursor" ? "cursor" : "offset", stop: Boolean(st.stop) };
    this.t = 0;
  }
  update(dt: number): void {
    if (Number.isFinite(dt) && dt > 0) this.t = (this.t + dt) % END;
  }
  private get now(): number {
    return this.reduced ? END - 0.1 : this.t;
  }
  private get second(): boolean {
    return !this.st.stop && this.now >= SECOND;
  }
  metrics(): { read: number; seen: number; twice: number; done: boolean } {
    const two = this.second ? pageTwo(this.st.way) : [];
    return { read: this.second ? (this.st.way === "offset" ? PAGE * 2 : PAGE) : PAGE, seen: PAGE + two.length, twice: two.filter((x) => x > FIRST - PAGE).length, done: this.second };
  }

  render(theme: Theme): string {
    const c = safeTheme(theme);
    const slide = clamp((this.now - COMES) / 0.6, 0, 1);
    const offset = this.st.way === "offset";
    const x = 40;
    const w = 270;
    const title = offset ? "Page 2 = “skip 4 rows, give me 4”" : "Page 2 = “give me 4 after order 7711”";
    let out = `<text x="20" y="18" font-size="11.6" font-weight="600" fill="${c.ink}">${esc(title)}</text>`;
    out += `<text x="${x}" y="50" font-size="9.6" fill="${c.muted}">orders in the database, newest first</text>`;
    const row = (n: number, y: number, opacity: number, hot: boolean): string =>
      `<g opacity="${r(opacity)}"><rect x="${x}" y="${r(y)}" width="${w}" height="${ROW - 6}" rx="6" fill="${hot ? c.accentSoft : c.surface}" stroke="${hot ? c.accent : c.line}"/><text x="${x + 12}" y="${r(y + 17)}" font-size="10.4" ${MONO} fill="${c.ink}">order ${n}</text><text x="${x + w - 12}" y="${r(y + 17)}" text-anchor="end" font-size="9.4" ${MONO} fill="${c.muted}">${n === NEW ? "just came in" : `18:${String(4 - (FIRST - n) + 40).padStart(2, "0")}`}</text></g>`;
    for (let i = 0; i < 8; i++) out += row(FIRST - i, TOP + i * ROW + slide * ROW, 1, false);
    if (slide > 0) out += row(NEW, TOP + (slide - 1) * 14, slide, true);

    // the frame around the rows that this page takes
    const from = this.second ? (offset ? PAGE : PAGE + 1) : 0;
    const y = this.second ? TOP + from * ROW : TOP + slide * ROW;
    const wrong = this.second && offset;
    const edge = wrong ? c.bad : this.second ? c.ok : c.accent;
    out += `<rect x="${x - 7}" y="${r(y - 5)}" width="${w + 14}" height="${PAGE * ROW + 3}" rx="9" fill="none" stroke="${edge}" stroke-width="2"/>`;
    out += `<text x="${x + w + 16}" y="${r(y + 12)}" font-size="10" font-weight="600" fill="${edge}">${this.second ? "page 2" : "page 1"}</text>`;
    if (this.second) {
      if (offset) out += `<text x="${x + w + 16}" y="${TOP + 12}" font-size="9.6" fill="${c.bad}">4 rows skipped,</text><text x="${x + w + 16}" y="${TOP + 26}" font-size="9.6" fill="${c.bad}">but read first</text>`;
      else out += `<text x="${x + w + 16}" y="${TOP + PAGE * ROW + 12}" font-size="9.6" fill="${c.ok}">7711 is here</text>`;
    }

    const X = 440;
    out += `<text x="${X}" y="50" font-size="9.6" fill="${c.muted}">what the cash system has read</text>`;
    const chip = (n: number, i: number, col: number, bad: boolean): string => `<rect x="${X + col * 132}" y="${TOP + 18 + i * 34}" width="120" height="27" rx="6" fill="${c.surface}" stroke="${bad ? c.bad : c.line}" stroke-width="${bad ? 1.8 : 1.2}"/><text x="${X + col * 132 + 12}" y="${TOP + 35.5 + i * 34}" font-size="10.4" ${MONO} fill="${bad ? c.bad : c.ink}">${n}${bad ? " again" : ""}</text>`;
    out += `<text x="${X}" y="${TOP + 8}" font-size="10" font-weight="600" fill="${c.ink}">page 1</text><text x="${X + 132}" y="${TOP + 8}" font-size="10" font-weight="600" fill="${c.ink}">page 2</text>`;
    for (let i = 0; i < PAGE; i++) {
      out += chip(FIRST - i, i, 0, wrong && i === PAGE - 1);
      if (this.second) out += chip(pageTwo(this.st.way)[i], i, 1, wrong && i === 0);
      else out += `<rect x="${X + 132}" y="${TOP + 18 + i * 34}" width="120" height="27" rx="6" fill="none" stroke="${c.line}" stroke-dasharray="3 3"/>`;
    }
    const sql = offset ? ["ORDER BY created_at DESC", "OFFSET 4 LIMIT 4"] : ["WHERE (created_at, id) < (:t, 7711)", "ORDER BY created_at DESC, id DESC", "LIMIT 4"];
    out += `<rect x="${X}" y="236" width="252" height="${22 + sql.length * 16}" rx="8" fill="${c.lane}" stroke="${c.line}"/>`;
    sql.forEach((l, i) => (out += `<text x="${X + 12}" y="${254 + i * 16}" font-size="9.8" ${MONO} fill="${c.ink}">${esc(l)}</text>`));

    const v = wrapText(this.verdict(), 118, 2);
    out += `<rect x="20" y="368" width="680" height="46" rx="10" fill="${c.surface}" stroke="${c.line}"/>`;
    v.forEach((l, i) => (out += `<text x="34" y="${v.length === 1 ? 395 : 387 + i * 16}" font-size="11" fill="${c.ink}">${esc(l)}</text>`));
    return out;
  }
  private verdict(): string {
    if (this.st.stop) return this.now >= COMES ? "Page 1 has been read, and a new order has come in at the top. Now the cash system asks for page 2." : "The cash system reads page 1: the four newest orders.";
    if (this.st.way === "offset") return "The new order has moved all rows down by one. So order 7711 is on both pages, and the day’s total is too high.";
    return "The place is fixed by an order, not by a count. New ones on top don’t matter, and an index leads straight to it, also on page 5,000.";
  }
  describe(): string {
    return `${this.st.way === "offset" ? "A list is read page by page with OFFSET." : "A list is read page by page from a cursor."} ${this.verdict()}`;
  }
}
