/** Explain diagram for the two caches (`viewBox="0 0 720 420"`): the provider reuses the start of a prompt, and you reuse whole answers. */
import { MONO, clamp, esc, r, safeTheme, wrapText } from "../sequence.ts";
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { CACHE_READ, CACHE_WRITE, MODELS } from "./sim.ts";

export interface CacheState {
  mode: "prompt" | "answers";
  /** stable: the fixed text first; mixed: the time and the name first. */
  order: "stable" | "mixed";
  ask: "same" | "alike" | "balance" | "balance-safe";
  threshold: number;
}
export interface CacheMetrics {
  mode: "prompt" | "answers";
  cached: number;
  tokens: number;
  done: boolean;
  best: number;
  threshold: number;
  hit: boolean;
  ok: boolean;
}

interface Block {
  name: string;
  tokens: number;
  w: number;
  /** What it says in the first and in the second prompt. */
  a: string;
  b: string;
}
const TOOLS: Block = { name: "Tools", tokens: 1500, w: 120, a: "same", b: "same" };
const RULES: Block = { name: "Instructions", tokens: 3500, w: 220, a: "same", b: "same" };
const EXAMPLES: Block = { name: "Examples", tokens: 1000, w: 110, a: "same", b: "same" };
const WHO: Block = { name: "Time, name", tokens: 50, w: 100, a: "09:14, Anna", b: "09:15, Ben" };
const ASK: Block = { name: "Question", tokens: 750, w: 120, a: "refund?", b: "stolen card?" };
const ORDER = { stable: [TOOLS, RULES, EXAMPLES, WHO, ASK], mixed: [WHO, TOOLS, RULES, EXAMPLES, ASK] };

interface Ask {
  text: string;
  stored: Array<{ q: string; sim: number; a: string }>;
  right: string | null;
  note: string;
}
const ASKS: Record<CacheState["ask"], Ask> = {
  same: {
    text: "How can I cancel my card?",
    stored: [
      { q: "How do I cancel a card?", sim: 0.97, a: "Open Cards, choose the card, tap Cancel." },
      { q: "How do I change my PIN?", sim: 0.78, a: "Open Cards, tap Change PIN." },
      { q: "How long does a refund take?", sim: 0.71, a: "Up to 7 working days." },
    ],
    right: "How do I cancel a card?",
    note: "Other words, same question. The stored answer fits, and no model was called.",
  },
  alike: {
    text: "How do I cancel a card payment?",
    stored: [
      { q: "How do I cancel a card?", sim: 0.91, a: "Open Cards, choose the card, tap Cancel." },
      { q: "How long does a refund take?", sim: 0.79, a: "Up to 7 working days." },
      { q: "How do I change my PIN?", sim: 0.77, a: "Open Cards, tap Change PIN." },
    ],
    right: null,
    note: "One more word, another question. This customer just cancelled their card.",
  },
  balance: {
    text: "What’s my balance?  (Ben)",
    stored: [
      { q: "What’s my balance?  (asked by Anna)", sim: 1, a: "Your balance is $4,210.77." },
      { q: "How do I change my PIN?", sim: 0.73, a: "Open Cards, tap Change PIN." },
      { q: "How do I cancel a card?", sim: 0.72, a: "Open Cards, choose the card, tap Cancel." },
    ],
    right: null,
    note: "The same words exactly, and the wrong person. Ben sees Anna’s balance.",
  },
  "balance-safe": {
    text: "What’s my balance?  (Ben)",
    stored: [
      { q: "How do I change my PIN?", sim: 0.73, a: "Open Cards, tap Change PIN." },
      { q: "How do I cancel a card?", sim: 0.72, a: "Open Cards, choose the card, tap Cancel." },
      { q: "How long does a refund take?", sim: 0.71, a: "Up to 7 working days." },
    ],
    right: null,
    note: "Anna’s answer was never stored. The model looks up Ben’s own balance.",
  },
};
const RUN_S = 6;
const HOLD_S = 5;
const num = (n: number) => n.toLocaleString("en-US");

export class CacheScene implements Engine<CacheState> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private st: CacheState = { mode: "prompt", order: "stable", ask: "same", threshold: 0.95 };
  private clock = 0;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
  }
  setState(st: Partial<CacheState>): void {
    this.st = { mode: "prompt", order: "stable", ask: "same", threshold: 0.95, ...st };
    this.clock = 0;
  }
  update(dt: number): void {
    if (Number.isFinite(dt) && dt > 0) this.clock = (this.clock + dt) % (RUN_S + HOLD_S);
  }
  private get p(): number {
    return this.reduced ? 1 : clamp(this.clock / RUN_S, 0, 1);
  }
  /** Tokens that match from the start, as far as the comparison has come. */
  private matched(upTo = Infinity): number {
    let n = 0;
    for (const [i, b] of ORDER[this.st.order].entries()) {
      if (b.a !== b.b || i >= upTo) break;
      n += b.tokens;
    }
    return n;
  }
  metrics(): CacheMetrics {
    const blocks = ORDER[this.st.order];
    const k = ASKS[this.st.ask];
    const best = Math.max(...k.stored.map((s) => s.sim));
    const hit = best >= this.st.threshold;
    return { mode: this.st.mode, cached: this.matched(Math.floor(this.p * (blocks.length + 0.01))), tokens: blocks.reduce((a, b) => a + b.tokens, 0), done: this.p >= 1, best, threshold: this.st.threshold, hit, ok: !hit || k.right !== null };
  }

  render(theme: Theme): string {
    return this.st.mode === "prompt" ? this.prompt(safeTheme(theme)) : this.answers(safeTheme(theme));
  }

  private prompt(c: Theme): string {
    const blocks = ORDER[this.st.order];
    const gap = 2.5;
    const at = this.p * blocks.length;
    const first = blocks.findIndex((b) => b.a !== b.b);
    let out = "";
    const row = (y: number, title: string, which: "a" | "b") => {
      out += `<text x="20" y="${y - 10}" font-size="12" font-weight="600" fill="${c.ink}">${title}</text>`;
      let x = 20;
      blocks.forEach((b, i) => {
        const seen = which === "b" && at >= i + 1;
        const hit = seen && i < first;
        const miss = seen && i >= first;
        const reading = which === "b" && at >= i && at < i + 1;
        out += `<rect x="${r(x)}" y="${y}" width="${b.w}" height="62" rx="7" fill="${hit ? c.accentSoft : c.surface}" stroke="${hit ? c.ok : miss ? c.warn : reading ? c.ink : c.line}" stroke-width="${hit || miss || reading ? 1.8 : 1.2}"/>`;
        out += `<text x="${r(x + b.w / 2)}" y="${y + 19}" text-anchor="middle" font-size="11" font-weight="600" fill="${c.ink}">${b.name}</text><text x="${r(x + b.w / 2)}" y="${y + 34}" text-anchor="middle" font-size="9.6" ${MONO} fill="${c.muted}">${num(b.tokens)}</text>`;
        const own = b.a === b.b ? "" : which === "a" ? b.a : b.b;
        const text = which === "b" && seen ? (hit ? "✓ cached" : i === first ? `≠ ${own}` : "full price") : own;
        out += `<text x="${r(x + b.w / 2)}" y="${y + 52}" text-anchor="middle" font-size="9.8" ${MONO} fill="${hit ? c.ok : miss ? c.warn : c.muted}">${esc(text)}</text>`;
        x += b.w + gap;
      });
    };
    row(40, "Prompt 1, at 09:14: the provider reads it and keeps the start", "a");
    row(150, "Prompt 2, at 09:15: the same start costs almost nothing, up to the first difference", "b");
    const m = this.metrics();
    // what it costs
    const price = MODELS.large.inPerM;
    const full = (m.tokens * price) / 1e4;
    const pays = ((m.tokens - m.cached + m.cached * CACHE_READ) * price) / 1e4;
    const W = 480;
    const bar = (y: number, label: string, value: number, fill: string) => {
      out += `<text x="20" y="${y + 13}" font-size="10.4" fill="${c.ink}">${label}</text><rect x="150" y="${y}" width="${W}" height="18" rx="4" fill="${c.lane}"/><rect x="150" y="${y}" width="${r((value / (full * CACHE_WRITE)) * W)}" height="18" rx="4" fill="${fill}"/><text x="640" y="${y + 13}" font-size="10.4" ${MONO} fill="${c.ink}">${value.toFixed(2)}¢</text>`;
    };
    out += `<text x="20" y="252" font-size="12" font-weight="600" fill="${c.ink}">What the prompt costs</text>`;
    bar(264, "No cache", full, c.muted);
    bar(290, this.st.order === "stable" ? "Prompt 1 (stores it)" : "Prompt 1", this.st.order === "stable" ? (((m.tokens - 6000) + 6000 * CACHE_WRITE) * price) / 1e4 : full, c.warn);
    bar(316, "Prompt 2", pays, m.cached ? c.ok : c.warn);
    const text = !m.done ? "comparing, from the first token on …" : m.cached ? `${num(m.cached)} of ${num(m.tokens)} tokens match, so Prompt 2 pays for ${num(m.tokens - m.cached)} of them in full.` : "The first tokens are different already. Nothing after them can be reused, even if it’s the same.";
    out += `<rect x="20" y="352" width="680" height="46" rx="8" fill="${c.surface}" stroke="${m.done && !m.cached ? c.warn : c.line}"/><text x="360" y="379" text-anchor="middle" font-size="11.4" fill="${m.done ? c.ink : c.muted}">${text}</text>`;
    return out;
  }

  private answers(c: Theme): string {
    const k = ASKS[this.st.ask];
    const m = this.metrics();
    const done = this.p >= 0.85;
    let out = `<text x="20" y="22" font-size="10.4" fill="${c.muted}">A customer asks</text><rect x="20" y="30" width="680" height="38" rx="9" fill="${c.accentSoft}" stroke="${c.accent}"/><text x="36" y="54" font-size="13.4" font-weight="600" fill="${c.ink}">${esc(k.text)}</text>`;
    const X = 330;
    const W = 300;
    const x = (s: number) => X + ((s - 0.65) / 0.35) * W;
    out += `<text x="20" y="98" font-size="10.4" fill="${c.muted}">Stored questions</text><text x="${X}" y="98" font-size="10.4" fill="${c.muted}">how alike they are</text>`;
    k.stored.forEach((s, i) => {
      const y = 108 + i * 50;
      const grow = clamp(this.p * 4 - i * 0.7, 0, 1);
      const best = i === 0 && done && m.hit;
      const col = best ? (m.ok ? c.ok : c.bad) : c.muted;
      out += `<rect x="20" y="${y}" width="680" height="42" rx="8" fill="${c.surface}" stroke="${best ? col : c.line}" stroke-width="${best ? 1.8 : 1.2}"/><text x="34" y="${y + 18}" font-size="11.2" font-weight="600" fill="${c.ink}">${esc(s.q)}</text><text x="34" y="${y + 33}" font-size="9.8" fill="${c.muted}">${esc(s.a)}</text>`;
      out += `<rect x="${X}" y="${y + 15}" width="${W}" height="12" rx="3" fill="${c.lane}"/><rect x="${X}" y="${y + 15}" width="${r(Math.max(0, x(0.65 + (s.sim - 0.65) * grow) - X))}" height="12" rx="3" fill="${col}"/><text x="${X + W + 14}" y="${y + 25.4}" font-size="11" ${MONO} fill="${c.ink}">${grow >= 1 ? `${Math.round(s.sim * 100)}%` : ""}</text>`;
    });
    const tx = r(x(this.st.threshold));
    out += `<line x1="${tx}" y1="104" x2="${tx}" y2="256" stroke="${c.ink}" stroke-width="1.6" stroke-dasharray="4 3"/><text x="${tx}" y="271" text-anchor="middle" font-size="10" ${MONO} fill="${c.ink}">needs ${Math.round(this.st.threshold * 100)}%</text>`;
    // what the customer gets
    const col = !done ? c.line : m.ok ? c.ok : c.bad;
    out += `<rect x="20" y="290" width="680" height="108" rx="10" fill="${c.surface}" stroke="${col}" stroke-width="1.6"/>`;
    if (!done) return out + `<text x="360" y="348" text-anchor="middle" font-size="12" fill="${c.muted}">…</text>`;
    out += `<text x="36" y="313" font-size="10.4" fill="${c.muted}">${m.hit ? "Close enough: the customer gets the stored answer" : "Not close enough: the question goes to the model"}</text>`;
    out += `<text x="36" y="338" font-size="14" font-weight="600" fill="${c.ink}">${m.hit ? `“${esc(k.stored[0].a)}”` : "A fresh answer, for this question"}</text>`;
    const note = m.hit || this.st.ask === "balance-safe" ? k.note : "You pay for one call, and the answer is right.";
    wrapText(note, 100, 2).forEach((l, i) => (out += `<text x="36" y="${364 + i * 15}" font-size="11.4" fill="${m.ok ? c.ok : c.bad}">${i ? "" : m.ok ? "✓ " : "✕ "}${esc(l)}</text>`));
    return out;
  }

  describe(): string {
    if (this.st.mode === "prompt") {
      const n = this.matched();
      return n ? `The fixed text comes first, so ${num(n)} of 6,800 tokens of the second prompt are read from the cache.` : "The time and the name come first, so nothing of the second prompt can be read from the cache.";
    }
    const k = ASKS[this.st.ask];
    const m = this.metrics();
    return `“${k.text}” is ${Math.round(m.best * 100)}% like a stored question, and the limit is ${Math.round(m.threshold * 100)}%. ${m.hit ? k.note : "The model answers it."}`;
  }
}
