/** Explain diagram: what a month costs on Lambda and on two containers, at a steady number of requests a second. */
import { MONO, clamp, esc, r, safeTheme, wrapText } from "../sequence.ts";
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { MONTH_S, PRICE } from "./kit.ts";

export interface CostState {
  rate: number;
}
/** One request: 100 ms with 0.5 GB of memory. */
const PER_REQUEST = PRICE.lambdaPerMillion / 1e6 + 0.1 * 0.5 * PRICE.lambdaGbS;
/** One container: half a CPU and 1 GB. Two of them, one in each zone. */
const TASK = (0.5 * PRICE.fargateVcpuS + PRICE.fargateGbS) * MONTH_S;
export const lambdaCost = (rate: number): number => rate * MONTH_S * PER_REQUEST;
export const fargateCost = (): number => 2 * TASK;
export const BREAK_EVEN = fargateCost() / lambdaCost(1);

const X0 = 70;
const X1 = 690;
const Y0 = 318;
const Y1 = 50;
const TOP = 120;
const TOP_USD = 330;
const px = (rate: number): number => X0 + ((X1 - X0) * rate) / TOP;
const py = (usd: number): number => Y0 - ((Y0 - Y1) * usd) / TOP_USD;

export class CostScene implements Engine<CostState> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private rate = 2;
  private t = 0;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
  }
  setState(st: Partial<CostState>): void {
    this.rate = clamp(st.rate ?? 2, 0, TOP);
    this.t = 0;
  }
  update(dt: number): void {
    if (Number.isFinite(dt) && dt > 0) this.t += dt;
  }
  private get now(): number {
    const k = this.reduced ? 1 : clamp(this.t / 1.6, 0, 1);
    return this.rate * (1 - (1 - k) ** 3);
  }
  metrics(): { rate: number; lambda: number; fargate: number } {
    return { rate: Math.round(this.now), lambda: Math.round(lambdaCost(this.now)), fargate: Math.round(fargateCost()) };
  }

  render(theme: Theme): string {
    const c = safeTheme(theme);
    const rate = this.now;
    const l = lambdaCost(rate);
    const f = fargateCost();
    let out = `<text x="20" y="22" font-size="11.6" font-weight="600" fill="${c.ink}">Dollars a month, for steady traffic of so many requests a second</text>`;
    for (const usd of [0, 100, 200, 300]) out += `<line x1="${X0}" y1="${r(py(usd))}" x2="${X1}" y2="${r(py(usd))}" stroke="${c.line}"/><text x="${X0 - 8}" y="${r(py(usd) + 3.5)}" text-anchor="end" font-size="9.6" ${MONO} fill="${c.muted}">$${usd}</text>`;
    for (const x of [0, 20, 40, 60, 80, 100, 120]) out += `<text x="${r(px(x))}" y="${Y0 + 16}" text-anchor="middle" font-size="9.6" ${MONO} fill="${c.muted}">${x}/s</text>`;
    out += `<line x1="${X0}" y1="${r(py(f))}" x2="${X1}" y2="${r(py(f))}" stroke="${c.accent}" stroke-width="2.4"/><line x1="${X0}" y1="${Y0}" x2="${r(px(TOP))}" y2="${r(py(lambdaCost(TOP)))}" stroke="${c.accent2}" stroke-width="2.4"/>`;
    out += `<text x="${r(px(94))}" y="${r(py(f) - 7)}" text-anchor="end" font-size="10.4" font-weight="600" fill="${c.accent}">two containers on Fargate</text><text x="${r(px(58))}" y="${r(py(lambdaCost(60)) - 4)}" text-anchor="end" font-size="10.4" font-weight="600" fill="${c.accent2}">Lambda, 0.5 GB for 100 ms</text>`;
    const bx = px(BREAK_EVEN);
    out += `<line x1="${r(bx)}" y1="${r(py(f) - 6)}" x2="${r(bx)}" y2="122" stroke="${c.muted}" stroke-dasharray="3 3"/><text x="${r(bx + 6)}" y="126" font-size="9.8" fill="${c.muted}">equal at ${Math.round(BREAK_EVEN)} a second</text>`;
    const x = px(rate);
    out += `<line x1="${r(x)}" y1="${Y1}" x2="${r(x)}" y2="${Y0}" stroke="${c.ink}" stroke-width="1"/>`;
    for (const [usd, col] of [[l, c.accent2], [f, c.accent]] as const) out += `<circle cx="${r(x)}" cy="${r(py(usd))}" r="5" fill="${col}" stroke="${c.surface}" stroke-width="2"/>`;
    const v = wrapText(this.verdict(), 118, 2);
    out += `<rect x="20" y="356" width="680" height="50" rx="10" fill="${c.surface}" stroke="${c.line}"/>`;
    v.forEach((line, i) => (out += `<text x="34" y="${v.length === 1 ? 385 : 377 + i * 16}" font-size="11" fill="${c.ink}">${esc(line)}</text>`));
    return out;
  }
  private verdict(): string {
    const [l, f] = [Math.round(lambdaCost(this.rate)), Math.round(fargateCost())];
    return this.rate < BREAK_EVEN
      ? `${this.rate} requests a second: $${l} on Lambda, $${f} for two containers that mostly wait. And at night, with no requests, Lambda costs nothing.`
      : `${this.rate} requests a second, all day: $${l} on Lambda, $${f} for two containers. The containers cost the same, busy or not.`;
  }
  describe(): string {
    return `Cost for a month. ${this.verdict()} Both cost the same at about ${Math.round(BREAK_EVEN)} requests a second.`;
  }
}
