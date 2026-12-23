import Link from "next/link";
import { Callout, Prose, Term } from "@/components/content";
import { getTopic } from "../registry";
import type { TopicContent } from "../types";
import { consumerParts } from "./consumer-parts";
import { consumerQuiz, consumerReference } from "./consumer-reference";
import { drill } from "./interview";

export const content: TopicContent = {
  meta: getTopic("kafka")!,
  promise:
    "How Kafka moves, scales and protects your events. Then what happens inside a consumer group: rebalances, the poll limit, lag, bad records, retries, transactions and changing formats. Step through live diagrams, then break a cluster and a consumer yourself.",
  facts: ["36 steps", "Kafka Lab with 18 challenges", "Checked against Kafka 4.4"],
  parts: [
    {
      title: "How data flows",
      scene: "kafka-flow",
      steps: [
        {
          label: "The log",
          title: "A topic is an append-only log",
          state: { partitions: 1, consumers: 1, rate: 1.2 },
          body: (
            <>
              <p>
                The producer adds each event to the end of the log. Every event gets a position number, its{" "}
                <Term def="An event's position in a partition's log: 0, 1, 2… Offsets never change and are never reused.">
                  offset
                </Term>
                . The consumer reads in order and remembers how far it got: the blue line.
              </p>
              <p>
                Faded blocks have been processed but are{" "}<strong>still in the log</strong>. Reading doesn&apos;t delete
                anything. That single fact is what separates Kafka from a queue.
              </p>
            </>
          ),
        },
        {
          label: "The log",
          title: "Many readers, one copy of the data",
          state: { partitions: 1, consumers: 1, group2: 1, rate: 1.2 },
          body: (
            <>
              <p>
                An analytics service now reads the same topic. It forms its own{" "}
                <Term def="A set of consumers sharing one group.id. The group reads the topic once, dividing partitions between its members, and tracks its own offsets.">
                  consumer group
                </Term>{" "}
                with its own position (orange line), starting further back to re-read history.
              </p>
              <p>
                Neither service slows the other, and the producer doesn&apos;t know either exists. You can add a reader
                years later and replay everything.
              </p>
            </>
          ),
        },
        {
          label: "Scaling",
          title: "Traffic spikes",
          state: { partitions: 1, consumers: 1, rate: 5 },
          body: (
            <>
              <p>
                The producer now sends 5 events a second; the consumer manages 2. Solid blocks pile up. That backlog is{" "}
                <Term def="How far a consumer group is behind: the newest offset minus the group's committed offset, per partition.">
                  lag
                </Term>
                , the number you&apos;ll watch most in production.
              </p>
              <p>
                A second consumer in the same group wouldn&apos;t help: one log is read in order, so only one member of
                a group reads it.
              </p>
            </>
          ),
          fix: (
            <>
              <p>
                <strong>Is it a problem?</strong> Lag that rises during a burst and falls afterwards is Kafka doing its job: the log
                buffers the spike. It’s a problem when lag keeps rising, or when the delay matters to users.
              </p>
              <ul>
                <li>
                  First make each consumer faster: batch the database writes, avoid one network call per event, and process I/O-bound
                  work concurrently.
                </li>
                <li>Then read in parallel: more partitions, and more consumers in the group. The next three steps show how.</li>
                <li>Watch lag per partition, and alert when it keeps growing, not on a fixed number.</li>
              </ul>
            </>
          ),
        },
        {
          label: "Scaling",
          title: "Split the log into partitions",
          state: { partitions: 3, consumers: 1, rate: 5 },
          body: (
            <>
              <p>
                So a topic is split into{" "}
                <Term def="One of the independent, ordered logs a topic is split into. Each has its own offsets, and can live on a different broker.">
                  partitions
                </Term>
                : independent logs, each with its own offsets. The producer picks one per event from its key:{" "}
                <code>hash(key) % partitions</code>. Each colour is a customer ID.
              </p>
              <p>
                One consumer still reads all three, so lag keeps growing. Partitions only make parallel reading{" "}
                <em>possible</em>.
              </p>
            </>
          ),
        },
        {
          label: "Ordering",
          title: "Same key, same partition",
          state: { partitions: 3, consumers: 1, rate: 5, highlight: "alice" },
          body: (
            <>
              <p>
                Follow{" "}<strong>alice</strong>. Every event of hers lands in the same partition, and a1, a2, a3… appear in
                exactly the order she made them.
              </p>
              <p>
                That&apos;s Kafka&apos;s ordering guarantee, and it&apos;s narrow:{" "}
                <strong>order holds within a partition, never across partitions.</strong>{" "}alice&apos;s events are ordered
                relative to each other, not relative to bob&apos;s.
              </p>
            </>
          ),
        },
        {
          label: "Consumer groups",
          title: "The group divides the partitions",
          state: { partitions: 3, consumers: 3, rate: 5 },
          body: (
            <>
              <p>
                Run three instances of the fulfilment service with the same{" "}<code>group.id</code>. Kafka assigns each
                partition to exactly one member of the group.
              </p>
              <p>
                Capacity is now 6 a second and the backlog drains. No locks are needed: no two members of a group ever
                read the same partition.
              </p>
            </>
          ),
        },
        {
          label: "Consumer groups",
          title: "What about a fourth?",
          state: { partitions: 3, consumers: 3, rate: 5, ghost: true },
          predict: {
            question: "Three partitions, four consumers. What does the fourth one do?",
            options: [
              "Takes over half of one partition's events",
              "Reads every partition as a backup",
              "Gets no partition and sits idle",
              "Makes Kafka create a fourth partition",
            ],
            answer: 2,
            whyTitle: "It sits idle. Watch C4.",
            why: (
              <>
                Within a group, a partition has at most one reader; that&apos;s what keeps it in order. So{" "}
                <strong>the partition count is your ceiling on parallelism</strong>: size it for the peak you expect.
              </>
            ),
            reveal: { partitions: 3, consumers: 4, rate: 5 },
          },
          fix: (
            <>
              <p>When the group needs more parallelism than it has partitions:</p>
              <ul>
                <li>
                  <strong>Add partitions</strong> (<code>kafka-topics --alter --partitions 6</code>). It’s quick, but{" "}
                  <code>hash(key) % partitions</code> changes, so existing keys move to other partitions and lose ordering at that
                  moment. Best done while producers are paused, or avoided by creating the topic with headroom.
                </li>
                <li>
                  <strong>Process in parallel inside each consumer:</strong> fan a partition’s events out to worker threads by key, so
                  each key stays in order. Confluent’s Parallel Consumer does this, but commits get trickier.
                </li>
              </ul>
              <p>An idle spare consumer isn’t wasted: it takes over a partition at once if a member fails.</p>
            </>
          ),
        },
        {
          label: "Failure",
          title: "A consumer crashes",
          state: { partitions: 3, consumers: 3, rate: 5, crash: 1, commitEvery: 2 },
          body: (
            <>
              <p>
                Consumers save their position by{" "}
                <Term def="Saving a consumer group's position for a partition in Kafka, so a restart continues from there.">
                  committing
                </Term>{" "}
                offsets, here every 2 seconds. When C2 dies, the group{" "}
                <Term def="Redistributing partitions among a group's live members after one joins or leaves. In the classic protocol, everyone pauses until it finishes.">
                  rebalances
                </Term>
                : reading pauses while its partition moves to a survivor.
              </p>
              <p>
                The survivor resumes from C2&apos;s{" "}<strong>last commit</strong>, so events C2 processed but hadn&apos;t
                committed are processed again (dashed orange). That&apos;s{" "}<strong>at-least-once</strong>{" "}delivery, and
                why consumers must be idempotent.
              </p>
            </>
          ),
          fix: (
            <>
              <p>
                <strong>Make reprocessing harmless.</strong> An idempotent consumer has the same effect whether it handles an event once
                or twice:
              </p>
              <ul>
                <li>
                  Record each event’s ID in a <code>processed_events</code> table with a unique constraint,{" "}
                  <em>in the same database transaction</em> as the change itself. A repeat fails the insert and is skipped.
                </li>
                <li>
                  Or write in a way that repeats safely: an upsert keyed by the event ID, or “set status to shipped” instead of
                  “add 1”.
                </li>
                <li>
                  For calls to other services, send the event ID as an idempotency key (see{" "}
                  <Link href="/payments">payments</Link>).
                </li>
              </ul>
              <p>
                Commit <em>after</em> processing, never before: committing first turns a crash into a lost event. Committing more often
                makes the repeats fewer but doesn’t remove them. To make rebalances shorter, use the cooperative-sticky assignor (or the
                new consumer protocol in Kafka 4), plus <code>group.instance.id</code> so a quick restart doesn’t trigger one at all.
              </p>
            </>
          ),
        },
        {
          label: "Summary",
          title: "Partitions do two jobs",
          state: { partitions: 3, consumers: 3, rate: 3 },
          body: (
            <>
              <p>
                They&apos;re the{" "}<strong>unit of ordering</strong>: order only holds inside one. They&apos;re the{" "}
                <strong>unit of parallelism</strong>: each partition feeds one consumer per group.
              </p>
              <p>
                So you can&apos;t have more busy consumers than partitions, or keep order across them. Offsets belong to
                the group, so any number of groups can read the same data independently.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Durability",
      scene: "kafka-replication",
      steps: [
        {
          label: "Replication",
          title: "Every partition is stored three times",
          state: { acks: "all", rate: 2 },
          body: (
            <>
              <p>
                A partition lives on a{" "}
                <Term def="A Kafka server. A cluster has several; each stores some partitions' replicas.">broker</Term>,
                and brokers fail. With a{" "}
                <Term def="How many brokers hold a copy of each partition. 3 is the production norm.">
                  replication factor
                </Term>{" "}
                of 3, each partition has a copy on three brokers.
              </p>
              <p>
                One is the{" "}<strong>leader</strong>, which producers write to. Two{" "}<strong>followers</strong>{" "}keep fetching
                new writes from it. Each number is one write: it appears on the leader first, then on the followers.
              </p>
            </>
          ),
        },
        {
          label: "Replication",
          title: "In-sync replicas and the high watermark",
          state: { acks: "all", rate: 2 },
          body: (
            <>
              <p>
                Followers that keep up form the{" "}
                <Term def="In-sync replicas: the leader plus every follower caught up within replica.lag.time.max.ms (30 s by default).">
                  ISR
                </Term>
                , the in-sync replica set. The{" "}
                <Term def="The offset up to which every in-sync replica has the data. Consumers can only read below it.">
                  high watermark
                </Term>{" "}
                (green line) marks how far{" "}<em>every</em>{" "}in-sync replica has copied.
              </p>
              <p>
                Consumers only read left of it. Faded blocks to its right exist on the leader but aren&apos;t safe yet.
              </p>
            </>
          ),
        },
        {
          label: "acks",
          title: 'When does "written" mean written?',
          state: { acks: "1", rate: 3 },
          body: (
            <>
              <p>
                The producer setting{" "}<code>acks</code>{" "}decides when the leader replies &quot;OK&quot;. With{" "}
                <code>acks=1</code>{" "}it replies as soon as{" "}<em>it</em>{" "}has the write, before any follower copies it.
              </p>
              <p>
                Fast, but look right of the green line: those writes are already acknowledged, and exist on one disk
                only.
              </p>
            </>
          ),
        },
        {
          label: "acks",
          title: "The leader crashes",
          state: { acks: "1", rate: 3 },
          predict: {
            question:
              "With acks=1, the leader crashes right after acknowledging writes the followers haven't copied. What happens to them?",
            options: [
              "The new leader fetches them from the crashed disk",
              "They're lost, though the producer was told they succeeded",
              "The producer sends them again",
              "Kafka waits for the old leader to return",
            ],
            answer: 1,
            whyTitle: "Lost. Watch the red outlines on Broker 1.",
            why: (
              <>
                A follower from the ISR becomes leader with whatever it had copied. The producer won&apos;t resend writes
                it was told succeeded, so the loss is silent. The next step shows the fix.
              </>
            ),
            reveal: { acks: "1", rate: 3, killLeader: true },
          },
        },
        {
          label: "acks",
          title: "The same crash with acks=all",
          state: { acks: "all", rate: 3, killLeader: true },
          body: (
            <>
              <p>
                With{" "}<code>acks=all</code>, the leader replies only once every in-sync replica has the write. Same crash:{" "}
                <strong>nothing acknowledged is lost</strong>. Unacknowledged writes are retried, without duplicates, by
                the idempotent producer.
              </p>
              <p>
                The cost is latency: each write waits for the slowest in-sync follower. It&apos;s the default since
                Kafka 3.0.
              </p>
            </>
          ),
        },
        {
          label: "ISR",
          title: "A slow follower drops out",
          state: { acks: "all", rate: 2, slow: 2 },
          body: (
            <>
              <p>
                Broker 3 slows down (a long GC pause, a struggling disk). After{" "}<code>replica.lag.time.max.ms</code>{" "}(30
                s by default; 2.5 s here) the leader removes it from the ISR.
              </p>
              <p>
                Now{" "}<code>acks=all</code>{" "}waits for Brokers 1 and 2 only.{" "}
                <strong>
                  &quot;All&quot; means all{" "}<em>in-sync</em>{" "}replicas
                </strong>
                , not all replicas.
              </p>
            </>
          ),
          fix: (
            <>
              <p>
                <strong>Notice it:</strong> <code>UnderReplicatedPartitions</code> goes above 0. Alert on it, because nothing else
                looks wrong yet: writes still succeed.
              </p>
              <p>
                <strong>Find out why the broker is slow:</strong> long GC pauses in its logs, disk latency (a failing disk, or another
                workload on the same disk), or network saturation. Fix that, and the follower catches up and rejoins the ISR on its own.
                If one broker leads too many busy partitions, move some leadership elsewhere (preferred leader election, or a
                reassignment).
              </p>
            </>
          ),
        },
        {
          label: "ISR",
          title: "The ISR shrinks to one",
          state: { acks: "all", minIsr: 1, rate: 2, slow: 2, down: [1] },
          body: (
            <>
              <p>
                Broker 2 is down too. The ISR is just the leader, so{" "}<code>acks=all</code>{" "}quietly behaves like{" "}
                <code>acks=1</code>: one copy, acknowledged. If the leader dies now, data is lost.
              </p>
              <p>Nothing warns the producer. Every write still succeeds. The next step closes this gap.</p>
            </>
          ),
        },
        {
          label: "ISR",
          title: "min.insync.replicas sets a floor",
          state: { acks: "all", minIsr: 2, rate: 2, slow: 2, down: [1] },
          body: (
            <>
              <p>
                With{" "}<code>min.insync.replicas=2</code>, the leader refuses{" "}<code>acks=all</code>{" "}writes when fewer than
                2 replicas are in sync. The producer gets{" "}<code>NotEnoughReplicas</code>{" "}instead of a weaker guarantee
                it never asked for.
              </p>
              <p>Safety over availability: writes stop rather than become fragile.</p>
            </>
          ),
          fix: (
            <>
              <p>
                <strong>What the producer does:</strong> it retries <code>NotEnoughReplicas</code> automatically, for up to{" "}
                <code>delivery.timeout.ms</code> (2 minutes by default). If a broker returns in time, nobody notices. After that the send
                fails, and your code decides: return an error to the caller, or keep the event somewhere durable (an{" "}
                <Term def="A table written in the same database transaction as the business change. A separate process publishes its rows to Kafka later, so nothing is lost while Kafka is unavailable.">outbox</Term>{" "}
                table) and publish it later.
              </p>
              <p>
                <strong>Recover:</strong> bring a broker back, and its replicas catch up and rejoin the ISR. Alert on{" "}
                <code>UnderMinIsrPartitionCount</code>. Don’t “fix” the outage by lowering <code>min.insync.replicas</code> or by turning
                on <code>unclean.leader.election.enable</code>: both bring back the silent data loss of the previous step.
              </p>
            </>
          ),
        },
        {
          label: "Summary",
          title: "The production recipe",
          state: { acks: "all", minIsr: 2, rate: 2 },
          body: (
            <>
              <p>
                <code>replication.factor=3</code>,{" "}<code>acks=all</code>,{" "}<code>min.insync.replicas=2</code>. Any one
                broker can fail with no data loss and no pause in writes. If two fail together, writes stop with errors,
                but nothing acknowledged is lost.
              </p>
              <p>
                That was the broker’s side. Next: what can go wrong in your consumer. Or try this part first, in the{" "}<Link href="/kafka/lab">Kafka Lab</Link>.
              </p>
            </>
          ),
        },
      ],
    },
    ...consumerParts,
  ],
  lab: {
    blurb:
      "Two boards. On the first you build a cluster and kill brokers. On the second you run a consumer group for 20 minutes of a bank’s payments, through crashes, releases and an outage.",
    items: [
      "Survive Black Friday",
      "Lose an acknowledged write",
      "Survive a broker failure",
      "Fail safe, not silent",
      "Cool down a hot partition",
      "More consumers than partitions",
      "Replay the history",
      "Lost when an instance dies",
      "The same payments, again and again",
      "Every release stops the payments",
      "Twice the consumers, same lag",
      "24 workers, six partitions",
      "Two bad records",
      "Three minutes without a database",
      "The retry that came too late",
      "Exactly once, they said",
      "The field that went away",
      "Ship it",
    ],
  },
  reference: [
    drill,
    {
      id: "guarantees",
      title: "Delivery guarantees",
      description:
        "Compare at-most-once, at-least-once, and exactly-once delivery in Kafka, and why idempotent consumers are the practical default.",
      body: (
        <Prose>
          <p>
            <strong>When</strong>{" "}you acknowledge decides{" "}<strong>what</strong>{" "}can go wrong.
          </p>
          <table>
            <thead>
              <tr>
                <th>Guarantee</th>
                <th>How you get it</th>
                <th>What can happen</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>At most once</td>
                <td>
                  Commit the offset{" "}<em>before</em>{" "}processing, or{" "}<code>acks=0</code>
                </td>
                <td>Events lost on a crash, never duplicated</td>
              </tr>
              <tr>
                <td>At least once</td>
                <td>
                  Commit{" "}<em>after</em>{" "}processing,{" "}<code>acks=all</code>
                </td>
                <td>Nothing lost; events can be processed twice</td>
              </tr>
              <tr>
                <td>Exactly once</td>
                <td>
                  Idempotent producer + transactions +{" "}<code>isolation.level=read_committed</code>
                </td>
                <td>
                  Only for read → process → write{" "}<em>back into Kafka</em>
                </td>
              </tr>
            </tbody>
          </table>
          <Callout kind="insight" title="The practical default">
            <p>
              Use at-least-once delivery with an{" "}<strong>idempotent consumer</strong>, so processing an event twice has
              the same effect as once. Kafka&apos;s exactly-once stops at Kafka&apos;s edge: once your consumer writes
              to a database or calls an API, you need idempotency anyway.
            </p>
          </Callout>
          <pre>
            <code>
              <span className="c">{"// ✗ Not idempotent: a redelivered event doubles the balance"}</span>
              {"\naccount.balance += event.amount;\n\n"}
              <span className="c">{"// ✓ Idempotent: the event ID is recorded in the same DB transaction"}</span>
              {"\n"}
              <span className="k">if</span>
              {" (processedEvents.insertIfAbsent(event.id)) {\n  account.balance += event.amount;\n}"}
            </code>
          </pre>
        </Prose>
      ),
    },
    ...consumerReference,
    {
      id: "retention",
      title: "Retention & compaction",
      description:
        "Understand Kafka cleanup.policy options: time- or size-based deletion versus key-based log compaction and tombstones.",
      body: (
        <Prose>
          <p>
            Because reading doesn&apos;t delete, something else must. Each topic has a{" "}<code>cleanup.policy</code>:
          </p>
          <table>
            <thead>
              <tr>
                <th>Policy</th>
                <th>Keeps</th>
                <th>Use for</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <code>delete</code>{" "}(default)
                </td>
                <td>
                  Everything newer than{" "}<code>retention.ms</code>{" "}(7 days by default) or under{" "}
                  <code>retention.bytes</code>
                </td>
                <td>Event streams: orders, clicks, logs</td>
              </tr>
              <tr>
                <td>
                  <code>compact</code>
                </td>
                <td>
                  The{" "}<strong>latest value for each key</strong>, forever
                </td>
                <td>Current state: an address, a config, a cache source</td>
              </tr>
            </tbody>
          </table>
          <figure>
            <svg
              viewBox="0 0 640 150"
              role="img"
              aria-label="Before compaction the log holds k1=a, k2=b, k1=c, k3=d, k2=null, k1=e. After compaction it holds k3=d, k2=null (a tombstone, removed later) and k1=e."
            >
              <text x="0" y="22" fontSize="12" fontFamily="ui-monospace,monospace" fill="currentColor" opacity=".6">
                before
              </text>
              <g fontSize="12" fontFamily="ui-monospace,monospace" textAnchor="middle" fill="currentColor">
                <rect x="70" y="6" width="80" height="26" rx="5" fill="#e4572e" opacity=".2" />
                <text x="110" y="24">k1=a</text>
                <rect x="160" y="6" width="80" height="26" rx="5" fill="#22998b" opacity=".2" />
                <text x="200" y="24">k2=b</text>
                <rect x="250" y="6" width="80" height="26" rx="5" fill="#e4572e" opacity=".2" />
                <text x="290" y="24">k1=c</text>
                <rect x="340" y="6" width="80" height="26" rx="5" fill="#7b5cd6" opacity=".2" />
                <text x="380" y="24">k3=d</text>
                <rect
                  x="430"
                  y="6"
                  width="80"
                  height="26"
                  rx="5"
                  fill="#22998b"
                  opacity=".2"
                  stroke="#22998b"
                  strokeDasharray="3 2"
                />
                <text x="470" y="24">k2=null</text>
                <rect x="520" y="6" width="80" height="26" rx="5" fill="#e4572e" opacity=".2" />
                <text x="560" y="24">k1=e</text>
              </g>
              <text x="0" y="110" fontSize="12" fontFamily="ui-monospace,monospace" fill="currentColor" opacity=".6">
                after
              </text>
              <g fontSize="12" fontFamily="ui-monospace,monospace" textAnchor="middle" fill="currentColor">
                <rect x="340" y="94" width="80" height="26" rx="5" fill="#7b5cd6" opacity=".2" />
                <text x="380" y="112">k3=d</text>
                <rect
                  x="430"
                  y="94"
                  width="80"
                  height="26"
                  rx="5"
                  fill="#22998b"
                  opacity=".2"
                  stroke="#22998b"
                  strokeDasharray="3 2"
                />
                <text x="470" y="112">k2=null</text>
                <rect x="520" y="94" width="80" height="26" rx="5" fill="#e4572e" opacity=".2" />
                <text x="560" y="112">k1=e</text>
              </g>
              <g stroke="currentColor" opacity=".25">
                <path d="M380 36 V88" />
                <path d="M470 36 V88" />
                <path d="M560 36 V88" />
              </g>
              <text x="110" y="60" fontSize="11" fill="currentColor" opacity=".55" textAnchor="middle">
                superseded,
              </text>
              <text x="110" y="74" fontSize="11" fill="currentColor" opacity=".55" textAnchor="middle">
                removed
              </text>
            </svg>
            <figcaption>
              Compaction keeps the newest record per key; offsets don&apos;t change. A record with a null value is a{" "}
              <strong>tombstone</strong>: it deletes its key and is itself removed after{" "}
              <code>delete.retention.ms</code>.
            </figcaption>
          </figure>
        </Prose>
      ),
    },
    {
      id: "when",
      title: "When to use Kafka",
      description:
        "Learn when Kafka fits—multi-consumer event streams, clickstreams, audit logs, and CDC—and when HTTP, gRPC, or simpler queues are better.",
      body: (
        <Prose>
          <p>
            Kafka earns its operational cost when{" "}<strong>several things care about the same events</strong>, or you need
            to{" "}<strong>replay</strong>{" "}them.
          </p>
          <table>
            <thead>
              <tr>
                <th>Situation</th>
                <th>Kafka?</th>
                <th>Why</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>&quot;Order placed&quot; must reach billing, email, analytics, search</td>
                <td className="yes">Yes</td>
                <td>One write, many independent consumer groups</td>
              </tr>
              <tr>
                <td>Clickstream aggregated per minute</td>
                <td className="yes">Yes</td>
                <td>High volume, ordered per key, stream processing</td>
              </tr>
              <tr>
                <td>Audit log / event sourcing</td>
                <td className="yes">Yes</td>
                <td>The log is the record; replay rebuilds state</td>
              </tr>
              <tr>
                <td>Change data capture from a database</td>
                <td className="yes">Yes</td>
                <td>Debezium → Kafka is the standard pipeline</td>
              </tr>
              <tr>
                <td>Request/response between two services</td>
                <td className="no">No</td>
                <td>Use HTTP or gRPC; you don&apos;t need replay</td>
              </tr>
              <tr>
                <td>A few background jobs for one worker pool</td>
                <td className="no">No</td>
                <td>A Postgres or Redis job queue is far simpler</td>
              </tr>
              <tr>
                <td>Per-message routing, priorities, delays</td>
                <td className="no">Usually not</td>
                <td>RabbitMQ or SQS fit queue semantics better</td>
              </tr>
            </tbody>
          </table>
        </Prose>
      ),
    },
    {
      id: "configs",
      title: "Configs that matter",
      description:
        "Key Kafka producer, consumer, and topic/broker settings, defaults, and why changing partition counts later breaks key ordering.",
      body: (
        <Prose>
          <p>Hundreds of settings exist. These change the behaviour you&apos;ve seen in the diagrams and the lab.</p>
          <h4>Producer</h4>
          <table>
            <thead>
              <tr>
                <th>Setting</th>
                <th>Default</th>
                <th>What it does</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <code>acks</code>
                </td>
                <td>
                  <code>all</code>
                </td>
                <td>
                  When a write counts as done. Keep{" "}<code>all</code>.
                </td>
              </tr>
              <tr>
                <td>
                  <code>enable.idempotence</code>
                </td>
                <td>
                  <code>true</code>
                </td>
                <td>Retries can&apos;t create duplicates or reorder a partition.</td>
              </tr>
              <tr>
                <td>
                  <code>linger.ms</code>{" "}/{" "}<code>batch.size</code>
                </td>
                <td>5 ms / 16 KB</td>
                <td>Wait briefly to batch writes. It was 0 before Kafka 4.0. 10–20 ms can raise throughput further.</td>
              </tr>
              <tr>
                <td>
                  <code>compression.type</code>
                </td>
                <td>
                  <code>none</code>
                </td>
                <td>
                  <code>lz4</code>{" "}or{" "}<code>zstd</code>{" "}cut network and disk use substantially.
                </td>
              </tr>
            </tbody>
          </table>
          <h4>Consumer</h4>
          <table>
            <thead>
              <tr>
                <th>Setting</th>
                <th>Default</th>
                <th>What it does</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <code>group.id</code>
                </td>
                <td>—</td>
                <td>Which group the consumer joins.</td>
              </tr>
              <tr>
                <td>
                  <code>enable.auto.commit</code>
                </td>
                <td>
                  <code>true</code>{" "}(every 5 s)
                </td>
                <td>Turn off and commit after processing for clearer at-least-once.</td>
              </tr>
              <tr>
                <td>
                  <code>auto.offset.reset</code>
                </td>
                <td>
                  <code>latest</code>
                </td>
                <td>
                  Where a{" "}<em>new</em>{" "}group starts:{" "}<code>earliest</code>{" "}replays history.
                </td>
              </tr>
              <tr>
                <td>
                  <code>max.poll.interval.ms</code>
                </td>
                <td>5 min</td>
                <td>Process a batch for longer than this and you&apos;re kicked out: a rebalance. See{" "}<Link href="/kafka/reference/rebalancing">Rebalancing</Link>.</td>
              </tr>
              <tr>
                <td>
                  <code>max.poll.records</code>
                </td>
                <td>500</td>
                <td>Lower it if each record is slow to process.</td>
              </tr>
            </tbody>
          </table>
          <h4>Topic / broker</h4>
          <table>
            <thead>
              <tr>
                <th>Setting</th>
                <th>Default</th>
                <th>What it does</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>partitions</td>
                <td>1 (on create)</td>
                <td>Ceiling on consumer parallelism. Adding more later remaps keys.</td>
              </tr>
              <tr>
                <td>
                  <code>replication.factor</code>
                </td>
                <td>1 (on create)</td>
                <td>Use 3 in production.</td>
              </tr>
              <tr>
                <td>
                  <code>min.insync.replicas</code>
                </td>
                <td>
                  <code>1</code>
                </td>
                <td>Set to 2 with RF=3.</td>
              </tr>
              <tr>
                <td>
                  <code>unclean.leader.election.enable</code>
                </td>
                <td>
                  <code>false</code>
                </td>
                <td>Keep false: never elect an out-of-sync replica and lose data.</td>
              </tr>
              <tr>
                <td>
                  <code>retention.ms</code>{" "}/{" "}<code>cleanup.policy</code>
                </td>
                <td>
                  7 days /{" "}<code>delete</code>
                </td>
                <td>How long data lives, or compaction.</td>
              </tr>
            </tbody>
          </table>
          <Callout kind="pitfall" title="Pitfall">
            <p>
              Adding partitions to an existing topic changes{" "}<code>hash(key) % N</code>: existing keys start landing in
              different partitions and lose their ordering at that moment. Choose the count up front, with headroom.
            </p>
          </Callout>
        </Prose>
      ),
    },
    {
      id: "ops",
      title: "Running it",
      description:
        "The five Kafka production metrics to alert on, plus how KRaft mode and the modern consumer group protocol simplify operations.",
      body: (
        <Prose>
          <h4>The five numbers to alert on</h4>
          <table>
            <thead>
              <tr>
                <th>Metric</th>
                <th>Healthy</th>
                <th>If not</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Consumer lag (per partition)</td>
                <td>Flat or falling</td>
                <td>Rising everywhere: faster work, then more consumers (up to partitions). One partition only: a hot key or a bad record. See{" "}<Link href="/kafka/reference/lag">Reading lag</Link>.</td>
              </tr>
              <tr>
                <td>
                  <code>UnderReplicatedPartitions</code>
                </td>
                <td>0</td>
                <td>A follower is falling behind or a broker is down.</td>
              </tr>
              <tr>
                <td>
                  <code>UnderMinIsrPartitionCount</code>
                </td>
                <td>0</td>
                <td>
                  <code>acks=all</code>{" "}writes are being rejected right now.
                </td>
              </tr>
              <tr>
                <td>
                  <code>OfflinePartitionsCount</code>
                </td>
                <td>0</td>
                <td>No leader: those partitions are unavailable.</td>
              </tr>
              <tr>
                <td>Rebalance rate</td>
                <td>Rare</td>
                <td>
                  Consumers timing out (<code>max.poll.interval.ms</code>) or crash-looping.
                </td>
              </tr>
            </tbody>
          </table>
          <Callout kind="insight" title="Modern Kafka">
            <p>
              Since 4.0, Kafka runs without ZooKeeper (KRaft mode only) and has a new consumer group protocol. You have to
              switch it on:{" "}<code>group.protocol=consumer</code>. Since 4.1, new clusters also remember which replicas were
              complete when the ISR shrank (eligible leader replicas), so a safe leader can be found more often. And since 4.2,
              {" "}<Link href="/kafka/reference/share-groups">share groups</Link>{" "}turn a topic into a queue.
            </p>
          </Callout>
        </Prose>
      ),
    },
    {
      id: "glossary",
      title: "Glossary",
      description:
        "Concise definitions of core Kafka terms: brokers, topics, partitions, offsets, consumer groups, ISR, high watermark, acks, and compaction.",
      body: (
        <Prose>
          <dl>
            <dt>Broker</dt>
            <dd>A Kafka server. A cluster has several, coordinated by a KRaft controller quorum.</dd>
            <dt>Topic</dt>
            <dd>A named stream of events, split into partitions.</dd>
            <dt>Partition</dt>
            <dd>An ordered, append-only log. The unit of ordering, parallelism and replication.</dd>
            <dt>Offset</dt>
            <dd>An event&apos;s position in a partition. Never changes, never reused.</dd>
            <dt>Key</dt>
            <dd>Optional value on each event that picks its partition. Same key → same partition.</dd>
            <dt>Consumer group</dt>
            <dd>
              Consumers sharing a{" "}<code>group.id</code>. Each partition goes to one member; the group has its own offsets.
            </dd>
            <dt>Commit</dt>
            <dd>Saving a group&apos;s offset for a partition, so a restart resumes there.</dd>
            <dt>Lag</dt>
            <dd>Latest offset minus committed offset: how far behind a group is.</dd>
            <dt>Rebalance</dt>
            <dd>Reassigning partitions when group membership changes.</dd>
            <dt>Static membership</dt>
            <dd>
              A fixed{" "}<code>group.instance.id</code>. A member that’s back in time keeps its partitions.
            </dd>
            <dt>Poison message</dt>
            <dd>A record that fails every time it’s read, and so blocks its partition.</dd>
            <dt>Dead-letter topic</dt>
            <dd>An ordinary topic for records that couldn’t be handled, with the error.</dd>
            <dt>Transaction</dt>
            <dd>Writes to several partitions and the offsets, all visible or none.</dd>
            <dt>Last stable offset</dt>
            <dd>
              Where the oldest open transaction starts.{" "}<code>read_committed</code>{" "}consumers read only up to there.
            </dd>
            <dt>Schema registry</dt>
            <dd>Stores the format of a topic’s records, and checks every new version of it.</dd>
            <dt>Share group</dt>
            <dd>Members share single records instead of partitions: a queue without order.</dd>
            <dt>Leader / follower</dt>
            <dd>The replica that takes writes, and the replicas that copy from it.</dd>
            <dt>ISR</dt>
            <dd>In-sync replicas: the leader plus followers that are caught up.</dd>
            <dt>High watermark</dt>
            <dd>The offset every in-sync replica has reached. Consumers read only below it.</dd>
            <dt>acks</dt>
            <dd>Producer setting: how many replicas must have a write before it&apos;s acknowledged.</dd>
            <dt>min.insync.replicas</dt>
            <dd>
              The minimum ISR size for{" "}<code>acks=all</code>{" "}writes to be accepted.
            </dd>
            <dt>Compaction</dt>
            <dd>Cleanup that keeps only the latest record per key.</dd>
            <dt>Tombstone</dt>
            <dd>A record with a null value: deletes its key under compaction.</dd>
          </dl>
        </Prose>
      ),
    },
  ],
  quiz: [
    {
      label: "Scaling",
      question:
        "A topic has 6 partitions and the consumer group runs 8 instances. During a spike you add 4 more. What happens to throughput?",
      options: [
        {
          text: "It rises by about 50%",
          why: "With 8 instances already, only 6 had partitions. More instances can't raise that.",
        },
        {
          text: "Unchanged, apart from a brief dip while the group rebalances",
          why: "Only 6 consumers can own a partition, so you were already at the ceiling. The new instances sit idle, and their arrival causes a brief rebalance dip.",
          right: true,
        },
        {
          text: "It doubles, because consumers share partitions",
          why: "Within a group, consumers never share a partition.",
        },
      ],
    },
    {
      label: "Ordering",
      question:
        "Payments for the same bank account must be applied in order; different accounts don't matter. What should the key be?",
      options: [
        {
          text: "No key, so events spread evenly",
          why: "With no key, events spread across partitions, so one account's payments can be processed out of order.",
        },
        {
          text: "The payment ID",
          why: "Payment IDs are unique, so an account's payments scatter across partitions.",
        },
        {
          text: "The account ID",
          why: "Same account → same partition → processed in order by one consumer, while different accounts still spread out.",
          right: true,
        },
      ],
    },
    {
      label: "Operations",
      question: "Lag is near zero on 11 of 12 partitions but climbing on partition 7. Most likely cause?",
      options: [
        {
          text: "The topic needs more partitions",
          why: "Too few partitions would raise lag everywhere, not on one.",
        },
        {
          text: "A hot key is sending most of its traffic to partition 7",
          why: "One key sending most of the traffic lands entirely on one partition, and a partition has only one reader per consumer group. Try it in the Lab's hot-partition challenge.",
          right: true,
        },
        {
          text: "The group needs more consumers",
          why: "More consumers can't help: partition 7 has exactly one reader per group.",
        },
      ],
    },
    {
      label: "Durability",
      question: "RF=3, acks=all, min.insync.replicas=2. Two of the three brokers fail at once. What happens?",
      options: [
        {
          text: "Writes continue on the surviving replica",
          why: "That's what min.insync.replicas=2 prevents: with one replica in sync, acks=all writes are refused.",
        },
        {
          text: "Producers get errors until a broker returns; nothing acknowledged is lost",
          why: "ISR (1) is below min.insync (2), so producers get NotEnoughReplicas errors until a broker returns. Nothing acknowledged is lost.",
          right: true,
        },
        {
          text: "Recent acknowledged writes are lost",
          why: "With acks=all, every acknowledged write was on every in-sync replica, so a survivor has it.",
        },
      ],
    },
    {
      label: "Delivery",
      question:
        "A consumer writes an event's result to the database, then crashes before committing the offset. What happens after the rebalance?",
      options: [
        {
          text: "Kafka skips it because the DB write succeeded",
          why: "Kafka doesn't know about the DB write; it only knows the last committed offset.",
        },
        {
          text: "The event is processed a second time",
          why: "The new owner starts from the last commit, so the event is processed again. That's at-least-once, and why the handler must be idempotent.",
          right: true,
        },
        {
          text: "The event is lost",
          why: "Uncommitted doesn't mean dropped: the event is still in the log.",
        },
      ],
    },
    {
      label: "Replay",
      question: "Analytics needs to reprocess last week's orders without disturbing fulfilment. What do you do?",
      options: [
        {
          text: "Reset the fulfilment group's offsets to last week",
          why: "Moving fulfilment's offsets would make fulfilment reprocess orders too.",
        },
        {
          text: "Start a new consumer group whose offsets begin at last week",
          why: "Offsets belong to the group. A new group starting from a timestamp replays history without affecting anyone else.",
          right: true,
        },
        {
          text: "Copy the topic to a new topic first",
          why: "Unnecessary: the data is already in the log, as long as retention covers it.",
        },
      ],
    },
    ...consumerQuiz,
  ],
  footnote:
    "Apache Kafka, explained visually · Diagrams and the lab are simplified simulations: rates and timeouts are scaled down so effects show in seconds.",
};
