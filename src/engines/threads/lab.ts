/** What the Threads Lab knows about a class: how often it breaks, why, and what to do about it. */
import { SCENARIOS, scenario, startCfg, type Cfg, type Scenario } from "./programs.ts";
import { explore, play, type Bad, type Choice, type CodeLine } from "./vm.ts";

/** How many random orders one check tries. */
export const ORDERS = 240;

export interface Trouble {
  type: string;
  count: number;
  /** The shortest order that ends this way, by number, and what happens in it. */
  seed: number;
  text: string;
}
export interface Report {
  /** For order 1, 2, 3 …: what went wrong, or null. */
  orders: ReadonlyArray<Bad | null>;
  broken: number;
  /** Most common first. */
  troubles: readonly Trouble[];
  goals: ReadonlyArray<{ label: string; ok: boolean; wrong: number }>;
}

export const cfgKey = (id: string, cfg: Cfg): string => `${id}|${scenario(id).settings.map((s) => cfg[s.key]).join()}`;
const reports = new Map<string, Report>();

export function report(id: string, cfg: Cfg): Report {
  const key = cfgKey(id, cfg);
  const had = reports.get(key);
  if (had) return had;
  const s = scenario(id);
  const program = s.build(cfg);
  const found = new Map<string, Trouble & { steps: number }>();
  const orders = Array.from({ length: ORDERS }, (_, i) => {
    const m = play(program, i + 1);
    const bad = m.result();
    if (bad) {
      const t = found.get(bad.type);
      if (!t) found.set(bad.type, { type: bad.type, count: 1, seed: i + 1, text: bad.text, steps: m.steps });
      else {
        t.count++;
        if (m.steps < t.steps) Object.assign(t, { seed: i + 1, text: bad.text, steps: m.steps });
      }
    }
    return bad;
  });
  const r: Report = {
    orders,
    broken: orders.filter(Boolean).length,
    troubles: [...found.values()].sort((a, b) => b.count - a.count),
    goals: s.goals.map((g) => {
      const wrong = orders.filter((o) => o && g.types.includes(o.type)).length;
      return { label: g.label, ok: wrong === 0, wrong };
    }),
  };
  if (reports.size > 200) reports.clear();
  reports.set(key, r);
  return r;
}

/** The steps of one of those orders. */
export const orderOf = (id: string, cfg: Cfg, seed: number): Choice[] => play(scenario(id).build(cfg), seed).choices;

export interface Proof {
  orders: number;
  broken: number;
  /** Every order there is, not a sample. */
  complete: boolean;
  /** One that breaks it. */
  example: Choice[] | null;
}
/** Tries every order there is. When there are too many, a few thousand random ones instead. */
export function tryAll(id: string, cfg: Cfg, limit = 12000): Proof {
  const program = scenario(id).build(cfg);
  const all = explore(program, limit);
  if (all.complete) return { orders: all.orders, broken: all.bad.length, complete: true, example: all.bad[0]?.choices ?? null };
  let broken = 0;
  let example: Choice[] | null = null;
  const n = 5000;
  for (let i = 1; i <= n; i++) {
    const m = play(program, 1000 + i);
    if (!m.result()) continue;
    broken++;
    if (!example || m.steps < example.length) example = [...m.choices];
  }
  return { orders: n, broken, complete: false, example };
}

/** The code, with the lines that differ from how the class started out. */
export function codeOf(s: Scenario, cfg: Cfg): Array<CodeLine & { changed: boolean }> {
  const a = s.build(startCfg(s)).code.map((l) => l.text.trim());
  const code = s.build(cfg).code;
  const b = code.map((l) => l.text.trim());
  // the longest run of lines both have, in order; everything else is new
  const same = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) same[i][j] = a[i] === b[j] ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1]);
  let i = 0;
  return code.map((l, j) => {
    while (i < a.length && a[i] !== b[j] && same[i + 1][j] >= same[i][j + 1]) i++;
    const kept = i < a.length && a[i] === b[j];
    if (kept) i++;
    return { ...l, changed: !kept && b[j] !== "" };
  });
}

export interface ThreadDiagnosis {
  level: "ok" | "bad";
  title: string;
  why: string;
  fix: string | null;
  /** The setting that fixes it. */
  key: string | null;
  seed: number | null;
}
export function diagnose(id: string, cfg: Cfg): ThreadDiagnosis {
  const r = report(id, cfg);
  const t = r.troubles[0];
  if (!t) return { level: "ok", title: `Right in all ${ORDERS} orders`, why: "Whatever the scheduler did, the result was correct.", fix: null, key: null, seed: null };
  const f = scenario(id).fixes[t.type];
  return { level: "bad", title: `Wrong in ${r.broken} of ${ORDERS} orders`, why: t.text, fix: f.fix, key: f.key, seed: t.seed };
}

export const CHALLENGES = SCENARIOS.map(({ id, title, pattern, goal, hint, win }) => ({ id, title, pattern, goal, hint, win }));
