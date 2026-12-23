import Link from "next/link";
import { Callout, Prose } from "@/components/content";
import type { QuizQuestion, RefSection } from "../types";

/** Defaults checked on 2026-12-23 against the Kafka 4.4, Spring for Apache Kafka 4.2 and Confluent Platform 8.4 documentation. */
export const consumerReference: RefSection[] = [
  {
    id: "rebalancing",
    title: "Rebalancing",
    description: "Classic, cooperative and new consumer group protocols compared, static membership, and the three timers that decide when a consumer is thrown out.",
    body: (
      <Prose>
        <p>A rebalance shares out the partitions again. It’s needed whenever a member joins, leaves or is thrown out. The question is who has to stop for it.</p>
        <table data-stack>
          <thead>
            <tr>
              <th>Protocol</th>
              <th>Who stops</th>
              <th>How to get it</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Classic, eager</td>
              <td>Everyone, until the slowest member has finished its poll</td>
              <td>
                What you get by default: <code>RangeAssignor</code> is first in the list
              </td>
            </tr>
            <tr>
              <td>Classic, cooperative</td>
              <td>Only partitions that move</td>
              <td>
                Remove <code>RangeAssignor</code> from <code>partition.assignment.strategy</code>, so that <code>CooperativeStickyAssignor</code> is left. One rolling restart
              </td>
            </tr>
            <tr>
              <td>New (KIP-848)</td>
              <td>Only partitions that move, and nobody waits for the slowest</td>
              <td>
                <code>group.protocol=consumer</code>. Ready for production since 4.0, but not the default in 4.4
              </td>
            </tr>
          </tbody>
        </table>
        <h4>Three timers</h4>
        <table data-stack>
          <thead>
            <tr>
              <th>Setting</th>
              <th>Default</th>
              <th>What it catches</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <code>heartbeat.interval.ms</code>
              </td>
              <td>3 s</td>
              <td>Nothing by itself: how often a member says it’s alive. At most a third of the session timeout</td>
            </tr>
            <tr>
              <td>
                <code>session.timeout.ms</code>
              </td>
              <td>45 s</td>
              <td>A dead process: no heartbeat for this long</td>
            </tr>
            <tr>
              <td>
                <code>max.poll.interval.ms</code>
              </td>
              <td>5 min</td>
              <td>A living process with stuck or slow code: no poll for this long</td>
            </tr>
          </tbody>
        </table>
        <p>
          With the new protocol, the first two are set on the broker (<code>group.consumer.heartbeat.interval.ms</code>, 5 s, and <code>group.consumer.session.timeout.ms</code>, 45 s). The client settings aren’t allowed there any more, nor is <code>partition.assignment.strategy</code>.
        </p>
        <Callout kind="note" title="Static membership">
          <p>
            With a <code>group.instance.id</code>, a member that shuts down doesn’t leave the group. If it’s back within the session timeout, nothing moves. The other side: its partitions have no reader until it’s back. Good for services that load a lot at the start, less so if every second counts.
          </p>
        </Callout>
        <p>
          See it move in the <Link href="/kafka/explain#22">explainer</Link>, or <Link href="/kafka/lab#c=rebalance">fix it in the lab</Link>.
        </p>
      </Prose>
    ),
  },
  {
    id: "lag",
    title: "Reading lag",
    description: "How to read kafka-consumer-groups output, what each lag pattern means, and which fix belongs to it.",
    body: (
      <Prose>
        <p>
          Lag is the end of the partition minus the committed offset. Always look at it <strong>per partition</strong>: the sum hides what’s going on.
        </p>
        <pre>
          <code>
            <span className="c">{"$ kafka-consumer-groups.sh --bootstrap-server … --describe --group ledger"}</span>
            {"\nTOPIC     PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG   CONSUMER-ID\npayments  0          41200           41203           3     ledger-1\npayments  1          38771           44120           5349  ledger-2\npayments  2          40988           40991           3     ledger-3"}
          </code>
        </pre>
        <table data-stack>
          <thead>
            <tr>
              <th>What you see</th>
              <th>What it usually is</th>
              <th>What to do</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Grows on all partitions</td>
              <td>The readers are too slow</td>
              <td>Make the work faster (batches), then up to one instance per partition, then more partitions</td>
            </tr>
            <tr>
              <td>Grows on one, offset moves</td>
              <td>A hot key</td>
              <td>A finer key</td>
            </tr>
            <tr>
              <td>Grows on one, offset stands still</td>
              <td>A record that can’t be read</td>
              <td>Dead-letter topic</td>
            </tr>
            <tr>
              <td>Grows on all, everyone busy, offsets stand still</td>
              <td>Polls take longer than the limit</td>
              <td>
                Smaller <code>max.poll.records</code>
              </td>
            </tr>
            <tr>
              <td>Jumps up at each release</td>
              <td>The whole group stops</td>
              <td>Cooperative or new protocol</td>
            </tr>
            <tr>
              <td>Grows, but only for read_committed readers</td>
              <td>A transaction that never ends</td>
              <td>Find the producer; keep the timeout short</td>
            </tr>
          </tbody>
        </table>
        <Callout kind="insight" title="Alert on time, not on a number">
          <p>
            A lag of 5,000 is nothing for one topic and a disaster for another. Ask how old the oldest waiting record is, or: lag ÷ (records handled per second − records arriving per second) = the seconds until you’ve caught up. If the lower part isn’t above zero, you never will.
          </p>
        </Callout>
      </Prose>
    ),
  },
  {
    id: "errors",
    title: "Retries & dead letters",
    description: "What to do when a Kafka consumer fails: retry in place, retry topics or a dead-letter topic, with Spring Kafka’s defaults and a safe configuration.",
    body: (
      <Prose>
        <p>First ask: will it ever work? If not, don’t retry. If so, wait long enough.</p>
        <table data-stack>
          <thead>
            <tr>
              <th>Way</th>
              <th>Order</th>
              <th>The others</th>
              <th>Use it for</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Retry in place, with pauses</td>
              <td>Kept</td>
              <td>The partition waits</td>
              <td>A database or service that’s down for everyone</td>
            </tr>
            <tr>
              <td>Retry topic</td>
              <td>Lost</td>
              <td>Go on</td>
              <td>Single failures, where order doesn’t matter</td>
            </tr>
            <tr>
              <td>Dead-letter topic</td>
              <td>Lost for this record</td>
              <td>Go on</td>
              <td>Records that will never work</td>
            </tr>
          </tbody>
        </table>
        <h4>Spring Kafka’s defaults</h4>
        <ul>
          <li>Ten deliveries without a pause, then one line in the log, and the offset moves on. That’s data loss with a clear conscience.</li>
          <li>
            Exceptions such as <code>DeserializationException</code> count as hopeless and aren’t retried.
          </li>
          <li>
            The dead-letter topic is called <code>&lt;topic&gt;-dlt</code>, and the record goes to the <strong>same partition number</strong>. So it needs at least as many partitions.
          </li>
          <li>
            <code>@RetryableTopic</code> makes three attempts, one second apart. The first one counts.
          </li>
        </ul>
        <h4>A safe setup</h4>
        <pre>
          <code>
            <span className="c">{"# application.yml: a broken record must reach the error handler"}</span>
            {"\nspring.kafka.consumer:\n  max-poll-records: 50\n  value-deserializer: org.springframework.kafka.support.serializer.ErrorHandlingDeserializer\n  properties:\n    spring.deserializer.value.delegate.class: io.confluent.kafka.serializers.KafkaAvroDeserializer\n\n"}
            <span className="c">{"// retry in place: 1 s, 2 s, 4 s … 30 s, for up to 10 minutes, then set it aside"}</span>
            {"\n@Bean\nDefaultErrorHandler errorHandler(KafkaTemplate<Object, Object> template,\n                                 KafkaListenerEndpointRegistry registry,\n                                 TaskScheduler scheduler) {\n  var backOff = new ExponentialBackOff(1_000, 2);\n  backOff.setMaxInterval(30_000);\n  backOff.setMaxElapsedTime(600_000);\n  return new DefaultErrorHandler(\n      new DeadLetterPublishingRecoverer(template),\n      backOff,\n      "}
            <span className="c">{"// pauses the partitions, but goes on polling"}</span>
            {"\n      new ContainerPausingBackOffHandler(\n          new ListenerContainerPauseService(registry, scheduler)));\n}"}
          </code>
        </pre>
        <Callout kind="pitfall" title="A dead-letter topic is a to-do list">
          <p>Decide three things before you need it: who gets the alert, how a record is repaired and sent again, and how long the topic keeps it. A record that’s sent again comes late and out of order, so the consumer must cope with that.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    id: "transactions",
    title: "Transactions",
    description: "Kafka transactions step by step: transactional.id and fencing, offsets in the transaction, read_committed and the last stable offset, and what they don’t cover.",
    body: (
      <Prose>
        <pre>
          <code>
            {"producer.initTransactions();                     "}
            <span className="c">{"// locks out an older producer with the same ID"}</span>
            {"\n"}
            <span className="k">while</span>
            {" (running) {\n  var records = consumer.poll(ofMillis(200));\n  producer.beginTransaction();\n  for (var r : records) producer.send(feeFor(r));\n  producer.sendOffsetsToTransaction(offsetsOf(records), consumer.groupMetadata());\n  producer.commitTransaction();                  "}
            <span className="c">{"// fees and offsets, or neither"}</span>
            {"\n}"}
          </code>
        </pre>
        <table data-stack>
          <thead>
            <tr>
              <th>Setting</th>
              <th>Default</th>
              <th>Why it matters</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <code>transactional.id</code>
              </td>
              <td>none</td>
              <td>One per producer, and the same after a restart. That’s how Kafka recognises and stops a zombie</td>
            </tr>
            <tr>
              <td>
                <code>transaction.timeout.ms</code>
              </td>
              <td>1 min</td>
              <td>After this, the coordinator aborts the transaction. Until then, committed-only readers wait</td>
            </tr>
            <tr>
              <td>
                <code>isolation.level</code>
              </td>
              <td>
                <code>read_uncommitted</code>
              </td>
              <td>
                Set <code>read_committed</code> in every consumer of the output
              </td>
            </tr>
            <tr>
              <td>
                <code>enable.auto.commit</code>
              </td>
              <td>
                <code>true</code>
              </td>
              <td>Turn it off: the offsets belong in the transaction</td>
            </tr>
          </tbody>
        </table>
        <p>
          In Kafka Streams, one line does all of it: <code>processing.guarantee=exactly_once_v2</code>.
        </p>
        <h4>Three things people mix up</h4>
        <table data-stack>
          <thead>
            <tr>
              <th>Feature</th>
              <th>Protects against</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Idempotent producer (on by default)</td>
              <td>Duplicates and wrong order from the producer’s own retries, within one session</td>
            </tr>
            <tr>
              <td>Transactions</td>
              <td>Half-done work across several partitions and the offsets, also after a restart</td>
            </tr>
            <tr>
              <td>Idempotent consumer (you build it)</td>
              <td>Repeats in everything outside Kafka: databases, e-mails, other services</td>
            </tr>
          </tbody>
        </table>
        <Callout kind="note" title="Since Kafka 4.0">
          <p>Transactions are stricter on the server: the producer’s epoch goes up with every transaction, so a late message can’t slip into the next one (KIP-890). It’s on by default with a 4.x cluster and 4.x clients.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    id: "schemas",
    title: "Schemas",
    description: "Schema registry compatibility modes, what each one allows, and whether to upgrade producers or consumers first.",
    body: (
      <Prose>
        <p>A topic is an interface that many teams use, and it also keeps old data. The registry (Confluent’s, or a compatible one) checks each new version of a format before anyone can write with it.</p>
        <table data-stack>
          <thead>
            <tr>
              <th>Rule</th>
              <th>Promise</th>
              <th>You may</th>
              <th>Upgrade first</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <code>BACKWARD</code> (default)
              </td>
              <td>New readers can read old data</td>
              <td>Remove a field, add one with a default</td>
              <td>Consumers</td>
            </tr>
            <tr>
              <td>
                <code>FORWARD</code>
              </td>
              <td>Old readers can read new data</td>
              <td>Add a field, remove one that had a default</td>
              <td>Producers</td>
            </tr>
            <tr>
              <td>
                <code>FULL</code>
              </td>
              <td>Both</td>
              <td>Add or remove fields with a default</td>
              <td>Anyone</td>
            </tr>
            <tr>
              <td>
                <code>NONE</code>
              </td>
              <td>Nothing</td>
              <td>Anything</td>
              <td>Everyone at once, and good luck</td>
            </tr>
          </tbody>
        </table>
        <p>
          These compare a new version with the <strong>last</strong> one only. If consumers replay from the beginning of the topic, use the <code>_TRANSITIVE</code> variant, which checks all of them.
        </p>
        <Callout kind="pitfall" title="A registry can’t check the meaning">
          <p>
            If <code>amount</code> stays a number but changes from euros to cents, every rule is satisfied, and every balance is wrong. A new meaning needs a new field name. For a change that no rule allows, write to a new topic and move the readers over.
          </p>
        </Callout>
      </Prose>
    ),
  },
  {
    id: "share-groups",
    title: "Share groups",
    description: "Kafka share groups (queues for Kafka) compared with consumer groups: parallelism, acknowledgement, redelivery, dead letters and order.",
    body: (
      <Prose>
        <p>Queues for Kafka (KIP-932), ready for production since Kafka 4.2. Same topics, another way to read them.</p>
        <table data-stack>
          <thead>
            <tr>
              <th></th>
              <th>Consumer group</th>
              <th>Share group</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>What a member gets</td>
              <td>Whole partitions</td>
              <td>Single records, from any partition</td>
            </tr>
            <tr>
              <td>Working at once</td>
              <td>At most one per partition</td>
              <td>As many as you like</td>
            </tr>
            <tr>
              <td>Order</td>
              <td>Kept in each partition</td>
              <td>None</td>
            </tr>
            <tr>
              <td>Progress</td>
              <td>One offset per partition</td>
              <td>Each record: accept, release, reject, or renew for more time</td>
            </tr>
            <tr>
              <td>A member dies</td>
              <td>Its partitions move after the session timeout</td>
              <td>Its records are handed out again after 30 s</td>
            </tr>
            <tr>
              <td>A record that can’t work</td>
              <td>Blocks, unless you handle it</td>
              <td>Given up after 5 deliveries. Since 4.4 Kafka can put it into a dead-letter topic by itself</td>
            </tr>
          </tbody>
        </table>
        <p>
          Use one for jobs that are slow and independent: e-mails, thumbnails, calls to a partner. Stay with a consumer group for anything with an account number in it. <Link href="/kafka/lab#c=share-group">Try it in the lab</Link>.
        </p>
      </Prose>
    ),
  },
];

export const consumerQuiz: QuizQuestion[] = [
  {
    label: "The poll limit",
    question: "All consumers are busy, heartbeats arrive, but the lag doesn’t move, and the log is full of CommitFailedException. What is it?",
    options: [
      { text: "The brokers are overloaded", why: "Then commits would be slow or time out. CommitFailedException means that the group no longer counts this consumer as a member." },
      { text: "One poll takes longer to work through than max.poll.interval.ms", why: "The group throws the consumer out in the middle of its work, its commit is refused, and the next owner starts with the same records. Poll fewer at once, or allow more time.", right: true },
      { text: "session.timeout.ms is too short", why: "Heartbeats come from their own thread and arrive on time. That timer has nothing to complain about." },
    ],
  },
  {
    label: "Rebalancing",
    question: "During each rolling release, all consumers of a group stop again and again. Which change does NOT help?",
    options: [
      { text: "group.protocol=consumer", why: "It helps: only the partitions that must move are moved, and the others go on." },
      { text: "A fixed group.instance.id for each pod", why: "It helps: a pod that’s back in time keeps its partitions, so there’s no rebalance." },
      { text: "Twice as many consumers", why: "More instances mean more restarts, and so more rebalances. With the eager protocol, each one stops everybody.", right: true },
    ],
  },
  {
    label: "Retries",
    question: "Account events must be handled in order. The database is sometimes away for a minute. How do you retry?",
    options: [
      { text: "With a retry topic, so that the partition isn’t blocked", why: "Then later events of the same account overtake the one that’s waiting. That’s the price of a retry topic." },
      { text: "In place, with growing pauses, and polling with the partitions paused", why: "The partition waits, so nothing can overtake. Polling goes on, so the group doesn’t throw the consumer out.", right: true },
      { text: "Ten times at once, then into the dead-letter topic", why: "Ten tries take a second and the outage takes a minute. A whole minute of good events ends up in the dead-letter topic." },
    ],
  },
  {
    label: "Transactions",
    question: "A service reads from Kafka and writes to PostgreSQL. It uses Kafka transactions and read_committed everywhere. Can a payment be booked twice?",
    options: [
      { text: "No, that’s what exactly-once means", why: "It only covers what’s written to Kafka. PostgreSQL commits by itself and doesn’t know about the Kafka transaction." },
      { text: "Yes, after a crash between the two commits", why: "The database has committed, Kafka hasn’t, so the payment comes again. The remedy is the payment’s ID in the same database transaction.", right: true },
      { text: "Only if acks isn’t “all”", why: "acks is about copies between brokers. It has no influence on what your consumer does twice." },
    ],
  },
  {
    label: "Schemas",
    question: "The registry uses BACKWARD. A producer team removes a required field and releases first. What happens?",
    options: [
      { text: "The registry refuses it", why: "BACKWARD allows removing fields: a new reader simply ignores them in old data." },
      { text: "Existing consumers that need the field fail", why: "They read new data with the old format. Only FORWARD or FULL checks that. BACKWARD assumes that consumers are upgraded first.", right: true },
      { text: "Kafka fills in the last known value", why: "Brokers don’t look into records. A default value can only come from the reader’s own schema, and a required field has none." },
    ],
  },
  {
    label: "Share groups",
    question: "Each record needs a 2-second call to a partner, order doesn’t matter, and the topic has 12 partitions. You need 40 calls at once. What fits best?",
    options: [
      { text: "A consumer group with 40 instances", why: "Only 12 would have a partition. The other 28 would do nothing." },
      { text: "A share group with 40 instances", why: "It hands out single records, so the number of partitions is no limit. You lose the order, and here that doesn’t matter.", right: true },
      { text: "A transaction around every 40 calls", why: "Transactions make writes atomic. They don’t make waiting for a partner any faster." },
    ],
  },
];
