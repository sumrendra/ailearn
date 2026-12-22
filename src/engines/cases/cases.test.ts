import assert from "node:assert/strict";
import { test } from "node:test";
import { dots, toggleMove, verdict, type CaseState } from "./cases.ts";

test("dots keep the share and the place of failures", () => {
  const d = dots(1000, [500, 501, 502, 503], 100);
  assert.equal(d.length, 100);
  assert.deepEqual(d.flatMap((c, i) => (c.bad ? [i] : [])), [50]);
  assert.equal(dots(300, Array.from({ length: 300 }, (_, i) => i), 60).filter((c) => c.bad).length, 60);
  assert.equal(dots(10, [], 60).length, 10);
});

test("moves that change the same setting replace each other", () => {
  const moves = { a: { label: "", patch: { x: 1 }, on: "", chip: "" }, b: { label: "", patch: { x: 2 }, on: "", chip: "" }, c: { label: "", patch: { y: 1 }, on: "", chip: "" } };
  assert.deepEqual(toggleMove(moves, ["a", "c"], "b"), ["c", "b"]);
  assert.deepEqual(toggleMove(moves, ["a", "c"], "a"), ["c"]);
});

test("a verdict weighs goals and people served", () => {
  const s = (ok: boolean[], good: number): CaseState => ({ won: ok.every(Boolean), checks: ok.map((o, i) => ({ label: `${i}`, ok: o })), strips: [{ label: "", good, total: 100, cells: [] }], why: null, advice: null, example: null });
  assert.equal(verdict(s([false, false], 50), s([true, false], 60)), "better");
  assert.equal(verdict(s([false, true], 50), s([true, false], 60)), "mixed");
  assert.equal(verdict(s([false, false], 50), s([false, false], 51)), "same");
  assert.equal(verdict(s([false, false], 50), s([false, false], 30)), "worse");
  assert.equal(verdict(s([false, false], 50), s([true, true], 99)), "won");
});
