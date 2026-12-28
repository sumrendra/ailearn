/** What such a lab knows about a set-up: how many of the 240 cases go well, and what it costs. */
import { keptLines, type CodeRow, type Trouble } from "../design/lab.ts";
import { billOf, startCfg, usd, type Cfg, type Outcome, type SetupProblem, type Step } from "./kit.ts";

export const RUNS = 240;

export interface Report {
  /** For case 1, 2, 3 …: what went wrong, or null. */
  cases: ReadonlyArray<Outcome["bad"]>;
  broken: number;
  troubles: readonly Trouble[];
  goals: ReadonlyArray<{ label: string; ok: boolean; now?: string }>;
  won: boolean;
  bill: number | null;
}
export interface SetupDiagnosis {
  level: "ok" | "bad";
  title: string;
  why: string;
  fix: string | null;
  key: string | null;
  n: number | null;
}

export function setupLab<P extends SetupProblem>(problems: readonly P[]) {
  const problem = (id: string): P => {
    const p = problems.find((x) => x.id === id);
    if (!p) throw new Error(`no problem ${id}`);
    return p;
  };
  const reports = new Map<string, Report>();
  function report(id: string, cfg: Cfg): Report {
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
    const bill = billOf(p, cfg);
    const goals: Array<Report["goals"][number]> = p.goals.map((g) => {
      const n = cases.filter((x) => x && g.types.includes(x.type)).length;
      return { label: g.label, ok: n <= (g.allow ?? 0), now: n ? `${n} of ${RUNS} go wrong` : undefined };
    });
    if (p.maxBill !== undefined) goals.push({ label: `At most $${p.maxBill} a month`, ok: bill! <= p.maxBill, now: `${usd(bill!)} a month` });
    const r: Report = { cases, broken: cases.filter(Boolean).length, troubles: [...found.values()].sort((a, b) => b.count - a.count), goals, won: goals.every((g) => g.ok), bill };
    if (reports.size > 300) reports.clear();
    reports.set(cacheKey, r);
    return r;
  }

  /** Everything that still stands between this set-up and its goals, most common first, with what to do. */
  function troublesLeft(id: string, cfg: Cfg): Array<{ problem: string; fix: string; key: string; n: number | null }> {
    const p = problem(id);
    const r = report(id, cfg);
    const fixes = p.fixes(cfg);
    const missed = new Set(p.goals.filter((_, i) => !r.goals[i].ok).flatMap((g) => g.types));
    const list: Array<{ problem: string; fix: string; key: string; n: number | null }> = r.troubles.filter((t) => missed.has(t.type)).map((t) => ({ problem: t.text, ...fixes[t.type], n: t.n }));
    if (p.maxBill !== undefined && r.bill! > p.maxBill) {
      const top = [...p.bill!(cfg)].sort((a, b) => b.usd - a.usd)[0];
      list.push({ problem: `It costs ${usd(r.bill!)} a month, and at most $${p.maxBill} is the goal. Most of it: ${top.what}, ${usd(top.usd)}.`, ...fixes.bill, n: null });
    }
    return list;
  }

  /** The set-up, line by line. Marked: what you changed since the start. */
  function rowsOf(id: string, cfg: Cfg): CodeRow[] {
    const p = problem(id);
    const now = p.setup(cfg).split("\n");
    const kept = keptLines(p.setup(startCfg(p)).split("\n"), now);
    return now.map((text, i) => ({ text, changed: !kept[i] && text.trim() !== "" }));
  }

  function diagnose(id: string, cfg: Cfg): SetupDiagnosis {
    const r = report(id, cfg);
    const [t] = troublesLeft(id, cfg);
    if (!t) return { level: "ok", title: r.broken ? `${RUNS - r.broken} of ${RUNS} go well, and that’s enough` : `All ${RUNS} cases go well`, why: r.bill === null ? "Every goal is reached." : `And it costs ${usd(r.bill)} a month.`, fix: null, key: null, n: null };
    return { level: "bad", title: t.n === null ? "It works, but it’s too expensive" : `${r.broken} of ${RUNS} cases go wrong`, why: t.problem, fix: t.fix, key: t.key, n: t.n };
  }

  const stepsOf = (id: string, cfg: Cfg, n: number): { steps: Step[]; bad: Outcome["bad"] } => problem(id).run(cfg, n);
  const challenges = problems.map(({ id, title, pattern, goal, hint, win }) => ({ id, title, pattern, goal, hint, win }));
  return { problems, problem, challenges, report, troublesLeft, rowsOf, diagnose, stepsOf };
}
export type SetupLabOf<P extends SetupProblem = SetupProblem> = ReturnType<typeof setupLab<P>>;
