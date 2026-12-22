import Link from "next/link";
import { Term } from "@/components/content";
import { getTopic } from "@/topics/registry";
import type { TopicContent } from "@/topics/types";
import { quiz, reference } from "./reference";

/*
 * Parts 2, 3 and 6 replay src/engines/spring/sim.ts (live-scene.ts). The numbers in the text were read off the simulation:
 * change a state, re-check the text. Parts 1, 4 and 5 play scripted stories (story-scene.ts).
 * The base of every live state is a well-built service (SAFE in lab.ts) under light traffic (NO_FAULTS in sim.ts).
 * Typographic apostrophes (’) avoid the JSX entity/space quirk; spaces next to inline tags are {" "}.
 */

/** Slow for long enough that the threads run out as well. */
const LONG = { window: [4, 26] } as const;
const SLOW_PAYMENT = { checkouts: 75, paymentSlowMs: 4000 } as const;
const SLOW_BY_700 = { checkouts: 20, paymentSlowMs: 700 } as const;
const MEMORY = { view: "memory", durationS: 60, speed: 4 } as const;
const BIG_LISTS = { lists: 105, listMs: 16, burst: 1.4 } as const;

export const content: TopicContent = {
  meta: getTopic("spring-boot")!,
  promise:
    "What one request borrows inside your service, and what happens when it doesn’t give it back in time: threads that all wait, a pool of ten connections that locks itself, transactions that quietly don’t roll back, two requests that sell the same ticket, and a heap that never shrinks. Each with the fix.",
  facts: ["22 steps", "Spring Lab with 14 challenges", "For Java backend engineers"],
  parts: [
    {
      title: "One request",
      scene: "spring-story",
      steps: [
        {
          label: "The journey",
          title: "What one request borrows",
          state: { story: "journey" },
          body: (
            <>
              <p>
                A request arrives, and Tomcat gives it a <strong>thread</strong>. When it needs the database it takes a <strong>connection</strong> from the pool.
                The objects it creates live on the <strong>heap</strong>. At the end, everything goes back.
              </p>
              <p>
                By default there are 200 threads and 10 connections. Remember these two numbers. Most production problems in a Spring Boot service are
                one of two things: <strong>something is held too long</strong>, or <strong>two requests touch the same data at once</strong>.
              </p>
            </>
          ),
        },
        {
          label: "The proxy",
          title: "Who starts the transaction?",
          state: { story: "commit" },
          predict: {
            question: "There’s no BEGIN or COMMIT in your code. The method inserts an order, then throws an IllegalStateException. What’s in the database?",
            options: ["The order: the INSERT already ran", "Nothing", "The order, marked as failed", "It depends on the controller"],
            answer: 1,
            whyTitle: "Nothing. The proxy saw the exception and rolled back.",
            why: (
              <>
                Spring doesn’t hand out your class directly. It hands out a{" "}
                <Term def="An object Spring creates around your bean. It has the same methods, does something before and after each call, and passes the call on. @Transactional, @Cacheable, @Async and @Retryable all work this way.">proxy</Term>{" "}
                that opens the transaction, calls your method, and commits or rolls back depending on how it ends. Keep this picture in mind: part 4 is about the ways around it.
              </>
            ),
            reveal: { story: "rollback" },
          },
        },
      ],
    },
    {
      title: "Two hundred threads",
      scene: "spring-live",
      steps: [
        {
          label: "Little’s law",
          title: "How many threads do you need?",
          state: { faults: { checkouts: 75 } },
          body: (
            <>
              <p>
                Each square is a thread. Blue ones wait for Payment, the service that charges the card. A waiting thread uses no CPU, but it’s taken: nobody else can use it.
              </p>
              <p>
                <strong>Threads in use = requests per second × seconds each one takes.</strong> 75 checkouts per second × 0.3 s is about 23 threads. That’s{" "}
                <Term def="In a stable system, the number of things inside equals how fast they arrive times how long each one stays. It works for threads, connections and queues.">Little’s law</Term>
                , and it’s the most useful formula in this topic.
              </p>
            </>
          ),
        },
        {
          label: "Waiting",
          title: "Payment gets slow",
          state: { faults: { checkouts: 75 } },
          predict: {
            question: "Payment now takes 4.3 s instead of 0.3 s. Traffic stays the same, and the CPU is almost idle. What happens to the product page, which never calls Payment?",
            options: ["Nothing: it doesn’t need Payment", "It gets a little slower", "It stops answering too", "Spring adds more threads"],
            answer: 2,
            whyTitle: "It stops too: 75 × 4.3 s would need 320 threads.",
            why: (
              <>
                There are 200, and all of them are waiting. New requests queue outside, also those for a page that takes 3 ms. On your dashboard the CPU looks fine,
                which is why people look in the wrong place. The metric to watch is <code>tomcat.threads.busy</code>.
              </>
            ),
            reveal: { ...LONG, faults: SLOW_PAYMENT },
          },
          fix: (
            <>
              <p>
                <strong>Confirm it:</strong> take a <Term def="A snapshot of what every thread is doing right now: jcmd <pid> Thread.print, or jstack.">thread dump</Term>. 200 threads
                on the same line in the Payment client is the whole diagnosis.
              </p>
              <ul>
                <li>
                  <strong>Now:</strong> set a timeout on the Payment call, just above its normal p99. The default is often no timeout at all.
                </li>
                <li>
                  <strong>Then:</strong> cap how many threads Payment may take, and stop calling it while it’s down. See{" "}
                  <Link href="/microservices/explain">How microservices work together</Link>.
                </li>
                <li>
                  <strong>Or</strong> make waiting cheap. That’s the next two steps.
                </li>
              </ul>
            </>
          ),
        },
        {
          label: "More threads",
          title: "Just set it to 800?",
          state: { ...LONG, faults: SLOW_PAYMENT },
          predict: {
            question: "Someone sets server.tomcat.threads.max=800, in a container with 1 GB of memory. Payment is still slow. What happens?",
            options: ["It works: 320 is less than 800", "The CPU goes to 100%", "The database runs out of connections", "The container gets killed"],
            answer: 3,
            whyTitle: "It has enough threads, and too little memory for them.",
            why: (
              <>
                A normal thread belongs to the operating system and has its own stack, <em>outside</em> the heap. The heap may already take 75% of the
                container, so a few hundred more stacks push it over the limit. Kubernetes kills it, and all its requests are lost. A few hundred threads is a
                sensible size. It’s not a dial you can turn up forever.
              </>
            ),
            reveal: { ...LONG, config: { threads: 800 }, faults: SLOW_PAYMENT },
          },
          fix: (
            <>
              <p>
                Waiting shouldn’t cost a thread at all. The next step does that. If you must stay with platform threads, raise the number together with the container’s memory,
                and check the thread count under load.
              </p>
            </>
          ),
        },
        {
          label: "Virtual threads",
          title: "Waiting without a thread",
          state: { ...LONG, config: { threads: "virtual" }, faults: SLOW_PAYMENT },
          body: (
            <>
              <p>
                The same slow Payment, and every page works. <code>spring.threads.virtual.enabled=true</code> gives each request a <strong>virtual thread</strong>: a small
                object on the heap. While it waits, it steps off, and its{" "}
                <Term def="The real operating system thread that runs a virtual thread. There’s about one per CPU core.">carrier thread</Term> runs another one. More than 300 requests wait here
                on 4 carriers.
              </p>
              <p>
                Two things they don’t do. They don’t make code that calculates any faster. And they don’t protect what comes next: 200 threads used to be a limit on
                how much hits your database and Payment. Without it, you must set those limits yourself. The setting needs Java 21.
              </p>
            </>
          ),
        },
        {
          label: "Pinning",
          title: "Four waits, and everything stops",
          state: { config: { threads: "virtual" }, faults: { checkouts: 20, legacySdk: true } },
          predict: {
            question: "Virtual threads, light traffic. An old Payment library makes its HTTP call inside a synchronized block. The service runs on Java 25 and is fine. What if it still ran on Java 21?",
            options: ["No difference", "Payment calls run one after another", "Four waiting calls stop the whole service", "It doesn’t compile"],
            answer: 2,
            whyTitle: "The virtual thread can’t step off. It takes its carrier with it.",
            why: (
              <>
                That’s <strong>pinning</strong>. Up to Java 23, a virtual thread that blocks inside <code>synchronized</code> keeps its carrier. There are only 4 carriers, one per core,
                so four such calls leave nothing to run anyone else. Again the CPU is idle. Java 24 fixed this for <code>synchronized</code>, and Java 25 is the
                first long-term release with the fix.
              </>
            ),
            reveal: { config: { threads: "virtual", jdk: 21 }, faults: { checkouts: 20, legacySdk: true } },
          },
          fix: (
            <>
              <ul>
                <li>
                  <strong>Best:</strong> run on Java 25. Calls through native code can still pin, but that’s rare.
                </li>
                <li>
                  <strong>On Java 21:</strong> update the library, or replace <code>synchronized</code> with a <code>ReentrantLock</code> in your own code. If you can’t, keep platform threads.
                </li>
                <li>
                  <strong>Find it:</strong> Flight Recorder has an event for it, <code>jdk.VirtualThreadPinned</code>.
                </li>
              </ul>
            </>
          ),
        },
      ],
    },
    {
      title: "Ten connections",
      scene: "spring-live",
      steps: [
        {
          label: "N+1",
          title: "One innocent loop",
          state: { faults: { lists: 80, dbRttMs: 3 } },
          predict: {
            question: "The page shows 50 orders, loaded with one JOIN. Someone changes it to findAll() plus order.getItems() in a loop. The database is 3 ms away. What happens?",
            options: ["Nothing: Hibernate combines the queries", "51 queries per page, and all connections are busy", "Two queries per page", "A LazyInitializationException"],
            answer: 1,
            whyTitle: "One query for the list, then one for each of the 50 orders.",
            why: (
              <>
                That’s the <strong>N+1 problem</strong>. Each query is fast, so the slow-query log stays empty. But 51 × 3 ms is only the travel time, and the page holds
                its connection for all of it. At 80 pages per second, ten connections aren’t nearly enough. It never shows on a laptop, where the database is 0 ms away and has 5 rows.
              </>
            ),
            reveal: { config: { fetch: "lazy" }, faults: { lists: 80, dbRttMs: 3 } },
          },
          fix: (
            <>
              <ul>
                <li>
                  <strong>Say what you need in the query:</strong> <code>SELECT o FROM Order o JOIN FETCH o.items</code>, or <code>@EntityGraph</code> on the repository method.
                </li>
                <li>
                  <strong>With paging,</strong> don’t join a list: Hibernate would load every row and cut the page in memory. Use <code>hibernate.default_batch_fetch_size=50</code>, which loads
                  the items of 50 orders in one query.
                </li>
                <li>
                  <strong>Don’t switch to EAGER.</strong> It hides the loop and loads the items everywhere.
                </li>
              </ul>
              <p>
                <strong>Stop it recurring:</strong> count the queries in a test. Try it in <Link href="/spring-boot/lab#c=n-plus-one">the lab</Link>.
              </p>
            </>
          ),
        },
        {
          label: "Long transactions",
          title: "A phone call inside a transaction",
          state: { config: { txScope: "whole" }, faults: { checkouts: 20 } },
          predict: {
            question: "placeOrder() is @Transactional and calls Payment in the middle. 20 orders per second, 0.3 s each, 10 connections: fine. Now Payment takes 1 s. What happens?",
            options: ["Orders take 1 s, nothing else changes", "The connections run out, then the threads", "The database gets overloaded", "The transactions time out and roll back"],
            answer: 1,
            whyTitle: "Little’s law again: 20 × 1 s needs 20 connections, and there are 10.",
            why: (
              <>
                The transaction holds its connection while it waits for another company’s server. The database has nothing to do. Everyone else queues for a connection, each with a
                thread in hand, until the threads are gone as well.
              </>
            ),
            reveal: { ...LONG, config: { txScope: "whole" }, faults: SLOW_BY_700 },
          },
          fix: (
            <>
              <p>
                <strong>No network calls inside a transaction.</strong> Split it: one short transaction saves the order as NEW, then you call Payment with no transaction open, then a second one
                marks it PAID or CANCELLED.
              </p>
              <p>
                The app can now crash between the two. So send an idempotency key with the charge and run a job that finishes orders stuck in NEW. More in{" "}
                <Link href="/payments/explain">Payments</Link>. A quick check of your own code: <code>leakDetectionThreshold</code> in HikariCP logs who holds a connection longer than, say, 2 s.
              </p>
            </>
          ),
        },
        {
          label: "Open-in-view",
          title: "You moved the call, and nothing changed",
          state: { ...LONG, config: { osiv: true }, faults: SLOW_BY_700 },
          predict: {
            question: "Payment is now called outside any transaction, and the connections still run out. Who holds them?",
            options: ["HikariCP, until its timeout", "The Hibernate session, until the response is sent", "Payment", "The transaction, which didn’t commit"],
            answer: 1,
            whyTitle: "A default setting: spring.jpa.open-in-view=true.",
            why: (
              <>
                Spring Boot keeps the Hibernate session open for the whole web request, so that lazy loading still works while the response is written. After the first query, the session
                keeps its connection too, transaction or not. Spring Boot even logs a warning about it at startup.
              </>
            ),
            reveal: { ...LONG, faults: SLOW_BY_700 },
          },
          fix: (
            <>
              <p>
                Set <code>spring.jpa.open-in-view=false</code>. That’s the setting you see now, with the same slow Payment.
              </p>
              <p>
                Some pages may then throw a <code>LazyInitializationException</code>. That’s good news: each one is a hidden query, often an N+1. Load that data in the service, and return a DTO instead of
                the entity.
              </p>
            </>
          ),
        },
        {
          label: "Pool deadlock",
          title: "The pool that locks itself",
          state: { config: { txScope: "whole" }, faults: { checkouts: 25 } },
          predict: {
            question: "Each order also writes an audit row that must survive a rollback, so audit.log() gets @Transactional(propagation = REQUIRES_NEW). Same traffic. What happens?",
            options: ["One more INSERT per order", "The audit row waits for the order’s row lock", "Everything stops, and the database is idle", "The audit rows roll back too"],
            answer: 2,
            whyTitle: "Ten requests hold ten connections, and each waits for an eleventh.",
            why: (
              <>
                <code>REQUIRES_NEW</code> pauses the first transaction, but doesn’t give its connection back. It asks for a second one. Once ten orders are at that point together, none can go on
                until HikariCP gives up, after 30 s. It’s a deadlock the database can’t see. Nine out of ten requests fail here, and it often passes every test, because tests run one request at a time.
              </>
            ),
            reveal: { config: { txScope: "whole", audit: "requires-new" }, faults: { checkouts: 25 } },
          },
          fix: (
            <>
              <ul>
                <li>
                  <strong>Best:</strong> never need two connections at once. Write the audit row in the same transaction, or after it has ended.
                </li>
                <li>
                  <strong>If you keep it:</strong> make the pool larger than the number of requests that can be in there together. HikariCP’s formula is threads × (connections per thread − 1) + 1.
                </li>
                <li>
                  <strong>Fail sooner:</strong> lower <code>connection-timeout</code> from 30 s to 2 or 3 s. It doesn’t fix the bug, but the service recovers.
                </li>
              </ul>
            </>
          ),
        },
        {
          label: "Pool size",
          title: "Would 100 connections be faster?",
          state: { config: { pool: 10 }, faults: BIG_LISTS },
          predict: {
            question: "The order list is busy: 10 connections, all in use, and requests wait up to 80 ms for one. The database has 4 cores. You raise the pool to 100. What happens?",
            options: ["No more waiting, everything gets faster", "Ten times the throughput", "Nothing changes", "It gets much slower, and most requests fail"],
            answer: 3,
            whyTitle: "Now 100 queries fight over 4 cores.",
            why: (
              <>
                Four cores can run four queries at a time. The other 96 don’t wait politely: they take turns, push each other’s data out of the CPU caches, and hold locks longer. The queue
                moved from your pool, where it was harmless, into the database, where it hurts every service that uses it.
              </>
            ),
            reveal: { config: { pool: 100 }, faults: BIG_LISTS },
          },
          fix: (
            <>
              <ul>
                <li>
                  <strong>Start with</strong> (cores of the database × 2) + 1, so about 10. Then measure.
                </li>
                <li>
                  <strong>Count all pods:</strong> 20 pods × 10 connections is 200 at the database.
                </li>
                <li>
                  <strong>If requests wait for a connection,</strong> first ask why each one holds it so long. The three steps before this one are the usual answers.
                </li>
              </ul>
            </>
          ),
        },
      ],
    },
    {
      title: "Transactions that aren’t",
      scene: "spring-story",
      steps: [
        {
          label: "Self-invocation",
          title: "The annotation that did nothing",
          state: { story: "self" },
          predict: {
            question: "importAll() loops over a file and calls placeOrder() in the same class. placeOrder() is @Transactional and throws, and the half-made order stays. How do you fix it?",
            options: ["Make placeOrder() public", "Move importAll() to another bean", "Add rollbackFor = Exception.class", "Use propagation = REQUIRES_NEW"],
            answer: 1,
            whyTitle: "The call has to come in through the proxy.",
            why: (
              <>
                <code>this.placeOrder()</code> goes straight to your object. The proxy never sees it, so there’s no transaction, whatever you write in the annotation. The same goes for{" "}
                <code>@Async</code>, <code>@Cacheable</code> and <code>@Retryable</code>. From another bean, the call goes through the proxy again.
              </>
            ),
            reveal: { story: "self-fixed" },
          },
          fix: (
            <>
              <p>
                If you can’t split the class, use a <code>TransactionTemplate</code>: <code>tx.executeWithoutResult(s -&gt; placeOrder(cart))</code>. It needs no proxy, and everyone can
                see where the transaction starts. Test it: make the method throw, then check that the table is empty.
              </p>
            </>
          ),
        },
        {
          label: "Checked exceptions",
          title: "Sold out, and saved anyway",
          state: { story: "checked" },
          predict: {
            question: "This time the call goes through the proxy. OutOfStockException extends Exception, the customer gets the right error, and the order is still in the database. Why?",
            options: ["The INSERT ran before the exception", "The controller caught the exception", "Spring commits when a checked exception is thrown", "The database was in auto-commit mode"],
            answer: 2,
            whyTitle: "By default only RuntimeException and Error roll back.",
            why: (
              <>
                Spring took this rule over from old EJB: a checked exception counts as a possible result, not as a failure. Hardly anyone expects it. The diagram now plays the
                same call with <code>rollbackFor = Exception.class</code>.
              </>
            ),
            reveal: { story: "checked-fixed" },
          },
          fix: (
            <>
              <ul>
                <li>
                  <strong>Once for the whole app:</strong> <code>@EnableTransactionManagement(rollbackOn = RollbackOn.ALL_EXCEPTIONS)</code> (Spring Framework 6.2 and later).
                </li>
                <li>
                  <strong>Or</strong> let your business exceptions extend <code>RuntimeException</code>.
                </li>
                <li>
                  <strong>Watch for try/catch:</strong> an exception you catch inside the method never reaches the proxy, so it commits as well.
                </li>
              </ul>
            </>
          ),
        },
        {
          label: "Propagation",
          title: "You caught it, and it still failed",
          state: { story: "rollback-only" },
          body: (
            <>
              <p>
                The audit log is allowed to fail, so you wrap it in try/catch. The order still disappears, with an <code>UnexpectedRollbackException</code> from a line that isn’t yours.
              </p>
              <p>
                The default propagation, <code>REQUIRED</code>, means “join the transaction that’s already running”. The exception passed <em>AuditService’s</em> proxy on its way to
                your catch block, and that proxy marked the shared transaction as <strong>rollback-only</strong>. The commit at the end is then refused.
              </p>
            </>
          ),
          fix: (
            <>
              <p>Decide what should happen to the audit row when the order fails, and the other way round:</p>
              <ul>
                <li>
                  <strong>Both or neither:</strong> don’t catch it. One transaction, one result.
                </li>
                <li>
                  <strong>The order must not suffer:</strong> do it after the commit, with <code>@TransactionalEventListener</code>.
                </li>
                <li>
                  <strong>The row must survive a rollback:</strong> <code>REQUIRES_NEW</code>, and remember the pool that locked itself.
                </li>
              </ul>
            </>
          ),
        },
      ],
    },
    {
      title: "Two requests at once",
      scene: "spring-story",
      steps: [
        {
          label: "Lost update",
          title: "One ticket, two buyers",
          state: { story: "race" },
          predict: {
            question: "Both methods are @Transactional: read the stock, check it’s above 0, write the new value. Both sell the last ticket. What prevents it?",
            options: ["Nothing needed: @Transactional isolates them", "Put the check and the change in one UPDATE", "Read the stock twice", "Make the transaction read-only first"],
            answer: 1,
            whyTitle: "Let the database check and change in one step.",
            why: (
              <>
                A transaction makes your changes all-or-nothing. It doesn’t stop someone else from reading the same number. At the default level, READ COMMITTED, both see 1. With{" "}
                <code>UPDATE … SET qty = qty - 1 WHERE id = ? AND qty &gt; 0</code>, B waits for A’s row lock, checks again, and changes 0 rows. Zero rows means sold out.
              </>
            ),
            reveal: { story: "race-sql" },
          },
          fix: (
            <>
              <p>One UPDATE is the best answer when it’s possible. When you need to calculate something in Java in between:</p>
              <ul>
                <li>
                  <strong>Few conflicts:</strong> <em>optimistic</em> locking with a <code>@Version</code> column. The second write fails, and you retry it.
                </li>
                <li>
                  <strong>Many conflicts:</strong> <em>pessimistic</em> locking, <code>@Lock(PESSIMISTIC_WRITE)</code>, which is <code>SELECT … FOR UPDATE</code>. The second one waits.
                </li>
                <li>
                  <strong>Always:</strong> a constraint in the table, <code>CHECK (qty &gt;= 0)</code>, as a safety net.
                </li>
              </ul>
            </>
          ),
        },
        {
          label: "synchronized",
          title: "Why not just synchronized?",
          state: { story: "race-synchronized" },
          body: (
            <>
              <p>
                It looks right: only one thread at a time may read and write. It fails for two reasons, and interviewers like to hear both.
              </p>
              <ol>
                <li>
                  <strong>It ends too early.</strong> The proxy commits <em>after</em> your method has returned, so after the lock is released. In that gap, B reads the old value.
                </li>
                <li>
                  <strong>It only exists in one JVM.</strong> With two pods there are two locks, and nobody waits for anybody.
                </li>
              </ol>
            </>
          ),
          fix: (
            <>
              <p>
                Shared data needs a lock where the data is: in the database, as in the step before. <code>synchronized</code>, <code>AtomicInteger</code> and <code>ConcurrentHashMap</code> are for data
                that lives inside one JVM. Beans are singletons, so every request shares their fields: keep them free of per-request state.
              </p>
            </>
          ),
        },
        {
          label: "Deadlock",
          title: "Two carts, crossed",
          state: { story: "deadlock" },
          predict: {
            question: "Two carts hold the same two items, in a different order. Now and then one checkout dies with “deadlock detected”. What’s the simplest real fix?",
            options: ["Update the items in a fixed order, such as by ID", "Raise the lock timeout", "Use a larger connection pool", "Set the isolation level to SERIALIZABLE"],
            answer: 0,
            whyTitle: "If everyone locks in the same order, there’s no circle.",
            why: (
              <>
                B now waits at item 1, holding nothing. The same rule works for any lock, in Java too. Keep the transaction short as well: the less time a lock is held, the less often two of them meet.
              </>
            ),
            reveal: { story: "deadlock-sorted" },
          },
          fix: (
            <>
              <p>
                Some deadlocks will still happen, in indexes or in code you don’t own. The database has already rolled one back, so <strong>retry the whole transaction</strong>, two or three times. In
                Spring that’s a <code>PessimisticLockingFailureException</code>. The retry must go around the transaction, not inside it.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Memory",
      scene: "spring-live",
      steps: [
        {
          label: "Heap and GC",
          title: "Where your objects live",
          state: { ...MEMORY, faults: { products: 50 } },
          body: (
            <>
              <p>
                Every request leaves garbage on the <strong>heap</strong>. When it fills up, the{" "}
                <Term def="Garbage collector. It finds the objects that are still reachable and frees the rest. G1 is the usual one. ZGC keeps its pauses under a millisecond, at the price of some CPU and memory.">GC</Term>{" "}
                removes what nobody uses any more. That’s the sawtooth: up, down, up, down. It’s healthy.
              </p>
              <p>
                The number to watch is the <strong>dark part: what’s left after a collection</strong>. Here it stays at about 160 MB. And note the orange block: thread stacks, class data, compiled code and buffers
                also need memory, <em>outside</em> the heap.
              </p>
            </>
          ),
        },
        {
          label: "Leak",
          title: "It dies every few hours",
          state: { ...MEMORY, config: { cache: "unbounded", heap: 50 }, faults: { products: 50 } },
          predict: {
            question: "The dark part climbs after every collection until the app dies with an OutOfMemoryError. A colleague raises the heap from 512 to 768 MB. What does that do?",
            options: ["It fixes it", "It dies later", "It dies sooner, because GC takes longer", "Nothing changes at all"],
            answer: 1,
            whyTitle: "It dies later. A leak fills any heap.",
            why: (
              <>
                Something keeps a reference to objects you no longer need, so the GC may not remove them. Here it’s a <code>static Map</code> used as a cache that only ever grows. Before the crash
                the app gets slower and slower, because it collects all the time and frees almost nothing.
              </>
            ),
            reveal: { ...MEMORY, config: { cache: "unbounded", heap: 75 }, faults: { products: 50 } },
          },
          fix: (
            <>
              <p>
                <strong>Find it:</strong> run with <code>-XX:+HeapDumpOnOutOfMemoryError</code> and open the dump in Eclipse MAT. The <em>dominator tree</em> shows which object keeps the most memory
                alive.
              </p>
              <p>
                <strong>The usual three:</strong> a cache without a limit (use Caffeine with <code>maximumSize</code>), a <code>ThreadLocal</code> that’s never removed on a pooled thread, and listeners that are never
                unregistered.
              </p>
            </>
          ),
        },
        {
          label: "Too small",
          title: "Not a leak, just too small",
          state: { ...MEMORY, config: { heap: 25 }, faults: { products: 50, catalogMb: 80 } },
          predict: {
            question: "Another service: the dark part is flat, but it’s 220 of 256 MB, and a quarter of the time goes to GC. The container has 1 GB, and nobody set a heap size. Where does 256 come from?",
            options: ["Spring Boot’s default", "Java takes 25% of the container’s memory by default", "Kubernetes limits the heap", "Tomcat reserves the rest"],
            answer: 1,
            whyTitle: "You pay for 1 GB, and Java uses a quarter of it as heap.",
            why: (
              <>
                The level is flat, so nothing leaks. There’s just no room, so the GC runs again and again. With <code>-XX:MaxRAMPercentage=75</code> the same app spends about 1% of its time on GC.
                That’s the difference to a leak: <strong>flat and high needs a bigger heap, and climbing needs a fix in the code</strong>.
              </>
            ),
            reveal: { ...MEMORY, config: { heap: 75 }, faults: { products: 50, catalogMb: 80 } },
          },
        },
        {
          label: "OOMKilled",
          title: "Why not 100%?",
          state: { ...MEMORY, config: { heap: 75 }, faults: { products: 50 } },
          predict: {
            question: "If 75% is good, 100% must be better. What happens with -XX:MaxRAMPercentage=100?",
            options: ["Less GC, faster app", "An OutOfMemoryError with a heap dump", "The container is killed, without a Java error", "Java refuses to start"],
            answer: 2,
            whyTitle: "OOMKilled, exit code 137, and nothing in your log.",
            why: (
              <>
                The heap may now grow to the container’s limit, and the memory outside the heap comes on top. Linux kills the process at once. So there are two very different deaths:{" "}
                <strong>OutOfMemoryError</strong> comes from Java, when the <em>heap</em> is full. <strong>OOMKilled</strong> comes from outside, when the <em>container</em> is.
              </>
            ),
            reveal: { ...MEMORY, config: { heap: 100 }, faults: { products: 50 } },
          },
          fix: (
            <>
              <ul>
                <li>
                  <strong>Leave room:</strong> 75% of the container is a common start. Small containers need a bigger share left free.
                </li>
                <li>
                  <strong>See what’s outside the heap:</strong> <code>-XX:NativeMemoryTracking=summary</code>, then <code>jcmd &lt;pid&gt; VM.native_memory</code>.
                </li>
                <li>
                  <strong>The pod’s side of it,</strong> requests, limits and restarts, is in <Link href="/kubernetes/explain">Kubernetes</Link>.
                </li>
              </ul>
            </>
          ),
        },
      ],
    },
  ],
  lab: {
    blurb: "One Spring Boot service in one pod, and 60 seconds of traffic. See what every thread and connection is doing, change one setting, and the same minute replays.",
    items: ["51 queries for one page", "The pool that locks itself", "A bigger pool made it slower", "The annotation that did nothing", "The last ticket, sold twice", "Killed without a stack trace", "Ship it"],
  },
  reference,
  quiz,
  footnote:
    "Inside a Spring Boot service, explained visually · The diagrams and the lab run one simulation of threads, connections, row locks and a heap. Outcomes follow from the mechanics; sizes, delays and traffic are illustrative. Checked against the Spring Boot 4.2, Spring Framework 7, HikariCP and OpenJDK docs, December 2026.",
};
