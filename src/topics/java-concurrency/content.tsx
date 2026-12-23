import Link from "next/link";
import { Term } from "@/components/content";
import { getTopic } from "@/topics/registry";
import type { TopicContent } from "@/topics/types";
import { quiz, reference } from "./reference";

/*
 * Parts 1, 3, 4, 5 and 8 run the programs of the Threads Lab, one order at a time (src/engines/threads/run-scene.ts).
 * Part 6 is a small pool simulation (pool-scene.ts), parts 2 and 7 play scripted stories (story-scene.ts).
 * Numbers with “on Java 25” were measured on a real JVM; all others were read off the simulations.
 * Typographic apostrophes (’) avoid the JSX entity/space quirk; spaces next to inline tags are {" "}.
 */
export const content: TopicContent = {
  meta: getTopic("java-concurrency")!,
  promise:
    "Watch small Java classes run line by line on several threads, and see the exact order that breaks them: a lost count, a flag nobody sees, two locks that wait for each other, a thread pool that starves itself. Then fix each one, and end with the classics of coding rounds: an LRU cache, a rate limiter and a booking race.",
  facts: ["28 steps", "Threads Lab with 12 challenges", "Java 25, with what Java 28 changes"],
  parts: [
    {
      title: "Two threads, one variable",
      scene: "threads-run",
      steps: [
        {
          label: "Interleaving",
          title: "One line, two steps",
          state: { program: "count", order: 1 },
          body: (
            <>
              <p>
                Threads share the objects on the heap. Local variables such as <code>c</code> belong to one thread alone. Here two threads count two payments each, and both use the same <code>count</code>.
              </p>
              <p>
                <code>count++</code> looks like one step. It’s two: read the number, then write a new one. Between any two steps the{" "}
                <Term def="The part of the operating system (or of the JVM, for virtual threads) that decides which thread runs next, and for how long. Your code can’t predict it.">scheduler</Term> may switch to another thread.
              </p>
              <p>In this order nobody comes in between, and the result is 4. It’s one of many orders. Your code has to be right in all of them.</p>
            </>
          ),
        },
        {
          label: "Lost update",
          title: "A million times each",
          state: { program: "count", order: 1 },
          predict: {
            question: "Two threads each run count++ one million times. What does count show at the end?",
            options: ["Always 2,000,000", "Something below that, different each time", "Always 1,000,000", "It throws an exception"],
            answer: 1,
            whyTitle: "Nearly half of them were lost: 1,024,531 in one run on Java 25.",
            why: (
              <>
                Both read the same number, both add one, both write the same result. Two payments, one step up. That’s a <strong>lost update</strong>. No error, no log line, and in a quick test it often works. With four payments there are 70
                possible orders, and 64 of them end with the wrong number.
              </>
            ),
            reveal: { program: "count" },
          },
          fix: (
            <ul>
              <li>
                <strong>A counter:</strong> <code>AtomicInteger.incrementAndGet()</code>, one step that nobody can split. For a statistic that many threads write and few read, <code>LongAdder</code> is faster.
              </li>
              <li>
                <strong>Several fields that belong together:</strong> one lock around all of them.
              </li>
              <li>
                <strong>Best:</strong> don’t share. Local variables and immutable objects (records) need no protection.
              </li>
            </ul>
          ),
        },
        {
          label: "Check, then act",
          title: "But the map is thread-safe",
          state: { program: "create", order: 1 },
          predict: {
            question: "Anna is new. Two deposits arrive at once: 100 and 50. The code gets her wallet from a ConcurrentHashMap, and puts a new one in if there’s none. What can her wallet show?",
            options: ["Always 150: the map is thread-safe", "100 or 50", "0", "250"],
            answer: 1,
            whyTitle: "One deposit can vanish, along with its wallet.",
            why: (
              <>
                Each call on the map is safe. The gap is <strong>between</strong> the calls: both ask, both hear “not there”, both put a new wallet in. The second one replaces the first, and the money in it. This pattern is called{" "}
                <strong>check-then-act</strong>, and it’s behind most races you’ll meet at work.
              </>
            ),
            reveal: { program: "create" },
          },
          fix: (
            <>
              <p>
                Ask for both in one call: <code>wallets.computeIfAbsent(user, u -&gt; new Wallet())</code>. For counting per key there’s <code>merge(key, 1, Integer::sum)</code>, for any other change <code>compute</code>.
              </p>
              <p>Keep the function you pass in short. While it runs, other threads that need the same part of the map wait. And it mustn’t touch the map itself.</p>
            </>
          ),
        },
      ],
    },
    {
      title: "Who sees what, and when",
      scene: "threads-story",
      steps: [
        {
          label: "Visibility",
          title: "The second write arrives first",
          state: { story: "hb-none" },
          body: (
            <>
              <p>
                A thread writes a price, then sets <code>ready = true</code>. Another one sees <code>ready</code> and reads the price: 0.
              </p>
              <p>
                No line was skipped. For speed, the compiler and the processor may reorder writes, delay them, or keep a value in a register. <strong>Within one thread you never notice.</strong> Another thread can, unless something in the
                code connects the two.
              </p>
            </>
          ),
          fix: (
            <p>
              Connect them. The simplest way is to make <code>ready</code> volatile, and the next step shows why that also takes care of <code>price</code>.
            </p>
          ),
        },
        {
          label: "Happens-before",
          title: "The rule that connects two threads",
          state: { story: "hb-volatile" },
          body: (
            <>
              <p>
                <strong>Happens-before</strong> is Java’s promise: if A happens before B, then B sees everything A did, and everything that came before A. You get it from:
              </p>
              <ul>
                <li>
                  <strong>volatile:</strong> a write, and every later read of that field
                </li>
                <li>
                  <strong>a lock:</strong> giving it back, and the next one who takes the same lock
                </li>
                <li>
                  <strong>a thread:</strong> <code>start()</code> and its first line; its last line and <code>join()</code>
                </li>
                <li>
                  <strong>java.util.concurrent:</strong> putting something into a queue or a concurrent map, and taking it out; finishing a task, and <code>future.get()</code>
                </li>
              </ul>
              <p>Two threads use the same field, one of them writes, and none of these connects them? That’s a data race.</p>
            </>
          ),
        },
      ],
    },
    {
      title: "volatile, and its limits",
      scene: "threads-run",
      steps: [
        {
          label: "Stop flag",
          title: "Please stop",
          state: { program: "stop", cfg: { stop: "volatile" } },
          predict: {
            question: "A worker loops while (running). Main sets running to false. The field is a plain boolean. When does the worker stop?",
            options: ["At once", "After its current round", "Perhaps never", "When main ends"],
            answer: 2,
            whyTitle: "Perhaps never. On Java 25, an empty loop was still running three seconds later.",
            why: (
              <>
                Nothing says that another thread may change the field. So the JVM may read it once and use that value for the whole loop. A <code>sleep()</code> in the loop doesn’t help either: the Java specification says so, with this very example.
              </>
            ),
            reveal: { program: "stop" },
          },
          fix: (
            <>
              <p>
                <code>volatile boolean running</code>. Every read now gets the newest value.
              </p>
              <p>
                If the worker can also block, in <code>queue.take()</code> or <code>sleep()</code>, a flag alone isn’t enough: it only looks once it wakes up. <strong>Interrupt</strong> it as well, and when you catch{" "}
                <code>InterruptedException</code>, either stop or call <code>Thread.currentThread().interrupt()</code>. Never swallow it.
              </p>
            </>
          ),
        },
        {
          label: "Not atomic",
          title: "volatile count++",
          state: { program: "count", cfg: { count: "atomic" }, order: 3 },
          predict: {
            question: "So make count volatile, and count++ is safe?",
            options: ["Yes: everybody sees the newest value", "No: two threads can still read the same value", "Only on one core", "Yes, but slower"],
            answer: 1,
            whyTitle: "Both see the newest value. The same newest value.",
            why: (
              <>
                volatile is about <strong>seeing</strong>, not about doing two things in one step. The million-times test ended at 1,420,016 of 2,000,000 with a volatile field. Use it when one thread writes and the others only read, or when the new
                value doesn’t depend on the old one.
              </>
            ),
            reveal: { program: "count", cfg: { count: "volatile" } },
          },
          fix: (
            <p>
              Does the new value depend on the old one? Then use an atomic class or a lock. Atomics have the visibility of volatile built in.
            </p>
          ),
        },
        {
          label: "Double-checked locking",
          title: "The singleton question",
          state: { program: "publish" },
          body: (
            <>
              <p>
                Create an object once, when it’s first needed, and don’t lock again afterwards. So the code checks <strong>before</strong> the lock, and again inside. It’s a classic of interviews, because it looks right.
              </p>
              <p>
                Thread A writes the object’s fields, then the reference. A thread that skips the lock may see the reference <strong>before</strong> the fields. It then works with an object that is half there: here, an exchange rate of 0. In our random
                orders it happens in 1 of 20. Yours will be rarer, and in production.
              </p>
            </>
          ),
          fix: (
            <ul>
              <li>
                <strong>volatile</strong> on the field. Then the pattern is correct.
              </li>
              <li>
                <strong>Better:</strong> a <Term def="A private static nested class with one static final field. The JVM loads it on first use, exactly once, under a lock of its own.">holder class</Term>, or an enum. No volatile, no lock, nothing to get wrong.
              </li>
              <li>
                <strong>In Spring:</strong> neither. A bean is a singleton already, and Spring publishes it safely.
              </li>
            </ul>
          ),
        },
      ],
    },
    {
      title: "Locks, and doing without",
      scene: "threads-run",
      steps: [
        {
          label: "Locks",
          title: "One at a time",
          state: { program: "count", cfg: { count: "sync" }, order: 3 },
          body: (
            <>
              <p>
                <code>synchronized</code> lets one thread in, and the others wait at the door. It also makes everything visible that the last one did inside.
              </p>
              <p>
                <strong>The lock is an object.</strong> A synchronized method locks <code>this</code>, a static one the class. Two methods that take different objects don’t protect each other. And everyone who touches the data has to take the lock,
                readers too.
              </p>
              <p>
                <code>ReentrantLock</code> does the same and can do more: <code>tryLock</code> with a time limit, waiting that can be interrupted, a fair order. In return you must unlock in <code>finally</code>.
              </p>
            </>
          ),
        },
        {
          label: "Deadlock",
          title: "After you. No, after you",
          state: { program: "transfer", order: 1 },
          predict: {
            question: "A transfer locks the sender, then the receiver. Anna pays Ben while Ben pays Anna. What’s the simplest real fix for the deadlock?",
            options: ["Use ReentrantLock instead of synchronized", "Always lock the account with the lower ID first", "Use virtual threads", "Restart when it happens"],
            answer: 1,
            whyTitle: "With one order for everybody, there can’t be a circle.",
            why: (
              <>
                Here each thread holds one lock and needs the other’s. Neither gives up, so both wait for ever, and so does everyone who needs one of these accounts. It takes a circle, and a circle needs two different orders. Another lock class with the
                same order has the same problem.
              </>
            ),
            reveal: { program: "transfer" },
          },
          fix: (
            <ul>
              <li>
                <strong>Lock in one order,</strong> by ID. Or take only one lock at a time.
              </li>
              <li>
                <strong>Can’t know the order?</strong> <code>tryLock</code> with a time limit. If it fails, give back what you have, wait a random moment, and try again.
              </li>
              <li>
                <strong>Find it:</strong> <code>jstack &lt;pid&gt;</code> or <code>jcmd &lt;pid&gt; Thread.print</code>. The thread dump says “Found one Java-level deadlock” and names both threads.
              </li>
            </ul>
          ),
        },
        {
          label: "Compare and set",
          title: "Atomic, and still one too many",
          state: { program: "limit", cfg: { limit: "getdec" }, order: 1 },
          predict: {
            question: "Two tokens are left, three requests arrive. The code: if (tokens.get() == 0) return false; tokens.decrementAndGet(); return true. Can all three pass?",
            options: ["No: AtomicInteger is thread-safe", "Yes", "Only with more than two cores", "No, but one token gets lost"],
            answer: 1,
            whyTitle: "Yes. Three checks first, then three decrements: −1 tokens left.",
            why: (
              <>
                Check-then-act again. Both calls are atomic, and the gap is between them. An atomic class doesn’t make your method atomic.
              </>
            ),
            reveal: { program: "limit", cfg: { limit: "getdec" } },
          },
          fix: (
            <>
              <p>
                <code>compareAndSet(t, t - 1)</code> writes only if the value is still the <code>t</code> you checked. If somebody was faster, it returns false, and you look again. This loop is called <strong>optimistic</strong>: no waiting, but work
                done twice under heavy load. Then a lock can be better.
              </p>
              <p>
                <code>updateAndGet</code> writes the loop for you. See it run in the{" "}
                <Link href="/java-concurrency/lab#c=limit">rate limiter challenge</Link>.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Waiting for each other",
      scene: "threads-run",
      steps: [
        {
          label: "wait and notify",
          title: "Woken up for nothing",
          state: { program: "queue" },
          body: (
            <>
              <p>
                A queue with room for one job. An empty queue makes a consumer <code>wait()</code>: it gives the lock back and sleeps, until someone calls <code>notify()</code>.
              </p>
              <p>
                But it doesn’t run at once. First it needs the lock again, and another consumer can be faster. By the time it goes on, the queue is empty once more, and with <code>if</code> it never looks again.
              </p>
            </>
          ),
          fix: (
            <p>
              <strong>Always wait in a loop:</strong> <code>while (isEmpty()) wait();</code>. It also covers the rare case that a thread wakes up for no reason at all, which Java allows. The next step shows what’s still missing.
            </p>
          ),
        },
        {
          label: "notifyAll",
          title: "The wrong one wakes up",
          state: { program: "queue", cfg: { guard: "while", wake: "all" }, order: 18 },
          predict: {
            question: "Now it’s while, still with notify(). Two producers, two consumers. Can everybody end up asleep?",
            options: ["No: someone is always woken", "Yes: notify may wake one that can’t do anything", "Only if a thread crashes", "Only with virtual threads"],
            answer: 1,
            whyTitle: "Yes. In 8 of the 80 possible orders, everything stops.",
            why: (
              <>
                Producers and consumers sleep in the same place, and <code>notify()</code> picks any one of them. A consumer takes the job and wakes the other consumer. That one finds nothing and sleeps again, while the producer who could go on was
                never told.
              </>
            ),
            reveal: { program: "queue", cfg: { guard: "while" } },
          },
          fix: (
            <ul>
              <li>
                <strong>notifyAll()</strong>, so the right one is always among them.
              </li>
              <li>
                <strong>Two Conditions</strong> of a ReentrantLock, <code>notEmpty</code> and <code>notFull</code>: then <code>signal()</code> can only reach the right kind.
              </li>
              <li>
                <strong>In real code:</strong> an <code>ArrayBlockingQueue</code>. It works exactly like that inside. Write it yourself only when the interviewer asks.
              </li>
            </ul>
          ),
        },
        {
          label: "Semaphore and latch",
          title: "Permission to go on",
          state: { program: "turns", cfg: { turn: "sem" } },
          body: (
            <>
              <p>
                Three threads print A, B and C in turn, a favourite of coding rounds. Each has a <strong>semaphore</strong>, a box with permits. <code>acquire()</code> takes one or waits, <code>release()</code> puts one in. Here each thread hands the
                permit to the next.
              </p>
              <p>
                At work a semaphore is a <strong>limit</strong>: “at most 20 calls to this partner at once”. With virtual threads you need one, because there is no pool that would limit you.
              </p>
              <p>
                A <strong>CountDownLatch</strong> opens once, and stays open: “start when these three are ready”. For something that repeats it’s the wrong tool, as the <Link href="/java-concurrency/lab#c=turns">lab</Link> shows.
              </p>
            </>
          ),
        },
        {
          label: "Pool deadlock",
          title: "The pool that waits for itself",
          state: { program: "pool", cfg: { pool: "split" } },
          predict: {
            question: "A report runs in a pool of 2 threads. It submits a subtask to the same pool and calls get(). Three reports start at once. What happens?",
            options: ["They finish, a bit slower", "Nothing, ever", "RejectedExecutionException", "The pool grows"],
            answer: 1,
            whyTitle: "Both threads wait for tasks that wait for a thread.",
            why: (
              <>
                No CPU, no exception, and the thread dump finds no deadlock, because no lock is involved. You only see every pool thread in <code>FutureTask.get</code>. With a small load it works, so it shows up on a busy day.
              </>
            ),
            reveal: { program: "pool" },
          },
          fix: (
            <ul>
              <li>
                <strong>Don’t wait inside a pool</strong> for work of the same pool. Go on with <code>thenApply</code> or <code>thenCompose</code>.
              </li>
              <li>
                <strong>Or separate pools:</strong> one for the reports, one for their data.
              </li>
              <li>
                <strong>Or virtual threads,</strong> one per task: there’s nothing to run out of.
              </li>
            </ul>
          ),
        },
      ],
    },
    {
      title: "Thread pools",
      scene: "threads-pool",
      steps: [
        {
          label: "Core, queue, max",
          title: "Up to 50 threads",
          state: { queue: 0 },
          predict: {
            question: "new ThreadPoolExecutor(5, 50, …, new LinkedBlockingQueue<>()). 40 tasks per second, half a second each, so work for 20 threads. How many threads run?",
            options: ["20", "50", "5", "It starts with 5 and grows as needed"],
            answer: 2,
            whyTitle: "Five. The queue is never full, so no sixth thread ever starts.",
            why: (
              <>
                The order surprises nearly everyone: first the core threads, then <strong>the queue</strong>, and extra threads only once the queue is full. This queue has no limit. After 20 seconds 600 tasks wait, and a new one waits a minute.{" "}
                <code>Executors.newFixedThreadPool</code> has the same endless queue.
              </>
            ),
            reveal: {},
          },
          fix: (
            <p>
              Give every queue a limit: <code>new ArrayBlockingQueue&lt;&gt;(100)</code>. In Spring that’s <code>spring.task.execution.pool.queue-capacity</code>, which has no limit by default. And set the core size to what you need on a normal day.
            </p>
          ),
        },
        {
          label: "A limited queue",
          title: "Full first, then fast",
          state: { queue: 100 },
          body: (
            <>
              <p>
                With 100 places the pool does grow: to 21 threads. But only after the queue has filled up, and from then on it stays nearly full. Each task still waits about 2 seconds for its turn.
              </p>
              <p>
                <strong>A queue is for short peaks.</strong> If it’s full all the time, it adds nothing but delay. How many threads you need is simple: tasks per second times seconds per task, so 40 × 0.5 = 20.
              </p>
              <p>
                For work that computes, about one thread per core is the most that helps. For work that waits, the limit is whoever you wait for, such as a database with 10 connections.
              </p>
            </>
          ),
        },
        {
          label: "When it’s full",
          title: "Saying no is a feature",
          state: { queue: 100, rate: 130 },
          body: (
            <>
              <p>
                130 tasks per second, and 50 threads can do 100. No setting will save you. The only question is what happens to the rest.
              </p>
              <ul>
                <li>
                  <strong>AbortPolicy</strong> (default): an exception. Turn it into a 503, and the client can try again later.
                </li>
                <li>
                  <strong>CallerRunsPolicy:</strong> whoever submits does the task itself. That slows the source down, which is good for a batch job and bad for a web server’s request threads.
                </li>
                <li>
                  <strong>DiscardPolicy:</strong> drops it silently. Only for things nobody misses.
                </li>
              </ul>
            </>
          ),
          fix: (
            <p>
              Refuse early, count the refusals, and set an alert on the queue length. A pool that refuses is protecting everyone who already got in. More on that in <Link href="/spring-boot/explain">Spring Boot</Link>, with the threads of a web server.
            </p>
          ),
        },
      ],
    },
    {
      title: "Many calls at once",
      scene: "threads-story",
      steps: [
        {
          label: "One by one",
          title: "600 ms of standing in line",
          state: { story: "one-by-one" },
          body: (
            <>
              <p>
                Before a payment goes out, the service asks for a fraud check, the customer’s limit and an exchange rate. 200 ms each, one after the other: 600 ms.
              </p>
              <p>None needs the result of another, so there’s no reason to wait in line.</p>
            </>
          ),
          fix: (
            <p>
              Start all three, then collect. The next step does it with <code>CompletableFuture</code>.
            </p>
          ),
        },
        {
          label: "CompletableFuture",
          title: "As slow as the slowest",
          state: { story: "all-at-once" },
          body: (
            <>
              <p>
                <code>supplyAsync(() -&gt; checkFraud(p), executor)</code> starts a task and returns at once. <code>thenApply</code> goes on with the result, <code>thenCombine</code> joins two, <code>allOf</code> waits for all.
              </p>
              <p>
                <strong>Always pass an executor.</strong> Without one, everything runs in the <Term def="ForkJoinPool.commonPool(): one pool for the whole JVM, with about one thread per core. Parallel streams use it, too.">common pool</Term>, which has about one
                thread per core. A few blocking calls fill it, and then every parallel stream in the program stands still as well.
              </p>
              <p>
                And always end with <code>join</code>, <code>exceptionally</code> or <code>handle</code>. An exception that nobody asks for is never seen.
              </p>
            </>
          ),
        },
        {
          label: "Timeouts",
          title: "What does orTimeout stop?",
          state: { story: "all-at-once" },
          predict: {
            question: "supplyAsync(() -> callRates(), pool).orTimeout(1, SECONDS). The rates service hangs for a minute. What does the pool thread do after one second?",
            options: ["It’s interrupted, and free", "It keeps waiting for the full minute", "It throws a TimeoutException", "The pool replaces it"],
            answer: 1,
            whyTitle: "It goes on waiting. Only the future has given up.",
            why: (
              <>
                The Java docs put it plainly: a CompletableFuture has no direct control over the work behind it. <code>cancel(true)</code> doesn’t interrupt it either. So each slow call takes a thread out of the pool, although your code moved on
                long ago.
              </>
            ),
            reveal: { story: "timeout" },
          },
          fix: (
            <p>
              Set the timeout where the waiting is: on the HTTP client, the JDBC statement, the Redis call. Keep <code>orTimeout</code> as a second limit for the whole chain, and make it a bit longer.
            </p>
          ),
        },
        {
          label: "One fails",
          title: "The others don’t know",
          state: { story: "futures-fail" },
          body: (
            <>
              <p>
                The fraud check fails after 20 ms, so the payment can’t go out. But <code>allOf</code> waits for all three, and the other two keep working for a result that nobody needs.
              </p>
              <p>Futures don’t know that they belong together. If the request itself is cancelled, its tasks run on as well.</p>
            </>
          ),
          fix: (
            <p>
              Up to Java 27: keep the <code>Future</code>s from an <code>ExecutorService</code> and cancel the rest by hand when one fails. The next step does it for you.
            </p>
          ),
        },
        {
          label: "Structured concurrency",
          title: "Tasks that belong together",
          state: { story: "scope-fail" },
          body: (
            <>
              <p>
                A <code>StructuredTaskScope</code> is a block. Tasks forked inside can’t outlive it. If one fails, the others are interrupted, and <code>join()</code> throws. Each fork gets a virtual thread, so there’s no pool to size.
              </p>
              <p>
                <strong>How new is it?</strong> A preview in Java 21 to 27, so you need <code>--enable-preview</code>. It’s final in <strong>Java 28</strong>, planned for March 2027. In an interview, name the idea and say that it’s about to become
                standard.
              </p>
              <p>
                Virtual threads themselves are final since Java 21, and since 24 they no longer get stuck in <code>synchronized</code>. <Link href="/spring-boot/explain">Spring Boot</Link> shows what they change in a web server.
              </p>
            </>
          ),
        },
        {
          label: "ThreadLocal",
          title: "The last guest left something",
          state: { story: "local-leak" },
          body: (
            <>
              <p>
                A <code>ThreadLocal</code> gives each thread a value of its own. Security contexts, transactions and log IDs work that way. But a pool <strong>uses its threads again</strong>. What one request leaves behind, the next one finds.
              </p>
              <p>
                The other way round it bites too: hand work to another thread, with <code>@Async</code> or a future, and the value isn’t there.
              </p>
            </>
          ),
          fix: (
            <ul>
              <li>
                <strong>remove() in finally,</strong> in the same place that called <code>set()</code>. Usually a filter.
              </li>
              <li>
                <strong>ScopedValue</strong> (final in Java 25): bound for one block, gone afterwards, and it can’t be changed inside. Tasks forked in a structured scope inherit it.
              </li>
            </ul>
          ),
        },
        {
          label: "Scheduled tasks",
          title: "The job that quietly stopped",
          state: { story: "timer-safe" },
          predict: {
            question: "A settlement job runs every minute with scheduleAtFixedRate. One night the database is away for a moment, and the job throws. What happens at the next minute?",
            options: ["It runs again as usual", "It’s tried again at once", "It never runs again", "The scheduler starts a new thread"],
            answer: 2,
            whyTitle: "Never again. And nothing is in the log.",
            why: (
              <>
                One exception cancels the whole schedule. It’s stored in the <code>ScheduledFuture</code> that nobody kept. The same silence with <code>submit()</code>: the exception waits in the Future until someone calls <code>get()</code>.
              </>
            ),
            reveal: { story: "timer-dies" },
          },
          fix: (
            <p>
              Catch everything inside the job, log it and count it. Spring’s <code>@Scheduled</code> does that part for you and runs again. In both cases, set an alert on “time since the last good run”, because a job that’s stuck throws nothing at all.
            </p>
          ),
        },
      ],
    },
    {
      title: "The coding round",
      scene: "threads-run",
      steps: [
        {
          label: "LRU cache",
          title: "A read that writes",
          state: { program: "lru", cfg: { lru: "write" }, order: 2 },
          predict: {
            question: "Your LRU cache uses a ReadWriteLock: get() takes the read lock, put() the write lock. The interviewer asks if that’s right.",
            options: ["Yes: reads don’t disturb each other", "No: get() moves the entry, so it writes", "Yes, if the map is a ConcurrentHashMap", "No: read locks are slow"],
            answer: 1,
            whyTitle: "Every get() changes the list. Two at once can tear it.",
            why: (
              <>
                LRU means “throw out what wasn’t used for longest”, so each read moves its entry to the end. Two threads changing the same pointers lose entries. A real <code>LinkedHashMap</code> in access order, read under a read lock, was broken in
                182 of 200 short tests on Java 25.
              </>
            ),
            reveal: { program: "lru" },
          },
          fix: (
            <ul>
              <li>
                <strong>In the interview:</strong> one exclusive lock around get and put. Correct first, then talk about speed.
              </li>
              <li>
                <strong>Then:</strong> split it into 16 caches by hash, each with its own lock. Or note the reads, and sort them in later under the lock, as Caffeine does.
              </li>
              <li>
                <strong>At work:</strong> use Caffeine.
              </li>
            </ul>
          ),
        },
        {
          label: "Booking",
          title: "Two servers, two locks",
          state: { program: "booking", cfg: { book: "sync" } },
          body: (
            <>
              <p>
                Three people want seat 12A. The method is <code>synchronized</code>, and still two of them get a ticket.
              </p>
              <p>
                The service runs on two servers. Each has its own JVM, its own objects, and so <strong>its own lock</strong>. Anna and Chloe take turns on server 1. Ben is on server 2 and meets nobody.
              </p>
              <p>It’s a favourite follow-up: “Good. And now we start a second instance.”</p>
            </>
          ),
          fix: (
            <p>
              Put the decision where all servers meet. In the database: <code>UPDATE … WHERE owner IS NULL</code> and look at the number of rows, or a unique key on the seat. A lock in Redis can keep others from trying, but it can expire while you still
              work. So keep the check in the database, too. The isolation side of it is in <Link href="/databases/explain">Databases</Link>.
            </p>
          ),
        },
        {
          label: "How to answer",
          title: "Four sentences for every class",
          state: { program: "limit", cfg: { limit: "cas" }, order: 3 },
          body: (
            <>
              <p>In a coding round, say these out loud while you write:</p>
              <ol>
                <li>
                  <strong>What’s shared?</strong> Name each field that more than one thread touches.
                </li>
                <li>
                  <strong>What must stay true?</strong> “Never more than two pass.” “Map and list hold the same keys.”
                </li>
                <li>
                  <strong>What protects it?</strong> One lock, one atomic step, or nothing because it never changes.
                </li>
                <li>
                  <strong>What if there are two servers?</strong> Then the answer moves to the database or Redis.
                </li>
              </ol>
              <p>
                Start with the simple lock, and make it faster only when asked. Then test it: many threads, a latch so that all start together, and a check of the rule at the end. A passing test proves little, a failing one everything.
              </p>
              <p>
                In the <Link href="/java-concurrency/lab#free">full lab</Link> you decide which thread goes next. Try to break each class yourself.
              </p>
            </>
          ),
        },
      ],
    },
  ],
  lab: {
    blurb: "Twelve small Java classes, each with something wrong. Every class runs in 240 different orders, and each dot is one of them. Open a red one to see exactly what the threads did. In the full lab you are the scheduler: you choose which thread goes next.",
    items: ["Two payments in, one counted", "The worker that never stops", "An exchange rate of zero", "A queue that wakes the wrong one", "The cache that loses its place", "One request too many", "Seat 12A, sold twice"],
  },
  reference,
  quiz,
  footnote:
    "Java concurrency, explained visually · The diagrams and the lab run small programs step by step in every order, with locks, wait and notify, and writes that others see late. The code on screen is shortened, and steps and times are illustrative. Checked against the Java 25 docs and the Java language specification, with key claims run on Java 25, December 2026.",
};
