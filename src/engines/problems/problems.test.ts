import assert from "node:assert/strict";
import { test } from "node:test";
import { AgentsLab } from "../agents/lab.ts";
import { ServicesLab } from "../micro/lab.ts";
import { PaymentsLab } from "../payments/lab.ts";
import { PipeLab } from "../consumer/lab.ts";
import { DbLab } from "../db/lab.ts";
import { SpringLab } from "../spring/lab.ts";
import { groupProblems, nextProblem, problemOf } from "./problems.ts";

const hit = (id: number, type: string, stage: string, fixable = true) => ({ id, type, stage, fixable });

test("groups by what went wrong and where, most common first", () => {
  const p = groupProblems([hit(1, "slow", "db"), hit(2, "failed", "db"), hit(4, "failed", "db"), hit(7, "failed", "api")]);
  assert.deepEqual(p.map((x) => [x.key, x.ids]), [["failed@db", [2, 4]], ["slow@db", [1]], ["failed@api", [7]]]);
  assert.equal(problemOf(p, 4)?.key, "failed@db");
  assert.equal(problemOf(p, 5), undefined);
});

test("next goes to a different problem, or to another example when there is only one", () => {
  const two = groupProblems([hit(1, "a", "x"), hit(2, "a", "x"), hit(3, "b", "x")]);
  assert.equal(nextProblem(two, 0), 1);
  assert.equal(nextProblem(two, 2), 3);
  assert.equal(nextProblem(two, 3), 1);
  const one = groupProblems([hit(1, "a", "x"), hit(5, "a", "x")]);
  assert.equal(nextProblem(one, 1), 5);
  assert.equal(nextProblem(one, 5), 1);
  assert.equal(nextProblem([], 0), null);
});

test("opens an example that has advice, when one exists", () => {
  const p = groupProblems([hit(1, "a", "x", false), hit(2, "a", "x"), hit(3, "a", "x"), hit(4, "b", "x", false)]);
  assert.deepEqual(p.map((x) => x.examples), [[2, 3], [4]]);
  assert.equal(nextProblem(p, 4), 2);
  const one = groupProblems([hit(1, "a", "x", false), hit(2, "a", "x"), hit(3, "a", "x", false), hit(4, "a", "x")]);
  assert.deepEqual([1, 2, 3, 4].map((id) => nextProblem(one, id)), [2, 4, 4, 2]);
});

for (const [name, make] of [["services", () => new ServicesLab()], ["spring", () => new SpringLab()], ["databases", () => new DbLab()], ["consumer", () => new PipeLab()], ["payments", () => new PaymentsLab()], ["agents", () => new AgentsLab()]] as const) {
  test(`${name}: a short list that covers every incident, and Next visits each problem`, () => {
    const lab = make();
    const s = lab.snapshot();
    assert.ok(s.problems.length > 1 && s.problems.length <= 12, `${s.problems.length} problems`);
    assert.deepEqual(s.problems.flatMap((p) => p.ids).sort((a, b) => a - b), s.incidents.map((i) => i.id));
    const seen = new Set<string>();
    for (let k = 0; k < s.problems.length; k++) {
      const id = lab.nextIncident();
      assert.ok(id != null);
      lab.select(id);
      const now = lab.snapshot();
      const p = problemOf(now.problems, id);
      assert.equal(p?.stage, now.diagnosis?.stage, "the list names the place the red box blames");
      seen.add(p?.key ?? "");
    }
    assert.equal(seen.size, s.problems.length);
  });
}
