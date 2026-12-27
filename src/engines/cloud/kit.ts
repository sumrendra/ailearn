/** What a problem of the Cloud Lab is made of. */
import { good, wrong, type Cfg, type Goal, type Outcome, type Setting, type Step } from "../design/kit.ts";

export { good, wrong };
export type { Cfg, Outcome, Setting, Step };

export interface BillLine {
  what: string;
  /** Dollars a month. */
  usd: number;
}
export interface Kpi {
  label: string;
  value: string;
  tone?: "ok" | "bad";
}
export interface CloudProblem {
  id: string;
  title: string;
  pattern: string;
  goal: string;
  hint: string;
  win: string;
  /** What the 240 cases are, such as “uploads and visitors”. */
  cases: string;
  settings: readonly Setting[];
  goals: readonly Goal[];
  /** The most it may cost in a month, when that is a goal. */
  maxBill?: number;
  /** What to do about each kind of trouble; “bill” for a bill that's too high. */
  fixes: (c: Cfg) => Readonly<Record<string, { fix: string; key: string }>>;
  /** The set-up as text: Terraform, SQL or Java. */
  setup: (c: Cfg) => string;
  run: (c: Cfg, n: number) => Outcome;
  /** Up to four numbers that matter for this problem. */
  kpis: (c: Cfg) => Kpi[];
  bill?: (c: Cfg) => BillLine[];
  /** The same thing on Google Cloud. */
  google: string;
}

export const usd = (x: number): string => (x > 0 && x < 10 ? `$${x.toFixed(2)}` : `$${Math.round(x).toLocaleString("en-US")}`);
export const total = (lines: readonly BillLine[]): number => lines.reduce((n, l) => n + l.usd, 0);

/** Prices as printed on the AWS and Google Cloud price pages in December 2026, US regions. */
export const PRICE = {
  lambdaGbS: 0.0000166667,
  lambdaPerMillion: 0.2,
  /** Kept warm, whether used or not. */
  warmGbS: 0.0000041667,
  /** Running, on an environment that is kept warm. */
  warmRunGbS: 0.0000097222,
  fargateVcpuS: 0.000011244,
  fargateGbS: 0.000001235,
  natHour: 0.045,
  natGb: 0.045,
  outGb: 0.09,
  bigQueryTib: 6.25,
} as const;
export const HOURS = 730;
export const MONTH_S = HOURS * 3600;
