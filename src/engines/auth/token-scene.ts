/** Explain diagram for signed tokens (`viewBox="0 0 720 420"`): the three parts of a JWT, and an API that checks them one after the other. */
import { MONO, clamp, esc, safeTheme } from "../sequence.ts";
import type { Engine, EngineOptions, Theme } from "../types.ts";

export interface TokenState {
  /** changed: somebody edited the content; alg: signed with our public key as an HS256 password; partner: real, for another app. */
  token: "good" | "changed" | "alg" | "partner";
  /** none: only decoded; trusting: uses the algorithm that the token names, and ignores aud; full: every check. */
  checks: "none" | "trusting" | "full";
}
export interface TokenMetrics {
  accepted: boolean;
  /** Accepted exactly when it's a good token. */
  right: boolean;
  failedAt: string;
}
interface Check {
  name: string;
  result: "ok" | "fail" | "skip";
  text: string;
}

const STEP_S = 0.8;
const HOLD_S = 5;

export function checkToken({ token, checks }: TokenState): Check[] {
  const skip = checks === "none";
  const full = checks === "full";
  const list: Check[] = [
    { name: "Algorithm", result: full ? (token === "alg" ? "fail" : "ok") : "skip", text: full ? (token === "alg" ? "HS256, and we only accept RS256" : "RS256, the only one we accept") : skip ? "nobody looks" : `the token says ${token === "alg" ? "HS256" : "RS256"}, so we use that` },
    { name: "Signature", result: skip ? "skip" : token === "changed" ? "fail" : "ok", text: skip ? "nobody looks" : token === "changed" ? "doesn’t fit this content" : token === "alg" ? "fits, with our public key as the password" : "fits, with public key “k7”" },
    { name: "Issuer (iss)", result: skip ? "skip" : "ok", text: skip ? "nobody looks" : "login.pay.example, as expected" },
    { name: "Audience (aud)", result: full ? (token === "partner" ? "fail" : "ok") : "skip", text: full ? (token === "partner" ? "rewards-app. That isn’t us" : "wallet-api: that’s us") : "nobody looks" },
    { name: "Time (exp)", result: skip ? "skip" : "ok", text: skip ? "nobody looks" : "3 minutes left" },
  ];
  const stop = list.findIndex((c) => c.result === "fail");
  return stop < 0 ? list : list.slice(0, stop + 1);
}

export class TokenScene implements Engine<TokenState> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private st: TokenState = { token: "good", checks: "full" };
  private list = checkToken(this.st);
  private clock = 0;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
  }
  setState(st: Partial<TokenState>): void {
    this.st = { token: "good", checks: "full", ...st };
    this.list = checkToken(this.st);
    this.clock = 0;
  }
  update(dt: number): void {
    if (Number.isFinite(dt) && dt > 0) this.clock = (this.clock + dt) % ((this.list.length + 1) * STEP_S + HOLD_S);
  }
  metrics(): TokenMetrics {
    const failed = this.list.find((c) => c.result === "fail");
    return { accepted: !failed, right: !failed === (this.st.token === "good"), failedAt: failed?.name ?? "" };
  }

  render(theme: Theme): string {
    const c = safeTheme(theme);
    const { token } = this.st;
    const m = this.metrics();
    const shown = this.reduced ? this.list.length + 1 : Math.floor(clamp(this.clock / STEP_S, 0, this.list.length + 1));
    const evil = token === "changed" || token === "alg";
    let out = `<text x="20" y="24" font-size="12.5" font-weight="600" fill="${c.ink}">The token, decoded</text><text x="372" y="24" font-size="12.5" font-weight="600" fill="${c.ink}">What the wallet API checks</text>`;
    // the three parts
    const part = (y: number, h: number, title: string, note: string, col: string, lines: ReadonlyArray<readonly [string, string, boolean]>) => {
      out += `<rect x="20" y="${y}" width="320" height="${h}" rx="8" fill="${c.surface}" stroke="${col}" stroke-width="1.6"/><text x="34" y="${y + 19}" font-size="11" font-weight="700" fill="${col}">${title}</text><text x="326" y="${y + 19}" text-anchor="end" font-size="9.6" fill="${c.muted}">${note}</text>`;
      lines.forEach(([k, v, hot], i) => {
        const ly = y + 39 + i * 18;
        if (hot) out += `<rect x="28" y="${ly - 12.5}" width="304" height="17" rx="4" fill="${c.bad}" fill-opacity="0.13"/>`;
        out += `<text x="34" y="${ly}" font-size="10.6" ${MONO} fill="${c.muted}">${k}</text><text x="104" y="${ly}" font-size="10.6" ${MONO} font-weight="${hot ? 700 : 400}" fill="${hot ? c.bad : c.ink}">${esc(v)}</text>`;
      });
    };
    part(38, 72, "Header", "how it was signed", c.muted, [["alg", token === "alg" ? "HS256" : "RS256", token === "alg"], ["kid", "k7", false]]);
    part(120, 128, "Payload", "anybody can read this", c.accent, [
      ["iss", "login.pay.example", false],
      ["sub", evil ? "admin" : "customer-1001", evil],
      ["aud", token === "partner" ? "rewards-app" : "wallet-api", token === "partner"],
      ["scope", "accounts:read payments:write", false],
      ["exp", "14:05:00", false],
    ]);
    part(258, 70, "Signature", token === "alg" ? "made with our public key" : "made with the login server’s private key", c.accent2, [["", token === "alg" ? "f0c1…9a, over this content" : token === "changed" ? "8d2e…41, over the old content" : "8d2e…41, over header and payload", token !== "good" && token !== "partner"]]);
    // the checks
    this.list.forEach((k, i) => {
      const y = 38 + i * 58;
      if (i >= shown) return void (out += `<rect x="372" y="${y}" width="328" height="48" rx="8" fill="none" stroke="${c.line}" stroke-dasharray="4 4"/><text x="388" y="${y + 28}" font-size="11" fill="${c.muted}">${k.name}</text>`);
      const col = k.result === "ok" ? c.ok : k.result === "fail" ? c.bad : c.warn;
      out += `<rect x="372" y="${y}" width="328" height="48" rx="8" fill="${c.surface}" stroke="${col}" stroke-width="1.5"/><text x="388" y="${y + 20}" font-size="11.4" font-weight="700" fill="${c.ink}">${k.name}</text><text x="686" y="${y + 20}" text-anchor="end" font-size="10.4" font-weight="700" fill="${col}">${k.result === "ok" ? "right" : k.result === "fail" ? "wrong: stop" : "not checked"}</text><text x="388" y="${y + 37}" font-size="10" fill="${c.muted}">${esc(k.text)}</text>`;
    });
    const done = shown > this.list.length;
    const col = !done ? c.muted : m.right ? c.ok : c.bad;
    const text = !done ? "…" : m.accepted ? (m.right ? "200: come in, customer-1001" : token === "partner" ? "200 for a token that was made for another app" : "200: come in, admin") : `401: ${m.failedAt.replace(/ \(.*/, "").toLowerCase()} is wrong`;
    out += `<rect x="20" y="344" width="680" height="60" rx="8" fill="${c.surface}" stroke="${done ? col : c.line}" stroke-width="1.6"/><text x="36" y="369" font-size="13" font-weight="700" fill="${col}">${text}</text>`;
    const why = !m.right ? "An attacker is in, and the log shows a normal request." : m.accepted ? "No call to the login server was needed. Its public key is enough." : "The attacker needs the login server’s private key, or a token that was made for this API.";
    if (done) out += `<text x="36" y="389" font-size="10.4" fill="${c.ink}">${why}</text>`;
    return out;
  }

  describe(): string {
    const m = this.metrics();
    return `A signed token and the API's checks: ${this.list.map((k) => `${k.name}: ${k.text}`).join("; ")}. The API answers ${m.accepted ? "200" : "401"}${m.right ? "" : ", which is wrong"}.`;
  }
}
