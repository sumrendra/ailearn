/** What must be true of every problem in such a lab, in every version of it. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { startCfg, type Cfg, type SetupProblem } from "./kit.ts";
import { RUNS, type SetupLabOf } from "./lab.ts";

const every = (p: SetupProblem): Cfg[] => p.settings.reduce<Cfg[]>((all, s) => all.flatMap((c) => s.options.map(([v]) => ({ ...c, [s.key]: v }))), [{}]);

export function checkSetups({ problems, diagnose, report, rowsOf, troublesLeft }: Pick<SetupLabOf, "problems" | "diagnose" | "report" | "rowsOf" | "troublesLeft">): void {
  test("every problem starts broken, says why, and names a setting that exists", () => {
    for (const p of problems) {
      const d = diagnose(p.id, startCfg(p));
      assert.equal(d.level, "bad", p.id);
      assert.ok(p.settings.some((s) => s.key === d.key), `${p.id}: ${d.key}`);
    }
  });

  test("in every version: solved exactly when nothing is left to say, and each trouble has a fix", () => {
    for (const p of problems)
      for (const c of every(p)) {
        const r = report(p.id, c);
        const at = `${p.id} ${JSON.stringify(c)}`;
        const left = troublesLeft(p.id, c);
        assert.equal(r.won, left.length === 0, at);
        assert.equal(r.cases.length, RUNS);
        for (const t of left) assert.ok(t.fix && p.settings.some((s) => s.key === t.key), `${at}: ${t.problem} has a fix`);
        for (const t of r.troubles) assert.ok(p.goals.some((g) => g.types.includes(t.type)), `${at}: ${t.type} belongs to a goal`);
        for (let n = 1; n <= 40; n++) {
          const x = p.run(c, n);
          assert.ok(x.steps.length, at);
          assert.deepEqual(x, p.run(c, n), "the same case always ends the same way");
          assert.doesNotMatch(JSON.stringify(x), /undefined|NaN/, at);
        }
        const setup = p.setup(c);
        assert.doesNotMatch(setup, /undefined|NaN|\?[\w-]+\|/, at);
        assert.equal((setup.match(/\{/g) ?? []).length, (setup.match(/\}/g) ?? []).length, `${at}: braces close`);
        for (const l of setup.split("\n")) assert.ok(l.length <= 92, `${at} fits the panel: ${l}`);
        for (const k of p.kpis(c)) assert.doesNotMatch(k.value, /undefined|NaN/, at);
      }
  });

  test("every setting changes the set-up on screen", () => {
    for (const p of problems)
      for (const s of p.settings) {
        const seen = new Set(every(p).filter((c) => p.settings.every((o) => o === s || c[o.key] === o.options.at(-1)![0])).map((c) => p.setup(c)));
        assert.equal(seen.size, s.options.length, `${p.id}: ${s.key}`);
      }
  });

  test("nothing is marked at the start, and something is after a change", () => {
    for (const p of problems) {
      assert.ok(rowsOf(p.id, startCfg(p)).every((x) => !x.changed), p.id);
      const s = p.settings[0];
      assert.ok(rowsOf(p.id, { ...startCfg(p), [s.key]: s.options.at(-1)![0] }).some((x) => x.changed), p.id);
    }
  });
}
