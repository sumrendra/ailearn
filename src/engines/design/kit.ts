/** What a problem of the Design Lab is made of, and the small tools they share. */
import { rng } from "../threads/vm.ts";

export type Cfg = Readonly<Record<string, string>>;
export interface Setting {
  key: string;
  label: string;
  options: ReadonlyArray<readonly [value: string, label: string]>;
}
/** One Java class (or interface, enum, record), as it stands on screen. */
export interface JavaFile {
  name: string;
  code: string;
}
export interface Step {
  who: string;
  what: string;
  tone?: "bad" | "fix";
}
/** One test case, run on the design. */
export interface Outcome {
  bad: { type: string; text: string } | null;
  steps: Step[];
}
export interface Goal {
  label: string;
  /** The kinds of trouble that miss it. */
  types: readonly string[];
  /** How many of the 240 may still go wrong. */
  allow?: number;
}
export interface DesignProblem {
  id: string;
  title: string;
  pattern: string;
  goal: string;
  hint: string;
  win: string;
  /** What the 240 cases are, such as “stays in the car park”. */
  cases: string;
  settings: readonly Setting[];
  goals: readonly Goal[];
  /** The next wish of the interviewer. `opens` and `adds`: how many old and new classes it may cost, when that is a goal. */
  wish: { text: string; opens?: number; adds?: number };
  fixes: Readonly<Record<string, { fix: string; key: string }>>;
  files: (c: Cfg, wish: boolean) => JavaFile[];
  /** Small types the screen leaves out; the Java check needs them. */
  hidden?: string;
  run: (c: Cfg, n: number) => Outcome;
}

/** A class from its source. A line that starts with “?” is only there with the wish, one with “-” only without it. */
export function java(source: string, wish = false): JavaFile {
  const lines = source.replace(/^\n+|\s+$/g, "").split("\n");
  const code = lines.flatMap((l) => (l.startsWith("?") ? (wish ? [l.slice(1)] : []) : l.startsWith("-") ? (wish ? [] : [l.slice(1)]) : [l])).join("\n");
  const name = /\b(?:class|interface|enum|record)\s+(\w+)/.exec(code)?.[1];
  if (!name) throw new Error(`no class in: ${code.slice(0, 60)}`);
  return { name, code };
}
/** The same for several classes; false leaves one out. */
export const classes = (wish: boolean, ...sources: Array<string | false>): JavaFile[] => sources.filter((s): s is string => s !== false).map((s) => java(s, wish));

export const dice = (n: number) => {
  const next = rng(n * 7919 + 13);
  for (let i = 0; i < 3; i++) next();
  return {
    next,
    int: (from: number, to: number): number => from + Math.floor(next() * (to - from + 1)),
    pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)],
    chance: (p: number): boolean => next() < p,
  };
};
export const money = (cents: number): string => (cents / 100).toFixed(2);
export const good = (steps: Step[]): Outcome => ({ bad: null, steps });
export const wrong = (type: string, text: string, steps: Step[]): Outcome => ({ bad: { type, text }, steps });
