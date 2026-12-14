import { test } from "node:test";
import assert from "node:assert/strict";
import { ReplicationEngine } from "./replication.ts";
import type { Theme } from "../types.ts";

const THEME: Theme = {
  ink: "#111827",
  muted: "#6b7280",
  line: "#d1d5db",
  lane: "#f3f4f6",
  surface: "#ffffff",
  accent: "#2563eb",
  accent2: "#ea580c",
  accentSoft: "#dbeafe",
  warn: "#d97706",
  bad: "#dc2626",
  ok: "#16a34a",
};

function run(engine: ReplicationEngine, seconds: number, dt = 1 / 60): void {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    engine.update(dt);
  }
}

test("1. healthy cluster (acks=all, default rate): acked > 0, lost === 0, full ISR, leader 0", () => {
  const engine = new ReplicationEngine();
  run(engine, 10);

  assert.ok(engine.stats.acked > 0, `expected acked > 0, got ${engine.stats.acked}`);
  assert.equal(engine.stats.lost, 0);
  assert.deepEqual([...engine.isr].sort((a, b) => a - b), [0, 1, 2]);
  assert.equal(engine.leader, 0);
  assert.equal(engine.offline, false);
  assert.equal(engine.electing, false);
});

test("2. acks=1, rate=3, killLeader=true: loses acked writes on failover and elects new leader", () => {
  const engine = new ReplicationEngine();
  engine.setState({ acks: "1", rate: 3, killLeader: true });
  run(engine, 5);

  assert.ok(engine.stats.lost >= 1, `expected lost >= 1, got ${engine.stats.lost}`);
  assert.notEqual(engine.leader, 0);
  assert.notEqual(engine.leader, null);
  assert.match(engine.render(THEME), /acked &amp; lost/);
});

test("3. acks=all, rate=3, killLeader=true: zero loss and acked keeps increasing after election", () => {
  const engine = new ReplicationEngine();
  engine.setState({ acks: "all", rate: 3, killLeader: true });

  // Leader is killed at 1.8 s and election finishes 1.1 s later (2.9 s total).
  run(engine, 3);
  assert.equal(engine.electing, false);
  assert.notEqual(engine.leader, 0);
  assert.notEqual(engine.leader, null);
  assert.equal(engine.stats.lost, 0);
  const ackedAfterElection = engine.stats.acked;

  run(engine, 2);
  assert.equal(engine.stats.lost, 0);
  assert.ok(
    engine.stats.acked > ackedAfterElection,
    `expected acked to grow after election (${ackedAfterElection} -> ${engine.stats.acked})`,
  );
  assert.ok(engine.stats.retried > 0, "expected unacked writes from old leader to be retried");
});

test("4. slow follower (slow=2): drops out of ISR within 4 s while acked keeps increasing", () => {
  const engine = new ReplicationEngine();
  engine.setState({ slow: 2 });
  run(engine, 4);

  assert.equal(engine.isr.has(2), false);
  assert.deepEqual([...engine.isr].sort((a, b) => a - b), [0, 1]);
  const ackedAt4s = engine.stats.acked;

  run(engine, 2);
  assert.ok(
    engine.stats.acked > ackedAt4s,
    `expected acked to increase with acks=all (${ackedAt4s} -> ${engine.stats.acked})`,
  );
});

test("5. acks=all, minIsr=2, slow=2, down=[1]: rejects writes with zero loss after 4 s", () => {
  const engine = new ReplicationEngine();
  engine.setState({ acks: "all", minIsr: 2, slow: 2, down: [1] });
  run(engine, 4);

  assert.ok(engine.stats.rejected > 0, `expected rejected > 0, got ${engine.stats.rejected}`);
  assert.equal(engine.stats.lost, 0);
});

test("6. kill(1) then restart(1) on a healthy cluster: broker 1 rejoins ISR within 3 s", () => {
  const engine = new ReplicationEngine();
  run(engine, 1);

  engine.kill(1);
  assert.equal(engine.isr.has(1), false);
  assert.equal(engine.brokers[1].up, false);

  run(engine, 1.5);
  engine.restart(1);
  assert.equal(engine.brokers[1].up, true);

  run(engine, 3);
  assert.equal(engine.isr.has(1), true);
});

test("7. killing all three brokers in turn ends offline with offline caption", () => {
  const engine = new ReplicationEngine();

  engine.kill(0);
  run(engine, 1.5);
  assert.equal(engine.leader, 1);

  engine.kill(1);
  run(engine, 1.5);
  assert.equal(engine.leader, 2);

  engine.kill(2);
  run(engine, 1.5);

  assert.equal(engine.offline, true);
  assert.equal(engine.leader, null);
  assert.match(engine.describe(), /partition is offline/i);
});

test("8. setState({}) resets stats to zeros and restores ISR to {0, 1, 2}", () => {
  const engine = new ReplicationEngine();
  engine.setState({ acks: "1", rate: 3, killLeader: true });
  run(engine, 5);
  assert.ok(engine.stats.sent > 0);
  assert.ok(engine.stats.lost > 0);

  engine.setState({});
  assert.deepEqual(engine.stats, { sent: 0, acked: 0, lost: 0, rejected: 0, retried: 0 });
  assert.deepEqual([...engine.isr].sort((a, b) => a - b), [0, 1, 2]);
  assert.equal(engine.leader, 0);
  assert.equal(engine.highWatermark, 9);
  assert.equal(engine.offline, false);
  assert.equal(engine.electing, false);
  assert.equal(engine.brokers.every(b => b.up && b.log.length === 9), true);
});

test("9. render(theme) contains high watermark and three Broker labels, and is pure", () => {
  const engine = new ReplicationEngine();
  run(engine, 1);

  const first = engine.render(THEME);
  const second = engine.render(THEME);

  assert.equal(first, second);
  assert.ok(first.includes("high watermark"));
  assert.ok(first.includes("Broker 1"));
  assert.ok(first.includes("Broker 2"));
  assert.ok(first.includes("Broker 3"));
  assert.equal(engine.viewBox, "0 0 720 330");
});

test("10. describe() mentions 'Broker 1 leads' on a fresh engine", () => {
  const engine = new ReplicationEngine();
  assert.ok(engine.describe().includes("Broker 1 leads"));
});

test("configure() updates settings without resetting cluster state or stats", () => {
  const engine = new ReplicationEngine();
  run(engine, 2);
  const logLenBefore = engine.brokers[0].log.length;
  const ackedBefore = engine.stats.acked;

  engine.configure({ acks: "1", rate: 4, minIsr: 2, slow: 1 });
  assert.equal(engine.brokers[0].log.length, logLenBefore);
  assert.equal(engine.stats.acked, ackedBefore);

  run(engine, 4);
  assert.equal(engine.isr.has(1), false);
  assert.ok(engine.stats.acked > ackedBefore);
});

test("headless highWatermark stays accurate without calling render() and pending drains after offline recovery", () => {
  const engine = new ReplicationEngine();
  engine.setState({ acks: "all", down: [0, 1, 2] });
  assert.equal(engine.offline, true);
  assert.equal(engine.highWatermark, 9);

  run(engine, 2.5);
  assert.ok(engine.stats.sent > 0);
  assert.match(engine.render(THEME), new RegExp(`retrying ${engine.stats.sent}`));

  engine.restart(0);
  assert.equal(engine.offline, false);
  assert.equal(engine.leader, 0);
  assert.doesNotMatch(engine.render(THEME), /retrying/);
  assert.ok(engine.brokers[0].log.length > 9);
});

test("acks=0 counts writes sent while electing or offline as both acked and lost", () => {
  const engine = new ReplicationEngine();
  engine.setState({ acks: "0", rate: 2 });
  engine.kill(0);
  assert.equal(engine.electing, true);

  run(engine, 1);
  assert.ok(engine.stats.sent >= 1);
  assert.equal(engine.stats.acked, engine.stats.sent);
  assert.equal(engine.stats.lost, engine.stats.sent);
});

test("reducedMotion option jumps display offset immediately without affecting simulation", () => {
  const smooth = new ReplicationEngine({ reducedMotion: false });
  const reduced = new ReplicationEngine({ reducedMotion: true });

  run(smooth, 1);
  run(reduced, 1);

  assert.deepEqual(smooth.stats, reduced.stats);
  assert.equal(smooth.highWatermark, reduced.highWatermark);
  assert.notEqual(smooth.render(THEME), reduced.render(THEME));
});
