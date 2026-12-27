/**
 * Explain diagram made of boxes (`viewBox="0 0 720 420"`): classes or services, lines for “uses” and “is a”, and
 * optionally a wish that arrives and shows which boxes have to be opened. The diagrams themselves live with their topic.
 */
import { MONO, clamp, esc, r, safeTheme, wrapText } from "./sequence.ts";
import type { Engine, EngineOptions, Theme } from "./types.ts";

export type Tone = "bad" | "ok" | "new" | "dim";
export interface Box {
  id: string;
  x: number;
  y: number;
  w: number;
  title: string;
  /** Small word above the title, such as “interface”. */
  kind?: string;
  lines?: readonly string[];
  tone?: Tone;
  /** A tag on the top edge, together with the tone. */
  tag?: string;
}
export interface Link {
  from: string;
  to: string;
  label?: string;
  /** "uses" is a plain arrow, "is" a dashed one with an open head: implements or extends. */
  kind?: "uses" | "is";
  tone?: "bad" | "ok";
}
export interface Diagram {
  title: string;
  wish?: string;
  boxes: readonly Box[];
  links?: readonly Link[];
  verdict: string;
}

export const b = (id: string, x: number, y: number, w: number, title: string, lines: readonly string[] = [], more: Partial<Box> = {}): Box => ({ id, x, y, w, title, lines, ...more });
export const uses = (from: string, to: string, label?: string, tone?: Link["tone"]): Link => ({ from, to, label, tone, kind: "uses" });
export const is = (from: string, to: string): Link => ({ from, to, kind: "is" });

const WISH_AT = 0.9;
const TONES_AT = 2.1;
export const heightOf = (x: Box): number => 30 + (x.kind ? 10 : 0) + (x.lines?.length ?? 0) * 15 + (x.lines?.length ? 5 : 0);

export class CardsPlayer<Id extends string> implements Engine<{ diagram: Id }> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private readonly all: Readonly<Record<Id, Diagram>>;
  private readonly first: Id;
  private d: Diagram;
  private t = 0;

  constructor(all: Readonly<Record<Id, Diagram>>, first: Id, options?: EngineOptions) {
    this.all = all;
    this.first = first;
    this.d = all[first];
    this.reduced = Boolean(options?.reducedMotion);
  }
  setState(st: Partial<{ diagram: Id }>): void {
    this.d = this.all[st.diagram ?? this.first] ?? this.all[this.first];
    this.t = 0;
  }
  update(dt: number): void {
    if (Number.isFinite(dt) && dt > 0) this.t += dt;
  }
  private get settled(): boolean {
    return this.reduced || !this.d.wish || this.t >= TONES_AT;
  }
  metrics(): { classes: number; opened: number; added: number; wish: boolean; settled: boolean } {
    const of = (t: Tone) => this.d.boxes.filter((x) => x.tone === t).length;
    return { classes: this.d.boxes.length, opened: of("bad"), added: of("new"), wish: Boolean(this.d.wish), settled: this.settled };
  }

  render(theme: Theme): string {
    const c = safeTheme(theme);
    const d = this.d;
    const on = this.settled;
    let out = `<text x="20" y="18" font-size="11.6" font-weight="600" fill="${c.ink}">${esc(d.title)}</text>`;
    if (d.wish && (this.reduced || this.t >= WISH_AT)) {
      const text = `The wish: “${d.wish}”`;
      const w = r(text.length * 5.6 + 24);
      out += `<rect x="20" y="27" width="${w}" height="20" rx="10" fill="${c.accent}"/><text x="${r(20 + w / 2)}" y="40.6" text-anchor="middle" font-size="10.4" font-weight="600" fill="${c.surface}">${esc(text)}</text>`;
    }
    const box = new Map(d.boxes.map((x) => [x.id, x]));
    // a new box only shows once the wish is there
    const seen = (x: Box): boolean => on || x.tone !== "new";
    const lines: string[] = [];
    const labels: string[] = [];
    const twoWay = new Set((d.links ?? []).map((l) => `${l.to}>${l.from}`));
    for (const l of d.links ?? []) {
      const f = box.get(l.from)!;
      const t = box.get(l.to)!;
      if (!seen(f) || !seen(t)) continue;
      const [x1, y1, x2, y2] = this.ends(f, t, twoWay.has(`${l.from}>${l.to}`) ? 9 : 0);
      const tone = l.tone === "bad" ? c.bad : l.tone === "ok" ? c.ok : c.muted;
      const a = Math.atan2(y2 - y1, x2 - x1);
      const p = (len: number, turn: number) => `${r(x2 - len * Math.cos(a + turn))},${r(y2 - len * Math.sin(a + turn))}`;
      const head = `${r(x2)},${r(y2)} ${p(9, 0.42)} ${p(9, -0.42)}`;
      lines.push(`<line x1="${r(x1)}" y1="${r(y1)}" x2="${r(x2)}" y2="${r(y2)}" stroke="${tone}" stroke-width="1.4"${l.kind === "is" ? ' stroke-dasharray="4 3"' : ""}/><polygon points="${head}" fill="${l.kind === "is" ? c.surface : tone}" stroke="${tone}" stroke-width="1.2"/>`);
      if (l.kind !== "is" && !this.reduced) {
        const k = (this.t % 1.8) / 1.8;
        lines.push(`<circle cx="${r(x1 + (x2 - x1) * k)}" cy="${r(y1 + (y2 - y1) * k)}" r="2.6" fill="${tone}"/>`);
      }
      if (l.label) {
        const w = l.label.length * 5.4 + 10;
        // in a pair of opposite arrows each label sits nearer to its own start
        const k = twoWay.has(`${l.from}>${l.to}`) ? 0.36 : 0.5;
        const mx = x1 + (x2 - x1) * k;
        const my = y1 + (y2 - y1) * k;
        labels.push(`<rect x="${r(mx - w / 2)}" y="${r(my - 8)}" width="${r(w)}" height="15" rx="4" fill="${c.surface}"/><text x="${r(mx)}" y="${r(my + 3)}" text-anchor="middle" font-size="9.6" fill="${tone}">${esc(l.label)}</text>`);
      }
    }
    out += lines.join("") + labels.join("");
    for (const x of d.boxes) if (seen(x)) out += this.box(x, on, c);
    const v = wrapText(d.verdict, 118, 2);
    out += `<rect x="20" y="356" width="680" height="50" rx="10" fill="${c.surface}" stroke="${c.line}"/>`;
    v.forEach((l, i) => (out += `<text x="34" y="${v.length === 1 ? 385 : 377 + i * 16}" font-size="11" fill="${c.ink}">${esc(l)}</text>`));
    return out;
  }

  private box(x: Box, on: boolean, c: Theme): string {
    const h = heightOf(x);
    const tone = on ? x.tone : undefined;
    const edge = tone === "bad" ? c.bad : tone === "ok" ? c.ok : tone === "new" ? c.accent : c.line;
    let out = `<rect x="${x.x}" y="${x.y}" width="${x.w}" height="${h}" rx="9" fill="${tone === "new" ? c.accentSoft : tone === "dim" ? c.lane : c.surface}" stroke="${edge}" stroke-width="${tone && tone !== "dim" ? 1.8 : 1.2}"/>`;
    let y = x.y + 20;
    if (x.kind) {
      out += `<text x="${x.x + 12}" y="${x.y + 15}" font-size="8.8" fill="${c.muted}">${esc(x.kind)}</text>`;
      y += 9;
    }
    out += `<text x="${x.x + 12}" y="${y}" font-size="11.6" font-weight="600" fill="${tone === "dim" ? c.muted : c.ink}">${esc(x.title)}</text>`;
    x.lines?.forEach((l, i) => (out += `<text x="${x.x + 12}" y="${y + 17 + i * 15}" font-size="9.4" ${MONO} fill="${c.muted}" xml:space="preserve">${esc(l)}</text>`));
    if (x.tag && on) {
      const w = r(x.tag.length * 5.3 + 14);
      const tx = r(x.x + x.w - w - 8);
      out += `<rect x="${tx}" y="${x.y - 8}" width="${w}" height="16" rx="8" fill="${tone === "bad" ? c.bad : tone === "ok" ? c.ok : tone === "new" ? c.accent : c.ink}"/><text x="${r(tx + w / 2)}" y="${x.y + 3.4}" text-anchor="middle" font-size="9" font-weight="600" fill="${c.surface}">${esc(x.tag)}</text>`;
    }
    return out;
  }

  /** From edge to edge along the line between the centres, moved aside for a pair of opposite arrows. */
  private ends(f: Box, t: Box, aside: number): [number, number, number, number] {
    const mid = (x: Box): [number, number] => [x.x + x.w / 2, x.y + heightOf(x) / 2];
    const [ax, ay] = mid(f);
    const [bx, by] = mid(t);
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const [ux, uy] = [(bx - ax) / len, (by - ay) / len];
    const [ox, oy] = [-uy * aside, ux * aside];
    const cut = (x: Box): number => Math.min(x.w / 2 / Math.max(1e-6, Math.abs(ux)), heightOf(x) / 2 / Math.max(1e-6, Math.abs(uy)));
    const from = cut(f) + 2;
    const to = clamp(len - cut(t) - 3, from + 4, len);
    return [ax + ux * from + ox, ay + uy * from + oy, ax + ux * to + ox, ay + uy * to + oy];
  }

  describe(): string {
    const end = /[.?!][”"]?$/.test(this.d.title) ? "" : ".";
    return `${this.d.title}${end}${this.d.wish ? ` The wish: ${this.d.wish}.` : ""} ${this.d.verdict}`;
  }
}
