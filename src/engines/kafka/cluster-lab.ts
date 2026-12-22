export interface LabOptions {
  random?: () => number;
}

export type Acks = "0" | "1" | "all";
export type KeyMode = "spread" | "hot" | "none";
export type OffsetReset = "latest" | "earliest";
export type ScenarioId = "starter" | "empty";

export interface LogEvent {
  t: number;
  msg: string;
  level: "" | "info" | "ok" | "warn" | "bad";
}

export interface FlowEvent {
  from: string;
  to: string;
  color: string;
}

export interface ChallengeDef {
  id: string;
  title: string;
  goal: string;
  hint: string;
  win: string;
  instant: boolean;
}

export interface BrokerView {
  id: number;
  up: boolean;
  slow: boolean;
  leads: number;
}

export interface PartitionView {
  index: number;
  replicas: number[];
  leader: number | null;
  isr: number[];
  hw: number;
  leo: Record<number, number>;
  behind: Record<number, number>;
  offline: boolean;
  electing: boolean;
  pending: number;
}

export interface TopicView {
  name: string;
  color: string;
  rf: number;
  minIsr: number;
  partitions: PartitionView[];
}

export interface ProducerStats {
  sent: number;
  acked: number;
  lost: number;
  rejected: number;
  retried: number;
}

export interface ProducerView {
  id: number;
  topic: string;
  rate: number;
  acks: Acks;
  keys: KeyMode;
  stats: ProducerStats;
}

export interface MemberView {
  id: string;
  dead: boolean;
  assigned: number[];
}

export interface GroupView {
  name: string;
  topic: string;
  rate: number;
  reset: OffsetReset;
  rebalancing: boolean;
  members: MemberView[];
  lag: number;
  lagByPartition: Record<number, number>;
  /** Partitions that receive more per second than their consumer can process. */
  overloaded: number[];
  /** Partitions no live consumer of the group reads. */
  unowned: number[];
  /** Live consumers with no partition: a partition is read by one consumer of a group at a time. */
  idle: number;
  /** Events this group has read so far (committed offsets, summed). */
  read: number;
}

export interface ChallengeStatus extends ChallengeDef {
  won: boolean;
  hold: number;
  failMsg: string | null;
}

export interface LabSnapshot {
  t: number;
  brokers: BrokerView[];
  topics: TopicView[];
  producers: ProducerView[];
  groups: GroupView[];
  challenge: ChallengeStatus | null;
  completed: string[];
}

interface BrokerRecord {
  id: number;
  up: boolean;
  slow: boolean;
}

interface PartitionRecord {
  i: number;
  replicas: number[];
  leader: number | null;
  isr: Set<number>;
  leo: Record<number, number>;
  hw: number;
  t: number[];
  mode: Acks[];
  ackPtr: number;
  pending: number;
  electAt: number | null;
  offline: boolean;
  oldLeader: number | null;
  oldLeo: number | null;
  lastIsr: number[];
}

interface TopicRecord {
  name: string;
  rf: number;
  minIsr: number;
  color: string;
  parts: PartitionRecord[];
}

interface ProducerRecord {
  id: number;
  topic: string;
  rate: number;
  acks: Acks;
  keys: KeyMode;
  acc: number;
  rr: number;
  batch: number;
  stats: ProducerStats;
}

interface MemberRecord {
  id: string;
  dead: boolean;
  assigned: number[];
  budget: number;
  rr: number;
}

interface GroupRecord {
  name: string;
  topic: string;
  rate: number;
  reset: OffsetReset;
  members: MemberRecord[];
  committed: Record<number, number>;
  sig: string | null;
  rebalanceUntil: number | null;
  reason: string;
  n: number;
}

interface StarterOptions {
  partitions?: number;
  minIsr?: number;
  rate?: number;
  acks?: Acks;
  keys?: KeyMode;
  consumers?: number;
  crate?: number;
}

const NKEYS = 12;
const COLORS: ReadonlyArray<string> = [
  "#3451d1",
  "#c2410c",
  "#15803d",
  "#7b5cd6",
  "#0f8aa8",
  "#c2416b",
];
const REPL_DELAY = 0.5;
const SLOW_DELAY = 4;
const ISR_TIMEOUT = 3;
const REJOIN_LAG = 0.8;
const ELECTION = 1.0;
const REBALANCE = 1.5;
const MAX_BROKERS = 6;
const MAX_PARTITIONS = 12;
const MAX_CONSUMERS = 8;
const MAX_PENDING = 300;
const REJECT_LOG_THROTTLE = 4;
const HOLD_SECONDS = 5;

function makePrng(seed = 0x12345678): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const SCENARIOS: ReadonlyArray<{ id: ScenarioId; title: string }> = Object.freeze([
  Object.freeze({ id: "starter" as const, title: "Starter cluster" }),
  Object.freeze({ id: "empty" as const, title: "Empty cluster (3 brokers)" }),
]);

const SCENARIO_TITLES: Record<ScenarioId, string> = {
  starter: "Starter cluster",
  empty: "Empty cluster (3 brokers)",
};

export const CHALLENGES: ReadonlyArray<ChallengeDef> = Object.freeze([
  Object.freeze({
    id: "blackfriday",
    title: "Survive Black Friday",
    goal: "The producer sends 6 events/s and each consumer handles 2/s. Get the fulfilment group to keep up on every partition for 5 seconds.",
    hint: "Select the topic to add partitions, and the group to add consumers. You need enough of both.",
    win: "Done. With 12 keys spread over the partitions you need at least 4 partitions and 4 consumers. Neither works alone.",
    instant: false,
  }),
  Object.freeze({
    id: "lose",
    title: "Lose an acknowledged write",
    goal: "Make Kafka lose a write it has already told the producer was successful.",
    hint: "Select the producer and set acks=1. Then kill a broker that leads partitions (filled chips marked L). It depends on timing: if nothing is lost, restart the broker and try again.",
    win: "Lost. With acks=1 the leader acknowledges before followers copy the write; when it dies, a follower takes over without those writes.",
    instant: true,
  }),
  Object.freeze({
    id: "failsafe",
    title: "Survive a broker failure",
    goal: "Kill a broker while losing nothing that was acknowledged, and keep writes being acknowledged for 5 seconds.",
    hint: "acks=1 is set. Change it before you kill anything. If you lose data, press Restart.",
    win: "Exactly. acks=all only acknowledges writes every in-sync replica has, so a new leader always has them.",
    instant: false,
  }),
  Object.freeze({
    id: "twodown",
    title: "Fail safe, not silent",
    goal: "Two brokers will fail. Make the cluster refuse writes rather than accept them with a single copy.",
    hint: "Select the topic: min.insync.replicas decides how many in-sync copies acks=all requires. Then kill two brokers.",
    win: "Writes are being rejected with NotEnoughReplicas instead of silently living on one disk. Availability traded for durability.",
    instant: true,
  }),
  Object.freeze({
    id: "hotkey",
    title: "Cool down a hot partition",
    goal: "Half of all events share one key. Lag grows on a single partition even though there are 4 consumers. Fix it without adding consumers or partitions.",
    hint: "Look at the producer's key strategy. Which partition does one key always go to?",
    win: "Spreading the keys spreads the load. In real systems, use a better key (e.g. orderId instead of a single merchantId), or add a suffix to hot keys.",
    instant: false,
  }),
  Object.freeze({
    id: "idle",
    title: "More consumers than partitions",
    goal: "The producer sends 9 events/s over 3 partitions. The group has 6 consumers at 2/s each, yet lag grows. Make it keep up without adding consumers.",
    hint: "Look at the group's members: how many have a partition? A partition is read by one consumer of a group at a time.",
    win: "Consumers beyond the partition count sit idle, so partitions set the ceiling on parallelism. With 6 partitions each consumer gets one and 1.5 events/s.",
    instant: false,
  }),
  Object.freeze({
    id: "replay",
    title: "Replay the history",
    goal: "The topic already holds about 60 orders. A new analytics team needs all of them, not just new ones. Add a consumer group that reads the orders from the start.",
    hint: "When you add a consumer group, look at 'Start from'. It only matters for a group with no committed offsets yet.",
    win: "A new group with auto.offset.reset=earliest starts at the oldest offset the topic still keeps. With latest it would only see orders from now on.",
    instant: true,
  }),
]);

/**
 * Headless simulation engine for the Kafka Cluster Lab.
 * Tracks brokers, topics/partitions, ISR replication, producers, consumer groups, and challenges.
 */
export class ClusterLab {
  private readonly random: () => number;

  private t = 0;
  private brokers: BrokerRecord[] = [];
  private topics: TopicRecord[] = [];
  private producers: ProducerRecord[] = [];
  private groups: GroupRecord[] = [];
  private events: LogEvent[] = [];
  private flows: FlowEvent[] = [];
  private pid = 1;
  private hold = 0;
  private rejectLog = -10;
  private rejectAt: number | null = null;
  private ackHist: Array<[number, number]> = [];
  private scenario: ScenarioId = "starter";
  private challenge: ChallengeDef | null = null;
  private won = false;
  private done: Set<string> = new Set();

  constructor(options?: LabOptions) {
    this.random = options?.random ?? makePrng();
    this.load("starter");
  }

  load(scenario: ScenarioId): void {
    this.loadInternal(scenario, null);
  }

  startChallenge(id: string): void {
    const challenge = CHALLENGES.find(c => c.id === id);
    if (!challenge) return;
    this.loadInternal("starter", challenge);
  }

  restartChallenge(): void {
    if (!this.challenge) return;
    this.loadInternal(this.scenario, this.challenge);
  }

  stopChallenge(): void {
    this.challenge = null;
    this.won = false;
    this.hold = 0;
  }

  update(dt: number): void {
    this.t += dt;

    // elections
    this.forParts((t, p) => {
      if (p.leader === null && p.electAt !== null && this.t >= p.electAt) {
        this.elect(t, p);
      }
    });

    // producers
    for (const pr of this.producers) {
      const t = this.topic(pr.topic);
      if (!t) continue;
      pr.acc += dt * pr.rate;
      while (pr.acc >= 1) {
        pr.acc -= 1;
        pr.stats.sent++;
        const P = t.parts.length;
        let i: number;
        if (pr.keys === "none") {
          if (++pr.batch >= 4) {
            pr.batch = 0;
            pr.rr = (pr.rr + 1) % P;
          }
          i = pr.rr % P;
        } else {
          const k =
            pr.keys === "hot" && this.random() < 0.5
              ? 0
              : Math.floor(this.random() * NKEYS);
          i = k % P;
        }
        this.send(pr, t, t.parts[i]);
      }
    }

    // replication, ISR, high watermark, acks=all acknowledgements, retries
    this.forParts((t, p) => {
      const L = p.leader;
      if (L === null) return;
      for (const b of p.replicas) {
        if (b === L) continue;
        const br = this.broker(b);
        if (!br || !br.up) continue;
        const d = br.slow ? SLOW_DELAY : REPL_DELAY;
        while (p.leo[b] < p.leo[L] && this.t - p.t[p.leo[b]] >= d) {
          p.leo[b]++;
        }
        const behind = p.leo[b] < p.leo[L] ? this.t - p.t[p.leo[b]] : 0;
        if (p.isr.has(b) && behind > ISR_TIMEOUT) {
          p.isr.delete(b);
          this.log(
            `${this.tp(t, p)}: broker ${b} fell out of the ISR (more than ${ISR_TIMEOUT}s behind the leader).`,
            "warn",
          );
        } else if (!p.isr.has(b) && behind < REJOIN_LAG) {
          p.isr.add(b);
          this.log(`${this.tp(t, p)}: broker ${b} caught up and rejoined the ISR.`, "ok");
        }
      }

      let m = Infinity;
      for (const b of p.isr) {
        m = Math.min(m, p.leo[b]);
      }
      if (m !== Infinity) {
        p.hw = Math.max(p.hw, Math.min(m, p.leo[L]));
      }

      const pr = this.producerFor(t);
      while (p.ackPtr < p.hw) {
        if (p.mode[p.ackPtr] === "all" && pr) pr.stats.acked++;
        p.ackPtr++;
      }

      if (p.pending && pr) {
        const n = Math.min(p.pending, 40);
        p.pending -= n;
        for (let k = 0; k < n; k++) {
          this.send(pr, t, p);
        }
      }
    });

    // consumer groups
    for (const g of this.groups) {
      const t = this.topic(g.topic);
      if (!t) continue;
      const sig =
        g.members
          .filter(m => !m.dead)
          .map(m => m.id)
          .join(",") +
        "|" +
        t.parts.length;
      if (sig !== g.sig) {
        const first = g.sig === null;
        g.sig = sig;
        for (const m of g.members) m.assigned = [];
        if (first) {
          this.assign(g, t, true);
        } else {
          g.rebalanceUntil = this.t + REBALANCE;
          this.log(
            `Group ${g.name} is rebalancing${g.reason ? ` (${g.reason})` : ""}. All its consumers pause.`,
            "warn",
          );
        }
        g.reason = "";
      }
      if (g.rebalanceUntil !== null) {
        if (this.t >= g.rebalanceUntil) {
          this.assign(g, t, false);
        } else {
          continue;
        }
      }

      for (const m of g.members) {
        if (m.dead || !m.assigned.length) continue;
        m.budget = Math.min(m.budget + g.rate * dt, 2);
        let guard = 0;
        while (m.budget >= 1 && guard++ < 10) {
          let did = false;
          for (let k = 0; k < m.assigned.length; k++) {
            const i = m.assigned[(m.rr + k) % m.assigned.length];
            const p = t.parts[i];
            const c = g.committed[i] || 0;
            if (p && p.leader !== null && !p.offline && c < p.hw) {
              g.committed[i] = c + 1;
              m.budget -= 1;
              m.rr = (m.rr + k + 1) % m.assigned.length;
              did = true;
              this.dot(`rep:${t.name}:${i}:${p.leader}`, `cons:${g.name}:${m.id}`, t.color);
              break;
            }
          }
          if (!did) {
            m.budget = Math.min(m.budget, 1);
            break;
          }
        }
      }
    }

    // acknowledgement rate (for challenges)
    const acked = this.producers.reduce((a, p) => a + p.stats.acked, 0);
    this.ackHist.push([this.t, acked]);
    while (this.ackHist.length > 2 && this.ackHist[0][0] < this.t - 3) {
      this.ackHist.shift();
    }
    this.checkChallenge(dt);
  }

  snapshot(): LabSnapshot {
    const brokers: BrokerView[] = this.brokers.map(b => ({
      id: b.id,
      up: b.up,
      slow: b.slow,
      leads: this.topics.reduce(
        (a, t) => a + t.parts.filter(p => p.leader === b.id).length,
        0,
      ),
    }));

    const topics: TopicView[] = this.topics.map(t => ({
      name: t.name,
      color: t.color,
      rf: t.rf,
      minIsr: t.minIsr,
      partitions: t.parts.map(p => {
        const behind: Record<number, number> = {};
        for (const b of p.replicas) {
          const d = p.leader !== null ? p.leo[p.leader] - p.leo[b] : 0;
          behind[b] = d > 0 ? d : 0;
        }
        return {
          index: p.i,
          replicas: [...p.replicas],
          leader: p.leader,
          isr: [...p.isr].sort((a, b) => a - b),
          hw: p.hw,
          leo: { ...p.leo },
          behind,
          offline: p.offline,
          electing: p.electAt !== null,
          pending: p.pending,
        };
      }),
    }));

    const producers: ProducerView[] = this.producers.map(p => ({
      id: p.id,
      topic: p.topic,
      rate: p.rate,
      acks: p.acks,
      keys: p.keys,
      stats: { ...p.stats },
    }));

    const groups: GroupView[] = this.groups.map(g => {
      const t = this.topic(g.topic);
      const lagByPartition: Record<number, number> = {};
      let lag = 0;
      if (t) {
        for (const p of t.parts) {
          const pLag = Math.max(0, p.hw - (g.committed[p.i] || 0));
          lagByPartition[p.i] = pLag;
          lag += pLag;
        }
      }
      return {
        name: g.name,
        topic: g.topic,
        rate: g.rate,
        reset: g.reset,
        rebalancing: g.rebalanceUntil !== null,
        members: g.members.map(m => ({
          id: m.id,
          dead: m.dead,
          assigned: [...m.assigned],
        })),
        lag,
        lagByPartition,
        ...this.groupFacts(g),
      };
    });

    const c = this.challenge;
    const challenge: ChallengeStatus | null = c
      ? {
          id: c.id,
          title: c.title,
          goal: c.goal,
          hint: c.hint,
          win: c.win,
          instant: c.instant,
          won: this.won,
          hold: this.hold,
          failMsg: !this.won ? this.challengeFail(c.id) : null,
        }
      : null;

    return {
      t: this.t,
      brokers,
      topics,
      producers,
      groups,
      challenge,
      completed: [...this.done],
    };
  }

  structureKey(): string {
    return JSON.stringify([
      this.brokers.map(b => [b.id, b.up, b.slow]),
      this.topics.map(t => [
        t.name,
        t.rf,
        t.minIsr,
        t.parts.map(p => [p.leader, [...p.isr].sort((a, b) => a - b), p.offline, p.replicas]),
      ]),
      this.producers.map(p => [p.id, p.topic, p.rate, p.acks, p.keys]),
      this.groups.map(g => [
        g.name,
        g.topic,
        g.rate,
        g.rebalanceUntil !== null,
        g.members.map(m => [m.id, m.dead, m.assigned]),
      ]),
    ]);
  }

  drainEvents(): LogEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  drainFlows(): FlowEvent[] {
    const out = this.flows;
    this.flows = [];
    return out;
  }

  addBroker(): string | null {
    return this.addBrokerInternal(false);
  }

  killBroker(id: number): void {
    const b = this.broker(id);
    if (!b || !b.up) return;
    b.up = false;
    let led = 0;
    this.forParts((_t, p) => {
      if (!p.replicas.includes(id)) return;
      if (p.leader === id) {
        led++;
        p.lastIsr = [...p.isr];
        p.oldLeader = id;
        p.oldLeo = p.leo[id];
        p.leader = null;
        p.electAt = this.t + ELECTION;
      }
      p.isr.delete(id);
    });
    this.log(
      `Broker ${id} went down.${
        led
          ? ` It led ${led} partition${led > 1 ? "s" : ""}; the controller will elect new leaders from the ISR.`
          : " It led no partitions, so only follower copies are affected."
      }`,
      "bad",
    );
  }

  restartBroker(id: number): void {
    const b = this.broker(id);
    if (!b || b.up) return;
    b.up = true;
    this.log(
      `Broker ${id} restarted. Its replicas truncate to the high watermark and catch up from the leaders.`,
      "ok",
    );
    this.forParts((t, p) => {
      if (!p.replicas.includes(id)) return;
      if (p.offline && p.lastIsr.includes(id)) {
        p.leo[id] = Math.min(p.leo[id], p.t.length);
        p.leader = id;
        p.isr = new Set([id]);
        p.offline = false;
        p.electAt = null;
        p.oldLeo = null;
        this.log(`${this.tp(t, p)} is back online with broker ${id} as leader.`, "ok");
      } else if (p.leader !== id) {
        p.leo[id] = Math.min(p.leo[id], p.hw);
      }
    });
  }

  toggleSlow(id: number): void {
    const b = this.broker(id);
    if (!b) return;
    b.slow = !b.slow;
    this.log(
      b.slow
        ? `Broker ${b.id} is now slow (think GC pauses or a failing disk). Followers on it will fall behind.`
        : `Broker ${b.id} is healthy again.`,
      b.slow ? "warn" : "ok",
    );
  }

  removeBroker(id: number): string | null {
    const b = this.broker(id);
    if (!b) return `Broker ${id} does not exist.`;
    const hostsReplicas = this.topics.some(t => t.parts.some(p => p.replicas.includes(id)));
    if (hostsReplicas) {
      return `Broker ${id} still hosts replicas and cannot be removed.`;
    }
    this.brokers = this.brokers.filter(x => x.id !== id);
    this.log(`Broker ${id} was removed from the cluster.`);
    return null;
  }

  createTopic(t: { name: string; partitions: number; rf: number; minIsr: number }): string | null {
    return this.createTopicInternal(t, false);
  }

  addPartition(topic: string): string | null {
    const t = this.topic(topic);
    if (!t) return `Topic ${topic} does not exist.`;
    if (t.parts.length >= MAX_PARTITIONS) {
      return `${t.name} already has the maximum ${MAX_PARTITIONS} partitions.`;
    }
    const ups = this.brokers.filter(b => b.up).length;
    if (t.rf > ups) {
      const msg = `Can't add a partition: replication factor ${t.rf} needs ${t.rf} running brokers.`;
      this.log(msg, "warn");
      return msg;
    }
    t.parts.push(this.newPartition(t, t.parts.length));
    this.log(
      `${t.name} now has ${t.parts.length} partitions. hash(key) % ${t.parts.length} changed, so existing keys may now land in different partitions (ordering per key breaks at this moment).`,
      "warn",
    );
    for (const g of this.groups) {
      if (g.topic === t.name) {
        g.committed[t.parts.length - 1] = 0;
        g.reason = `${t.name} gained a partition`;
      }
    }
    return null;
  }

  setMinIsr(topic: string, n: number): void {
    const t = this.topic(topic);
    if (!t || !Number.isFinite(n)) return;
    t.minIsr = Math.max(1, Math.min(t.rf, Math.floor(n)));
    this.log(`${t.name}: min.insync.replicas = ${t.minIsr}.`);
  }

  deleteTopic(topic: string): void {
    if (!this.topic(topic)) return;
    this.topics = this.topics.filter(t => t.name !== topic);
    this.producers = this.producers.filter(p => p.topic !== topic);
    this.groups = this.groups.filter(g => g.topic !== topic);
    this.log(`Topic ${topic} deleted, with its producer and consumer groups.`, "warn");
  }

  createProducer(p: { topic: string; rate: number; acks: Acks; keys: KeyMode }): string | null {
    return this.createProducerInternal(p, false);
  }

  setProducer(id: number, c: { rate?: number; acks?: Acks; keys?: KeyMode }): void {
    const p = this.producers.find(x => x.id === id);
    if (!p) return;
    if (c.rate !== undefined && Number.isFinite(c.rate) && !this.challenge) {
      p.rate = Math.max(0, +c.rate);
    }
    if (c.acks !== undefined) {
      p.acks = c.acks;
      this.log(`Producer on ${p.topic}: acks=${c.acks}.`);
    }
    if (c.keys !== undefined) {
      p.keys = c.keys;
      this.log(`Producer on ${p.topic}: keys: ${c.keys}.`);
    }
  }

  deleteProducer(id: number): void {
    this.producers = this.producers.filter(p => p.id !== id);
  }

  createGroup(g: {
    name: string;
    topic: string;
    consumers: number;
    rate: number;
    reset: OffsetReset;
  }): string | null {
    return this.createGroupInternal(g, false);
  }

  addConsumer(group: string): void {
    const g = this.groups.find(x => x.name === group);
    if (!g) return;
    this.addConsumerInternal(g, false);
  }

  removeConsumer(group: string): void {
    const g = this.groups.find(x => x.name === group);
    if (!g) return;
    if (g.members.length > 1) {
      const m = g.members.pop();
      if (m) g.reason = `${m.id} left`;
    }
  }

  toggleConsumer(group: string, memberId: string): void {
    const g = this.groups.find(x => x.name === group);
    const m = g?.members.find(x => x.id === memberId);
    if (!g || !m) return;
    m.dead = !m.dead;
    g.reason = `${m.id} ${m.dead ? "crashed" : "came back"}`;
  }

  setGroupRate(group: string, rate: number): void {
    const g = this.groups.find(x => x.name === group);
    if (!g || !Number.isFinite(rate) || this.challenge) return;
    g.rate = Math.max(0, +rate);
  }

  deleteGroup(group: string): void {
    this.groups = this.groups.filter(g => g.name !== group);
  }

  private applyStarter(o: StarterOptions = {}): void {
    this.addBrokerInternal(true);
    this.addBrokerInternal(true);
    this.addBrokerInternal(true);
    this.createTopicInternal(
      { name: "orders", partitions: o.partitions ?? 3, rf: 3, minIsr: o.minIsr ?? 2 },
      true,
    );
    this.createProducerInternal(
      { topic: "orders", rate: o.rate ?? 4, acks: o.acks ?? "all", keys: o.keys ?? "spread" },
      true,
    );
    this.createGroupInternal(
      {
        name: "fulfilment",
        topic: "orders",
        consumers: o.consumers ?? 3,
        rate: o.crate ?? 2,
        reset: "latest",
      },
      true,
    );
  }

  private groupFacts(g: GroupRecord): Pick<GroupView, "overloaded" | "unowned" | "idle" | "read"> {
    const t = this.topic(g.topic);
    const pr = t ? this.producerFor(t) : undefined;
    const live = g.members.filter(m => !m.dead);
    const overloaded: number[] = [];
    const unowned: number[] = [];
    let read = 0;
    if (t) {
      for (const p of t.parts) {
        read += g.committed[p.i] || 0;
        const owner = live.find(m => m.assigned.includes(p.i));
        if (!owner) {
          if (g.rebalanceUntil === null) unowned.push(p.i);
          continue;
        }
        if (pr && pr.rate * this.share(pr, t, p.i) >= (0.98 * g.rate) / owner.assigned.length) overloaded.push(p.i);
      }
    }
    const idle = g.rebalanceUntil === null ? live.filter(m => m.assigned.length === 0).length : 0;
    return { overloaded, unowned, idle, read };
  }

  private totalLost(): number {
    return this.producers.reduce((a, p) => a + p.stats.lost, 0);
  }

  private keepsUp(name: string, maxConsumers = Infinity): boolean {
    const g = this.groups.find(x => x.name === name);
    if (!g) return false;
    const t = this.topic(g.topic);
    const pr = t ? this.producerFor(t) : undefined;
    if (!t || !pr || g.rebalanceUntil !== null || pr.rate < 6) return false;
    if (g.members.filter(m => !m.dead).length > maxConsumers) return false;
    return t.parts.every((p, i) => {
      const owner = g.members.find(m => !m.dead && m.assigned.includes(i));
      return (
        owner !== undefined &&
        p.leader !== null &&
        pr.rate * this.share(pr, t, i) < (0.98 * g.rate) / owner.assigned.length
      );
    });
  }

  private setupChallenge(id: string): void {
    switch (id) {
      case "blackfriday":
        this.applyStarter({ partitions: 1, consumers: 1, rate: 6 });
        break;
      case "lose":
        this.applyStarter({ rate: 10 });
        break;
      case "failsafe":
        this.applyStarter({ acks: "1" });
        break;
      case "twodown":
        this.applyStarter({ minIsr: 1 });
        break;
      case "hotkey":
        this.applyStarter({ partitions: 4, consumers: 4, rate: 6, keys: "hot" });
        break;
      case "idle":
        this.applyStarter({ partitions: 3, consumers: 6, rate: 9 });
        break;
      case "replay": {
        // fifteen seconds of orders already in the topic before the challenge starts
        this.applyStarter();
        for (let i = 0; i < 150; i++) this.update(0.1);
        this.events = [];
        this.flows = [];
        break;
      }
    }
  }

  private evalChallenge(id: string): boolean {
    switch (id) {
      case "blackfriday":
        return this.keepsUp("fulfilment");
      case "lose":
        return this.totalLost() > 0;
      case "failsafe":
        return (
          this.brokers.some(b => !b.up) &&
          this.producers.every(p => p.acks === "all") &&
          this.totalLost() === 0 &&
          this.ackRate() > 0.5
        );
      case "twodown":
        return (
          this.brokers.filter(b => !b.up).length >= 2 &&
          this.topics.some(t => t.minIsr >= 2) &&
          this.recentRejects() > 0
        );
      case "hotkey":
        return this.keepsUp("fulfilment", 4);
      case "idle":
        return this.keepsUp("fulfilment", 6);
      case "replay":
        return this.groups.some(g => g.name !== "fulfilment" && g.reset === "earliest" && this.groupFacts(g).read >= 30);
      default:
        return false;
    }
  }

  private challengeFail(id: string): string | null {
    if (id === "failsafe" && this.totalLost() > 0) {
      return "Acknowledged writes were lost. Press Restart and change the settings before killing a broker.";
    }
    return null;
  }

  private loadInternal(scenario: ScenarioId, challenge: ChallengeDef | null): void {
    this.t = 0;
    this.brokers = [];
    this.topics = [];
    this.producers = [];
    this.groups = [];
    this.events = [];
    this.flows = [];
    this.pid = 1;
    this.hold = 0;
    this.rejectLog = -10;
    this.rejectAt = null;
    this.ackHist = [];
    this.scenario = scenario;
    this.challenge = challenge;
    this.won = false;

    if (challenge) {
      this.setupChallenge(challenge.id);
    } else if (scenario === "starter") {
      this.applyStarter();
    } else {
      this.addBrokerInternal(true);
      this.addBrokerInternal(true);
      this.addBrokerInternal(true);
    }

    this.log(
      challenge ? `Challenge: ${challenge.title}` : `Loaded: ${SCENARIO_TITLES[scenario]}`,
      "info",
    );
  }

  private broker(id: number): BrokerRecord | undefined {
    return this.brokers.find(b => b.id === id);
  }

  private topic(name: string): TopicRecord | undefined {
    return this.topics.find(t => t.name === name);
  }

  private producerFor(topic: TopicRecord): ProducerRecord | undefined {
    return this.producers.find(p => p.topic === topic.name);
  }

  private tp(t: TopicRecord, p: PartitionRecord): string {
    return `${t.name}-${p.i}`;
  }

  private forParts(fn: (t: TopicRecord, p: PartitionRecord) => void): void {
    for (const t of this.topics) {
      for (const p of t.parts) fn(t, p);
    }
  }

  private log(msg: string, level: LogEvent["level"] = ""): void {
    this.events.push({ t: this.t, msg, level });
  }

  private dot(from: string, to: string, color: string): void {
    this.flows.push({ from, to, color });
  }

  private addBrokerInternal(quiet: boolean): string | null {
    if (this.brokers.length >= MAX_BROKERS) {
      const msg = `A ${MAX_BROKERS}-broker limit keeps the lab readable.`;
      this.log(msg, "warn");
      return msg;
    }
    const id = this.brokers.length ? Math.max(...this.brokers.map(b => b.id)) + 1 : 1;
    this.brokers.push({ id, up: true, slow: false });
    if (!quiet) {
      this.log(
        `Broker ${id} joined the cluster. Existing partitions don't move onto it automatically (that needs a partition reassignment); new topics and partitions can use it.`,
        "ok",
      );
    }
    return null;
  }

  private placeReplicas(rf: number, offset: number): number[] {
    const ups = this.brokers.filter(b => b.up).map(b => b.id);
    return Array.from({ length: rf }, (_, k) => ups[(offset + k) % ups.length]);
  }

  private newPartition(t: TopicRecord, i: number): PartitionRecord {
    const reps = this.placeReplicas(t.rf, i + this.topics.indexOf(t));
    const leo: Record<number, number> = {};
    for (const b of reps) leo[b] = 0;
    return {
      i,
      replicas: reps,
      leader: reps[0],
      isr: new Set(reps),
      leo,
      hw: 0,
      t: [],
      mode: [],
      ackPtr: 0,
      pending: 0,
      electAt: null,
      offline: false,
      oldLeader: null,
      oldLeo: null,
      lastIsr: [],
    };
  }

  private createTopicInternal(
    input: { name: string; partitions: number; rf: number; minIsr: number },
    quiet: boolean,
  ): string | null {
    const name = (input.name || "").trim().replace(/[^a-zA-Z0-9._-]/g, "");
    const ups = this.brokers.filter(b => b.up).length;
    if (!name) return "Give the topic a name.";
    if (this.topic(name)) return `A topic called ${name} already exists.`;
    if (
      !Number.isFinite(input.partitions) ||
      Math.floor(input.partitions) < 1 ||
      Math.floor(input.partitions) > MAX_PARTITIONS
    ) {
      return `Partitions must be between 1 and ${MAX_PARTITIONS}.`;
    }
    if (!Number.isFinite(input.rf) || Math.floor(input.rf) < 1) {
      return "Replication factor must be at least 1.";
    }
    const partitions = Math.floor(input.partitions);
    const rf = Math.floor(input.rf);
    if (rf > ups) {
      return `Replication factor ${rf} needs at least ${rf} running brokers (you have ${ups}).`;
    }
    const rawMinIsr = Number.isFinite(input.minIsr) ? Math.floor(input.minIsr) : 1;
    const minIsr = Math.max(1, Math.min(rawMinIsr, rf));
    const t: TopicRecord = {
      name,
      rf,
      minIsr,
      color: COLORS[this.topics.length % COLORS.length],
      parts: [],
    };
    this.topics.push(t);
    for (let i = 0; i < partitions; i++) {
      t.parts.push(this.newPartition(t, i));
    }
    if (!quiet) {
      this.log(
        `Created topic ${name}: ${partitions} partition${partitions > 1 ? "s" : ""}, replication factor ${rf}, min.insync.replicas ${t.minIsr}. Leaders are spread across brokers.`,
        "ok",
      );
    }
    return null;
  }

  private createProducerInternal(
    input: { topic: string; rate: number; acks: Acks; keys: KeyMode },
    quiet: boolean,
  ): string | null {
    const t = this.topic(input.topic);
    if (!t) return "Pick a topic.";
    if (this.producerFor(t)) return `${input.topic} already has a producer.`;
    const rate = Number.isFinite(input.rate) ? Math.max(0, +input.rate) : 0;
    this.producers.push({
      id: this.pid++,
      topic: input.topic,
      rate,
      acks: input.acks,
      keys: input.keys,
      acc: 0,
      rr: 0,
      batch: 0,
      stats: { sent: 0, acked: 0, lost: 0, rejected: 0, retried: 0 },
    });
    if (!quiet) {
      this.log(
        `Producer started on ${input.topic}: ${rate}/s, acks=${input.acks}, keys: ${input.keys}.`,
        "ok",
      );
    }
    return null;
  }

  private createGroupInternal(
    input: {
      name: string;
      topic: string;
      consumers: number;
      rate: number;
      reset: OffsetReset;
    },
    quiet: boolean,
  ): string | null {
    const name = (input.name || "").trim().replace(/[^a-zA-Z0-9._-]/g, "");
    const t = this.topic(input.topic);
    if (!name) return "Give the group a name.";
    if (this.groups.some(g => g.name === name)) return `A group called ${name} already exists.`;
    if (!t) return "Pick a topic.";
    const count = Number.isFinite(input.consumers)
      ? Math.max(0, Math.min(MAX_CONSUMERS, Math.floor(input.consumers)))
      : 1;
    const rate = Number.isFinite(input.rate) ? Math.max(0, +input.rate) : 1;
    const g: GroupRecord = {
      name,
      topic: input.topic,
      rate,
      reset: input.reset,
      members: [],
      committed: {},
      sig: null,
      rebalanceUntil: null,
      reason: "",
      n: 0,
    };
    for (const p of t.parts) {
      g.committed[p.i] = input.reset === "earliest" ? 0 : p.hw;
    }
    for (let i = 0; i < count; i++) {
      this.addConsumerInternal(g, true);
    }
    this.groups.push(g);
    if (!quiet) {
      this.log(
        `Consumer group ${name} subscribed to ${input.topic} with ${g.members.length} consumer${g.members.length === 1 ? "" : "s"}, starting from the ${input.reset} offset.`,
        "ok",
      );
    }
    return null;
  }

  private addConsumerInternal(g: GroupRecord, quiet: boolean): void {
    if (g.members.length >= MAX_CONSUMERS) return;
    g.members.push({ id: `C${++g.n}`, dead: false, assigned: [], budget: 0, rr: 0 });
    if (!quiet) g.reason = `C${g.n} joined`;
  }

  private elect(t: TopicRecord, p: PartitionRecord): void {
    p.electAt = null;
    const cands = p.replicas.filter(b => {
      const br = this.broker(b);
      return p.isr.has(b) && br !== undefined && br.up;
    });
    if (!cands.length) {
      p.offline = true;
      p.oldLeo = null;
      this.log(
        `${this.tp(t, p)} is OFFLINE: no in-sync replica is alive. Unclean leader election is off, so Kafka waits rather than lose data.`,
        "bad",
      );
      return;
    }
    const nl = cands[0];
    const newLeo = p.leo[nl];
    const old = p.oldLeader;
    // Use oldLeo captured at kill time so restarting the dead leader mid-election still accounts lost/retried writes.
    const oldLeo = p.oldLeo !== null ? p.oldLeo : old !== null ? p.leo[old] : newLeo;
    p.oldLeo = null;
    let lost = 0;
    let retry = 0;
    for (let o = newLeo; o < oldLeo; o++) {
      if (p.mode[o] !== "all") lost++;
      else if (o >= p.ackPtr) retry++;
    }
    p.t.length = newLeo;
    p.mode.length = newLeo;
    for (const b of p.replicas) {
      if (b !== old && p.leo[b] > newLeo) p.leo[b] = newLeo;
    }
    p.hw = Math.min(p.hw, newLeo);
    p.ackPtr = Math.min(p.ackPtr, newLeo);
    p.leader = nl;
    const pr = this.producerFor(t);
    if (pr) {
      pr.stats.lost += lost;
      pr.stats.retried += retry;
    }
    p.pending += retry;
    this.log(
      `${this.tp(t, p)}: broker ${nl} is the new leader.` +
        (lost
          ? ` ${lost} acknowledged write${lost > 1 ? "s were" : " was"} LOST: they existed only on broker ${old}.`
          : " No acknowledged writes lost.") +
        (retry
          ? ` ${retry} unacknowledged write${retry > 1 ? "s" : ""} will be retried by the producer.`
          : ""),
      lost ? "bad" : "ok",
    );
  }

  private share(pr: ProducerRecord, t: TopicRecord, i: number): number {
    const P = t.parts.length;
    let matching = 0;
    for (let k = 0; k < NKEYS; k++) {
      if (k % P === i) matching++;
    }
    const spread = matching / NKEYS;
    if (pr.keys === "none") return 1 / P;
    if (pr.keys === "hot") return 0.5 * (i === 0 ? 1 : 0) + 0.5 * spread;
    return spread;
  }

  private send(pr: ProducerRecord, t: TopicRecord, p: PartitionRecord): void {
    if (p.leader === null) {
      if (pr.acks === "0") pr.stats.lost++;
      else if (p.pending < MAX_PENDING) p.pending++;
      else pr.stats.rejected++;
      return;
    }
    if (pr.acks === "all" && p.isr.size < t.minIsr) {
      pr.stats.rejected++;
      this.rejectAt = this.t;
      if (this.t - this.rejectLog > REJECT_LOG_THROTTLE) {
        this.rejectLog = this.t;
        this.log(
          `${this.tp(t, p)}: write rejected, NotEnoughReplicas (ISR ${p.isr.size} < min.insync.replicas ${t.minIsr}).`,
          "warn",
        );
      }
      return;
    }
    const L = p.leader;
    const o = p.leo[L]++;
    p.t[o] = this.t;
    p.mode[o] = pr.acks;
    if (pr.acks !== "all") pr.stats.acked++;
    this.dot(`prod:${pr.id}`, `rep:${t.name}:${p.i}:${L}`, t.color);
  }

  private assign(g: GroupRecord, t: TopicRecord, quiet: boolean): void {
    g.rebalanceUntil = null;
    const alive = g.members.filter(m => !m.dead);
    for (const m of g.members) m.assigned = [];
    if (alive.length) {
      t.parts.forEach((_p, i) => {
        alive[i % alive.length].assigned.push(i);
      });
    }
    if (!quiet) {
      const idle = alive.filter(m => !m.assigned.length).map(m => m.id);
      this.log(
        `Group ${g.name} finished rebalancing: ` +
          alive
            .filter(m => m.assigned.length)
            .map(m => `${m.id}→${m.assigned.map(i => "P" + i).join(",")}`)
            .join(" ") +
          (idle.length ? `. ${idle.join(", ")} idle (more consumers than partitions).` : "."),
        "ok",
      );
    }
  }

  private ackRate(): number {
    const h = this.ackHist;
    return h.length > 1
      ? (h[h.length - 1][1] - h[0][1]) / Math.max(0.1, h[h.length - 1][0] - h[0][0])
      : 0;
  }

  private recentRejects(): number {
    return this.rejectAt !== null && this.t - this.rejectAt < 1 ? 1 : 0;
  }

  private checkChallenge(dt: number): void {
    const c = this.challenge;
    if (!c || this.won) return;
    const ok = this.evalChallenge(c.id);
    this.hold = ok ? this.hold + dt : 0;
    if (ok && (c.instant || this.hold >= HOLD_SECONDS)) {
      this.won = true;
      this.done.add(c.id);
      this.log(`Challenge complete: ${c.title}`, "ok");
    }
  }
}
