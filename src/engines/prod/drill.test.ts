import assert from "node:assert/strict";
import { test } from "node:test";
import { ACTS, DOES, INCIDENTS, LOOKS, play, reportOf, type ActId } from "./drill.ts";

const ALL = [...LOOKS, ...DOES];

for (const x of INCIDENTS) {
  test(`drill/${x.id}: the best way works, and no other is cheaper after the same first look`, () => {
    const best = play(x, x.best);
    assert.equal(best.over, "solved");
    assert.deepEqual(reportOf(x, x.best).notes, []);
    assert.equal(reportOf(x, x.best).verdict, "As fast as it gets");
    // every way of up to two moves
    const cheapest = Math.min(...DOES.flatMap((a) => DOES.map((b) => play(x, [x.best[0], a, b]))).filter((d) => d.over === "solved").map((d) => d.lost));
    assert.ok(best.lost <= cheapest, `${best.lost} against ${cheapest}`);
  });

  test(`drill/${x.id}: it can’t get stuck, and each button says something`, () => {
    assert.equal(play(x, []).over, null);
    for (const a of ALL) {
      const d = play(x, [a]);
      assert.ok(x.says[a].length > 5 && d.minute === ACTS[a].min);
      assert.doesNotMatch(JSON.stringify([d, reportOf(x, [a])]), /NaN|undefined/);
      assert.ok(d.charts.every((c) => c.values.length === 24 && c.values.every((v) => v >= 0 && v <= c.max)), a);
    }
    const lost = play(x, Array<ActId>(12).fill("logs"));
    assert.equal(lost.over, "late");
    assert.equal(x.question.options.filter((o) => o.right).length, 1);
  });
}
