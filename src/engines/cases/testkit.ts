import assert from "node:assert/strict";
import { test } from "node:test";
import { mapColumns, moveId, moveNote, toggleMove, type CaseState, type CaseTopic } from "./cases.ts";

function sane(s: CaseState, where: string): void {
  assert.ok(s.checks.length > 0, `${where}: has goals`);
  assert.equal(s.won, s.checks.every((c) => c.ok), `${where}: solved exactly when every goal is ticked (${s.checks.map((c) => `${c.label} ${c.ok}`).join("; ")})`);
  for (const x of s.strips) {
    assert.ok(x.total > 0 && x.good >= 0 && x.good <= x.total, `${where}: ${x.good} of ${x.total}`);
    if (!x.rows) assert.equal(x.cells.some((c) => c.bad), x.good < x.total, `${where}: a red dot exactly when something failed`);
  }
  for (const c of s.checks) assert.doesNotMatch(c.now ?? "", /NaN|undefined|Infinity/, `${where}: ${c.label}`);
}

/** Plays every challenge of a lab: the start, each move alone, and "show me the move" to the end. One test file per lab, so they run side by side. */
export function playEveryChallenge(name: string, t: CaseTopic): void {
  for (const c of t.challenges) {
    test(`${name}/${c.id}`, () => {
      const spec = t.specs[c.id];
      assert.ok(spec, "has a screen");
      assert.ok(c.pattern && c.goal && c.hint && c.win, "has its texts");
      const parts = mapColumns(spec.map).flat();
      for (const n of [...parts, ...Object.keys(spec.hurt)]) assert.ok(t.nodes[n], `part ${n} has a name`);
      for (const n of Object.keys(spec.hurt)) assert.ok(parts.includes(n), `${n} is on the map`);
      const ids = spec.moves.map(moveId);
      for (const m of ids) assert.ok(t.moves[m], `move ${m} exists`);
      for (const m of Object.keys(spec.without ?? {})) assert.ok(ids.includes(m), `${m} is on offer`);

      const start = t.run(c.id, []);
      sane(start, "start");
      assert.equal(start.won, false, "there is something to solve");
      if (start.example !== null) assert.ok(t.story(c.id, [], start.example).steps.length > 0 || t.story(c.id, [], start.example).missing, "the first example has a story");

      for (const m of ids) {
        const s = t.run(c.id, [m]);
        sane(s, m);
        if (moveNote(spec, m)) assert.equal(s.won, false, `${m} has a note that says why it isn't enough`);
        else if (!s.won) assert.ok(s.why, `${m} alone isn't enough, and the screen says what is missing`);
      }

      // "Show me the move", again and again, must lead to the solution
      let applied: string[] = [];
      let s = start;
      for (let i = 0; i < ids.length && !s.won; i++) {
        assert.ok(s.advice, `stuck after ${applied.join()}`);
        applied = toggleMove(t.moves, applied, s.advice.move);
        s = t.run(c.id, applied);
      }
      sane(s, applied.join());
      assert.ok(s.won, `${applied.join()} solves it`);
    });
  }
}
