import type { Engine, EngineOptions, Theme } from "../types.ts";

export interface LlmOptions extends EngineOptions {
  random?: () => number;
}

export interface Prompt {
  name: string;
  toks: string[];
  attn?: Record<number, number[]>;
}

export type Dist = ReadonlyArray<readonly [string, number]>;

export interface Shaped {
  tok: string;
  base: number;
  p: number;
  cut: boolean;
}

export type Focus = "tokens" | "embed" | "attn" | "layers" | "output" | "kv" | null;

export interface LlmState {
  prompt: number;
  play: boolean;
  pulse: boolean;
  focus: Focus;
  attn: number | null;
  temp: number;
  topP: number;
  showDist: boolean;
  showKV: boolean;
  ctx: number | null;
}

export type Phase = "idle" | "fwd" | "dist" | "pick" | "append" | "done" | "rest";

export const PROMPTS: ReadonlyArray<Prompt> = [
  {
    name: "Soup",
    toks: ["The", " chef", " tasted", " the", " soup", " and", " said", " it"],
    attn: { 7: [0.06, 0.14, 0.05, 0.03, 0.52, 0.03, 0.07, 0.1] },
  },
  {
    name: "Capital",
    toks: ["The", " capital", " of", " France", " is"],
    attn: { 4: [0.06, 0.24, 0.08, 0.5, 0.12] },
  },
  {
    name: "Story",
    toks: ["Once", " upon", " a", " time", ",", " there", " was", " a"],
  },
];

const END: Dist = [[".", 0.62], ["!", 0.14], [",", 0.12], [" and", 0.07], [" today", 0.05]];
const NOUN: Dist = [[" who", 0.5], [" named", 0.22], [".", 0.12], [" called", 0.1], [",", 0.06]];

const M: Readonly<Record<string, Dist>> = {
  " it": [[" was", 0.38], [" needed", 0.2], [" tasted", 0.12], [" lacked", 0.08], [" is", 0.07], [" had", 0.05], [" smelled", 0.05], [" could", 0.05]],
  " was": [[" delicious", 0.3], [" perfect", 0.18], [" too", 0.16], [" bland", 0.11], [" salty", 0.09], [" amazing", 0.08], [" fine", 0.08]],
  " too": [[" salty", 0.45], [" hot", 0.2], [" spicy", 0.15], [" bland", 0.1], [" thin", 0.06], [" sweet", 0.04]],
  " needed": [[" more", 0.55], [" salt", 0.2], [" seasoning", 0.12], [" time", 0.08], [" work", 0.05]],
  " more": [[" salt", 0.5], [" pepper", 0.2], [" seasoning", 0.15], [" garlic", 0.08], [" time", 0.07]],
  " tasted": [[" like", 0.5], [" bland", 0.2], [" amazing", 0.12], [" off", 0.1], [" fine", 0.08]],
  " like": [[" home", 0.3], [" chicken", 0.2], [" water", 0.2], [" heaven", 0.15], [" nothing", 0.15]],
  " lacked": [[" salt", 0.45], [" flavor", 0.3], [" depth", 0.15], [" seasoning", 0.1]],
  " is": [[" perfect", 0.3], [" delicious", 0.25], [" too", 0.2], [" ready", 0.15], [" fine", 0.1]],
  " had": [[" too", 0.5], [" no", 0.3], [" gone", 0.2]],
  " smelled": [[" amazing", 0.4], [" like", 0.3], [" off", 0.2], [" good", 0.1]],
  " could": [[" use", 0.65], [" be", 0.2], [" have", 0.15]],
  " use": [[" more", 0.6], [" salt", 0.3], [" some", 0.1]],
  " and": [[" warm", 0.3], [" fresh", 0.3], [" rich", 0.2], [" hot", 0.2]],
  " France| is": [[" Paris", 0.92], [" a", 0.03], [" known", 0.02], [" located", 0.015], [" the", 0.015]],
  " Paris": [[".", 0.72], [",", 0.18], [" and", 0.06], ["!", 0.04]],
  " was| a": [[" little", 0.3], [" young", 0.16], [" king", 0.12], [" girl", 0.1], [" beautiful", 0.08], [" small", 0.08], [" dragon", 0.08], [" man", 0.08]],
  " little": [[" girl", 0.4], [" boy", 0.3], [" mouse", 0.12], [" village", 0.1], [" house", 0.08]],
  " young": [[" girl", 0.35], [" prince", 0.3], [" boy", 0.2], [" woman", 0.15]],
  " beautiful": [[" princess", 0.4], [" village", 0.3], [" girl", 0.2], [" house", 0.1]],
  " small": [[" village", 0.35], [" house", 0.3], [" girl", 0.2], [" castle", 0.15]],
  " girl": NOUN,
  " boy": NOUN,
  " king": NOUN,
  " dragon": NOUN,
  " man": NOUN,
  " mouse": NOUN,
  " prince": NOUN,
  " woman": NOUN,
  " princess": NOUN,
  " village": [[" in", 0.5], [" near", 0.3], [".", 0.2]],
  " house": [[" in", 0.5], [" near", 0.3], [".", 0.2]],
  " castle": [[" in", 0.5], [" near", 0.3], [".", 0.2]],
  " who": [[" lived", 0.65], [" loved", 0.15], [" wanted", 0.12], [" dreamed", 0.08]],
  " named": [[" Lily", 0.3], [" Max", 0.25], [" Jack", 0.25], [" Ella", 0.2]],
  " called": [[" Lily", 0.3], [" Max", 0.25], [" Jack", 0.25], [" Ella", 0.2]],
  " Lily": [[".", 0.4], [",", 0.25], [" who", 0.35]],
  " Max": [[".", 0.4], [",", 0.25], [" who", 0.35]],
  " Jack": [[".", 0.4], [",", 0.25], [" who", 0.35]],
  " Ella": [[".", 0.4], [",", 0.25], [" who", 0.35]],
  " lived": [[" in", 0.7], [" with", 0.2], [" alone", 0.1]],
  " in": [[" a", 0.6], [" the", 0.4]],
  " near": [[" a", 0.6], [" the", 0.4]],
  " in| a": [[" small", 0.4], [" castle", 0.3], [" forest", 0.3]],
  " near| a": [[" small", 0.4], [" castle", 0.3], [" forest", 0.3]],
  " the": [[" forest", 0.4], [" mountains", 0.3], [" castle", 0.3]],
  " loved": [[" to", 0.6], [" the", 0.2], [" adventure", 0.2]],
  " wanted": [[" to", 0.7], [" adventure", 0.3]],
  " dreamed": [[" of", 0.7], [" about", 0.3]],
  " to": [[" fly", 0.3], [" explore", 0.3], [" sing", 0.2], [" dance", 0.2]],
  " of": [[" flying", 0.4], [" adventure", 0.3], [" the", 0.3]],
  " about": [[" flying", 0.5], [" the", 0.5]],
  " with": [[" her", 0.5], [" his", 0.5]],
  " her": [[" grandmother", 0.4], [" family", 0.35], [" cat", 0.25]],
  " his": [[" grandmother", 0.4], [" family", 0.35], [" cat", 0.25]],
  ",": [[" and", 0.4], [" but", 0.35], [" so", 0.25]],
  " but": [[" it", 0.6], [" the", 0.4]],
  " so": [[" it", 0.6], [" the", 0.4]],
};

const STOP: ReadonlySet<string> = new Set([".", "!"]);
const MAX_GEN = 9;
const DEFAULT_SEED = 1337;
const MONO = 'font-family="ui-monospace,SFMono-Regular,Menlo,monospace"';

const PHASE_DURATION: Readonly<Record<Exclude<Phase, "idle">, number>> = {
  fwd: 1.1,
  dist: 0.55,
  pick: 0.75,
  append: 0.5,
  done: 2.2,
  rest: 0.7,
};

const KEEP_GROUPS: Readonly<Record<Exclude<Focus, null>, ReadonlyArray<string>>> = {
  tokens: ["tokens"],
  embed: ["tokens", "embed"],
  attn: ["tokens", "layers"],
  layers: ["embed", "layers"],
  output: ["layers", "output"],
  kv: ["tokens", "layers", "output"],
};

function esc(value: unknown): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (const c of s) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed: number): () => number {
  return () => {
    seed = Math.imul(seed ^ (seed >>> 15), 2246822507) ^ Math.imul(seed ^ (seed >>> 13), 3266489909);
    return (seed >>> 0) / 4294967296;
  };
}

function tokenId(t: string): number {
  return 100 + (hashStr(t) % 99000);
}

function vec(key: string, n: number): number[] {
  const r = rng(hashStr(key));
  return Array.from({ length: n }, () => r() * 2 - 1);
}

function show(t: string): string {
  return t.replace(/^ /, "·");
}

/** Look up the next-token probability table for the trailing bigram or unigram. */
export function nextDist(toks: ReadonlyArray<string>): Array<[string, number]> {
  const n = toks.length;
  const a = n >= 2 ? toks[n - 2] : "";
  const b = n >= 1 ? toks[n - 1] : "";
  const bigram = `${a}|${b}`;
  const raw = Object.hasOwn(M, bigram) ? M[bigram] : Object.hasOwn(M, b) ? M[b] : END;
  return raw.map(([tok, prob]): [string, number] => [tok, prob]).sort((x, y) => y[1] - x[1]);
}

/** Temperature then top-p, as an inference server would apply them. */
export function shape(d: Dist, temperature: number, topP: number): Shaped[] {
  if (d.length === 0) return [];
  const z = d.reduce((s, x) => s + x[1], 0);
  const safeZ = z > 0 ? z : d.length;
  let maxIdx = 0;
  for (let i = 1; i < d.length; i++) {
    if (d[i][1] > d[maxIdx][1]) maxIdx = i;
  }

  let p =
    temperature <= 0.02
      ? d.map((_, i) => (i === maxIdx ? 1 : 0))
      : d.map(x => Math.pow((z > 0 ? x[1] : 1) / safeZ, 1 / temperature));
  const zt = p.reduce((s, x) => s + x, 0);
  p = p.map(x => x / zt);

  let cum = 0;
  const keep = p.map(x => {
    const k = cum < topP - 1e-9;
    cum += x;
    return k;
  });
  if (!keep.some(Boolean)) {
    keep[maxIdx] = true;
  }
  const zk = p.reduce((s, x, i) => s + (keep[i] ? x : 0), 0);
  return d.map((x, i) => ({
    tok: x[0],
    base: (z > 0 ? x[1] : 1) / safeZ,
    p: keep[i] ? p[i] / zk : 0,
    cut: !keep[i],
  }));
}

/** Sample one token from a shaped distribution using the supplied PRNG. */
export function sample(shaped: ReadonlyArray<Shaped>, random: () => number): string {
  if (shaped.length === 0) return "";
  let r = random();
  for (let i = 0; i < shaped.length; i++) {
    r -= shaped[i].p;
    if (r <= 0) return shaped[i].tok;
  }
  return shaped[0].tok;
}

function normState(s: Partial<LlmState>): LlmState {
  return {
    prompt: s.prompt ?? 0,
    play: s.play ?? false,
    pulse: s.pulse ?? false,
    focus: s.focus ?? null,
    attn: s.attn ?? null,
    temp: s.temp ?? 1,
    topP: s.topP ?? 1,
    showDist: s.showDist ?? true,
    showKV: s.showKV ?? false,
    ctx: s.ctx ?? null,
  };
}

export class LlmEngine implements Engine<LlmState> {
  readonly viewBox = "0 0 720 420";
  onToken: ((engine: LlmEngine) => void) | null = null;

  private readonly reduced: boolean;
  private readonly random: () => number;

  private state!: LlmState;
  private toks: string[] = [];
  private promptLen = 0;
  private _phase: Phase = "idle";
  private pt = 0;
  private pick: string | null = null;
  private once = false;
  private dist: Shaped[] = [];

  constructor(options?: LlmOptions) {
    this.reduced = Boolean(options?.reducedMotion);
    this.random = options?.random ?? rng(DEFAULT_SEED);
    this.setState({});
  }

  /** Jump to a walkthrough step's state and reset generation to the selected prompt. */
  setState(state: Partial<LlmState>): void {
    this.state = normState(state);
    this.reset();
  }

  /** Sandbox: change settings without resetting generated tokens; play:true starts generating. */
  configure(c: Partial<LlmState>): void {
    if (c.prompt !== undefined) this.state.prompt = c.prompt;
    if (c.play !== undefined) this.state.play = c.play;
    if (c.pulse !== undefined) this.state.pulse = c.pulse;
    if (c.focus !== undefined) this.state.focus = c.focus;
    if (c.attn !== undefined) this.state.attn = c.attn;
    if (c.temp !== undefined) this.state.temp = c.temp;
    if (c.topP !== undefined) this.state.topP = c.topP;
    if (c.showDist !== undefined) this.state.showDist = c.showDist;
    if (c.showKV !== undefined) this.state.showKV = c.showKV;
    if (c.ctx !== undefined) this.state.ctx = c.ctx;
    this.reshape();
    if (c.play && (this._phase === "idle" || this._phase === "done")) {
      if (this._phase === "done") this.reset();
      this._phase = "fwd";
      this.pt = 0;
    }
  }

  reset(): void {
    const prompt = PROMPTS[this.state.prompt] ?? PROMPTS[0];
    this.toks = [...prompt.toks];
    this.promptLen = this.toks.length;
    this._phase = this.state.play || this.state.pulse ? "fwd" : "idle";
    this.pt = 0;
    this.pick = null;
    this.once = false;
    this.reshape();
  }

  /** Sandbox: generate exactly one token. */
  stepOnce(): void {
    if (this._phase === "idle" || this._phase === "done") {
      if (this._phase === "done") this.reset();
      this.once = true;
      this._phase = "fwd";
      this.pt = 0;
    }
  }

  /** Select a token row as the attention query when focus === "attn". */
  setAttention(row: number): void {
    if (this.state.focus !== "attn") return;
    if (!Number.isFinite(row) || row < 0) return;
    this.state.attn = row;
  }

  update(dt: number): void {
    const S = this.state;
    if (this._phase === "idle") return;
    this.pt += dt;
    if (this.pt < PHASE_DURATION[this._phase]) return;
    this.pt = 0;
    if (S.pulse && !S.play && !this.once) {
      // pulse only: forward pass on a loop, no generation
      this._phase = this._phase === "fwd" ? "rest" : "fwd";
      return;
    }
    switch (this._phase) {
      case "fwd":
        this._phase = "dist";
        break;
      case "dist":
        this.pick = sample(this.dist, this.random);
        this._phase = "pick";
        break;
      case "pick":
        this._phase = "append";
        break;
      case "append": {
        if (this.pick !== null) {
          this.toks.push(this.pick);
        }
        this.pick = null;
        this.reshape();
        const lastTok = this.toks[this.toks.length - 1];
        if (STOP.has(lastTok) || this.toks.length - this.promptLen >= MAX_GEN) {
          this._phase = "done";
        } else {
          this._phase = this.once || !S.play ? "idle" : "fwd";
        }
        this.once = false;
        this.onToken?.(this);
        break;
      }
      case "done":
        if (S.play) this.reset();
        else this._phase = "idle";
        break;
      case "rest":
        this._phase = "fwd";
        break;
    }
  }

  render(theme: Theme): string {
    const W = 720;
    const H = 420;
    const top = 58;
    const RH = 29;
    const MAXR = 12;
    const { ink, muted, line, lane, surface, accent, accent2, accentSoft, warn } = theme;
    const S = this.state;
    const F = S.focus;
    const n = this.toks.length;
    const appendRow = this._phase === "append" ? 1 : 0;
    const first = Math.max(0, n + appendRow - MAXR);
    const rowY = (i: number): number => top + (i - first) * RH;
    const L = [318, 358, 398, 438] as const;
    const EMB = 184;
    const PX = 492;
    const keep = F ? KEEP_GROUPS[F] : undefined;
    const dimmed = (g: string): number => (keep && !keep.includes(g) ? 0.22 : 1);
    const fwd = this._phase === "fwd";
    const k = fwd ? this.pt / 1.1 : 0;
    const col = fwd ? Math.floor(k * 6) : -1;
    const lastRow = n - 1;
    const lit = (i: number, c: number): boolean =>
      fwd && col === c && (!S.showKV || i === lastRow) && (S.play || this.once || S.pulse);
    const inCtx = (i: number): boolean => !S.ctx || i >= n - S.ctx;
    const aq =
      F === "attn" && lastRow >= 0
        ? S.attn != null
          ? Math.max(0, Math.min(S.attn, lastRow))
          : lastRow
        : null;
    const aw = aq != null ? this.attnWeights(aq) : null;
    let s = "";

    // column headers
    const hdr = (x: number, t: string, g: string, anchor = "start"): string =>
      `<text x="${x}" y="30" font-size="10.5" ${MONO} fill="${muted}" text-anchor="${anchor}" opacity="${dimmed(g)}">${t}</text>`;
    s +=
      hdr(120, "TOKEN", "tokens", "end") +
      hdr(128, "ID", "tokens") +
      hdr(EMB, "EMBEDDING", "embed") +
      hdr(L[0] - 12, "TRANSFORMER BLOCKS", "layers") +
      hdr(PX + 8, "NEXT TOKEN", "output");
    ["1", "2", "⋯", "32"].forEach((t, j) => {
      s += `<text x="${L[j]}" y="46" text-anchor="middle" font-size="9.5" ${MONO} fill="${muted}" opacity="${dimmed("layers")}">${t}</text>`;
    });
    if (first > 0) {
      s += `<text x="120" y="48" text-anchor="end" font-size="10" ${MONO} fill="${muted}">↑ ${first} more</text>`;
    }

    // rows
    const rowsSvg = { tokens: "", embed: "", layers: "" };
    for (let i = first; i < n; i++) {
      const y = rowY(i);
      const t = this.toks[i];
      const gen = i >= this.promptLen;
      const ctxOk = inCtx(i);
      const txt = show(t);
      const w = Math.min(108, 14 + txt.length * 7.3);
      const causalHidden = aq != null && i > aq;
      const op = (ctxOk ? 1 : 0.28) * (causalHidden ? 0.25 : 1);
      const tint = aw && aq != null && i <= aq ? aw[i] : 0;
      const isQ = aq === i;
      rowsSvg.tokens += `<g data-row="${i}" style="cursor:${F === "attn" ? "pointer" : "default"}" opacity="${op}">
        <rect x="${120 - w}" y="${y}" width="${w}" height="20" rx="5" fill="${gen ? accentSoft : surface}" stroke="${isQ ? accent : gen ? accent : line}" stroke-width="${isQ ? 2 : 1}"/>
        ${tint ? `<rect x="${120 - w}" y="${y}" width="${w}" height="20" rx="5" fill="${accent}" fill-opacity="${Math.min(0.85, tint * 1.5)}"/>` : ""}
        <text x="${120 - w / 2}" y="${y + 14.5}" text-anchor="middle" font-size="12.5" ${MONO} fill="${tint > 0.3 ? surface : ink}">${esc(txt)}</text>
        ${ctxOk ? "" : `<line x1="${120 - w}" x2="120" y1="${y + 10}" y2="${y + 10}" stroke="${warn}" stroke-width="1.5"/>`}
        <text x="128" y="${y + 14}" font-size="10" ${MONO} fill="${muted}">${tokenId(t)}</text></g>`;
      const ev = vec(`e${t}`, 8);
      rowsSvg.embed +=
        `<g opacity="${op}">` +
        ev
          .map(
            (v, j) =>
              `<rect x="${EMB + j * 9.5}" y="${y + 3}" width="8" height="14" rx="1.5" fill="${v > 0 ? accent : accent2}" fill-opacity="${0.15 + Math.abs(v) * 0.75}"/>`,
          )
          .join("") +
        (lit(i, 0)
          ? `<rect x="${EMB - 3}" y="${y}" width="${8 * 9.5 + 4}" height="20" rx="4" fill="none" stroke="${accent}" stroke-width="2"/>`
          : "") +
        `</g>`;
      const cached = S.showKV && i < lastRow;
      L.forEach((x, j) => {
        if (j === 2) {
          rowsSvg.layers += `<text x="${x}" y="${y + 14}" text-anchor="middle" font-size="12" fill="${muted}" opacity="${op}">⋯</text>`;
          return;
        }
        const lv = vec(`l${j}:${this.toks.slice(0, i + 1).join("")}`, 4);
        const on = lit(i, j < 2 ? j + 1 : 4);
        rowsSvg.layers +=
          `<g opacity="${op * (cached ? 0.55 : 1)}"><rect x="${x - 12}" y="${y + 2}" width="24" height="16" rx="4" fill="${surface}" stroke="${on ? accent : cached ? muted : line}" stroke-width="${on ? 2.2 : 1}" ${cached ? `stroke-dasharray="3 2"` : ""}/>` +
          lv
            .map(
              (v, m) =>
                `<rect x="${x - 9 + m * 4.6}" y="${y + 5}" width="3.6" height="10" rx="1" fill="${v > 0 ? accent : accent2}" fill-opacity="${0.2 + Math.abs(v) * 0.7}"/>`,
            )
            .join("") +
          `</g>`;
      });
    }
    s += `<g opacity="${dimmed("tokens")}">${rowsSvg.tokens}</g><g opacity="${dimmed("embed")}">${rowsSvg.embed}</g><g opacity="${dimmed("layers")}">${rowsSvg.layers}</g>`;

    // attention arcs (drawn on block 1)
    if (aw && aq != null) {
      const x = L[0] - 13;
      const yq = rowY(aq) + 10;
      for (let j = Math.max(first, 0); j <= aq; j++) {
        const yj = rowY(j) + 10;
        const wgt = aw[j];
        const amp = Math.min(54, 12 + (aq - j) * 6);
        s += `<path d="M${x} ${yq} C ${x - amp} ${yq}, ${x - amp} ${yj}, ${x} ${yj}" fill="none" stroke="${accent}" stroke-width="${0.8 + wgt * 9}" stroke-opacity="${0.2 + wgt * 0.8}"/>`;
      }
    }
    // KV cache bracket
    if (S.showKV && n > 1) {
      const y0 = rowY(Math.max(first, 0));
      const y1 = rowY(lastRow - 1) + 20;
      const x = L[3] + 20;
      s += `<path d="M${x} ${y0} h5 V${y1} h-5" fill="none" stroke="${muted}"/><text x="${x + 10}" y="${(y0 + y1) / 2}" font-size="10" ${MONO} fill="${muted}" transform="rotate(90 ${x + 10} ${(y0 + y1) / 2})" text-anchor="middle">K,V cached</text>`;
      s += `<text x="${L[3] + 22}" y="${rowY(lastRow) + 14}" font-size="10" ${MONO} fill="${accent}">← new</text>`;
    }
    // context window
    if (S.ctx) {
      const c0 = Math.max(first, n - S.ctx);
      const y0 = rowY(c0) - 3;
      const y1 = rowY(lastRow) + 23;
      s += `<path d="M10 ${y0} h-4 V${y1} h4" fill="none" stroke="${accent}" stroke-width="1.5"/><text x="4" y="${(y0 + y1) / 2}" font-size="10" ${MONO} fill="${accent}" transform="rotate(-90 4 ${(y0 + y1) / 2})" text-anchor="middle">context: ${S.ctx} tokens</text>`;
    }

    // output panel
    const showBars = S.showDist || S.play || this.once;
    const scale =
      this._phase === "fwd" && (S.play || this.once)
        ? 0
        : this._phase === "dist"
          ? Math.min(1, this.pt / 0.5)
          : 1;
    let p = `<rect x="${PX}" y="40" width="${W - PX - 6}" height="${H - 56}" rx="12" fill="${surface}" stroke="${line}"/>`;
    p += `<text x="${PX + 12}" y="64" font-size="11" ${MONO} fill="${muted}">T=${S.temp.toFixed(1)} · top-p ${S.topP.toFixed(2)}</text>`;
    const yl = rowY(lastRow) + 10;
    s += `<path d="M${L[3] + 13} ${yl} C ${L[3] + 40} ${yl}, ${PX - 30} 110, ${PX} 110" fill="none" stroke="${(S.play || this.once) && this._phase === "dist" ? accent : line}" stroke-width="1.6" opacity="${dimmed("output")}"/>`;
    if (showBars) {
      this.dist.slice(0, 8).forEach((d, j) => {
        const y = 82 + j * 34;
        const picked = this.pick === d.tok && (this._phase === "pick" || this._phase === "append");
        if (picked) {
          p += `<rect x="${PX + 6}" y="${y - 4}" width="${W - PX - 18}" height="30" rx="7" fill="${accentSoft}" stroke="${accent}"/>`;
        }
        p += `<text x="${PX + 12}" y="${y + 9}" font-size="12" ${MONO} fill="${d.cut ? muted : ink}" ${d.cut ? `text-decoration="line-through"` : ""}>${esc(show(d.tok))}</text>`;
        p += `<rect x="${PX + 12}" y="${y + 14}" width="150" height="6" rx="3" fill="${lane}"/>`;
        p += `<rect x="${PX + 12}" y="${y + 14}" width="${150 * d.p * scale}" height="6" rx="3" fill="${d.cut ? muted : accent}"/>`;
        if (Math.abs(d.p - d.base) > 0.005 && !d.cut) {
          p += `<line x1="${PX + 12 + 150 * d.base}" x2="${PX + 12 + 150 * d.base}" y1="${y + 11}" y2="${y + 23}" stroke="${ink}" stroke-opacity=".45" stroke-width="1.5"/>`;
        }
        p += `<text x="${W - 16}" y="${y + 9}" text-anchor="end" font-size="11" ${MONO} fill="${muted}">${d.cut ? "cut" : `${(d.p * 100).toFixed(d.p < 0.1 && d.p > 0 ? 1 : 0)}%`}</text>`;
      });
      if (this._phase === "done") {
        p += `<text x="${(PX + W) / 2}" y="${H - 28}" text-anchor="middle" font-size="11" ${MONO} fill="${muted}">${S.play ? "end of sentence · restarting" : "end of sentence"}</text>`;
      }
    }
    s += `<g opacity="${dimmed("output")}">${p}</g>`;

    // flying token (append)
    if (this._phase === "append" && this.pick) {
      const j = this.dist.findIndex(d => d.tok === this.pick);
      const kk = this.reduced ? 1 : 1 - Math.pow(1 - Math.min(1, this.pt / 0.5), 3);
      const x0 = PX + 12;
      const y0 = 82 + Math.max(0, j) * 34 - 4;
      const txt = show(this.pick);
      const w = Math.min(108, 14 + txt.length * 7.3);
      const x1 = 120 - w;
      const y1 = rowY(n);
      const x = x0 + (x1 - x0) * kk;
      const y = y0 + (y1 - y0) * kk;
      s += `<rect x="${x}" y="${y}" width="${w}" height="20" rx="5" fill="${accentSoft}" stroke="${accent}"/><text x="${x + w / 2}" y="${y + 14.5}" text-anchor="middle" font-size="12.5" ${MONO} fill="${ink}">${esc(txt)}</text>`;
    }
    return s;
  }

  describe(): string {
    const S = this.state;
    const F = S.focus;
    const toks = this.toks;
    const top = this.dist.filter(d => !d.cut).slice(0, 3);
    const pct = (x: number): string => `${Math.round(x * 100)}%`;
    switch (F) {
      case "tokens":
        return `The prompt is ${toks.length} tokens: ${toks.map(t => `"${t}"`).join(", ")}. Spaces belong to the token that follows (shown as ·). Each token has an ID in the model's vocabulary.`;
      case "embed":
        return "Each token ID selects one row of an embedding table: a list of numbers (8 shown; real models use thousands). Blue is positive, orange negative.";
      case "attn": {
        const lastRow = toks.length - 1;
        const q = S.attn != null ? Math.max(0, Math.min(S.attn, lastRow)) : lastRow;
        const w = this.attnWeights(q);
        const best = w
          .map((x, i): [number, number] => [x, i])
          .sort((a, b) => b[0] - a[0])
          .slice(0, 3)
          .map(([x, i]) => `"${toks[i].trim()}" ${pct(x)}`);
        return `"${toks[q].trim()}" looks back and weighs earlier tokens: ${best.join(", ")}. It can't see anything after itself. Click another token to see its attention.`;
      }
      case "layers":
        return "Every token's vector flows through the same stack of blocks (32 in an 8B-parameter model). Each block mixes in information from earlier tokens (attention) and then transforms each vector on its own (a small neural network).";
      case "kv":
        return "Only the newest token is computed. Earlier tokens' keys and values are reused from the KV cache, so each step's cost no longer grows with recomputing the whole prompt.";
      default: {
        const g = toks.slice(this.promptLen).join("");
        return (
          `Most likely next: ${top.map(d => `"${d.tok.trim() || d.tok}" ${pct(d.p)}`).join(", ")} (temperature ${S.temp.toFixed(1)}${S.topP < 1 ? `, top-p ${S.topP}` : ""}).` +
          (g ? ` Generated so far: "${g.trim()}".` : "")
        );
      }
    }
  }

  metrics(): { tokens: number; temp: number; topP: number } {
    return {
      tokens: this.toks.length,
      temp: this.state.temp,
      topP: this.state.topP,
    };
  }

  get tokens(): ReadonlyArray<string> {
    return [...this.toks];
  }

  get promptLength(): number {
    return this.promptLen;
  }

  get distribution(): ReadonlyArray<Shaped> {
    return this.dist.map(d => ({ ...d }));
  }

  get phase(): Phase {
    return this._phase;
  }

  private reshape(): void {
    this.dist = shape(nextDist(this.toks), this.state.temp, this.state.topP);
  }

  private attnWeights(q: number): number[] {
    const pr = PROMPTS[this.state.prompt] ?? PROMPTS[0];
    const preset = pr.attn?.[q];
    if (preset && q < this.promptLen) return preset;
    const r = rng(hashStr(this.toks.slice(0, q + 1).join("")));
    const w = Array.from(
      { length: q + 1 },
      (_, j) => Math.exp(-(q - j) * 0.45) * (0.5 + r()) + (j === 0 ? 0.35 : 0),
    );
    const z = w.reduce((a, b) => a + b, 0);
    return w.map(x => x / z);
  }
}
