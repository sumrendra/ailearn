import assert from "node:assert/strict";
import { test } from "node:test";
import { SAFE } from "./lab.ts";
import { BINS, DEFAULT_CONFIG, DEFAULT_FAULTS, DURATION_S, NO_FAULTS, OUTAGE, PARTITIONS, accepts, diagnose, simulate, type Faults, type PipeConfig } from "./sim.ts";

const run = (c: Partial<PipeConfig> = {}, f: Partial<Faults> = {}) => simulate({ ...SAFE, ...c }, { ...NO_FAULTS, ...f });

test("a careful consumer on a quiet day books everything once, in time", () => {
  const r = run();
  assert.equal(r.metrics.ok, 1);
  assert.equal(r.metrics.rebalances, 0);
  assert.equal(r.bins.length, BINS);
  assert.equal(r.bins.reduce((a, b) => a + b.ok + b.bad, 0), r.payments.length);
});

test("the same payments arrive under every configuration, and offsets count up in each partition", () => {
  const a = run().payments;
  const b = run({ consumers: 24, mode: "share" }).payments;
  assert.deepEqual(a.map((p) => [p.at, p.account, p.amount]), b.map((p) => [p.at, p.account, p.amount]));
  for (let i = 0; i < PARTITIONS; i++) assert.deepEqual(a.filter((p) => p.partition === i).map((p) => p.offset), a.filter((p) => p.partition === i).map((_, k) => k));
});

test("commit before the work loses payments in a crash, commit after repeats them, IDs make repeats harmless", () => {
  const f = { rate: 8.5, dbMs: 300, crash: true };
  const c = { consumers: 3, pollRecords: 500 } as const;
  const before = run({ ...c, commit: "before", dedup: false }, f).metrics;
  const after = run({ ...c, dedup: false }, f).metrics;
  const both = run(c, f).metrics;
  assert.ok(before.lost > 0 && before.twice === 0);
  assert.ok(after.lost === 0 && after.twice > 0);
  assert.ok(both.lost === 0 && both.twice === 0);
});

test("a poll that takes longer than the limit gets the instance thrown out, and its offset never moves", () => {
  const f = { rate: 3, partnerMs: 800, backlog: 2700 };
  const slow = run({ pollRecords: 500, staticId: false }, f);
  assert.ok(slow.metrics.kicks > 0 && slow.metrics.lagEnd > 2700);
  assert.ok(slow.payments.some((p) => p.tries > 1 && p.copies === 1), "worked on again, booked once");
  assert.equal(run({}, f).metrics.kicks, 0);
  assert.equal(run({ pollRecords: 500, pollInterval: 15 }, f).metrics.kicks, 0);
});

test("the classic protocol stops everybody, the others don’t, and fixed IDs avoid the rebalance", () => {
  const f = { rate: 10, dbMs: 400, release: true };
  const eager = run({ assign: "eager", staticId: false }, f).metrics;
  assert.equal(eager.rebalances, 12, "six leave, six join");
  assert.ok(eager.stopped > 30);
  for (const assign of ["cooperative", "new"] as const) {
    const m = run({ assign, staticId: false }, f).metrics;
    assert.equal(m.rebalances, 12);
    assert.ok(m.stopped === 0 && m.p99 < eager.p99 / 2);
  }
  assert.equal(run({ assign: "eager" }, f).metrics.rebalances, 0);
});

test("a partition has one reader: more instances than partitions change nothing, a share group uses them all", () => {
  const f = { rate: 12, dbMs: 0, partnerMs: 1500, job: "mail" as const };
  assert.equal(run({}, f).metrics.lagEnd, run({ consumers: 24 }, f).metrics.lagEnd);
  assert.ok(run({ mode: "share", consumers: 24 }, f).metrics.ok > 0.999);
  assert.ok(run({ mode: "share", consumers: 24 }, { ...f, job: "ledger" }).metrics.disorder > 0, "but it keeps no order");
});

test("a bad record blocks its partition for ever, is lost, or is set aside", () => {
  const stuck = run({ bad: "stuck" }, { poison: true });
  const bad = stuck.payments.filter((p) => p.bad);
  assert.equal(bad.length, 2);
  for (const b of bad) assert.ok(stuck.payments.filter((p) => p.partition === b.partition && p.offset > b.offset).every((p) => p.doneAt === null));
  assert.equal(run({ bad: "log" }, { poison: true }).metrics.lost, 2);
  const dlt = run({}, { poison: true });
  assert.ok(dlt.metrics.ok === 1 && dlt.payments.filter((p) => p.end === "parked").length === 2);
});

test("ten tries at once lose an outage, waiting survives it, a retry topic mixes up the order", () => {
  const f = { outage: true };
  const ten = run({ retry: "ten", bad: "log" }, f);
  assert.ok(ten.metrics.lost > 1000);
  assert.ok(ten.payments.filter((p) => p.end === "lost").every((p) => p.at < OUTAGE.to));
  assert.equal(run({}, f).metrics.ok, 1);
  const topic = run({ retry: "topic" }, f).metrics;
  assert.ok(topic.lost === 0 && topic.disorder > 0);
});

test("exactly once needs the transaction and a reader that respects it", () => {
  const f = { rate: 8.5, dbMs: 300, crash: true, job: "fees" as const };
  const c = { consumers: 3, pollRecords: 500 } as const;
  for (const [output, reader, clean] of [["plain", "uncommitted", false], ["plain", "committed", false], ["tx", "uncommitted", false], ["tx", "committed", true]] as const) assert.equal(run({ ...c, output, reader }, f).metrics.twice === 0, clean, `${output} ${reader}`);
  assert.ok(run({ ...c, dedup: false, output: "tx" }, { ...f, job: "ledger" }).metrics.twice > 0, "a Kafka transaction doesn’t cover the ledger");
});

test("BACKWARD lets a required field go, FORWARD and FULL don’t", () => {
  assert.deepEqual((["backward", "forward", "full"] as const).map((c) => accepts(c, "replace")), [true, false, false]);
  assert.ok(accepts("full", "add"));
  assert.ok(run({ compat: "backward" }, { schema: true }).metrics.parked > 1000);
  const refused = run({}, { schema: true });
  assert.ok(refused.refused && refused.metrics.ok === 1);
});

test("what instances did covers the whole time without holes", () => {
  for (const c of [{}, DEFAULT_CONFIG]) for (const list of run(c, DEFAULT_FAULTS).instances) {
    assert.equal(list[0].from, 0);
    assert.equal(list[list.length - 1].to, DURATION_S);
    for (let i = 1; i < list.length; i++) assert.equal(list[i].from, list[i - 1].to);
  }
});

test("every payment ends in one way, and every incident has advice in plain words", () => {
  const configs: Array<Partial<PipeConfig>> = [DEFAULT_CONFIG, {}, { commit: "before" }, { assign: "eager", staticId: false }, { mode: "share" }, { mode: "share", consumers: 24, retry: "topic" }, { retry: "ten", bad: "log" }, { retry: "topic" }, { write: "batch" }, { write: "batch", commit: "before", bad: "stuck" }, { consumers: 12, assign: "cooperative", staticId: false }, { pollRecords: 500, assign: "eager" }];
  const faults: Array<Partial<Faults>> = [DEFAULT_FAULTS, { ...DEFAULT_FAULTS, partnerMs: 800 }, { ...DEFAULT_FAULTS, job: "fees" }, { ...DEFAULT_FAULTS, job: "mail", backlog: 1000 }, { rate: 30 }];
  for (const c of configs) for (const f of faults) {
    const r = run(c, f);
    const cfg = { ...SAFE, ...c };
    const seen = new Set<string>();
    for (const p of r.payments) {
      if (p.end === "booked") assert.ok(p.doneAt !== null && p.doneAt >= p.at && p.copies >= 1);
      else assert.equal(p.doneAt, null, p.end);
      if (p.incidents.some((i) => i.type === "lost")) assert.equal(p.end, "lost");
      for (const i of p.incidents) {
        if (seen.has(i.cause + i.type)) continue;
        seen.add(i.cause + i.type);
        const d = diagnose(i, cfg, { ...NO_FAULTS, ...f });
        assert.ok(d.problem.length > 20 && d.fix.length > 10, i.cause);
        assert.ok(i.detail && !/undefined|NaN/.test(i.detail + d.problem + d.fix), i.detail);
      }
    }
  }
});
