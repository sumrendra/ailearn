/**
 * One outage can break hundreds of orders in the same way. Labs list the different problems
 * (what went wrong, and where), not every order.
 */
export interface Problem<T extends string = string, S extends string = string> {
  key: string;
  type: T;
  stage: S;
  /** Everything that went wrong this way, in order of arrival. */
  ids: number[];
  /** The ones worth opening: those with advice on how to fix them, or all when none has any. */
  examples: number[];
}

/** The different problems, most common first. */
export function groupProblems<T extends string, S extends string>(hits: Iterable<{ id: number; type: T; stage: S; fixable: boolean }>): Problem<T, S>[] {
  const byKey = new Map<string, Problem<T, S>>();
  for (const { id, type, stage, fixable } of hits) {
    const key = `${type}@${stage}`;
    let p = byKey.get(key);
    if (!p) byKey.set(key, (p = { key, type, stage, ids: [], examples: [] }));
    p.ids.push(id);
    if (fixable) p.examples.push(id);
  }
  const list = [...byKey.values()];
  for (const p of list) if (!p.examples.length) p.examples = p.ids;
  return list.sort((a, b) => b.ids.length - a.ids.length || a.ids[0] - b.ids[0]);
}

export const problemOf = <T extends string, S extends string>(problems: ReadonlyArray<Problem<T, S>>, id: number): Problem<T, S> | undefined => problems.find((p) => p.ids.includes(id));

/** An example of the next different problem; when there is only one problem, its next example. */
export function nextProblem(problems: readonly Problem[], selected: number): number | null {
  if (!problems.length) return null;
  const now = problemOf(problems, selected);
  if (!now) return problems[0].examples[0];
  if (problems.length > 1) return problems[(problems.indexOf(now) + 1) % problems.length].examples[0];
  return now.examples.find((id) => id > selected) ?? now.examples[0];
}
