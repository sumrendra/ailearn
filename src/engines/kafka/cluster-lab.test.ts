import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { CHALLENGES, ClusterLab, SCENARIOS } from "./cluster-lab.ts";

function makeRandom(seed = 42): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function run(lab: ClusterLab, seconds: number, dt = 1 / 60): void {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    lab.update(dt);
  }
}

describe("ClusterLab", () => {
  it("loads starter scenario with 3 brokers, orders topic, and keeps lag small over 5s", () => {
    const lab = new ClusterLab({ random: makeRandom(1) });
    lab.load("starter");

    const initial = lab.snapshot();
    assert.equal(initial.brokers.length, 3);
    assert.deepEqual(
      initial.brokers.map(b => ({ id: b.id, up: b.up, slow: b.slow, leads: b.leads })),
      [
        { id: 1, up: true, slow: false, leads: 1 },
        { id: 2, up: true, slow: false, leads: 1 },
        { id: 3, up: true, slow: false, leads: 1 },
      ],
    );

    assert.equal(initial.topics.length, 1);
    const orders = initial.topics[0];
    assert.equal(orders.name, "orders");
    assert.equal(orders.rf, 3);
    assert.equal(orders.minIsr, 2);
    assert.equal(orders.partitions.length, 3);
    assert.deepEqual(
      orders.partitions.map(p => p.leader),
      [1, 2, 3],
    );

    run(lab, 5);
    const after = lab.snapshot();
    assert.ok(after.producers[0].stats.acked > 0, "expected producer acks after 5s");
    assert.equal(after.producers[0].stats.lost, 0);
    assert.equal(after.producers[0].stats.rejected, 0);
    assert.ok(after.groups[0].lag <= 5, `expected small group lag, got ${after.groups[0].lag}`);
  });

  it("exposes scenarios and challenges matching expected definitions", () => {
    assert.deepEqual(
      SCENARIOS.map(s => s.id),
      ["starter", "empty"],
    );
    assert.deepEqual(
      CHALLENGES.map(c => c.id),
      ["blackfriday", "lose", "failsafe", "twodown", "hotkey", "idle", "replay"],
    );

    const lab = new ClusterLab({ random: makeRandom(2) });
    lab.load("empty");
    const snap = lab.snapshot();
    assert.equal(snap.brokers.length, 3);
    assert.equal(snap.topics.length, 0);
    assert.equal(snap.producers.length, 0);
    assert.equal(snap.groups.length, 0);
    assert.equal(snap.challenge, null);
  });

  it("solves challenge: blackfriday with 3 extra partitions and 3 extra consumers, fails with 2 extra consumers", () => {
    const failLab = new ClusterLab({ random: makeRandom(10) });
    failLab.startChallenge("blackfriday");
    assert.equal(failLab.addPartition("orders"), null);
    assert.equal(failLab.addPartition("orders"), null);
    assert.equal(failLab.addPartition("orders"), null);
    failLab.addConsumer("fulfilment");
    failLab.addConsumer("fulfilment");
    run(failLab, 15);
    assert.equal(failLab.snapshot().challenge?.won, false);

    const winLab = new ClusterLab({ random: makeRandom(10) });
    winLab.startChallenge("blackfriday");
    assert.equal(winLab.addPartition("orders"), null);
    assert.equal(winLab.addPartition("orders"), null);
    assert.equal(winLab.addPartition("orders"), null);
    winLab.addConsumer("fulfilment");
    winLab.addConsumer("fulfilment");
    winLab.addConsumer("fulfilment");
    run(winLab, 15);
    const snap = winLab.snapshot();
    assert.equal(snap.challenge?.won, true);
    assert.ok(snap.completed.includes("blackfriday"));
  });

  it("solves challenge: lose via acks=1 and killing a leader", () => {
    const lab = new ClusterLab({ random: makeRandom(11) });
    lab.startChallenge("lose");
    const prodId = lab.snapshot().producers[0].id;
    lab.setProducer(prodId, { acks: "1" });

    let won = false;
    for (let attempt = 0; attempt < 10 && !won; attempt++) {
      run(lab, 0.35);
      const leaderBroker = lab.snapshot().brokers.find(b => b.up && b.leads > 0);
      assert.ok(leaderBroker, "expected an up leader broker");
      lab.killBroker(leaderBroker.id);
      run(lab, 1.1);
      won = lab.snapshot().challenge?.won === true;
      if (!won) {
        lab.restartBroker(leaderBroker.id);
        run(lab, 1.0);
      }
    }

    const snap = lab.snapshot();
    assert.equal(won, true);
    assert.ok(snap.producers[0].stats.lost > 0);
    assert.ok(snap.completed.includes("lose"));
  });

  it("solves challenge: failsafe when acks=all before killing a broker, and reports failMsg if lost", () => {
    const failLab = new ClusterLab({ random: makeRandom(12) });
    failLab.startChallenge("failsafe");
    run(failLab, 0.35);
    failLab.killBroker(1);
    run(failLab, 1.1);
    assert.ok(
      failLab.snapshot().challenge?.failMsg !== null,
      "expected failMsg when writes are lost with acks=1",
    );

    const lab = new ClusterLab({ random: makeRandom(12) });
    lab.startChallenge("failsafe");
    const prodId = lab.snapshot().producers[0].id;
    lab.setProducer(prodId, { acks: "all" });
    lab.killBroker(1);
    run(lab, 12);
    const snap = lab.snapshot();
    assert.equal(snap.challenge?.won, true);
    assert.equal(snap.challenge?.failMsg, null);
    assert.equal(snap.producers[0].stats.lost, 0);
    assert.ok(snap.completed.includes("failsafe"));
  });

  it("solves challenge: twodown with minIsr=2 and two brokers down", () => {
    const lab = new ClusterLab({ random: makeRandom(13) });
    lab.startChallenge("twodown");
    lab.setMinIsr("orders", 2);
    lab.killBroker(1);
    lab.killBroker(2);
    run(lab, 2);
    const snap = lab.snapshot();
    assert.equal(snap.challenge?.won, true);
    assert.ok(snap.producers[0].stats.rejected > 0);
    assert.ok(snap.completed.includes("twodown"));
  });

  it("solves challenge: hotkey by switching producer keys to spread", () => {
    const lab = new ClusterLab({ random: makeRandom(14) });
    lab.startChallenge("hotkey");
    const prodId = lab.snapshot().producers[0].id;
    lab.setProducer(prodId, { keys: "spread" });
    run(lab, 15);
    const snap = lab.snapshot();
    assert.equal(snap.challenge?.won, true);
    assert.ok(snap.completed.includes("hotkey"));
  });

  it("handles leader election, offline partition when all replicas die, and recovery from last ISR only", () => {
    const lab = new ClusterLab({ random: makeRandom(20) });
    lab.drainEvents();

    // Kill follower 2 first so it falls out of orders-0's ISR before leader 1 dies.
    lab.killBroker(2);
    run(lab, 1.1);
    let evs = lab.drainEvents();
    assert.ok(evs.some(e => e.msg.includes("Broker 2 went down") && e.level === "bad"));
    assert.ok(evs.some(e => e.msg.includes("orders-1: broker") && e.msg.includes("is the new leader")));

    // Kill broker 3, leaving only broker 1 in orders-0's ISR.
    lab.killBroker(3);
    run(lab, 1.1);
    lab.drainEvents();

    // Kill broker 1 (last in-sync replica for orders-0).
    lab.killBroker(1);
    let snap = lab.snapshot();
    assert.equal(snap.topics[0].partitions[0].leader, null);
    assert.equal(snap.topics[0].partitions[0].electing, true);

    run(lab, 1.1);
    snap = lab.snapshot();
    assert.equal(snap.topics[0].partitions[0].offline, true);
    assert.equal(snap.topics[0].partitions[0].electing, false);
    evs = lab.drainEvents();
    assert.ok(evs.some(e => e.msg.includes("orders-0 is OFFLINE")));

    // Broker 2 was NOT in orders-0's lastIsr ([1]), so restarting it leaves orders-0 offline.
    lab.restartBroker(2);
    assert.equal(lab.snapshot().topics[0].partitions[0].offline, true);

    // Broker 1 WAS in orders-0's lastIsr, so restarting it brings orders-0 back online.
    lab.restartBroker(1);
    snap = lab.snapshot();
    assert.equal(snap.topics[0].partitions[0].offline, false);
    assert.equal(snap.topics[0].partitions[0].leader, 1);
    evs = lab.drainEvents();
    assert.ok(evs.some(e => e.msg.includes("orders-0 is back online with broker 1 as leader")));
  });

  it("refuses duplicate topic or excessive RF, and logs key-remapping warning on addPartition", () => {
    const lab = new ClusterLab({ random: makeRandom(30) });
    lab.drainEvents();

    const dupErr = lab.createTopic({ name: "orders", partitions: 1, rf: 1, minIsr: 1 });
    assert.equal(dupErr, "A topic called orders already exists.");

    const rfErr = lab.createTopic({ name: "payments", partitions: 2, rf: 4, minIsr: 2 });
    assert.equal(rfErr, "Replication factor 4 needs at least 4 running brokers (you have 3).");

    const addErr = lab.addPartition("orders");
    assert.equal(addErr, null);
    const evs = lab.drainEvents();
    assert.ok(
      evs.some(
        e =>
          e.level === "warn" &&
          e.msg.includes("orders now has 4 partitions. hash(key) % 4 changed"),
      ),
    );
  });

  it("rebalances consumer groups for ~1.5s round-robin and leaves excess consumers idle", () => {
    const lab = new ClusterLab({ random: makeRandom(40) });
    run(lab, 0.1);
    lab.drainEvents();

    // orders has 3 partitions, starter group has 3 consumers -> add 2 more (5 total).
    lab.addConsumer("fulfilment");
    lab.addConsumer("fulfilment");

    run(lab, 0.5);
    const mid = lab.snapshot();
    assert.equal(mid.groups[0].rebalancing, true);
    assert.ok(mid.groups[0].members.every(m => m.assigned.length === 0));

    run(lab, 1.2);
    const after = lab.snapshot();
    assert.equal(after.groups[0].rebalancing, false);
    assert.deepEqual(
      after.groups[0].members.map(m => ({ id: m.id, assigned: m.assigned })),
      [
        { id: "C1", assigned: [0] },
        { id: "C2", assigned: [1] },
        { id: "C3", assigned: [2] },
        { id: "C4", assigned: [] },
        { id: "C5", assigned: [] },
      ],
    );

    const evs = lab.drainEvents();
    assert.ok(evs.some(e => e.msg.includes("is rebalancing")));
    assert.ok(evs.some(e => e.msg.includes("C4, C5 idle (more consumers than partitions).")));
  });

  it("starts earliest consumer groups with lag equal to sum of HWs and latest with lag 0", () => {
    const lab = new ClusterLab({ random: makeRandom(50) });
    run(lab, 4);

    const snap = lab.snapshot();
    const totalHw = snap.topics[0].partitions.reduce((sum, p) => sum + p.hw, 0);
    assert.ok(totalHw > 0, "expected positive high watermark after 4s");

    assert.equal(
      lab.createGroup({ name: "replay", topic: "orders", consumers: 2, rate: 2, reset: "earliest" }),
      null,
    );
    assert.equal(
      lab.createGroup({ name: "tail", topic: "orders", consumers: 2, rate: 2, reset: "latest" }),
      null,
    );

    const afterCreate = lab.snapshot();
    const replay = afterCreate.groups.find(g => g.name === "replay");
    const tail = afterCreate.groups.find(g => g.name === "tail");
    assert.equal(replay?.lag, totalHw);
    assert.equal(tail?.lag, 0);
  });

  it("returns deep-copied snapshots and stable structureKey during steady traffic", () => {
    const lab = new ClusterLab({ random: makeRandom(60) });
    run(lab, 0.1);
    const keyBefore = lab.structureKey();

    const s1 = lab.snapshot();
    s1.brokers[0].up = false;
    s1.topics[0].partitions[0].replicas.push(99);
    s1.topics[0].partitions[0].leo[1] = 99999;
    s1.producers[0].stats.acked = 99999;
    s1.groups[0].members[0].assigned.push(99);
    s1.completed.push("fake");

    run(lab, 3);
    const keyAfter = lab.structureKey();
    assert.equal(keyAfter, keyBefore);

    const s2 = lab.snapshot();
    assert.equal(s2.brokers[0].up, true);
    assert.equal(s2.topics[0].partitions[0].replicas.length, 3);
    assert.notEqual(s2.topics[0].partitions[0].leo[1], 99999);
    assert.notEqual(s2.producers[0].stats.acked, 99999);
    assert.deepEqual(s2.groups[0].members[0].assigned, [0]);
    assert.deepEqual(s2.completed, []);
  });

  it("drains log events and flow events once in FIFO order", () => {
    const lab = new ClusterLab({ random: makeRandom(70) });
    const initEvents = lab.drainEvents();
    assert.equal(initEvents.length, 1);
    assert.equal(initEvents[0].msg, "Loaded: Starter cluster");
    assert.equal(initEvents[0].level, "info");
    assert.deepEqual(lab.drainEvents(), []);

    run(lab, 2);
    const flows = lab.drainFlows();
    assert.ok(flows.length > 0, "expected flow events while traffic runs");
    assert.ok(flows.some(f => f.from.startsWith("prod:") && f.to.startsWith("rep:orders:")));
    assert.ok(flows.some(f => f.from.startsWith("rep:orders:") && f.to.startsWith("cons:fulfilment:")));
    assert.deepEqual(lab.drainFlows(), []);
  });

  it("does not contain Math.random anywhere in cluster-lab.ts", () => {
    const dir = dirname(fileURLToPath(import.meta.url));
    const src = readFileSync(join(dir, "cluster-lab.ts"), "utf8");
    assert.equal(src.includes("Math.random"), false);
  });

  it("preserves lost/retried write accounting if a killed leader restarts before election finishes", () => {
    const lab = new ClusterLab({ random: makeRandom(80) });
    const prodId = lab.snapshot().producers[0].id;
    lab.setProducer(prodId, { acks: "1", rate: 15 });
    run(lab, 0.35);

    const leaderId = lab.snapshot().topics[0].partitions[0].leader;
    assert.ok(leaderId !== null);
    lab.killBroker(leaderId);
    // Restart the killed leader before ELECTION (1.0s) expires.
    run(lab, 0.2);
    lab.restartBroker(leaderId);
    run(lab, 1.0);

    const snap = lab.snapshot();
    assert.ok(snap.producers[0].stats.lost > 0, "expected lost acks=1 writes to be accounted");
  });

  it("updates structureKey when minIsr changes", () => {
    const lab = new ClusterLab({ random: makeRandom(90) });
    const before = lab.structureKey();
    lab.setMinIsr("orders", 1);
    const after = lab.structureKey();
    assert.notEqual(after, before);
  });

  it("refuses removeBroker when hosting replicas and allows removing an empty broker", () => {
    const lab = new ClusterLab({ random: makeRandom(100) });
    assert.ok(lab.removeBroker(1) !== null);
    assert.equal(lab.addBroker(), null);
    assert.equal(lab.removeBroker(4), null);
    assert.equal(lab.snapshot().brokers.length, 3);

    // Enforces 6-broker cap and logs warning
    assert.equal(lab.addBroker(), null);
    assert.equal(lab.addBroker(), null);
    assert.equal(lab.addBroker(), null);
    lab.drainEvents();
    const limitErr = lab.addBroker();
    assert.equal(limitErr, "A 6-broker limit keeps the lab readable.");
    assert.equal(lab.drainEvents()[0].level, "warn");
  });

  it("validates partition and rf bounds in createTopic", () => {
    const lab = new ClusterLab({ random: makeRandom(110) });
    assert.ok(lab.createTopic({ name: "bad0", partitions: 0, rf: 1, minIsr: 1 }) !== null);
    assert.ok(lab.createTopic({ name: "bad13", partitions: 13, rf: 1, minIsr: 1 }) !== null);
    assert.ok(lab.createTopic({ name: "badrf", partitions: 1, rf: 0, minIsr: 1 }) !== null);
  });

  it("handles slow brokers falling out and rejoining ISR, rejection log throttle, and challenge lifecycle", () => {
    const lab = new ClusterLab({ random: makeRandom(120) });
    lab.drainEvents();
    lab.toggleSlow(2);
    run(lab, 4.5);
    let evs = lab.drainEvents();
    assert.ok(evs.some(e => e.msg.includes("fell out of the ISR")));

    lab.toggleSlow(2);
    run(lab, 3);
    evs = lab.drainEvents();
    assert.ok(evs.some(e => e.msg.includes("caught up and rejoined the ISR")));

    // Rejection log throttle: multiple rejections within 4s produce only 1 warning per partition-check window
    lab.setMinIsr("orders", 3);
    lab.killBroker(2);
    lab.drainEvents();
    run(lab, 2);
    const rejLogs = lab
      .drainEvents()
      .filter(e => e.msg.includes("write rejected, NotEnoughReplicas"));
    assert.equal(rejLogs.length, 1);

    // Challenge restart & stop lifecycle
    lab.startChallenge("twodown");
    lab.setMinIsr("orders", 2);
    lab.restartChallenge();
    assert.equal(lab.snapshot().topics[0].minIsr, 1);
    lab.stopChallenge();
    assert.equal(lab.snapshot().challenge, null);
  });
});
