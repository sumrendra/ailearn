import { Drill, Prose } from "@/components/content";
import type { RefSection } from "../types";

export const drill: RefSection = {
  id: "interview-drill",
  title: "Interview drill",
  description: "The Kafka questions backend interviews ask most, each with what’s being tested, a 30-second answer, a follow-up and where to practise it.",
  body: (
    <Prose>
      <p>Answer out loud first, then open the answer. Each question links to the step or lab challenge where you can see it happen.</p>

      <Drill
        q="Consumer lag keeps growing. What do you do?"
        tests="Whether you look at where the lag is before you add machines."
        follow="How many consumers can you add? (Up to the number of partitions. More than that sit idle.)"
        href="/kafka/lab#c=blackfriday"
        where="Lab: Survive Black Friday"
      >
        First I’d look at lag per partition. If it grows on all of them, the group is too slow: make processing faster (batch the database writes, move slow
        calls out), then add consumers up to the partition count, then partitions. If it grows on one, it’s a hot key or a stuck consumer, and more consumers
        won’t help. I’d also check whether the group keeps rebalancing, because nobody reads during that.
      </Drill>

      <Drill
        q="You have 3 partitions and 6 consumers in one group. What happens?"
        tests="The one rule that sets the limit on parallelism."
        follow="And if two different groups read the topic? (Each group gets every event and keeps its own offsets.)"
        href="/kafka/lab#c=idle"
        where="Lab: More consumers than partitions"
      >
        Three consumers get one partition each and three sit idle. Within a group a partition is read by one consumer at a time, which is what keeps its
        events in order. The idle ones only help when another fails. To use all six I need at least six partitions.
      </Drill>

      <Drill
        q="How do you guarantee order?"
        tests="That order exists per partition, not per topic."
        follow="What breaks it later? (Adding partitions: the same key can hash to a different one, so old and new events of that key are read separately.)"
        href="/kafka/explain#5"
        where="Explain: Same key, same partition"
      >
        Kafka keeps order inside a partition only. So I pick the key that needs order, such as the order ID, and all its events land in the same partition. I
        leave the idempotent producer on, so retries can’t reorder them, and I don’t hand events of the same key to parallel threads in the consumer.
      </Drill>

      <Drill
        q="The producer got a success, and the event is gone. How?"
        tests="acks, replication and which copy counts."
        follow="Is acks=all enough? (No. With min.insync.replicas at 1, “all” can mean one copy.)"
        href="/kafka/lab#c=lose"
        where="Lab: Lose an acknowledged write"
      >
        With acks=1 the leader says yes as soon as it has the write. If it dies before a follower copies it, the new leader never had it. The safe setup is
        three replicas, acks=all and min.insync.replicas=2, with unclean leader election off. Then every acknowledged write is on at least two brokers.
      </Drill>

      <Drill
        q="Three replicas, min.insync.replicas=2, and two brokers go down. What do clients see?"
        tests="Whether you can name the trade: durability over availability."
        follow="Could you keep accepting writes? (Only by lowering min.insync.replicas to 1, which means trusting a single disk.)"
        href="/kafka/lab#c=twodown"
        where="Lab: Fail safe, not silent"
      >
        Producers with acks=all get NotEnoughReplicas and retry until their delivery timeout. Consumers can still read what was committed, as long as an in-sync
        replica is up to lead. When a broker returns and catches up, writes resume. Refusing is the point: the alternative is saying yes with one copy.
      </Drill>

      <Drill
        q="Does Kafka give you exactly-once?"
        tests="Whether you know where the guarantee stops."
        follow="How do you make the consumer idempotent? (Save the event ID with a unique constraint in the same transaction as the work.)"
        href="/kafka/reference/guarantees"
        where="Reference: Delivery guarantees"
      >
        Inside Kafka, yes: an idempotent producer plus transactions covers read, process and write back to Kafka. Once I write to a database or call an API, no.
        There I use at-least-once: process first, commit the offset after, and make the consumer idempotent so a repeat changes nothing.
      </Drill>

      <Drill
        q="One partition has all the lag. Why, and how do you fix it?"
        tests="Hot keys, and that more consumers can’t help."
        follow="What does the suffix cost? (Order for that key is lost across the split, and readers must combine the parts.)"
        href="/kafka/lab#c=hotkey"
        where="Lab: Cool down a hot partition"
      >
        One key sends most of the traffic, and a key always goes to one partition, which has one consumer. I’d choose a finer key, such as order ID instead of
        merchant ID, if order per merchant isn’t needed. If only a few keys are hot, I’d add a suffix to those and spread them over several partitions.
      </Drill>

      <Drill
        q="One bad message crashes the consumer every time it’s read. What now?"
        tests="Poison messages, and what a stuck offset means."
        follow="What do you lose by moving on? (Order for that key. If order matters, park the whole key until it’s fixed.)"
        href="/kafka/explain#8"
        where="Explain: A consumer crashes"
      >
        The offset never moves past it, so the partition is stuck and lag grows. I’d retry a few times with backoff for temporary errors, then send the message
        to a dead-letter topic with the error and its original position, commit, and carry on. Someone gets an alert, and we can replay the topic after the fix.
      </Drill>

      <Drill
        q="A new team needs last month’s orders. Can they have them?"
        tests="That reading doesn’t delete, and that retention does."
        follow="They want to re-read after a bug. (Stop the group and reset its offsets to a time, and make sure the side effects are safe to repeat.)"
        href="/kafka/lab#c=replay"
        where="Lab: Replay the history"
      >
        If the topic still keeps them. They create their own consumer group with auto.offset.reset=earliest and read from the oldest event, without touching the
        other groups. The default retention is 7 days, so for a month we’d need longer retention, tiered storage, or a copy in the data warehouse.
      </Drill>
    </Prose>
  ),
};
