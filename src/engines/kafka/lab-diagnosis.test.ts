import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CHALLENGES, ClusterLab } from "./cluster-lab.ts";
import { diagnoseKafka, type KafkaFix } from "./lab-diagnosis.ts";

function makeRandom(seed = 42): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function run(lab: ClusterLab, seconds: number, dt = 1 / 30): void {
  for (let i = 0, n = Math.round(seconds / dt); i < n; i++) lab.update(dt);
}

/** Does what the diagnosis says, the way a player pressing "Fix it here" and then the lit setting would. */
function apply(lab: ClusterLab, fix: KafkaFix): void {
  const a = fix.action;
  if (a) {
    if (a.kind === "kill-broker") lab.killBroker(a.id);
    else if (a.kind === "restart-broker") lab.restartBroker(a.id);
    else if (a.kind === "add-consumer") lab.addConsumer(a.group);
    else if (a.kind === "add-partition") lab.addPartition(a.topic);
    else lab.restartChallenge();
    return;
  }
  const t = fix.target;
  if (!t || !fix.set) return;
  if (t.kind === "producer") lab.setProducer(t.id, { acks: fix.set.acks, keys: fix.set.keys });
  else if (t.kind === "topic" && fix.set.minIsr) lab.setMinIsr(t.name, fix.set.minIsr);
  else if (t.kind === "new-group" && fix.set.reset) lab.createGroup({ name: "analytics", topic: "orders", consumers: 3, rate: 2, reset: fix.set.reset });
}

/** Follow the diagnosis every few seconds until the challenge is won or time runs out. */
function followDiagnosis(id: string, seed: number): boolean {
  const lab = new ClusterLab({ random: makeRandom(seed) });
  lab.startChallenge(id);
  for (let s = 0; s < 120; s += 3) {
    run(lab, 3);
    const snap = lab.snapshot();
    if (snap.challenge?.won) return true;
    const d = diagnoseKafka(snap);
    if (d.fix) apply(lab, d.fix);
  }
  return Boolean(lab.snapshot().challenge?.won);
}

describe("Kafka lab diagnosis", () => {
  for (const c of CHALLENGES) {
    it(`following the diagnosis wins "${c.title}"`, () => {
      assert.ok([1, 2, 3].every((seed) => followDiagnosis(c.id, seed)), `${c.id} not won on every seed`);
    });
  }

  it("calls the starter cluster healthy except for nothing", () => {
    const lab = new ClusterLab({ random: makeRandom(4) });
    run(lab, 5);
    const d = diagnoseKafka(lab.snapshot());
    assert.equal(d.level, "ok");
    assert.equal(d.fix, null);
  });

  it("idle consumers: adding consumers never wins, and the box says why", () => {
    const lab = new ClusterLab({ random: makeRandom(5) });
    lab.startChallenge("idle");
    run(lab, 3);
    const d = diagnoseKafka(lab.snapshot());
    assert.match(d.title, /idle/);
    assert.equal(d.fix?.action?.kind, "add-partition");
    for (let i = 0; i < 4; i++) lab.addConsumer("fulfilment");
    run(lab, 15);
    assert.equal(lab.snapshot().challenge?.won, false);
  });

  it("replay: a new group from the latest offset doesn't count, from the earliest does", () => {
    const lab = new ClusterLab({ random: makeRandom(6) });
    lab.startChallenge("replay");
    assert.ok(lab.snapshot().topics[0].partitions.reduce((a, p) => a + p.hw, 0) >= 50, "history exists");
    lab.createGroup({ name: "tail", topic: "orders", consumers: 3, rate: 2, reset: "latest" });
    run(lab, 10);
    assert.equal(lab.snapshot().challenge?.won, false);
    assert.match(diagnoseKafka(lab.snapshot()).title, /skipped the history/);
    lab.createGroup({ name: "analytics", topic: "orders", consumers: 3, rate: 2, reset: "earliest" });
    run(lab, 10);
    assert.equal(lab.snapshot().challenge?.won, true);
  });

  it("a running challenge's traffic can't be turned down", () => {
    const lab = new ClusterLab({ random: makeRandom(7) });
    lab.startChallenge("blackfriday");
    const id = lab.snapshot().producers[0].id;
    lab.setProducer(id, { rate: 1 });
    lab.setGroupRate("fulfilment", 10);
    const s = lab.snapshot();
    assert.equal(s.producers[0].rate, 6);
    assert.equal(s.groups[0].rate, 2);
  });

  it("doesn't call a group broken while it waits for its first assignment", () => {
    for (const c of CHALLENGES) {
      const lab = new ClusterLab({ random: makeRandom(9) });
      lab.startChallenge(c.id);
      const d = diagnoseKafka(lab.snapshot());
      assert.doesNotMatch(d.title, /Nobody reads (?!the)/, c.id);
      assert.notEqual(d.fix?.action?.kind, "add-consumer", c.id);
    }
  });

  it("says so when every consumer of a group is gone", () => {
    const lab = new ClusterLab({ random: makeRandom(10) });
    run(lab, 3);
    const g = lab.snapshot().groups[0];
    for (const m of g.members) lab.toggleConsumer(g.name, m.id);
    run(lab, 12);
    const d = diagnoseKafka(lab.snapshot());
    assert.match(d.title, /Nobody reads orders/);
    assert.equal(d.fix?.action?.kind, "add-consumer");
  });

  it("a hot key is blamed on the key, not on too few consumers", () => {
    const lab = new ClusterLab({ random: makeRandom(8) });
    lab.startChallenge("hotkey");
    run(lab, 3);
    const d = diagnoseKafka(lab.snapshot());
    assert.equal(d.fix?.focus, "keys");
  });
});
