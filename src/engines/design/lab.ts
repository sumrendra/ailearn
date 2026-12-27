/** What the Design Lab knows about a design: how many test cases pass, and what the next wish costs. */
import { type Cfg, type Outcome, type Step } from "./kit.ts";
import { PROBLEMS, problem, startCfg } from "./problems.ts";

export const RUNS = 240;

/* ------------------------------------------------------------------ comparing two versions of the code */
/** For each line of `b`: was it there in `a`, too? By the longest run of lines both have, in order. */
export function keptLines(a: readonly string[], b: readonly string[]): boolean[] {
  const x = a.map((l) => l.trim());
  const y = b.map((l) => l.trim());
  const same = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) same[i][j] = x[i] === y[j] ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1]);
  let i = 0;
  return y.map((l, j) => {
    while (i < x.length && x[i] !== l && same[i + 1][j] >= same[i][j + 1]) i++;
    const kept = i < x.length && x[i] === l;
    if (kept) i++;
    return kept;
  });
}
const lines = (code: string) => code.split("\n");

/** Main only plugs the parts together, and a test isn't part of the design, so neither counts as an old class. */
const COUNTS = (name: string): boolean => name !== "Main" && !name.endsWith("Test");

export interface ClassCost {
  name: string;
  kind: "same" | "opened" | "new";
  /** Lines that are new or different, without empty ones and lone braces. */
  lines: string[];
}
export interface Cost {
  classes: ClassCost[];
  opened: string[];
  added: string[];
  /** Lines changed in old classes. */
  changed: number;
}
/** Builds the design again with the wish in it, and compares the two. */
export function costOf(id: string, cfg: Cfg): Cost {
  const p = problem(id);
  const before = new Map(p.files(cfg, false).map((f) => [f.name, f.code]));
  const classes = p.files(cfg, true).map((f): ClassCost => {
    const old = before.get(f.name);
    if (old === f.code) return { name: f.name, kind: "same", lines: [] };
    const now = lines(f.code);
    const kept = old === undefined ? now.map(() => false) : keptLines(lines(old), now);
    return { name: f.name, kind: old === undefined ? "new" : "opened", lines: now.filter((l, i) => !kept[i] && !/^[\s{}]*$/.test(l)).map((l) => l.trim()) };
  });
  const opened = classes.filter((c) => c.kind === "opened" && COUNTS(c.name));
  return { classes, opened: opened.map((c) => c.name), added: classes.filter((c) => c.kind === "new").map((c) => c.name), changed: opened.reduce((n, c) => n + c.lines.length, 0) };
}

/* ------------------------------------------------------------------ the test cases */
export interface Trouble {
  type: string;
  count: number;
  /** The case with the fewest steps that ends this way, by number, and what happens in it. */
  n: number;
  text: string;
}
export interface Report {
  /** For case 1, 2, 3 …: what went wrong, or null. */
  cases: ReadonlyArray<Outcome["bad"]>;
  broken: number;
  /** Most common first. */
  troubles: readonly Trouble[];
  goals: ReadonlyArray<{ label: string; ok: boolean; now?: string }>;
  won: boolean;
  cost: Cost;
}
const reports = new Map<string, Report>();
const and = (xs: readonly string[]): string => (xs.length < 2 ? xs.join() : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
export const wishLabel = (id: string): string | null => {
  const { opens, adds } = problem(id).wish;
  if (opens === undefined) return null;
  return `The next wish opens ${opens === 0 ? "no old class" : `at most ${opens} old class`}${adds === undefined ? "" : ` and adds only ${adds}`}`;
};

export function report(id: string, cfg: Cfg): Report {
  const p = problem(id);
  const cacheKey = `${id}|${p.settings.map((s) => cfg[s.key]).join()}`;
  const had = reports.get(cacheKey);
  if (had) return had;
  const found = new Map<string, Trouble & { steps: number }>();
  const cases = Array.from({ length: RUNS }, (_, i) => {
    const { bad, steps } = p.run(cfg, i + 1);
    if (bad) {
      const t = found.get(bad.type);
      if (!t) found.set(bad.type, { type: bad.type, count: 1, n: i + 1, text: bad.text, steps: steps.length });
      else {
        t.count++;
        if (steps.length < t.steps) Object.assign(t, { n: i + 1, text: bad.text, steps: steps.length });
      }
    }
    return bad;
  });
  const cost = costOf(id, cfg);
  const goals: Array<Report["goals"][number]> = p.goals.map((g) => {
    const n = cases.filter((x) => x && g.types.includes(x.type)).length;
    return { label: g.label, ok: n <= (g.allow ?? 0), now: n ? `${n} of ${RUNS} go wrong` : undefined };
  });
  const label = wishLabel(id);
  if (label) {
    const ok = cost.opened.length <= p.wish.opens! && cost.added.length <= (p.wish.adds ?? Infinity);
    const now = [cost.opened.length ? `opens ${cost.opened.length > 3 ? cost.opened.length : and(cost.opened)}` : "", p.wish.adds !== undefined && cost.added.length > p.wish.adds ? `adds ${cost.added.length}` : ""].filter(Boolean).join(", ");
    goals.push({ label, ok, now: now || undefined });
  }
  const r: Report = { cases, broken: cases.filter(Boolean).length, troubles: [...found.values()].sort((a, b) => b.count - a.count), goals, won: goals.every((g) => g.ok), cost };
  if (reports.size > 300) reports.clear();
  reports.set(cacheKey, r);
  return r;
}

/** Everything that still stands between this design and its goals, most common first, with what to do. */
export function troublesLeft(id: string, cfg: Cfg): Array<{ problem: string; fix: string; key: string; n: number | null }> {
  const p = problem(id);
  const r = report(id, cfg);
  const missed = new Set(p.goals.filter((_, i) => !r.goals[i].ok).flatMap((g) => g.types));
  const list: Array<{ problem: string; fix: string; key: string; n: number | null }> = r.troubles.filter((t) => missed.has(t.type)).map((t) => ({ problem: t.text, ...p.fixes[t.type], n: t.n }));
  if (wishLabel(id) && !r.goals.at(-1)!.ok) {
    const { opened, added } = r.cost;
    const text = opened.length > (p.wish.opens ?? 0) ? `“${p.wish.text}”: for that you open ${and(opened)}, change code that worked, and test all of it again.` : `“${p.wish.text}”: for that you write ${added.length} new classes.`;
    // the shop has two places a wish can open: name the one that did
    const key = id === "ship-it" ? (opened.includes("OrderService") ? "tell" : "rule") : p.fixes.wish.key;
    list.push({ problem: text, fix: p.fixes.wish.fix, key, n: null });
  }
  return list;
}

export interface CodeRow {
  text: string;
  changed: boolean;
}
/** All classes, one below the other. Marked: what differs from `than`. */
export function rowsOf(id: string, cfg: Cfg, wish: boolean, than: { cfg: Cfg; wish: boolean }): CodeRow[] {
  const p = problem(id);
  const flat = (c: Cfg, w: boolean) => p.files(c, w).flatMap((f, i) => [...(i ? [""] : []), ...lines(f.code)]);
  const now = flat(cfg, wish);
  const kept = keptLines(flat(than.cfg, than.wish), now);
  return now.map((text, i) => ({ text, changed: !kept[i] && text.trim() !== "" }));
}

export interface DesignDiagnosis {
  level: "ok" | "bad";
  title: string;
  why: string;
  fix: string | null;
  key: string | null;
  n: number | null;
}
export function diagnose(id: string, cfg: Cfg): DesignDiagnosis {
  const r = report(id, cfg);
  const [t] = troublesLeft(id, cfg);
  if (!t) {
    const { opened, added } = r.cost;
    const why = id === "plan" ? "You can stop at any minute and still show something." : `The next wish opens ${opened.length ? and(opened) : "no old class"}${added.length ? ` and adds ${and(added)}` : ""}.`;
    return { level: "ok", title: r.broken ? `${RUNS - r.broken} of ${RUNS} go well, and that’s enough` : `All ${RUNS} cases are right`, why, fix: null, key: null, n: null };
  }
  return { level: "bad", title: t.n === null ? "It works, but the next wish is expensive" : `${r.broken} of ${RUNS} cases go wrong`, why: t.problem, fix: t.fix, key: t.key, n: t.n };
}

export const stepsOf = (id: string, cfg: Cfg, n: number): { steps: Step[]; bad: Outcome["bad"] } => problem(id).run(cfg, n);
export { startCfg };
export const CHALLENGES = PROBLEMS.map(({ id, title, pattern, goal, hint, win }) => ({ id, title, pattern, goal, hint, win }));
