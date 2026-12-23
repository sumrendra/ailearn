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
        href="/kafka/lab#c=poison"
        where="Lab: Two bad records"
      >
        The offset never moves past it, so the partition is stuck and lag grows. A message that can’t be read won’t get better, so I don’t retry it: it goes to
        a dead-letter topic with the error and its original position, then commit and carry on. For temporary errors I retry with growing pauses instead.
        Someone gets an alert, and we can send the message again after the fix.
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

      <Drill
        q="You claim zero data loss. Walk me through it, end to end."
        tests="Whether you can follow one event from the source to the last write, and name every place where it can disappear."
        follow="Where can it still go wrong? (Retention shorter than the outage, a dead-letter topic nobody reads, or offsets that expired after 7 days without a consumer.)"
        href="/kafka/lab#c=commit"
        where="Lab: Lost when an instance dies"
      >
        At the source, an outbox: the event is saved in the same transaction as the business change. In Kafka, three copies, acks=all and min.insync.replicas=2.
        In the consumer, commit only after the work, so a crash repeats and doesn’t lose. The repeat is harmless, because the event’s ID is saved in the same
        database transaction. What can’t be handled goes to a dead-letter topic with an alert. And a daily reconciliation proves that it’s true.
      </Drill>

      <Drill
        q="Your consumers rebalance all the time. How do you find out why?"
        tests="The two ways to be thrown out, and which log line belongs to which."
        follow="What changes with group.protocol=consumer? (The broker assigns, only moving partitions stop, and the heartbeat and session settings live on the broker.)"
        href="/kafka/lab#c=poll-limit"
        where="Lab: The same payments, again and again"
      >
        Either the process is gone or it’s too slow. No heartbeats for 45 seconds means a crash, a long GC pause or the network: I look for restarts and
        OOMKilled pods. No poll for five minutes means that the work of one poll takes too long: the client logs that it left the group, and the commit fails.
        For the first I fix the pod. For the second I lower max.poll.records or make the work faster. If it only happens in releases, I use static membership or
        the cooperative protocol.
      </Drill>

      <Drill
        q="Retry topic or retry in place?"
        tests="That a retry topic gives up the order."
        follow="How long may you block? (Longer than max.poll.interval.ms only if you pause the partitions and keep polling.)"
        href="/kafka/lab#c=retry-order"
        where="Lab: The retry that came too late"
      >
        It depends on what’s broken and whether order matters. If the database is down, everything fails, so I wait in place with back-off: moving thousands of
        events elsewhere gains nothing. If single events fail and order doesn’t matter, a retry topic keeps the others going. For account events I don’t use
        one, because a later event would overtake the one that’s waiting.
      </Drill>

      <Drill
        q="How do Kafka transactions work?"
        tests="Offsets inside the transaction, the marker, and the reader’s part."
        follow="What if the producer hangs in the middle? (read_committed readers stop at the last stable offset until the coordinator aborts, after one minute by default.)"
        href="/kafka/explain#31"
        where="Explain: Read, calculate, write"
      >
        The producer registers a transactional.id, which locks out an older instance with the same ID. It writes to the output topics and sends the consumer
        offsets into the same transaction. On commit, the coordinator writes a marker to every partition involved. Readers with read_committed skip aborted
        records. So reading, processing and writing within Kafka is atomic. A database write in the middle isn’t.
      </Drill>

      <Drill
        q="Another team wants to rename a field in an event you consume. What do you say?"
        tests="Compatibility direction, and changing in steps."
        follow="Which rule would you set? (FULL, or FULL_TRANSITIVE if anyone replays old data. BACKWARD assumes that consumers go first.)"
        href="/kafka/lab#c=schema"
        where="Lab: The field that went away"
      >
        A rename is a removal plus an addition, and it breaks whoever reads the old name. So: add the new field and fill both, let every consumer move over in its
        own time, and remove the old one at the end. The registry should check both directions, so that a shortcut fails in the producer’s build and not in our
        production.
      </Drill>

      <Drill
        q="How do you choose the number of partitions?"
        tests="Numbers instead of a rule of thumb, and why changing it later hurts."
        follow="Why not simply 1,000? (More files and leaders per broker, longer failover, smaller batches, and more memory in every client.)"
        href="/kafka/lab#c=slow-lag"
        where="Lab: Twice the consumers, same lag"
      >
        From the slower side: peak rate divided by what one consumer can handle. With 26 million events a day the average is 300 a second, and a peak might be 3,000.
        If one consumer does 200 a second, I need 15, and I’d take 24 or 30 to have room. I decide early, because adding partitions later sends keys to other
        partitions and breaks their order at that moment.
      </Drill>
    </Prose>
  ),
};
