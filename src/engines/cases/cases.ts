/**
 * A lab challenge as one question: here is the problem, what would you change?
 * Each challenge offers a few moves, right and tempting ones. A move changes real settings and the
 * topic's simulation runs again, so what the reader sees is what the move really does.
 */
import type { Problem } from "../problems/problems.ts";

export interface Move<C> {
  label: string;
  patch: Partial<C>;
  /** The part of the picture it changes, and the tag it leaves there. */
  on: string;
  chip: string;
}

/** A move by name, or with a note: what goes wrong when it's the only thing you do. */
export type MoveRef = string | readonly [move: string, note: string];

export interface CaseSpec {
  /** The parts of the system this problem needs: columns split by ">", parts in a column by ",". */
  map: string;
  /** What is wrong with a part before you do anything. */
  hurt: Readonly<Record<string, string>>;
  moves: readonly MoveRef[];
  /** For labs without a diagnosis per item: what still goes wrong while this move is missing. */
  without?: Readonly<Record<string, string>>;
  /** Shown once solved: why some dots are still red. */
  left?: string;
}

/** One group of customers, requests or tickets as a field of dots, in order of arrival. */
export interface Strip {
  label: string;
  good: number;
  total: number;
  /** For each dot: did it go wrong, and which one stands for it. */
  cells: ReadonlyArray<{ bad: boolean; id: number | null }>;
  /** For a handful of named things, such as test questions: a list instead of dots. */
  rows?: ReadonlyArray<{ id: number; ok: boolean; text: string; note: string }>;
  /** Set to false when a dot has no story to open. */
  pick?: false;
  /** Labels under the first and the last dot. */
  axis?: readonly [string, string];
  /** Shown instead of “good of total”, such as a sum of money. */
  value?: string;
}

/** One value over time, for the few problems where its shape is the answer. */
export interface Chart {
  label: string;
  values: readonly number[];
  max: number;
  /** What the dashed line means. It's at `line`, or at `max` when that is left out. */
  maxLabel?: string;
  line?: number;
  now: string;
  /** The seconds it covers; 60 unless said otherwise. */
  seconds?: number;
  /** Labels under the first and the last value, when it isn't seconds. */
  axis?: readonly [string, string];
}

export interface StoryStep {
  who: string;
  what: string;
  tone: "" | "bad" | "fix";
  when?: string;
  /** Which of the story's lanes it belongs to; none for something between them. */
  lane?: number;
}
export interface Story {
  title: string;
  steps: StoryStep[];
  missing?: string;
  /** Things that happen side by side, such as threads: a column for each. */
  lanes?: readonly string[];
}

export interface CaseState {
  won: boolean;
  /** The goals, each with its value right now when the label alone doesn't show it. */
  checks: ReadonlyArray<{ label: string; ok: boolean; now?: string }>;
  strips: readonly Strip[];
  chart?: Chart;
  /** The code this problem is about, shown instead of the map. `changed`: not how it was at the start. */
  code?: ReadonlyArray<{ text: string; changed: boolean }>;
  /** What still goes wrong, in one or two sentences. */
  why: string | null;
  /** What to do about it, and the move on offer that does it. */
  advice: { text: string | null; move: string } | null;
  /** The one to look at first. */
  example: number | null;
}

export interface CaseTopic {
  noun: string;
  plural: string;
  nodes: Readonly<Record<string, string>>;
  challenges: ReadonlyArray<{ id: string; title: string; pattern: string; goal: string; hint: string; win: string }>;
  specs: Readonly<Record<string, CaseSpec>>;
  moves: Readonly<Record<string, Move<object>>>;
  /** Stories are the lab's own log, second by second, not one item. */
  log?: true;
  run: (id: string, applied: readonly string[]) => CaseState;
  /** What happened to one of them, step by step; or why nobody can tell. */
  story: (id: string, applied: readonly string[], who: number) => Story;
}

/** Rounded down, so 98.9% never reads as the 99% it missed. */
export const pct = (x: number): string => `${Math.floor(x * 100)}%`;
export const moveId = (m: MoveRef): string => (typeof m === "string" ? m : m[0]);
export const moveNote = (spec: CaseSpec, id: string): string | null => {
  const m = spec.moves.find((x) => moveId(x) === id);
  return m && typeof m !== "string" ? m[1] : null;
};
export const mapColumns = (map: string): string[][] => map.split(">").map((c) => c.split(",").map((x) => x.trim()));

/** Applies or takes back a move. Two moves that change the same setting replace each other. */
export function toggleMove(moves: CaseTopic["moves"], applied: readonly string[], id: string): string[] {
  if (applied.includes(id)) return applied.filter((x) => x !== id);
  const keys = Object.keys(moves[id].patch);
  return [...applied.filter((x) => !Object.keys(moves[x].patch).some((k) => keys.includes(k))), id];
}

/** Higher is better: goals reached first, then how many were served well. */
export const score = (s: CaseState): number => s.checks.filter((c) => c.ok).length * 10 + s.strips.reduce((a, x) => a + x.good / Math.max(1, x.total), 0);

export type Verdict = "won" | "better" | "same" | "worse" | "mixed";
export function verdict(before: CaseState, after: CaseState): Verdict {
  if (after.won) return "won";
  const goals = after.checks.map((c, i) => Number(c.ok) - Number(before.checks[i]?.ok ?? false));
  const served = after.strips.map((x, i) => x.good / Math.max(1, x.total) - (before.strips[i]?.good ?? 0) / Math.max(1, before.strips[i]?.total ?? 1));
  if ([...goals, ...served].some((x) => x > 0.03) && [...goals, ...served].some((x) => x < -0.03)) return "mixed";
  const d = score(after) - score(before);
  return d > 0.03 ? "better" : d < -0.03 ? "worse" : "same";
}

/**
 * `n` dots for `total` arrivals. The share of red dots is the real share (at least one when anything went
 * wrong), and each sits where that failure happened.
 */
export function dots(total: number, bad: readonly number[], n: number): Strip["cells"] {
  const size = Math.min(n, total);
  const cells: Array<{ bad: boolean; id: number | null }> = Array.from({ length: size }, () => ({ bad: false, id: null }));
  const want = bad.length ? Math.min(size, Math.max(1, Math.round((bad.length / total) * size))) : 0;
  for (let i = 0; i < want; i++) {
    const id = bad[Math.floor((i * bad.length) / want)];
    let c = Math.min(size - 1, Math.floor((id * size) / total));
    // the nearest free dot, looking both ways
    for (let d = 0; cells[c].bad; d++) {
      const next = Math.floor((id * size) / total) + (d % 2 ? -1 : 1) * Math.ceil((d + 1) / 2);
      if (next >= 0 && next < size) c = next;
    }
    cells[c] = { bad: true, id };
  }
  const isBad = new Set(bad);
  cells.forEach((c, i) => {
    if (c.bad) return;
    const from = Math.floor((i * total) / size);
    const to = Math.floor(((i + 1) * total) / size);
    for (let id = from; id < to; id++) if (!isBad.has(id)) return void (c.id = id);
  });
  return cells;
}

export function strip(label: string, total: number, bad: readonly number[], n: number, axis?: Strip["axis"]): Strip {
  return { label, good: total - bad.length, total, cells: dots(total, bad, n), axis };
}

/** A strip of some members of a bigger list, such as only the checkouts among all requests. */
export function stripOf(label: string, ids: readonly number[], bad: ReadonlySet<number>, n: number, axis?: Strip["axis"]): Strip {
  const at = ids.flatMap((id, i) => (bad.has(id) ? [i] : []));
  const s = strip(label, ids.length, at, n, axis);
  return { ...s, cells: s.cells.map((c) => ({ bad: c.bad, id: c.id === null ? null : ids[c.id] })) };
}

/**
 * What to say and what to suggest next: the first problem that a move on offer solves. `problems` gives the
 * diagnosis of one example of each, most common first, and is only read as far as needed.
 */
export function advise(spec: CaseSpec, moves: CaseTopic["moves"], applied: readonly string[], problems: Iterable<{ problem: string; fix: string; key?: PropertyKey } | null>): Pick<CaseState, "why" | "advice"> {
  const left = spec.moves.map(moveId).filter((m) => !applied.includes(m) && !moveNote(spec, m));
  let why: string | null = null;
  for (const d of problems) {
    if (!d) continue;
    why ??= d.problem;
    const move = d.key === undefined ? undefined : left.find((m) => (d.key as string) in moves[m].patch);
    if (move) return { why: d.problem, advice: { text: d.fix, move } };
  }
  // nothing on offer matches: point to a move that is part of the answer
  return { why, advice: left.length ? { text: null, move: left[0] } : null };
}

/* ------------------------------------------------------------------ labs that replay the same traffic */
interface ReplaySnapshot {
  problems: ReadonlyArray<Problem>;
  diagnosis: { problem: string; fix: string; key?: PropertyKey } | null;
  challenge: { won: boolean; checks: ReadonlyArray<{ label: string; ok: boolean }> } | null;
}
interface ReplayLab<S extends ReplaySnapshot> {
  startChallenge(id: string): void;
  configure(patch: object): string | null;
  select(id: number): void;
  snapshot(): S;
}

export function replayTopic<S extends ReplaySnapshot, L extends ReplayLab<S>>(t: Pick<CaseTopic, "noun" | "plural" | "nodes" | "challenges" | "specs" | "moves"> & {
  make: () => L;
  strips: (s: S, caseId: string) => Strip[];
  chart?: (s: S, caseId: string) => Chart | undefined;
  /** The value behind a goal's label, for the first pattern that matches it. */
  now: ReadonlyArray<readonly [RegExp, (s: S) => string]>;
  story: (s: S) => ReturnType<CaseTopic["story"]>;
}): CaseTopic {
  let last: { key: string; lab: L } | null = null;
  const lab = (id: string, applied: readonly string[]): L => {
    const key = `${id}|${applied.join()}`;
    if (last?.key !== key) {
      const l = t.make();
      l.startChallenge(id);
      if (applied.length) {
        const err = l.configure(Object.assign({}, ...applied.map((m) => t.moves[m].patch)));
        if (err) throw new Error(`${id}: ${applied.join()}: ${err}`);
      }
      last = { key, lab: l };
    }
    return last.lab;
  };
  return {
    ...t,
    run(id, applied) {
      const l = lab(id, applied);
      const s = l.snapshot();
      const spec = t.specs[id];
      const example = function* () {
        for (const p of s.problems) {
          l.select(p.examples[0]);
          yield l.snapshot().diagnosis;
        }
      };
      return { won: s.challenge?.won ?? false, checks: (s.challenge?.checks ?? []).map((c) => ({ ...c, now: t.now.find(([re]) => re.test(c.label))?.[1](s) })), strips: t.strips(s, id), chart: t.chart?.(s, id), ...advise(spec, t.moves, applied, example()), example: s.problems[0]?.examples[0] ?? null };
    },
    story(id, applied, who) {
      const l = lab(id, applied);
      l.select(who);
      return t.story(l.snapshot());
    },
  };
}


/* ------------------------------------------------------------------ labs that play a scene over time */
export interface Played {
  won: boolean;
  checks: CaseState["checks"];
  strips: readonly Strip[];
  chart?: Chart;
  log: StoryStep[];
}

/** Later events of the same kind add nothing: keep the first of each and count the rest. */
export function brief(log: ReadonlyArray<StoryStep & { kind: string }>, max = 14): StoryStep[] {
  const seen = new Map<string, { step: StoryStep; n: number }>();
  for (const { kind, ...step } of log) {
    const had = seen.get(kind);
    if (had) had.n++;
    else seen.set(kind, { step, n: 1 });
  }
  return [...seen.values()].slice(0, max).map(({ step, n }) => (n > 1 ? { ...step, what: `${step.what} (and ${n - 1} more like it)` } : step));
}

/** `play` starts the challenge, applies the settings, lets time pass and says how it went. */
export function playTopic<C>(t: Pick<CaseTopic, "noun" | "plural" | "nodes" | "challenges" | "specs"> & {
  moves: Readonly<Record<string, Move<C>>>;
  play: (id: string, settings: Partial<C>) => Played;
}): CaseTopic {
  const seen = new Map<string, Played>();
  const get = (id: string, applied: readonly string[]): Played => {
    const key = `${id}|${[...applied].sort().join()}`;
    let p = seen.get(key);
    if (!p) {
      if (seen.size > 40) seen.clear();
      p = t.play(id, Object.assign({}, ...applied.map((m) => t.moves[m].patch)));
      seen.set(key, p);
    }
    return p;
  };
  return {
    ...t,
    log: true,
    run(id, applied) {
      const p = get(id, applied);
      const spec = t.specs[id];
      const { advice } = advise(spec, t.moves, applied, []);
      const missing = spec.moves.map(moveId).find((m) => !applied.includes(m) && spec.without?.[m]);
      return { won: p.won, checks: p.checks, strips: p.strips, chart: p.chart, why: missing ? (spec.without?.[missing] ?? null) : null, advice, example: p.log.length ? 0 : null };
    },
    story: (id, applied) => ({ title: "What happened, second by second", steps: get(id, applied).log }),
  };
}
