import assert from "node:assert/strict";
import { test } from "node:test";
import type { Cfg, DesignProblem } from "./kit.ts";
import { RUNS, costOf, diagnose, keptLines, report, troublesLeft } from "./lab.ts";
import { PROBLEMS, startCfg } from "./problems.ts";

const every = (p: DesignProblem): Cfg[] => p.settings.reduce<Cfg[]>((all, s) => all.flatMap((c) => s.options.map(([v]) => ({ ...c, [s.key]: v }))), [{}]);

test("every problem starts broken, says why, and names a setting that exists", () => {
  for (const p of PROBLEMS) {
    const d = diagnose(p.id, startCfg(p));
    assert.equal(d.level, "bad", p.id);
    assert.ok(p.settings.some((s) => s.key === d.key), `${p.id}: ${d.key}`);
  }
});

test("in every version: solved exactly when nothing is left to say, and each trouble has a fix", () => {
  for (const p of PROBLEMS)
    for (const c of every(p)) {
      const r = report(p.id, c);
      const at = `${p.id} ${JSON.stringify(c)}`;
      assert.equal(r.won, troublesLeft(p.id, c).length === 0, at);
      assert.equal(r.cases.length, RUNS);
      for (const t of r.troubles) {
        assert.ok(p.fixes[t.type], `${at}: ${t.type}`);
        assert.ok(p.goals.some((g) => g.types.includes(t.type)), `${at}: ${t.type} belongs to a goal`);
      }
      for (let n = 1; n <= 30; n++) {
        const x = p.run(c, n);
        assert.ok(x.steps.length, at);
        assert.deepEqual(x, p.run(c, n), "the same case always ends the same way");
        assert.doesNotMatch(JSON.stringify(x), /undefined|NaN/, at);
      }
      if (p.id !== "plan") for (const f of p.files(c, true)) for (const l of f.code.split("\n")) assert.ok(l.length <= 92, `${at}: ${f.name} fits the panel: ${l}`);
    }
});

test("every problem has a version that solves it", () => {
  for (const p of PROBLEMS) assert.ok(every(p).some((c) => report(p.id, c).won), p.id);
});

test("the cost of a wish is read off the code", () => {
  assert.deepEqual(costOf("fee", { fee: "ifs" }).opened, ["Display", "Exit"]);
  assert.deepEqual(costOf("fee", { fee: "table" }).opened, ["PriceTable"]);
  const s = costOf("fee", { fee: "strategy" });
  assert.deepEqual([s.opened, s.added, s.changed], [[], ["WeekendPricing"], 0]);
  assert.equal(costOf("extras", { extras: "all" }).added.length, 8, "a third extra doubles the subclasses");
  assert.deepEqual(costOf("extras", { extras: "wrap" }).added, ["NotAtNight"]);
  assert.ok(costOf("status", { status: "objects" }).opened.length > costOf("status", { status: "checked" }).opened.length, "a new action costs more with one class per state");
});

test("the shares of a bill add up only when the rest is handed out", () => {
  const broken = (money: string) => report("split", { money, split: "ifs" }).broken;
  assert.equal(broken("rest"), 0);
  for (const m of ["double", "round", "cents"]) assert.ok(broken(m) > 20, m);
});

test("settling by balance never needs more than people minus one", () => {
  assert.equal(report("settle", { settle: "net" }).broken, 0);
  assert.ok(report("settle", { settle: "pairs" }).broken < report("settle", { settle: "each" }).broken);
});

test("comparing versions", () => {
  assert.deepEqual(keptLines(["a", "b", "c"], ["a", "x", "c"]), [true, false, true]);
});
