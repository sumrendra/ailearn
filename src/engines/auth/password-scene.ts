/** Explain diagram for stored passwords (`viewBox="0 0 720 420"`): how many guesses an attacker makes in one day against each hash, and which passwords fall. */
import { MONO, clamp, esc, r, safeTheme } from "../sequence.ts";
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { dayOfGuesses, type AuthConfig } from "./sim.ts";

type Hash = AuthConfig["hash"];
export interface PasswordState {
  hash: Hash;
}
export interface PasswordMetrics {
  /** log10 of the guesses for one password in a day. */
  guesses: number;
  found: number;
  total: number;
}

const HASHES: ReadonlyArray<{ id: Hash; name: string; note: string }> = [
  { id: "fast", name: "SHA-256", note: "20 billion guesses a second, each tests all rows" },
  { id: "salted", name: "SHA-256 + salt", note: "as fast, but every row needs its own guesses" },
  { id: "slow", name: "Argon2id + salt", note: "19 MB of memory for each guess: 1,000 a second" },
];
/** log10 of the guesses it takes to reach each password. */
export const PASSWORDS: ReadonlyArray<{ text: string; note: string; need: number }> = [
  { text: "sunshine1", note: "on every list of leaked passwords", need: 4 },
  { text: "Summer2026!", note: "a word, a year, a sign", need: 7 },
  { text: "BlueTiger77", note: "two words and a number", need: 10 },
  { text: "k7Qp2xVd", note: "8 random letters and digits", need: 14 },
  { text: "lamp-orbit-tuna-fig", note: "4 random words", need: 15.6 },
];

const X = 210;
const W = 480;
const MIN = 3;
const MAX = 17;
const RUN_S = 3;
const HOLD_S = 5;
const x = (log: number) => r(X + (clamp(log - MIN, 0, MAX - MIN) / (MAX - MIN)) * W);

export class PasswordScene implements Engine<PasswordState> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private hash: Hash = "fast";
  private clock = 0;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
  }
  setState(st: Partial<PasswordState>): void {
    this.hash = st.hash ?? "fast";
    this.clock = 0;
  }
  update(dt: number): void {
    if (Number.isFinite(dt) && dt > 0) this.clock = (this.clock + dt) % (RUN_S + HOLD_S);
  }
  private get progress(): number {
    return this.reduced ? 1 : clamp(this.clock / RUN_S, 0, 1);
  }
  metrics(): PasswordMetrics {
    const guesses = dayOfGuesses(this.hash);
    return { guesses, found: PASSWORDS.filter((p) => p.need < guesses).length, total: PASSWORDS.length };
  }

  render(theme: Theme): string {
    const c = safeTheme(theme);
    const m = this.metrics();
    const upTo = HASHES.findIndex((h) => h.id === this.hash);
    const reach = MIN + (m.guesses - MIN) * this.progress;
    let out = `<text x="20" y="24" font-size="12.5" font-weight="600" fill="${c.ink}">1,000 rows were stolen. What does an attacker find in one day?</text><text x="20" y="41" font-size="10" fill="${c.muted}">One rented graphics card. Each line further right is a hundred times more guesses for one password.</text>`;
    HASHES.slice(0, upTo + 1).forEach((h, i) => {
      const y = 62 + i * 38;
      const now = i === upTo;
      const end = now ? reach : dayOfGuesses(h.id);
      out += `<g opacity="${now ? 1 : 0.6}"><text x="20" y="${y + 12}" font-size="11.4" font-weight="${now ? 700 : 500}" fill="${c.ink}">${h.name}</text><rect x="${X}" y="${y}" width="${W}" height="17" rx="4" fill="${c.lane}"/><rect x="${X}" y="${y}" width="${r(x(end) - X)}" height="17" rx="4" fill="${h.id === "slow" ? c.ok : c.bad}"/><text x="${X}" y="${y + 29}" font-size="9.6" fill="${c.muted}">${h.note}</text></g>`;
    });
    const top = 192;
    for (let p = 4; p <= 16; p += 2) out += `<line x1="${x(p)}" y1="${top}" x2="${x(p)}" y2="368" stroke="${c.line}"/><text x="${x(p)}" y="382" text-anchor="middle" font-size="9.4" ${MONO} fill="${c.muted}">10^${p}</text>`;
    out += `<line x1="${x(reach)}" y1="${top - 4}" x2="${x(reach)}" y2="368" stroke="${this.hash === "slow" ? c.ok : c.bad}" stroke-width="1.4" stroke-dasharray="4 3"/>`;
    PASSWORDS.forEach((p, i) => {
      const y = top + 6 + i * 34;
      const found = p.need < reach;
      const col = found ? c.bad : c.ink;
      out += `<text x="20" y="${y + 11}" font-size="11" ${MONO} font-weight="600" fill="${col}">${esc(p.text)}</text><text x="20" y="${y + 24}" font-size="9.4" fill="${c.muted}">${esc(p.note)}</text>`;
      out += `<line x1="${X}" y1="${y + 12}" x2="${x(p.need)}" y2="${y + 12}" stroke="${found ? c.bad : c.line}" stroke-width="2"/><circle cx="${x(p.need)}" cy="${y + 12}" r="6" fill="${found ? c.bad : c.surface}" stroke="${found ? c.bad : c.ink}" stroke-width="1.8"/>`;
      if (found) out += `<text x="${r(x(p.need) + (p.need > 15 ? -12 : 12))}" y="${y + (p.need > 15 ? 4 : 15.5)}" text-anchor="${p.need > 15 ? "end" : "start"}" font-size="10" font-weight="600" fill="${c.bad}" paint-order="stroke" stroke="${c.surface}" stroke-width="4">found</text>`;
    });
    const text = this.progress < 1 ? "…" : `${m.found} of ${m.total} found.${this.hash === "slow" ? " The first one falls anyway: refuse such passwords at sign-up." : ""}`;
    return out + `<text x="20" y="408" font-size="12" font-weight="600" fill="${this.progress < 1 ? c.muted : this.hash === "slow" ? c.ok : c.bad}">${text}</text>`;
  }

  describe(): string {
    const m = this.metrics();
    return `An attacker with one graphics card makes about 10 to the power of ${Math.floor(m.guesses)} guesses for one password in a day against ${HASHES.find((h) => h.id === this.hash)!.name}, and finds ${m.found} of ${m.total} example passwords.`;
  }
}
