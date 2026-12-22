/** The Kafka Lab challenges as questions with a few moves. Each one plays 30 seconds on the real cluster engine. */
import { brief, playTopic, strip, type CaseSpec, type CaseTopic, type Chart, type Move, type Played, type Strip } from "../cases/cases.ts";
import { CHALLENGES, ClusterLab, type Acks, type KeyMode, type LabSnapshot, type LogEvent, type OffsetReset } from "./cluster-lab.ts";

interface Settings {
  partitions: number;
  consumers: number;
  brokers: number;
  acks: Acks;
  minIsr: number;
  keys: KeyMode;
  group: OffsetReset;
  extra: true;
}

const MOVES: Record<string, Move<Settings>> = {
  parts4: { label: "Split the topic into 4 partitions", patch: { partitions: 4 }, on: "topic", chip: "4 partitions" },
  parts6: { label: "Split the topic into 6 partitions", patch: { partitions: 6 }, on: "topic", chip: "6 partitions" },
  parts8: { label: "Split the topic into 8 partitions", patch: { partitions: 8 }, on: "topic", chip: "8 partitions" },
  cons4: { label: "Run 4 consumers in the group", patch: { consumers: 4 }, on: "group", chip: "4 consumers" },
  cons8: { label: "Run 8 consumers in the group", patch: { consumers: 8 }, on: "group", chip: "8 consumers" },
  broker: { label: "Add a fourth broker", patch: { brokers: 4 }, on: "topic", chip: "4 brokers" },
  acks1: { label: "Confirm once the leader has it (acks=1)", patch: { acks: "1" }, on: "producer", chip: "acks=1" },
  acksAll: { label: "Confirm once every in-sync copy has it (acks=all)", patch: { acks: "all" }, on: "producer", chip: "acks=all" },
  min1: { label: "Accept writes with a single copy (min.insync.replicas=1)", patch: { minIsr: 1 }, on: "topic", chip: "min 1 copy" },
  min2: { label: "Demand at least two copies (min.insync.replicas=2)", patch: { minIsr: 2 }, on: "topic", chip: "min 2 copies" },
  spread: { label: "Use a key with many values, such as the order ID", patch: { keys: "spread" }, on: "producer", chip: "key: order ID" },
  join: { label: "Add a consumer to the fulfilment group", patch: { extra: true }, on: "group", chip: "+1 consumer" },
  latest: { label: "Give analytics its own group, starting at “latest”", patch: { group: "latest" }, on: "analytics", chip: "from: latest" },
  earliest: { label: "Give analytics its own group, starting at “earliest”", patch: { group: "earliest" }, on: "analytics", chip: "from: earliest" },
};

const SPECS: Record<string, CaseSpec> = {
  blackfriday: {
    map: "producer > topic > group",
    hurt: { topic: "1 partition", group: "1 consumer, 2 orders/s" },
    moves: ["cons4", ["broker", "Brokers store the orders. Reading them is still the work of one consumer."], "parts4"],
    without: {
      parts4: "There is one partition, and only one consumer of a group can read a partition. The others wait.",
      cons4: "There are more partitions now, but one consumer still has to read them all, at 2 orders a second.",
    },
  },
  lose: {
    map: "producer > topic",
    hurt: { topic: "broker 1 dies at 5 s" },
    moves: [
      ["min1", "Still safe. With acks=all, every copy that is in sync has the order before you hear “saved”."],
      "acks1",
      ["parts6", "More partitions, each with the same three copies. Nothing is lost."],
    ],
    without: { acks1: "Nothing is lost: an order is only confirmed when all in-sync copies have it." },
  },
  failsafe: {
    map: "producer > topic",
    hurt: { producer: "acks=1", topic: "broker 1 dies at 5 s" },
    moves: [
      ["broker", "Partitions don’t move to a new broker by themselves, and the last orders were on one disk anyway."],
      ["min2", "That was already set. Kafka only checks it for acks=all."],
      "acksAll",
    ],
    without: { acksAll: "The leader said “saved” before the others had a copy. Then it died." },
  },
  twodown: {
    map: "producer > topic",
    hurt: { topic: "2 of 3 brokers die at 5 s" },
    moves: [
      ["acks1", "Now it confirms even sooner, still with one copy."],
      "min2",
      ["broker", "The topic’s three copies stay where they were, so two of them are still gone."],
    ],
    without: { min2: "One copy is left, and Kafka keeps saying “saved”. If that disk fails, those orders are gone." },
  },
  hotkey: {
    map: "producer > topic > group",
    hurt: { producer: "half of all orders: one key", topic: "partition 0 is flooded" },
    moves: [
      ["cons8", "There are only 4 partitions, so the 4 new consumers have nothing to read."],
      ["parts8", "One key always goes to one partition, however many there are."],
      "spread",
    ],
    without: { spread: "Orders with the same key go to the same partition, and one consumer has to read them all." },
  },
  idle: {
    map: "producer > topic > group",
    hurt: { topic: "3 partitions", group: "3 of 6 have no work" },
    moves: [["cons8", "Two more consumers with nothing to read."], "parts6", ["broker", "The partitions stay as they are: three."]],
    without: { parts6: "Three partitions feed three consumers. The other three wait." },
  },
  replay: {
    map: "producer > topic > group, analytics",
    hurt: { analytics: "needs the old orders too" },
    moves: [
      ["join", "It shares the group’s work: each order still goes to one of them, and the old ones were read already."],
      ["latest", "It gets every order from now on, and none of the old ones."],
      "earliest",
    ],
    without: { earliest: "Nobody reads the old orders for analytics yet." },
  },
};

/** On this screen the failures happen by themselves, so some goals read differently than on the board. */
const TEXT: Record<string, { pattern: string; goal?: string; hint?: string }> = {
  blackfriday: { pattern: "Scaling consumers", goal: "Shoppers send 6 orders a second, and one consumer handles 2. The queue of unread orders keeps growing. Make the fulfilment group keep up.", hint: "Each partition is read by one consumer of the group. So what do four consumers need?" },
  lose: { pattern: "acks=1", goal: "Everything is safe here. Which setting would make Kafka lose an order after it said “saved”? A broker dies after 5 seconds.", hint: "When does Kafka say “saved”: when one broker has the order, or when all of them do?" },
  failsafe: { pattern: "acks=all", goal: "A broker dies after 5 seconds, and orders that were confirmed are gone. Lose none, and keep taking orders.", hint: "The producer hears “saved” from the leader alone. Who else should have the order by then?" },
  twodown: { pattern: "Consistency or uptime", goal: "Two of three brokers die after 5 seconds. Make Kafka refuse new orders rather than keep them on a single disk.", hint: "One setting says how many copies must be in sync before Kafka accepts a write." },
  hotkey: { pattern: "Hot partition", goal: "Half of all orders share one key. One partition falls behind while the others are fine. Fix it.", hint: "The key decides the partition. Which partition does one key always go to?" },
  idle: { pattern: "Partitions set the limit", goal: "The group has 6 consumers, enough for the 9 orders a second. Yet it falls further behind. Why?", hint: "Count the consumers that have a partition." },
  replay: { pattern: "Consumer groups", goal: "The topic holds about 60 old orders. A new analytics team needs all of them, not only the new ones.", hint: "Every group keeps its own place in the topic. Where does a new group start?" },
};

const SECONDS = 30;
const AT = 5;

function play(id: string, o: Partial<Settings>): Played {
  const lab = new ClusterLab();
  lab.startChallenge(id);
  const p = lab.snapshot().producers[0].id;
  if (o.brokers) lab.addBroker();
  while (lab.snapshot().topics[0].partitions.length < (o.partitions ?? 0)) lab.addPartition("orders");
  while (lab.snapshot().groups[0].members.length < (o.consumers ?? 0)) lab.addConsumer("fulfilment");
  if (o.extra) lab.addConsumer("fulfilment");
  if (o.minIsr) lab.setMinIsr("orders", o.minIsr);
  if (o.acks || o.keys) lab.setProducer(p, { acks: o.acks, keys: o.keys });
  const old = lab.snapshot().topics[0].partitions.reduce((a, x) => a + x.hw, 0);
  if (o.group) lab.createGroup({ name: "analytics", topic: "orders", consumers: 3, rate: 4, reset: o.group });

  const down = id === "twodown" ? [1, 2] : id === "lose" || id === "failsafe" ? [1] : [];
  const log: LogEvent[] = [];
  const lag: number[] = [];
  const bad: number[] = [];
  let before = lab.snapshot().producers[0].stats;
  let confirmed = 0;
  let last: LabSnapshot = lab.snapshot();
  for (let i = 0; i < SECONDS * 10; i++) {
    if (i === AT * 10) for (const b of down) lab.killBroker(b);
    lab.update(0.1);
    last = lab.snapshot();
    log.push(...lab.drainEvents());
    if (i % 10 === 0) lag.push(last.groups[0].lag);
    const now = last.producers[0].stats;
    const got = now.acked - before.acked;
    const thin = id === "twodown" && last.topics[0].partitions.every((x) => x.isr.length < 2);
    for (let k = 0; k < got; k++) {
      if (thin) bad.push(confirmed);
      confirmed++;
    }
    // the lost ones are the last that were confirmed before the leader died
    for (let k = now.lost - before.lost; k > 0; k--) bad.push(confirmed - k);
    before = now;
  }

  const s = last;
  const stats = s.producers[0].stats;
  const axis = ["0 s", `${SECONDS} s`] as const;
  const g = s.groups[0];
  const won = s.challenge?.won ?? false;
  const strips: Strip[] = [];
  let chart: Chart | undefined;
  let checks: Played["checks"];
  const tidy = [...new Set(bad)].filter((x) => x >= 0).sort((a, b) => a - b);

  if (id === "blackfriday" || id === "hotkey" || id === "idle") {
    const parts = s.topics[0].partitions.map((x) => {
      const owner = g.members.find((m) => m.assigned.includes(x.index));
      const slow = g.overloaded.includes(x.index);
      return { id: x.index, ok: !slow, text: `Partition ${x.index}, read by consumer ${owner?.id.slice(1) ?? "none"}`, note: slow ? `${g.lagByPartition[x.index]} orders waiting, and growing` : "keeps up" };
    });
const names = g.members.filter((m) => !m.assigned.length).map((m) => m.id.slice(1));
    const idle = names.length ? [{ id: 100, ok: false, text: `Consumer${names.length > 1 ? "s" : ""} ${names.join(", ").replace(/, (\d+)$/, " and $1")}`, note: "no partition, no work" }] : [];
    strips.push({ label: "Partitions that keep up", good: parts.filter((x) => x.ok).length, total: parts.length, cells: [], pick: false, rows: [...parts, ...idle] });
    chart = { label: "Orders waiting to be read", values: lag, max: Math.max(40, ...lag), now: `${g.lag} after ${SECONDS} s`, seconds: SECONDS };
    checks = [{ label: "Every partition keeps up", ok: won }];
  } else if (id === "replay") {
    const a = s.groups.find((x) => x.name === "analytics");
    const total = s.topics[0].partitions.reduce((n, x) => n + x.hw, 0);
    // "latest" starts behind the old orders, so what it read starts there too
    const missed = !a ? old : o.group === "latest" ? old : 0;
    strips.push({ ...strip("Orders analytics received", total, Array.from({ length: a ? missed + a.lag : total }, (_, i) => (i < missed ? i : total - 1 - (i - missed))).sort((x, y) => x - y), 120), axis: ["oldest", "newest"], pick: false });
    checks = [{ label: "Analytics has the old orders too", ok: won, now: `${a && o.group === "earliest" ? old : 0} of ${old}` }];
  } else {
    const label = id === "twodown" ? "Confirmed orders with two copies or more" : "Confirmed orders that still exist";
    strips.push({ ...strip(label, confirmed, tidy, 120, axis), pick: false });
    checks =
      id === "lose"
        ? [{ label: "A confirmed order is lost", ok: won, now: `${stats.lost}` }]
        : id === "failsafe"
          ? [
              { label: "No confirmed order is lost", ok: stats.lost === 0, now: `${stats.lost} lost` },
              { label: "New orders are still confirmed after the failure", ok: s.topics[0].partitions.every((x) => !x.offline && x.leader !== null) && confirmed > 0 },
            ]
          : [{ label: "Orders with a single copy are refused", ok: won, now: `${stats.rejected} refused` }];
  }
  return {
    won,
    checks,
    strips,
    chart,
    log: brief(
      log
        .filter((e) => e.level !== "info" && !e.msg.startsWith("Challenge"))
        .map((e) => ({ who: /^orders|^Topic|^Broker/.test(e.msg) ? "Cluster" : /^Group|^Consumer/.test(e.msg) ? "Consumers" : "Cluster", what: e.msg, tone: e.level === "bad" || e.level === "warn" ? ("bad" as const) : ("" as const), when: `${e.t.toFixed(1)} s`, kind: e.msg.replace(/[\d]+/g, "#") })),
    ),
  };
}

export const kafkaCases: CaseTopic = playTopic<Settings>({
  noun: "order",
  plural: "orders",
  board: "Do it by hand on the cluster",
  nodes: { producer: "Shop (producer)", topic: "Orders topic", group: "Fulfilment", analytics: "Analytics" },
  challenges: CHALLENGES.map((c) => ({ ...c, ...TEXT[c.id] })),
  specs: SPECS,
  moves: MOVES,
  play,
});
