/** The Consumer Lab challenges as questions with a few moves. The notes were read off the simulation. */
import { replayTopic, stripOf, type CaseSpec, type Move } from "../cases/cases.ts";
import { CHALLENGES, PipeLab, type PipeSnapshot } from "./lab.ts";
import { clock, fmtS, type IncidentType, type PipeConfig, type Who } from "./sim.ts";

const MOVES: Record<string, Move<PipeConfig>> = {
  after: { label: "Commit the offset after the work", patch: { commit: "after" }, on: "loop", chip: "commit after" },
  dedup: { label: "Store the payment’s ID in the same database transaction", patch: { dedup: true }, on: "ledger", chip: "knows the IDs" },
  tx: { label: "Write fee and offset in one Kafka transaction", patch: { output: "tx" }, on: "loop", chip: "transaction" },
  committed: { label: "Let the reader see only committed records", patch: { reader: "committed" }, on: "report", chip: "read_committed" },
  poll50: { label: "Take 50 records per poll instead of 500", patch: { pollRecords: 50 }, on: "loop", chip: "50 per poll" },
  poll15: { label: "Allow 15 minutes between two polls", patch: { pollInterval: 15 }, on: "group", chip: "15 min allowed" },
  cons12: { label: "Run 12 instances", patch: { consumers: 12 }, on: "group", chip: "12 instances" },
  cons24: { label: "Run 24 instances", patch: { consumers: 24 }, on: "group", chip: "24 instances" },
  coop: { label: "Move only the partitions that must move (cooperative-sticky)", patch: { assign: "cooperative" }, on: "group", chip: "cooperative" },
  newProtocol: { label: "Use the new protocol (group.protocol=consumer)", patch: { assign: "new" }, on: "group", chip: "new protocol" },
  static: { label: "Give each instance a fixed group.instance.id", patch: { staticId: true }, on: "group", chip: "fixed IDs" },
  batch: { label: "Write everything from one poll in one database transaction", patch: { write: "batch" }, on: "loop", chip: "one write per poll" },
  share: { label: "Use a share group instead of a consumer group", patch: { mode: "share" }, on: "group", chip: "share group" },
  log: { label: "Skip what can’t be read, and log it", patch: { bad: "log" }, on: "errors", chip: "skip and log" },
  dlt: { label: "Put failed records into a dead-letter topic", patch: { bad: "dlt" }, on: "errors", chip: "dead-letter topic" },
  ten: { label: "Try ten times at once, then give up", patch: { retry: "ten" }, on: "errors", chip: "10 tries" },
  wait: { label: "Retry in place, and wait longer each time", patch: { retry: "wait" }, on: "errors", chip: "wait and retry" },
  forward: { label: "Let the registry check FORWARD too (FULL)", patch: { compat: "full" }, on: "registry", chip: "FULL" },
  expand: { label: "Ask the team to add the new field and keep the old one", patch: { change: "add" }, on: "producer", chip: "both fields" },
};

const SPECS: Record<string, CaseSpec> = {
  commit: {
    map: "topic > group > loop > ledger",
    hurt: { loop: "commits first, works later", ledger: "payments are missing" },
    moves: ["after", ["tx", "A Kafka transaction covers topics and offsets. The ledger is a database, so it isn’t part of it."], "dedup", ["cons12", "Each instance that dies still takes the payments with it that it had committed."]],
  },
  "poll-limit": {
    map: "topic > group > loop > ledger",
    hurt: { group: "throws instances out", loop: "500 per poll, 0.9 s each" },
    moves: [
      ["cons12", "There are six partitions, so six of them wait. The other six still get 500 payments per poll."],
      "poll50",
      ["static", "A fixed ID helps when an instance restarts. These don’t restart, they’re too slow for the limit."],
      "poll15",
    ],
  },
  rebalance: {
    map: "topic > group > loop > ledger",
    hurt: { group: "all stop, twelve times", loop: "payments wait" },
    moves: [["cons12", "Twelve restarts mean 24 rebalances, and each one stops everybody."], "coop", ["poll50", "Smaller polls let the group stop sooner. It still stops."], "newProtocol", "static"],
  },
  "slow-lag": {
    map: "topic > group > loop > ledger",
    hurt: { topic: "6 partitions", loop: "0.8 s per payment", ledger: "one transaction each" },
    moves: [["cons12", "Six partitions, six readers. The six new instances have nothing to do."], ["static", "Nothing restarts here. The readers are too slow."], "batch"],
  },
  "share-group": {
    map: "topic > group > loop > partner",
    hurt: { group: "6 readers at most", partner: "1.5 s per message" },
    moves: ["cons24", ["batch", "The partner takes one message at a time, so a big transaction saves nothing."], "share"],
  },
  poison: {
    map: "topic > group > loop > errors, ledger",
    hurt: { topic: "partitions are stuck", errors: "no way out" },
    moves: [["log", "The others move on. But the two broken payments are gone, and nobody will ever repair them."], ["cons12", "Whoever gets the partition gets the same record first."], "dlt"],
  },
  outage: {
    map: "topic > group > loop > errors, ledger",
    hurt: { ledger: "down for 3 minutes", errors: "gives up after 1 s" },
    moves: [["dlt", "Nothing is lost now. But a thousand good payments wait in the dead-letter topic for someone to send them again."], "wait", ["after", "The offset was already committed after the work. Giving up counts as done, too."]],
  },
  "retry-order": {
    map: "topic > group > loop > errors, ledger",
    hurt: { errors: "sends them round again", ledger: "wrong order" },
    moves: [["ten", "In order again, because the ones that failed are in the dead-letter topic now, and not in the ledger."], ["share", "A share group has no order at all."], "wait"],
  },
  fees: {
    map: "topic > group > loop > fees > report",
    hurt: { loop: "writes, then commits", fees: "some fees twice", report: "counts all of them" },
    moves: ["tx", ["after", "It already does. That’s why a crash repeats the last fees."], "committed"],
  },
  schema: {
    map: "producer > registry > topic > loop > errors",
    hurt: { registry: "checks BACKWARD only", loop: "“amount” is missing", errors: "everything ends up here" },
    moves: [["log", "Now they aren’t even in the dead-letter topic."], "forward", ["wait", "However long it waits, the field won’t come back."], "expand"],
  },
  "ship-it": {
    map: "producer > registry > topic > group > loop > errors, ledger",
    hurt: { registry: "checks BACKWARD only", group: "all stop together", loop: "commits first", errors: "stuck, or gives up", ledger: "doesn’t know what it has" },
    moves: ["after", "dedup", "dlt", "forward", "wait", "newProtocol", "batch"],
  },
};

const NODES: Readonly<Record<string, string>> = {
  producer: "Other team’s producer",
  registry: "Schema registry",
  topic: "payments topic",
  group: "Consumer group",
  loop: "Your instances",
  errors: "When it fails",
  ledger: "Ledger database",
  partner: "Partner",
  fees: "fees topic",
  report: "Fee report",
};
export const WHO_LABEL: Readonly<Record<Who, string>> = { producer: "Producer", topic: "Topic", group: "Group", instance: "Instance", ledger: "Ledger", retry: "Retry topic", dlt: "Dead letters", fees: "fees topic" };

/** What a challenge counts, and the kinds of trouble it is about. */
const COUNT: Record<string, readonly [string, readonly IncidentType[]]> = {
  commit: ["Payments booked exactly once", ["lost", "twice"]],
  "poll-limit": ["Payments booked", ["waiting", "lost"]],
  rebalance: ["Payments booked within a minute", ["late", "waiting"]],
  "slow-lag": ["Payments booked within a minute", ["late", "waiting"]],
  "share-group": ["Messages sent within a minute", ["late", "waiting"]],
  poison: ["Payments booked or set aside", ["waiting", "lost"]],
  outage: ["Payments booked", ["lost", "parked"]],
  "retry-order": ["Payments booked, in order", ["order", "lost", "parked"]],
  fees: ["Fees that count once", ["twice", "lost", "waiting"]],
  schema: ["Payments booked", ["parked", "lost"]],
  "ship-it": ["Payments booked once, in order and in time", ["lost", "twice", "order", "late", "waiting", "parked"]],
};
const TIME = ["0 min", "20 min"] as const;
const num = (n: number): string => n.toLocaleString("en-US");

export const consumerCases = replayTopic<PipeSnapshot, PipeLab>({
  noun: "payment",
  plural: "payments",
  nodes: NODES,
  challenges: CHALLENGES,
  specs: SPECS,
  moves: MOVES,
  make: () => new PipeLab(),
  strips(s, id) {
    const [label, types] = COUNT[id];
    const bad = new Set(s.incidents.filter((i) => i.types.some((t) => types.includes(t))).map((i) => i.id));
    return [stripOf(label, Array.from({ length: s.metrics.payments }, (_, i) => i), bad, 240, TIME)];
  },
  chart(s, id) {
    if (id === "commit" || id === "fees" || id === "schema" || id === "retry-order") return undefined;
    const values = s.bins.map((b) => b.lag);
    return { label: "Payments waiting in the topic (lag)", values, max: Math.max(400, ...values), now: `${num(s.metrics.lagEnd)} at the end`, axis: TIME };
  },
  now: [
    [/can be read/, (s) => `${num(s.metrics.parked + s.metrics.lost)} can’t`],
    [/set aside/, (s) => num(s.metrics.parked)],
    [/lost/, (s) => `${num(s.metrics.lost)} lost`],
    [/missing/, (s) => num(s.metrics.lost + s.metrics.waiting)],
    [/twice/, (s) => num(s.metrics.twice)],
    [/thrown out/, (s) => `${s.metrics.kicks} times`],
    [/backlog/, (s) => `${num(s.metrics.lagEnd)} wait`],
    [/good payment waits/, (s) => num(s.metrics.waiting)],
    [/over a minute/, (s) => num(s.metrics.late + s.metrics.waiting)],
    [/in order/, (s) => `${num(s.metrics.disorder)} wrong`],
  ],
  story(s) {
    const p = s.payment;
    const end = p.end === "booked" ? `${s.faults.job === "mail" ? "sent" : s.faults.job === "fees" ? "fee written" : "booked"} after ${fmtS((p.doneAt ?? p.at) - p.at)}` : p.end === "parked" ? "in the dead-letter topic" : p.end === "lost" ? "never booked" : "still waiting";
    return {
      title: `Payment #${num(p.id + 1)}, account ${p.account + 1}, partition ${p.partition}: ${end}`,
      steps: [{ who: "Producer", what: `Payment arrives at offset ${num(p.offset)}`, when: clock(p.at), tone: "" as const }, ...p.steps.map((x) => ({ who: WHO_LABEL[x.who], what: x.label, when: clock(x.t), tone: (x.kind === "fail" ? "bad" : "") as "bad" | "" }))],
    };
  },
});
