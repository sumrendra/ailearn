import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { codeOf, diagnose, orderOf, report, tryAll } from "./lab.ts";
import { SCENARIOS, scenario, startCfg, type Cfg } from "./programs.ts";
import { Machine, explore, play, replay, type Program } from "./vm.ts";

/** What is right, and what isn't, for every setting: true means no order may break it. */
const RIGHT: Record<string, Record<string, readonly string[]>> = {
  count: { count: ["atomic", "sync"] },
  stop: { stop: ["lockBoth", "volatile"] },
  create: { create: ["used", "compute"] },
  publish: { publish: ["sync", "volatile", "holder"] },
  transfer: { order: ["try", "id"] },
  turns: { turn: ["sem", "monitor"] },
  pool: { pool: ["split", "then", "virtual"] },
  lru: { lru: ["write", "buffer"] },
  limit: { limit: ["cas", "sync"] },
  booking: { book: ["update", "unique"] },
};

describe("threads: every way to write each class", () => {
  for (const [id, byKey] of Object.entries(RIGHT))
    for (const [key, right] of Object.entries(byKey))
      for (const [value] of scenario(id).settings.find((s) => s.key === key)!.options)
        it(`${id}/${value} is ${right.includes(value) ? "right" : "broken"}`, () => {
          const cfg = { ...startCfg(scenario(id)), [key]: value };
          assert.equal(report(id, cfg).broken === 0, right.includes(value));
          const all = tryAll(id, cfg, 3000);
          assert.equal(all.broken === 0, right.includes(value), `${all.broken} of ${all.orders} orders`);
        });

  it("queue: only while with notifyAll, or a BlockingQueue", () => {
    for (const guard of ["if", "sleep", "while"])
      for (const wake of ["one", "all"])
        for (const queue of ["own", "abq"]) {
          const cfg: Cfg = { guard, wake, queue };
          assert.equal(tryAll("queue", cfg).broken === 0, queue === "abq" || (guard === "while" && wake === "all"), JSON.stringify(cfg));
        }
  });

  it("ship-it: needs all four fixes", () => {
    const good: Cfg = { order: "id", create: "compute", count: "atomic", stop: "volatile" };
    assert.equal(tryAll("ship-it", good, 500).broken, 0);
    for (const s of scenario("ship-it").settings) assert.ok(report("ship-it", { ...good, [s.key]: s.options[0][0] }).broken > 0, s.key);
  });
});

describe("threads: code and steps say the same", () => {
  for (const s of SCENARIOS)
    it(s.id, () => {
      for (const x of s.settings)
        for (const [value] of x.options) {
          const cfg = { ...startCfg(s), [x.key]: value };
          const program = s.build(cfg);
          const ids = new Set(program.code.flatMap((l) => (l.id ? [l.id] : [])));
          const used = new Set<string>();
          for (let seed = 1; seed <= 40; seed++)
            for (const t of play(program, seed, true).trace) {
              assert.doesNotMatch(t.text, /undefined|NaN|\[object/);
              if (t.line) used.add(t.line);
            }
          for (const u of used) assert.ok(ids.has(u), `${value}: step on line “${u}”, which isn’t in the code`);
          for (const l of program.code) assert.ok(l.text.length <= 74, `${value}: “${l.text}” is ${l.text.length} long`);
          assert.equal(codeOf(s, cfg).some((l) => l.changed), value !== x.options[0][0], `${value}: changed lines are marked`);
        }
      for (const t of report(s.id, startCfg(s)).troubles) assert.ok(s.fixes[t.type], t.type);
      const d = diagnose(s.id, startCfg(s));
      assert.equal(d.level, "bad");
      assert.ok(s.settings.some((x) => x.key === d.key));
    });
});

describe("thread machine", () => {
  const two = (body: Program["threads"][number]["body"], more: Partial<Program> = {}): Program => ({ code: [], vars: { x: 0, y: 0 }, threads: [{ name: "A", body }, { name: "B", body }], check: () => null, ...more });

  it("counts the orders of two threads with two steps each", () => {
    const p = two(function* () {
      yield { k: "local", say: "1", line: "a" };
      yield { k: "local", say: "2", line: "a" };
    });
    assert.deepEqual([explore(p, 100).orders, explore(p, 100).complete], [6, true]);
  });

  it("replays an order exactly", () => {
    const cfg = startCfg(scenario("lru"));
    const program = scenario("lru").build(cfg);
    for (const seed of [1, 7, 99]) assert.deepEqual(replay(program, orderOf("lru", cfg, seed)).end(), play(program, seed).end());
  });

  it("keeps two threads out of one lock, and lets one enter twice", () => {
    const p = two(function* () {
      yield { k: "lock", l: "m", line: "a" };
      yield { k: "lock", l: "m", line: "a" };
      yield { k: "unlock", l: "m", line: "a" };
      yield { k: "unlock", l: "m", line: "a" };
    });
    const m = new Machine(p);
    m.step({ t: 0 });
    assert.deepEqual(m.options(), [{ t: 0 }]);
    assert.equal(m.view()[1].status, "blocked");
    assert.match(m.view()[1].why!, /held by A/);
    for (const o of [m, play(p, 3)]) while (!o.done) o.step(o.options()[0]);
    assert.equal(m.end().stuck, false);
  });

  it("shows a plain write late, and a volatile one with everything before it", () => {
    const p = (volatile: string[]): Program => ({
      code: [],
      vars: { x: 0, y: 0 },
      weak: true,
      volatile,
      threads: [
        {
          name: "Writer",
          *body() {
            yield { k: "write", v: "x", x: 1, line: "a" };
            yield { k: "write", v: "y", x: 1, line: "a" };
          },
        },
        {
          name: "Reader",
          *body(t) {
            t.locals.y = yield { k: "read", v: "y", line: "a" };
            t.locals.x = yield { k: "read", v: "x", line: "a" };
          },
        },
      ],
      check: (e) => (e.locals[1].y === 1 && e.locals[1].x === 0 ? { type: "half", text: "" } : null),
    });
    assert.ok(explore(p([]), 1000).bad.length > 0);
    const safe = explore(p(["y"]), 1000);
    assert.deepEqual([safe.complete, safe.bad.length], [true, 0]);
  });

  it("every order ends", () => {
    for (const s of SCENARIOS) for (let seed = 1; seed <= 60; seed++) assert.ok(play(s.build(startCfg(s)), seed).steps <= 400);
  });
});
