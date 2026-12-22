/**
 * The Kafka Cluster Lab's diagnosis box: the single most important thing that is wrong (or the next
 * step of the running challenge), in plain words, with one fix. Pure: reads a LabSnapshot only.
 *
 * A fix either acts directly (kill or restart a broker, add a consumer or partition, open the form for
 * a new group) or selects a component and highlights the one setting to change (`focus`), together
 * with the value that solves it (`set`), so a test can follow the advice like a player would.
 */
import type { Acks, GroupView, KeyMode, LabSnapshot, OffsetReset, ProducerView, TopicView } from "./cluster-lab.ts";

export type KafkaFocus = "acks" | "keys" | "minIsr" | "partitions" | "consumers" | "reset";

export type KafkaTarget =
  | { kind: "producer"; id: number }
  | { kind: "topic"; name: string }
  | { kind: "group"; name: string }
  | { kind: "broker"; id: number }
  | { kind: "new-group" };

export type KafkaAction =
  | { kind: "kill-broker"; id: number }
  | { kind: "restart-broker"; id: number }
  | { kind: "add-consumer"; group: string }
  | { kind: "add-partition"; topic: string }
  | { kind: "restart-challenge" };

export interface KafkaFix {
  /** Button text when the fix acts directly; otherwise what to change, after "Try:". */
  label: string;
  target?: KafkaTarget;
  focus?: KafkaFocus;
  /** The value that solves it, for the highlighted setting. */
  set?: { acks?: Acks; keys?: KeyMode; minIsr?: number; reset?: OffsetReset };
  action?: KafkaAction;
}

export interface KafkaDiagnosis {
  level: "ok" | "warn" | "bad";
  title: string;
  why: string;
  fix: KafkaFix | null;
}

const LAG_LIMIT = 15;

const lost = (s: LabSnapshot) => s.producers.reduce((a, p) => a + p.stats.lost, 0);
const producerOf = (s: LabSnapshot, topic: string) => s.producers.find((p) => p.topic === topic);
const topicOf = (s: LabSnapshot, name: string) => s.topics.find((t) => t.name === name);
const live = (g: GroupView) => g.members.filter((m) => !m.dead).length;

/** A broker that leads a partition, preferring the one leading the most. */
function leaderBroker(s: LabSnapshot): number | null {
  const up = s.brokers.filter((b) => b.up && b.leads > 0).sort((a, b) => b.leads - a.leads);
  return up[0]?.id ?? null;
}

function upBroker(s: LabSnapshot): number | null {
  return s.brokers.find((b) => b.up)?.id ?? null;
}

function downBroker(s: LabSnapshot): number | null {
  return s.brokers.find((b) => !b.up)?.id ?? null;
}

const setAcks = (p: ProducerView, acks: Acks, label: string): KafkaFix => ({
  label,
  target: { kind: "producer", id: p.id },
  focus: "acks",
  set: { acks },
});

const ok = (title: string, why: string): KafkaDiagnosis => ({ level: "ok", title, why, fix: null });

/** Guidance for a running challenge; null when the general rules say it best. */
function challengeStep(s: LabSnapshot): KafkaDiagnosis | null {
  const c = s.challenge;
  if (!c) return null;
  if (c.won) return ok("Challenge complete", c.win);
  const p = s.producers[0];
  const t = s.topics[0];
  switch (c.id) {
    case "lose": {
      if (!p) return null;
      if (p.acks !== "1" && p.acks !== "0") {
        return {
          level: "warn",
          title: "Kafka won't lose this yet",
          why: "With acks=all the leader only says yes once every in-sync replica has the write, so any new leader has it too.",
          fix: setAcks(p, "1", "Set acks to 1, so the leader answers before followers copy"),
        };
      }
      const leader = leaderBroker(s);
      if (s.brokers.every((b) => b.up) && leader !== null) {
        return {
          level: "warn",
          title: "Now kill a leader",
          why: "With acks=1 the producer hears yes as soon as the leader has the write. If the leader dies before followers copy it, a follower takes over without it.",
          fix: { label: `Kill broker ${leader}`, action: { kind: "kill-broker", id: leader } },
        };
      }
      const down = downBroker(s);
      return {
        level: "warn",
        title: "Nothing lost this time",
        why: "It depends on timing: the followers had already copied every acknowledged write. Bring the broker back and kill a leader again.",
        fix: down !== null ? { label: `Restart broker ${down}`, action: { kind: "restart-broker", id: down } } : null,
      };
    }
    case "failsafe": {
      if (!p) return null;
      if (lost(s) > 0) {
        return {
          level: "bad",
          title: "Acknowledged writes were lost",
          why: "A broker died with acks=1, so writes the producer was told were safe existed on one disk only. Start again and change acks before killing anything.",
          fix: { label: "Restart the challenge", action: { kind: "restart-challenge" } },
        };
      }
      if (p.acks !== "all") {
        return {
          level: "warn",
          title: "A broker failure would lose acknowledged writes",
          why: "With acks=1 the leader answers before its followers have the write. If it dies, the new leader never had it.",
          fix: setAcks(p, "all", "Set acks to all"),
        };
      }
      const leader = leaderBroker(s);
      if (s.brokers.every((b) => b.up) && leader !== null) {
        return {
          level: "ok",
          title: "Ready for the test",
          why: "Every acknowledged write is now on all in-sync replicas. Kill a leader: a follower takes over with nothing missing.",
          fix: { label: `Kill broker ${leader}`, action: { kind: "kill-broker", id: leader } },
        };
      }
      return ok("Holding", "A broker is down, writes are still acknowledged and nothing is lost. Keep it like this for 5 seconds.");
    }
    case "twodown": {
      if (!t) return null;
      if (t.minIsr < 2) {
        return {
          level: "warn",
          title: "One copy would be enough to accept a write",
          why: "min.insync.replicas is 1, so with two brokers down acks=all still says yes with a single copy. One more disk failure and it's gone.",
          fix: { label: "Set min.insync.replicas to 2", target: { kind: "topic", name: t.name }, focus: "minIsr", set: { minIsr: 2 } },
        };
      }
      const downs = s.brokers.filter((b) => !b.up).length;
      if (downs < 2) {
        const id = upBroker(s);
        return {
          level: "ok",
          title: downs ? "Now a second broker" : "Ready: take two brokers down",
          why: "With min.insync.replicas=2 Kafka needs two in-sync copies to accept a write. Take away two brokers and see what it does instead.",
          fix: id !== null ? { label: `Kill broker ${id}`, action: { kind: "kill-broker", id } } : null,
        };
      }
      return ok("Refusing, not risking", "Writes fail with NotEnoughReplicas until a broker comes back. That's the choice: durability over availability.");
    }
    case "replay": {
      const others = s.groups.filter((g) => g.name !== "fulfilment");
      const earliest = others.find((g) => g.reset === "earliest");
      if (!earliest) {
        const skipped = others.find((g) => g.reset === "latest");
        return {
          level: "warn",
          title: skipped ? `${skipped.name} skipped the history` : "Nobody reads the old orders",
          why: skipped
            ? "It started from the latest offset, so it only sees orders from now on. The starting point only applies to a group with no committed offsets, so add a new group."
            : "fulfilment started from the latest offset when it was created, so it never saw what was already there. A new group can start from the earliest offset.",
          fix: { label: "Add a group that starts from the earliest offset", target: { kind: "new-group" }, focus: "reset", set: { reset: "earliest" } },
        };
      }
      return ok("Reading from the start", `${earliest.name} reads every order the topic still keeps, oldest first.`);
    }
    default:
      return null;
  }
}

function lagProblem(s: LabSnapshot): KafkaDiagnosis | null {
  for (const g of s.groups) {
    const t = topicOf(s, g.topic);
    const p = producerOf(s, g.topic);
    if (!t || g.rebalancing) continue;
    const parts = t.partitions.length;
    // Live consumers but an unread partition: the group is between a change and its next assignment.
    if (g.unowned.length && live(g) > 0) {
      return ok(`Group ${g.name} is assigning partitions`, "Kafka is deciding which consumer reads which partition. Reading starts again in a moment.");
    }
    if (g.unowned.length) {
      return {
        level: "bad",
        title: `Nobody reads ${t.name}`,
        why: `Group ${g.name} has no live consumer, so events pile up unread. Add one.`,
        fix: { label: "Add a consumer", action: { kind: "add-consumer", group: g.name } },
      };
    }
    if (!g.overloaded.length) continue;
    const lagHot = g.overloaded.length === 1 && p?.keys === "hot";
    if (lagHot && p) {
      return {
        level: "bad",
        title: `Partition ${g.overloaded[0]} gets half the traffic`,
        why: "One key sends half of all events, and a key always goes to the same partition, so one consumer drowns while the others wait. More consumers can't help.",
        fix: { label: "Spread the keys", target: { kind: "producer", id: p.id }, focus: "keys", set: { keys: "spread" } },
      };
    }
    const n = live(g);
    if (n > parts || (n === parts && g.idle === 0)) {
      return {
        level: "bad",
        title: n > parts ? `${g.idle} of ${n} consumers are idle` : `Group ${g.name} can't keep up`,
        why:
          n > parts
            ? `${t.name} has ${parts} partitions and a partition is read by one consumer of a group at a time, so the extra consumers wait. More partitions let them work.`
            : `Each of the ${n} consumers already has a partition and gets more events than it can process. Add a partition, then a consumer for it.`,
        fix: { label: "Add a partition", action: { kind: "add-partition", topic: t.name } },
      };
    }
    return {
      level: "bad",
      title: `Group ${g.name} can't keep up`,
      why: `${parts} partitions share ${n} consumer${n === 1 ? "" : "s"}, so some consumers read two partitions and fall behind. Add a consumer.`,
      fix: { label: "Add a consumer", action: { kind: "add-consumer", group: g.name } },
    };
  }
  return null;
}

function replicaProblem(s: LabSnapshot): KafkaDiagnosis | null {
  for (const t of s.topics) {
    const offline = t.partitions.find((p) => p.offline);
    if (offline) {
      const down = offline.replicas.find((b) => !s.brokers.find((x) => x.id === b)?.up);
      return {
        level: "bad",
        title: `${t.name}-${offline.index} is offline`,
        why: "Every replica that had the latest writes is on a broker that's down, so no leader can be chosen without losing data.",
        fix: down !== undefined ? { label: `Restart broker ${down}`, action: { kind: "restart-broker", id: down } } : null,
      };
    }
    const under = t.partitions.find((p) => p.isr.length < t.minIsr);
    if (under) {
      const down = downBroker(s);
      return {
        level: "warn",
        title: `Writes to ${t.name}-${under.index} are refused`,
        why: `Only ${under.isr.length} replica${under.isr.length === 1 ? " is" : "s are"} in sync and min.insync.replicas is ${t.minIsr}, so acks=all writes fail with NotEnoughReplicas instead of living on too few disks.`,
        fix: down !== null ? { label: `Restart broker ${down}`, action: { kind: "restart-broker", id: down } } : null,
      };
    }
  }
  const slow = s.brokers.find((b) => b.up && b.slow);
  if (slow) {
    return {
      level: "warn",
      title: `Broker ${slow.id} is slow`,
      why: "It falls behind its leaders and drops out of the in-sync replicas, so writes rest on fewer copies until it catches up.",
      fix: { label: `Look at broker ${slow.id}`, target: { kind: "broker", id: slow.id } },
    };
  }
  const down = downBroker(s);
  if (down !== null) {
    return {
      level: "warn",
      title: `Broker ${down} is down`,
      why: "Its partitions have new leaders and fewer in-sync copies. One more failure and some partitions may stop accepting writes.",
      fix: { label: `Restart broker ${down}`, action: { kind: "restart-broker", id: down } },
    };
  }
  return null;
}

function riskProblem(s: LabSnapshot): KafkaDiagnosis | null {
  const p = s.producers.find((x) => x.acks !== "all");
  if (p && lost(s) > 0) {
    return {
      level: "bad",
      title: "Acknowledged writes were lost",
      why: `With acks=${p.acks} the producer heard yes before followers had the write, and then the leader died.`,
      fix: setAcks(p, "all", "Set acks to all"),
    };
  }
  if (p) {
    return {
      level: "warn",
      title: `acks=${p.acks} can lose acknowledged writes`,
      why: p.acks === "0" ? "The producer doesn't wait for any answer, so it never knows what was lost." : "The leader answers before followers copy the write. If it dies in that moment, the write is gone.",
      fix: setAcks(p, "all", "Set acks to all"),
    };
  }
  const t: TopicView | undefined = s.topics.find((x) => x.rf > 1 && x.minIsr < 2);
  if (t) {
    return {
      level: "warn",
      title: "acks=all can still mean one copy",
      why: `min.insync.replicas is 1 on ${t.name}: if two brokers fail, writes are acknowledged with a single copy.`,
      fix: { label: "Set min.insync.replicas to 2", target: { kind: "topic", name: t.name }, focus: "minIsr", set: { minIsr: 2 } },
    };
  }
  return null;
}

export function diagnoseKafka(s: LabSnapshot): KafkaDiagnosis {
  const step = challengeStep(s);
  if (step) return step;
  const problem = lagProblem(s) ?? replicaProblem(s) ?? riskProblem(s);
  if (problem) return problem;
  const idle = s.groups.find((g) => g.idle > 0);
  if (idle) {
    return {
      level: "ok",
      title: `Healthy, with ${idle.idle} idle consumer${idle.idle === 1 ? "" : "s"}`,
      why: `Group ${idle.name} has more consumers than partitions. The spare ones only help when another consumer fails.`,
      fix: null,
    };
  }
  if (!s.topics.length) return ok("An empty cluster", "Add a topic, a producer and a consumer group to see events flow.");
  const lagging = s.groups.find((g) => g.lag > LAG_LIMIT);
  if (lagging) {
    return ok(`${lagging.name} is catching up`, `It has ${lagging.lag} events to read and reads faster than they arrive.`);
  }
  return ok("Healthy", "Every write is on its in-sync replicas and every group keeps up. Try breaking something.");
}
