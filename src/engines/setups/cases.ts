/** The challenges of such a lab as questions with a few moves. What a move does is read off the runs. */
import { advise, stripOf, type CaseSpec, type CaseTopic, type Move, type Strip } from "../cases/cases.ts";
import { startCfg, usd, type Cfg } from "./kit.ts";
import { RUNS, type SetupLabOf } from "./lab.ts";

export const move = (key: string, value: string, label: string): Move<object> => ({ label, patch: { [key]: value }, on: "code", chip: value });
export const spec = (hurt: string, moves: CaseSpec["moves"], left?: string): CaseSpec => ({ map: "code", hurt: { code: hurt }, moves, left });

const ALL = Array.from({ length: RUNS }, (_, i) => i + 1);
/** Lines of the bill come after the cases. */
const BILL_ROW = 1000;

export function setupCases(lab: Pick<SetupLabOf, "problem" | "challenges" | "report" | "troublesLeft" | "rowsOf" | "stepsOf">, moves: Readonly<Record<string, Move<object>>>, specs: Readonly<Record<string, CaseSpec>>): CaseTopic {
  const cfgOf = (id: string, applied: readonly string[]): Cfg => Object.assign({}, startCfg(lab.problem(id)), ...applied.map((m) => moves[m].patch));
  function billStrip(id: string, cfg: Cfg): Strip | null {
    const p = lab.problem(id);
    if (!p.bill) return null;
    const sum = lab.report(id, cfg).bill!;
    const over = sum > (p.maxBill ?? Infinity);
    const lines = p.bill(cfg);
    const top = Math.max(...lines.map((l) => l.usd));
    const rows = lines.map((l, i) => ({ id: BILL_ROW + i, ok: !over || l.usd < top, text: l.what, note: l.usd ? usd(l.usd) : "free" }));
    return { label: "The bill for a month", good: rows.filter((r) => r.ok).length, total: rows.length, cells: [], rows, value: usd(sum) };
  }

  return {
    noun: "case",
    plural: "cases",
    nodes: { code: "The set-up" },
    challenges: lab.challenges,
    specs,
    moves,
    run(id, applied) {
      const cfg = cfgOf(id, applied);
      const r = lab.report(id, cfg);
      const bad = new Set(r.cases.flatMap((x, i) => (x ? [i + 1] : [])));
      const bill = billStrip(id, cfg);
      const why = lab.troublesLeft(id, cfg);
      return {
        won: r.won,
        checks: r.goals.map((g) => ({ ...g, now: g.ok ? undefined : g.now })),
        strips: [stripOf(`${RUNS} ${lab.problem(id).cases}`, ALL, bad, RUNS), ...(bill?.rows?.length ? [bill] : [])],
        chart: lab.problem(id).chart?.(cfg),
        code: lab.rowsOf(id, cfg),
        ...advise(specs[id], moves, applied, why),
        example: why.find((t) => t.n !== null)?.n ?? r.troubles[0]?.n ?? null,
      };
    },
    story(id, applied, who) {
      const cfg = cfgOf(id, applied);
      if (who >= BILL_ROW) {
        const l = lab.problem(id).bill!(cfg)[who - BILL_ROW];
        return { title: l.what, steps: [{ who: "In a month", what: l.usd ? `${usd(l.usd)} of ${usd(lab.report(id, cfg).bill!)}` : "Free", tone: "" }] };
      }
      const { steps, bad } = lab.stepsOf(id, cfg, who);
      return {
        title: `Case ${who}, ${bad ? "which goes wrong" : "which ends well"}`,
        steps: [...steps.map((s) => ({ who: s.who, what: s.what, tone: s.tone ?? ("" as const) })), { who: "In the end", what: bad?.text ?? "Everything is right.", tone: bad ? ("bad" as const) : ("fix" as const) }],
      };
    },
  };
}
