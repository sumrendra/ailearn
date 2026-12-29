/** What a problem is made of in a lab that shows a set-up as text, and 240 cases that run into it. The Cloud Lab, the API Lab and the On-Call Lab use it. */
import type { Chart } from "../cases/cases.ts";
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
export interface SetupProblem {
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
  /** The set-up as text: Terraform, SQL, Java, HTTP … */
  setup: (c: Cfg) => string;
  run: (c: Cfg, n: number) => Outcome;
  /** Up to four numbers that matter for this problem. */
  kpis: (c: Cfg) => Kpi[];
  bill?: (c: Cfg) => BillLine[];
  /** One value over time, where its shape says more than the cases. */
  chart?: (c: Cfg) => Chart;
}

export const usd = (x: number): string => (x > 0 && x < 10 ? `$${x.toFixed(2)}` : `$${Math.round(x).toLocaleString("en-US")}`);
export const total = (lines: readonly BillLine[]): number => lines.reduce((n, l) => n + l.usd, 0);

/** The text with some lines only there when a condition holds: “?name|text”. */
export const text = (source: string, on: Readonly<Record<string, boolean>>): string =>
  source
    .replace(/^\n+|\s+$/g, "")
    .split("\n")
    .flatMap((l) => {
      const m = /^\?([\w-]+)\|(.*)$/.exec(l);
      return m ? (on[m[1]] ? [m[2]] : []) : [l];
    })
    .join("\n");
/** For `text`: “key-value” is on for every setting as it stands. */
export const opts = (c: Cfg): Record<string, boolean> => Object.fromEntries(Object.entries(c).map(([k, v]) => [`${k}-${v}`, true]));

/** The first option of every setting. */
export const startCfg = (p: SetupProblem): Cfg => Object.fromEntries(p.settings.map((s) => [s.key, s.options[0][0]]));
export const billOf = (p: SetupProblem, c: Cfg): number | null => (p.bill ? total(p.bill(c)) : null);
