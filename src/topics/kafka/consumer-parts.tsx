import Link from "next/link";
import { Term } from "@/components/content";
import type { PartDef } from "../types";

/*
 * Part 3 replays src/engines/consumer/sim.ts (group-scene.ts): the numbers in the text were read off it, so change a
 * state and re-check the text. Parts 4 and 5 play scripted stories (story-scene.ts).
 * Typographic apostrophes (’) avoid the JSX entity/space quirk; spaces next to inline tags are {" "}.
 */
const RELEASE = { faults: { rate: 10, dbMs: 400, release: true }, from: 270, to: 570 } as const;
const SLOW = { rate: 10, dbMs: 800 } as const;
const BACKLOG = { rate: 3, partnerMs: 800, backlog: 2700 } as const;
const LIMIT = { pollRecords: 500, staticId: false } as const;

export const consumerParts: PartDef[] = [
  {
    title: "Inside a consumer group",
    scene: "kafka-group",
    steps: [
      {
        label: "The poll loop",
        title: "Poll, work, commit, and again",
        state: { faults: { rate: 8, dbMs: 400 } },
        body: (
          <>
            <p>
              Here are 20 minutes of a bank’s payments: six partitions, and six instances of your service. Each instance runs one loop: <code>poll()</code> brings up to 500 records, your code books them, and then the group’s position is{" "}
              <strong>committed</strong>.
            </p>
            <p>
              Kafka doesn’t know what your code does in between. It only sees two signs of life: a{" "}
              <Term def="A small message every few seconds that says “I’m still here”. A background thread sends it, so it arrives even when your code is stuck.">heartbeat</Term> every few seconds, and the next <code>poll()</code>. The next steps are about what happens when one of them is missing.
            </p>
          </>
        ),
      },
      {
        label: "Heartbeats",
        title: "An instance dies, and nobody notices for 45 seconds",
        state: { config: { staticId: false }, faults: { rate: 8, dbMs: 200, crash: true } },
        body: (
          <>
            <p>
              Four times an instance is killed (grey). It can’t say goodbye, so the group waits: only after 45 seconds without a heartbeat (<code>session.timeout.ms</code>) does it give the partition to someone else.
            </p>
            <p>
              Until then nobody reads that partition, and its lag grows. That the pod was back after 20 seconds doesn’t help: to the group it’s a <strong>new</strong> member, and the dead one still owns the partition.
            </p>
          </>
        ),
        fix: (
          <p>
            Give every instance a fixed name with <code>group.instance.id</code>, such as the pod name in a StatefulSet. When it comes back in time, it simply goes on with its partitions. A shorter session timeout finds dead instances sooner, but it also throws out healthy ones during a long garbage collection.
          </p>
        ),
      },
      {
        label: "The poll limit",
        title: "Busy, alive, and thrown out",
        state: { config: LIMIT, faults: BACKLOG, from: 0, to: 240 },
        predict: {
          question: "2,700 payments wait after a night of maintenance. Each takes 0.9 s, and one poll brings up to 500. All six instances are working. What will the lag look like after 20 minutes?",
          options: ["Close to zero: six instances work through it", "Still going down, slowly", "Higher than at the start"],
          answer: 2,
          whyTitle: "Higher: 6,300. Hardly anything is ever committed.",
          why: (
            <>
              <p>
                500 payments take seven and a half minutes, and Kafka allows five between two polls (<code>max.poll.interval.ms</code>). So the group takes the instance for stuck and gives its partition away. The instance works on without knowing (black), and then its commit is refused.
              </p>
              <p>The next owner starts from the old position, with the same 500. It can go on like this for ever.</p>
            </>
          ),
          reveal: { config: LIMIT, faults: BACKLOG },
        },
        fix: (
          <>
            <p>
              <strong>Recognise it:</strong> all instances are busy, the lag doesn’t move, and the log shows <code>CommitFailedException</code> and one rebalance after another.
            </p>
            <p>
              <strong>Fix it:</strong> set <code>max.poll.records</code> to what you can surely do in a minute or two, or raise <code>max.poll.interval.ms</code>. Better still, make the work faster.
            </p>
          </>
        ),
      },
      {
        label: "Rebalancing",
        title: "One restarts, all stop",
        state: { config: { assign: "eager", staticId: false }, ...RELEASE },
        body: (
          <>
            <p>
              Sharing out the partitions is called a{" "}
              <Term def="The group decides again which member reads which partition. It happens when a member joins, leaves or is thrown out, and when partitions are added.">rebalance</Term>. With the classic protocol’s default, everyone first gives back all partitions, waits until the last one is ready, and starts again.
            </p>
            <p>
              A release restarts six instances, one by one. Each leaves once and joins once: <strong>12 rebalances</strong> in about three minutes. Look at the red columns: every time, all of them stop. Some payments wait for over two minutes, though five of six instances were always up.
            </p>
          </>
        ),
        fix: <p>Don’t stop the ones that have nothing to do with it. That’s the next step.</p>,
      },
      {
        label: "Rebalancing",
        title: "Move only what has to move",
        state: { config: { assign: "new", staticId: false }, ...RELEASE },
        body: (
          <>
            <p>
              The same release, with the new protocol. When an instance leaves, only its partition moves, and the others don’t stop. The longest waits fall from over two minutes to 25 seconds. There are three ways to get there:
            </p>
            <ul>
              <li>
                <code>CooperativeStickyAssignor</code>: works with the classic protocol, in two short rounds.
              </li>
              <li>
                <code>group.protocol=consumer</code>: the broker decides who reads what. Ready for production since Kafka 4.0, but in 4.4 still <strong>not the default</strong>.
              </li>
              <li>
                <code>group.instance.id</code>: no rebalance at all, if the instance is back in time. Its partition waits for it.
              </li>
            </ul>
          </>
        ),
      },
      {
        label: "Lag",
        title: "The lag grows. Add more consumers?",
        state: { faults: SLOW },
        predict: {
          question: "10 payments a second arrive, and six instances book 7.5. You start six more, so there are twelve. The topic has six partitions. What happens to the lag?",
          options: ["It goes away: 15 a second now", "It grows more slowly", "Nothing changes"],
          answer: 2,
          whyTitle: "Nothing. Look at instances 7 to 12.",
          why: (
            <p>
              They have nothing to do. A partition has one reader in a group, so six partitions mean at most six that work. The lag after 20 minutes is 3,207, just as before. Lag is a question of <strong>how fast one partition is read</strong>, not of how many instances you run.
            </p>
          ),
          reveal: { config: { consumers: 12 }, faults: SLOW },
        },
        fix: (
          <>
            <p>
              First make each reader faster. Here one payment takes 0.8 s, nearly all of it trips to the database. Write the whole poll in one transaction, and the lag never goes above 15. <Link href="/kafka/lab#c=slow-lag">Try it in the lab</Link>.
            </p>
            <p>
              If that isn’t enough, add partitions. But then <code>hash(key)</code> leads to other partitions, so the order of each key breaks once, at that moment. That’s why people start with more partitions than they need.
            </p>
          </>
        ),
      },
      {
        label: "Share groups",
        title: "When order doesn’t matter",
        state: { config: { mode: "share", consumers: 24 }, faults: { rate: 12, dbMs: 0, partnerMs: 1500, job: "mail" } },
        body: (
          <>
            <p>
              Now every payment sends a text message, and the partner needs 1.5 s for each. With 12 a second, 18 must be under way at once. Six partitions would never allow that.
            </p>
            <p>
              A <strong>share group</strong> doesn’t own partitions. It hands out single records to whoever is free, so 24 instances share six partitions. Each record is acknowledged by itself. If nobody does that within 30 seconds, it’s handed out again, five times at most.
            </p>
            <p>
              That’s a queue, on an ordinary topic, and ready for production since Kafka 4.2. What you give up is <strong>order</strong>.
            </p>
          </>
        ),
      },
    ],
  },
  {
    title: "When something fails",
    scene: "kafka-story",
    steps: [
      {
        label: "Commit",
        title: "Commit first, and a crash loses payments",
        state: { story: "commit-before" },
        body: (
          <>
            <p>
              The offset says: up to here, all is done. This instance commits right after the poll, and then starts to work. It dies in between, and payments 8 and 9 are gone.
            </p>
            <p>
              You rarely write it that way on purpose. It happens when the listener hands its records to a thread pool and returns: for Kafka, the work is done now. With <code>enable.auto.commit=true</code>, the next <code>poll()</code> commits it.
            </p>
          </>
        ),
        fix: <p>Commit when the work is really finished. Spring Kafka does that by default: it turns auto-commit off and commits after your listener has handled the whole poll. Keep it that way, and don’t hand the records to other threads.</p>,
      },
      {
        label: "Commit",
        title: "Commit later, and then?",
        state: { story: "commit-before" },
        predict: {
          question: "Now the instance books each payment first, and commits after the third. It dies after two. What does the next instance do?",
          options: ["Goes on with payment 9", "Books 7 and 8 again", "Asks the ledger where to go on"],
          answer: 1,
          whyTitle: "It books 7 and 8 again.",
          why: (
            <p>
              The group only knows the last commit, and that was before 7. So it hands out 7, 8 and 9. This is <strong>at least once</strong>: nothing is lost, but some come twice. No order of commit and work avoids both, because a crash always fits in between.
            </p>
          ),
          reveal: { story: "commit-after" },
        },
        fix: (
          <>
            <p>
              Make the repeat harmless. Save the payment’s ID in the <strong>same database transaction</strong> as the booking, with a unique constraint. The second time, the insert fails and you skip it.
            </p>
            <p>
              That’s your answer to “how do you guarantee zero data loss?”: <code>acks=all</code> when writing, commit after the work, and a consumer that recognises what it has already done. <Link href="/kafka/lab#c=commit">Try it in the lab</Link>.
            </p>
          </>
        ),
      },
      {
        label: "Poison message",
        title: "One bad record stops the partition",
        state: { story: "poison" },
        body: (
          <>
            <p>
              Record 42 is broken, and your code can’t read it. The exception means no commit, so the next poll brings 42 again. And again. Everything behind it waits, though nothing is wrong with it.
            </p>
            <p>
              Restarting doesn’t help, and neither does another instance: whoever gets the partition starts at 42. Interviewers call it a <strong>poison message</strong>.
            </p>
          </>
        ),
        fix: (
          <p>
            Tell two kinds of failure apart. A broken record will never work: give up on it at once, and go on with the next step. A database that’s down will work again: wait for it. The worst thing you can do is treat both the same.
          </p>
        ),
      },
      {
        label: "Dead letters",
        title: "Set it aside, and go on",
        state: { story: "dead-letter" },
        body: (
          <>
            <p>
              The record goes into a{" "}
              <Term def="An ordinary topic for records that couldn’t be handled. With them you store the error, and the original topic, partition and offset. Often called DLT or DLQ.">dead-letter topic</Term>, together with the error. Then the consumer commits 43 and goes on.
            </p>
            <p>
              Three details that show experience. If the bytes themselves are broken, the error happens <strong>inside</strong> <code>poll()</code>, before your code: in Spring you need the <code>ErrorHandlingDeserializer</code>, or no handler ever sees it. The dead-letter topic needs at least as many partitions as the original. And someone must get an alert, or you’ve only lost the data more politely.
            </p>
          </>
        ),
      },
      {
        label: "Retry",
        title: "A retry topic has a price",
        state: { story: "dead-letter" },
        predict: {
          question: "The database is down for a moment. Payment A (pay in 500) goes to a retry topic and will be tried again in a minute. Right behind it comes B, for the same account: pay out 400. What happens?",
          options: ["B waits until A is done, they have the same key", "B is handled first, and refused", "Kafka sends B to the retry topic as well"],
          answer: 1,
          whyTitle: "B overtakes A.",
          why: (
            <p>
              Kafka keeps the order inside a partition, and A isn’t in that partition any more. So B is tried against an empty account. Spring’s documentation says it plainly: with retry topics, you lose Kafka’s ordering guarantee for that topic.
            </p>
          ),
          reveal: { story: "retry-topic" },
        },
        fix: (
          <>
            <p>
              <strong>If order matters</strong> (accounts, orders, status changes): retry in place, with longer and longer pauses. The partition waits. While you wait, keep polling with the partitions paused, or you hit the five-minute limit. In Spring: <code>ContainerPausingBackOffHandler</code>.
            </p>
            <p>
              <strong>If it doesn’t</strong> (e-mails, notifications): a retry topic is better, because one failure holds up nobody.
            </p>
            <p>
              Look at the defaults too. Spring tries <strong>ten times without a pause</strong>, then only writes a log line. In a three-minute outage, that loses everything it touches.
            </p>
          </>
        ),
      },
    ],
  },
  {
    title: "Exactly once, and schemas",
    scene: "kafka-story",
    steps: [
      {
        label: "Transactions",
        title: "Read, calculate, write: all or nothing",
        state: { story: "tx" },
        body: (
          <>
            <p>
              A service reads payments and writes a fee for each into another topic. Two things must happen together: the fee is written, and the offset moves on. Otherwise a crash in between repeats or loses a fee.
            </p>
            <p>
              A <strong>Kafka transaction</strong> can do that, because the offset is just another record in a topic. The coordinator puts a marker into each topic: committed, or aborted. The fixed <code>transactional.id</code> matters too. When a new instance registers with it, Kafka locks out the old one, in case it’s only slow and not dead.
            </p>
          </>
        ),
      },
      {
        label: "Transactions",
        title: "Who respects the marker?",
        state: { story: "tx" },
        predict: {
          question: "The instance dies after writing a fee, before the commit. Kafka aborts the transaction, and the next instance writes the fee again and commits. Your colleague’s report reads the fees topic with default settings. What does it count?",
          options: ["The fee once: the first was aborted", "The fee twice", "Nothing, until someone cleans up"],
          answer: 1,
          whyTitle: "Twice.",
          why: (
            <p>
              Aborted records stay in the log. The marker only helps readers that look at it, and the default, <code>isolation.level=read_uncommitted</code>, doesn’t. Half of “exactly once” is a setting in someone else’s consumer.
            </p>
          ),
          reveal: { story: "tx-abort" },
        },
        fix: (
          <>
            <p>
              Set <code>isolation.level=read_committed</code> in <strong>every</strong> consumer of such a topic. It then skips aborted records, and reads only up to the first transaction that’s still open, the{" "}
              <Term def="The offset of the first record of the oldest open transaction. A read_committed consumer gets nothing from there on until that transaction ends.">last stable offset</Term>.
            </p>
            <p>So one hanging transaction holds up all these readers. Keep transactions short, and leave the timeout at its default of one minute.</p>
          </>
        ),
      },
      {
        label: "Transactions",
        title: "Where exactly-once ends",
        state: { story: "tx-ledger" },
        body: (
          <>
            <p>
              The same transaction, but now the result goes into a database. The booking is committed there, and then the instance dies. Kafka aborts its own part. The ledger knows nothing about it, and the payment is booked again.
            </p>
            <p>
              Exactly-once in Kafka means: <strong>from topic to topic</strong>. Your database, an e-mail or an HTTP call isn’t part of it. Adding <code>@Transactional</code> doesn’t change that: it’s two commits, one after the other, and a crash fits in between.
            </p>
          </>
        ),
        fix: (
          <p>
            For databases, use what you already have: IDs in the same database transaction. For the other direction, from a database into Kafka, use the <Link href="/microservices/explain">outbox pattern</Link>. In an interview, say both, and say where each one ends.
          </p>
        ),
      },
      {
        label: "Schemas",
        title: "The other team changes a field",
        state: { story: "schema-v1" },
        predict: {
          question: "A schema registry stores the format and checks every new version, with its default rule, BACKWARD. The other team replaces “amount” by “amount_minor”, which has a default value. Your consumer still reads “amount”. What does the registry say?",
          options: ["No: consumers need “amount”", "Yes, and your consumer breaks", "Yes, and it translates old into new"],
          answer: 1,
          whyTitle: "It says yes, and your consumer breaks.",
          why: (
            <p>
              BACKWARD asks one thing: can the <strong>new</strong> format read <strong>old</strong> data? It can: it ignores “amount” and uses the default for the new field. Whether old consumers can read new data is another question, and that’s <strong>FORWARD</strong>.
            </p>
          ),
          reveal: { story: "schema" },
        },
        fix: (
          <>
            <p>
              Set the rule to <code>FULL</code>, which checks both directions. Then the registry refuses the new version, and the other team finds out before anyone is hurt.
            </p>
            <p>
              Or keep BACKWARD, and keep to what it assumes: <strong>consumers are upgraded first</strong>. That’s easy with one consumer, and hard with twelve teams.
            </p>
          </>
        ),
      },
      {
        label: "Schemas",
        title: "Change a format in three releases",
        state: { story: "schema-steps" },
        body: (
          <>
            <p>
              How do you replace a field, then? In steps, so that every version in use can read everything in the topic. First add the new field and fill both. Then move the consumers over, each in its own time. When nobody reads the old one any more, remove it.
            </p>
            <p>
              Remember that the topic also holds <strong>old records</strong>. Whoever replays last month reads last month’s format. That’s why a new field needs a default value.
            </p>
          </>
        ),
      },
      {
        label: "Summary",
        title: "A consumer you can defend",
        state: { story: "commit-ids" },
        body: (
          <>
            <ul>
              <li>Commit after the work, and remember IDs, so that a repeat does no harm.</li>
              <li>Fewer records per poll than you can handle in five minutes.</li>
              <li>Set aside what will never work, and wait for what will work again.</li>
              <li>Don’t stop the whole group for one instance.</li>
              <li>Transactions from topic to topic, with readers that respect them.</li>
              <li>A registry rule that protects the consumers you have today.</li>
            </ul>
            <p>
              Now break it, and repair it yourself: <Link href="/kafka/lab#c=commit">the consumer challenges in the Kafka Lab</Link>.
            </p>
          </>
        ),
      },
    ],
  },
];
