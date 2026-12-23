import Link from "next/link";
import type { ReactNode } from "react";
import { Callout, Prose } from "@/components/content";
import type { QuizQuestion, RefSection } from "../types";
import { drill } from "./interview";

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <table>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <td key={j}>{c}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const c = (s: string) => <code>{s}</code>;
const b = (s: string) => <strong>{s}</strong>;

export const reference: RefSection[] = [
  drill,
  {
    id: "which-tool",
    title: "Which tool?",
    description: "Which Java concurrency tool fits which problem: atomics, locks, concurrent collections, semaphores, latches, queues, and what each one doesn’t do.",
    body: (
      <Prose>
        <p>Ask in this order: can I avoid sharing it? Can it be immutable? Is there a class that does it already? Only then write a lock.</p>
        <Table
          head={["You want to", "Take", "Watch out"]}
          rows={[
            ["Count or add up one number", <>{c("AtomicLong")}, or {c("LongAdder")} when many threads write</>, <>{c("LongAdder.sum()")} is not an exact snapshot while others still add</>],
            ["Change one value depending on the old one", <>{c("AtomicReference.updateAndGet")}</>, "The function may run several times, so it must have no side effects"],
            ["Keep several fields consistent", <>{c("synchronized")} or {c("ReentrantLock")}</>, "Everyone takes the same lock, readers too"],
            ["Tell other threads “stop” or “ready”", c("volatile boolean"), "Visibility only. No help for a thread that’s blocked: interrupt it"],
            ["Get or create an entry per key", c("ConcurrentHashMap.computeIfAbsent"), "Keep the function short, and don’t touch the map in it"],
            ["Hand work from one thread to another", <>{c("ArrayBlockingQueue")}</>, "Give it a limit"],
            ["Allow at most N at a time", c("Semaphore(N)"), <>{c("release()")} in {c("finally")}, and only after a successful {c("acquire()")}</>],
            ["Wait until N things have happened, once", c("CountDownLatch(N)"), "Can’t be reset"],
            ["Let N threads meet, again and again", <>{c("CyclicBarrier")}, {c("Phaser")}</>, "One that fails breaks the barrier for all"],
            ["Many readers, few writers, long reads", c("ReentrantReadWriteLock"), "Slower than a plain lock for short reads. No upgrade from read to write: it waits for itself"],
            ["A list of listeners, rarely changed", c("CopyOnWriteArrayList"), "Every change copies the whole list"],
            ["Read a set of settings, replaced as a whole", "An immutable object in a volatile field", "Read the field once into a local variable, then use that"],
          ]}
        />
        <Callout kind="pitfall" title="Two safe calls are not one safe step">
          {c("if (!map.containsKey(k)) map.put(k, v)")}, {c("if (list.isEmpty()) …")}, {c("atomic.set(atomic.get() + 1)")}: thread-safe classes, and still a race. Look for the gap between two calls.
        </Callout>
      </Prose>
    ),
  },
  {
    id: "memory-model",
    title: "Memory model",
    description: "Happens-before in Java: which actions connect two threads, what volatile, final and synchronized guarantee, and how to publish an object safely.",
    body: (
      <Prose>
        <h3>What connects two threads</h3>
        <Table
          head={["This happens before", "… that"]}
          rows={[
            ["Any line of a thread", "Every later line of the same thread"],
            ["Giving back a lock", "The next one taking the same lock"],
            [<>A write to a {c("volatile")} field</>, "Every later read of that field"],
            [c("thread.start()"), "The first line of that thread"],
            ["The last line of a thread", <>Another thread returning from {c("join()")}</>],
            [<>Putting an object into a queue, a concurrent map or a {c("Future")}</>, "Another thread getting it out"],
            [<>{c("release()")}, {c("countDown()")}</>, <>The {c("acquire()")} or {c("await()")} that it lets through</>],
          ]}
        />
        <p>It’s transitive: everything before A is visible after B. No chain of these between a write and a read of the same field in two threads, and you have a {b("data race")}.</p>
        <h3>What each keyword gives you</h3>
        <Table
          head={["", "Others see it", "In order", "Several steps as one"]}
          rows={[
            ["Plain field", "Perhaps", "No", "No"],
            [c("volatile"), "Yes", "Yes", b("No")],
            [<>{c("Atomic…")} classes</>, "Yes", "Yes", "One method call"],
            [<>{c("synchronized")}, {c("Lock")}</>, "Yes, to those who take the same lock", "Yes", "The whole block"],
            [c("final"), "Yes, once the constructor has finished", "Yes", "It never changes"],
          ]}
        />
        <h3>Hand over an object safely</h3>
        <ul>
          <li>Make it immutable: all fields {c("final")}. Records are. Then even a careless hand-over is safe.</li>
          <li>Or store the reference in a {c("volatile")} field, an {c("AtomicReference")}, a concurrent collection, or a static field that’s set when the class loads.</li>
          <li>Never let {c("this")} out of the constructor: no listener registration, no {c("new Thread(this).start()")}.</li>
        </ul>
        <Callout kind="note" title="long and double">
          A plain {c("long")} or {c("double")} may be written in two halves, so another thread could see half of each. The specification allows it. 64-bit JVMs don’t do it, and {c("volatile")} rules it out.
        </Callout>
        <pre>{`// Double-checked locking, done right
private static volatile Rates instance;

static Rates get() {
  Rates r = instance;                 // one volatile read
  if (r == null) {
    synchronized (Rates.class) {
      r = instance;
      if (r == null) instance = r = new Rates();
    }
  }
  return r;
}

// Better: the JVM does it
private static class Holder { static final Rates INSTANCE = new Rates(); }
static Rates get() { return Holder.INSTANCE; }`}</pre>
      </Prose>
    ),
  },
  {
    id: "locks",
    title: "Locks",
    description: "synchronized against ReentrantLock, read-write locks and StampedLock, the four conditions of a deadlock, livelock and starvation, wait and notify.",
    body: (
      <Prose>
        <Table
          head={["", "synchronized", "ReentrantLock"]}
          rows={[
            ["Give it back", "By itself, also after an exception", <>You must, in {c("finally")}</>],
            ["Give up after a while", "No", c("tryLock(200, MILLISECONDS)")],
            ["Interrupt someone who waits", "No", c("lockInterruptibly()")],
            ["Several groups that wait", <>One: {c("wait")} and {c("notifyAll")}</>, <>Several {c("Condition")}s</>],
            ["First come, first served", "No", <>{c("new ReentrantLock(true)")}, much slower</>],
            ["With virtual threads", "Fine since Java 24. In 21 to 23, blocking inside pins the carrier thread", "Fine"],
            ["Take it when", "Always, unless you need something on the right", "You need tryLock or Conditions"],
          ]}
        />
        <h3>Deadlock: all four have to be true</h3>
        <ol>
          <li>Only one can have it.</li>
          <li>You hold one and ask for another.</li>
          <li>Nobody can take it from you.</li>
          <li>You wait in a circle.</li>
        </ol>
        <p>
          Break one. The circle is the easiest: {b("one global order")}. With {c("tryLock")} you break the second. In a thread dump, look for “Found one Java-level deadlock”. A pool that waits for itself has no lock in it, so it isn’t found: look for many threads in{" "}
          {c("FutureTask.get")}.
        </p>
        <h3>Its relatives</h3>
        <ul>
          <li>{b("Livelock")}: everyone is busy giving way, and nobody gets on. Fix: wait a random time before trying again.</li>
          <li>{b("Starvation")}: one never gets its turn, because others are always faster. Fix: a fair lock, or shorter lock times.</li>
          <li>{b("Contention")}: everything is right, and slow, since all wait for one lock. Fix: do less inside, never I/O, or split the lock by key.</li>
        </ul>
        <h3>wait and notify</h3>
        <ul>
          <li>Only inside {c("synchronized")} on the same object. Otherwise: {c("IllegalMonitorStateException")}.</li>
          <li>{c("wait()")} gives the lock back. {c("sleep()")} keeps it.</li>
          <li>Always {c("while (!condition) wait();")}. Use {c("notifyAll()")} unless all who wait are the same and one is enough.</li>
        </ul>
        <Callout title="What to lock on">
          A {c("private final Object lock = new Object()")}. Not a String, not an Integer, not {c("this")} in a class that others use: somebody else might lock on it too.
        </Callout>
      </Prose>
    ),
  },
  {
    id: "pools",
    title: "Thread pools",
    description: "ThreadPoolExecutor settings and their traps, how many threads you need, what to do when the pool is full, and how to shut one down.",
    body: (
      <Prose>
        <h3>Where a new task goes</h3>
        <ol>
          <li>Fewer than {c("corePoolSize")} threads: start one.</li>
          <li>Otherwise: into the {b("queue")}.</li>
          <li>Queue full, and fewer than {c("maximumPoolSize")} threads: start one.</li>
          <li>Otherwise: the rejection policy.</li>
        </ol>
        <Table
          head={["Factory method", "Threads", "Queue", "The trap"]}
          rows={[
            [c("newFixedThreadPool(n)"), "n", "No limit", "Memory fills up instead of an error"],
            [c("newCachedThreadPool()"), "No limit", "None", "A peak starts thousands of threads"],
            [c("newSingleThreadExecutor()"), "1", "No limit", "One stuck task stops everything"],
            [c("newWorkStealingPool()"), "One per core", "Per thread", "For computing. Blocking calls starve it"],
            [c("newVirtualThreadPerTaskExecutor()"), "One per task", "None", "No limit on whatever you call: add a Semaphore"],
          ]}
        />
        <pre>{`var pool = new ThreadPoolExecutor(
    20, 20,                              // core = max: easy to predict
    60, SECONDS,
    new ArrayBlockingQueue<>(100),       // 100 waiting at 20 threads × 0.5 s: 2.5 s of delay
    Thread.ofPlatform().name("settle-", 0).factory(),
    new ThreadPoolExecutor.AbortPolicy());`}</pre>
        <h3>How many threads?</h3>
        <Table
          head={["The task", "Threads", "Example"]}
          rows={[
            ["Computes", "About one per core", "8 cores: 8"],
            ["Waits", "Tasks per second × seconds per task", "40/s × 0.5 s = 20"],
            ["Waits for something limited", "No more than its limit", "10 database connections: 10"],
          ]}
        />
        <p>In a container, the JVM counts the CPUs of the {b("limit")}, not of the node. With a limit of 1 CPU or less, the common pool has a single thread.</p>
        <h3>Shut it down</h3>
        <pre>{`pool.shutdown();                                  // no new tasks
if (!pool.awaitTermination(25, SECONDS))          // less than Kubernetes gives you (30 s)
    pool.shutdownNow();                           // interrupts what still runs`}</pre>
        <p>
          {c("shutdownNow")} only interrupts. A task that swallows {c("InterruptedException")} goes on. Since Java 19 an executor works in try-with-resources, too, and {c("close()")} waits until every task is done.
        </p>
        <Callout kind="pitfall" title="Lost exceptions">
          With {c("submit()")} the exception stays in the Future. With {c("scheduleAtFixedRate")} it also ends the schedule. Call {c("get()")}, or catch and log inside the task.
        </Callout>
      </Prose>
    ),
  },
  {
    id: "futures",
    title: "Futures and scopes",
    description: "CompletableFuture methods and their traps: executors, timeouts, cancellation and exceptions, compared with structured concurrency and virtual threads.",
    body: (
      <Prose>
        <Table
          head={["Method", "For", "Remember"]}
          rows={[
            [c("supplyAsync(task, executor)"), "Start something with a result", "Without an executor: the common pool"],
            [c("thenApply(f)"), "Change the result", "Runs on the thread that finished the step before, or on yours"],
            [c("thenCompose(f)"), "The next step is itself a future", <>With {c("thenApply")} you’d get a future of a future</>],
            [c("thenCombine(other, f)"), "Join two results", "Both run at the same time"],
            [c("allOf(a, b, c)"), "Wait for all", <>Gives {c("Void")}: read the results with {c("join()")}. Doesn’t stop at the first error</>],
            [c("orTimeout(1, SECONDS)"), "Give up", "The work itself goes on"],
            [<>{c("exceptionally")}, {c("handle")}</>, "React to an error", <>The cause is wrapped in a {c("CompletionException")}</>],
          ]}
        />
        <pre>{`var fraud  = CompletableFuture.supplyAsync(() -> fraud(p), pool);
var limit  = CompletableFuture.supplyAsync(() -> limit(p), pool);
var rate   = CompletableFuture.supplyAsync(() -> rate(p), pool)
                 .orTimeout(1, SECONDS)
                 .exceptionally(e -> lastKnownRate());

return fraud.thenCombine(limit, Decision::of)
            .thenCombine(rate, Decision::withRate)
            .join();`}</pre>
        <h3>Structured concurrency</h3>
        <pre>{`// final in Java 28; in 25 to 27 with --enable-preview
try (var scope = StructuredTaskScope.open()) {      // all must succeed
    var fraud = scope.fork(() -> fraud(p));
    var limit = scope.fork(() -> limit(p));
    var rate  = scope.fork(() -> rate(p));
    scope.join();                                   // throws if one failed; the rest are interrupted
    return Decision.of(fraud.get(), limit.get(), rate.get());
}`}</pre>
        <Table
          head={["", "CompletableFuture", "StructuredTaskScope"]}
          rows={[
            ["One fails", "The others run on", "The others are interrupted"],
            ["The caller is cancelled", "The tasks run on", "The tasks are interrupted"],
            ["Code reads like", "A chain of callbacks", "Plain code from top to bottom"],
            ["Thread dump", "Tasks without a parent", "Shows who started what"],
            ["Best for", "Libraries and event-driven code", "Several calls for one request"],
          ]}
        />
        <h3>What’s in which version</h3>
        <Table
          head={["Java", "What"]}
          rows={[
            ["21 (LTS)", "Virtual threads are final"],
            ["24", <>Virtual threads no longer pin inside {c("synchronized")}</>],
            ["25 (LTS)", <>{c("ScopedValue")} is final</>],
            ["28 (planned for March 2027)", <>{c("StructuredTaskScope")} is final, unchanged from the preview in 27</>],
          ]}
        />
      </Prose>
    ),
  },
  {
    id: "coding-round",
    title: "Coding round classics",
    description: "Tested Java for the concurrency classics of coding rounds: LRU cache, token bucket rate limiter, bounded blocking queue, printing in turn, and a cache that loads once.",
    body: (
      <Prose>
        <p>Each of these was run with up to 16 threads on Java 25. Write the simple version first, say what the lock protects, and improve it only when asked.</p>
        <h3>LRU cache, the short way</h3>
        <pre>{`final class LruCache<K, V> {
  private final int capacity;
  private final Map<K, V> map;

  LruCache(int capacity) {
    this.capacity = capacity;
    this.map = new LinkedHashMap<>(16, 0.75f, true) {     // true: order of use
      @Override protected boolean removeEldestEntry(Map.Entry<K, V> oldest) {
        return size() > LruCache.this.capacity;
      }
    };
  }
  synchronized V get(K key) { return map.get(key); }      // moves the entry: a write
  synchronized void put(K key, V value) { map.put(key, value); }
}`}</pre>
        <h3>LRU cache, by hand</h3>
        <pre>{`final class LruCache<K, V> {
  private static final class Node<K, V> { K key; V value; Node<K, V> prev, next; }

  private final int capacity;
  private final Map<K, Node<K, V>> map = new HashMap<>();
  private final Node<K, V> head = new Node<>(), tail = new Node<>();   // two dummies: no null checks

  LruCache(int capacity) {
    this.capacity = capacity;
    head.next = tail;
    tail.prev = head;
  }
  synchronized V get(K key) {
    Node<K, V> n = map.get(key);
    if (n == null) return null;
    unlink(n);
    addLast(n);
    return n.value;
  }
  synchronized void put(K key, V value) {
    Node<K, V> n = map.get(key);
    if (n != null) unlink(n);
    else {
      if (map.size() == capacity) {
        map.remove(head.next.key);
        unlink(head.next);
      }
      n = new Node<>();
      n.key = key;
      map.put(key, n);
    }
    n.value = value;
    addLast(n);
  }
  private void unlink(Node<K, V> n) { n.prev.next = n.next; n.next.prev = n.prev; }
  private void addLast(Node<K, V> n) {
    n.prev = tail.prev;
    n.next = tail;
    tail.prev.next = n;
    tail.prev = n;
  }
}`}</pre>
        <h3>Rate limiter: a token bucket</h3>
        <pre>{`final class TokenBucket {
  private final long capacity;
  private final double tokensPerNano;
  private final LongSupplier clock;        // System::nanoTime, or a fake one in tests
  private double tokens;
  private long last;

  TokenBucket(long capacity, double tokensPerSecond, LongSupplier clock) {
    this.capacity = capacity;
    this.tokensPerNano = tokensPerSecond / 1_000_000_000;
    this.clock = clock;
    this.tokens = capacity;
    this.last = clock.getAsLong();
  }
  synchronized boolean tryAcquire() {
    long now = clock.getAsLong();
    tokens = Math.min(capacity, tokens + (now - last) * tokensPerNano);
    last = now;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  }
}`}</pre>
        <p>
          No thread that refills: the time since the last call says how many tokens came in. Per customer: {c("buckets.computeIfAbsent(customer, c -> new TokenBucket(…))")}, and throw out idle ones. For several servers, the same steps go into a Lua script
          in Redis, so they run as one.
        </p>
        <h3>Bounded blocking queue</h3>
        <pre>{`final class BoundedQueue<T> {
  private final Queue<T> items = new ArrayDeque<>();
  private final int capacity;
  private final Lock lock = new ReentrantLock();
  private final Condition notFull = lock.newCondition();
  private final Condition notEmpty = lock.newCondition();

  BoundedQueue(int capacity) { this.capacity = capacity; }

  void put(T item) throws InterruptedException {
    lock.lockInterruptibly();
    try {
      while (items.size() == capacity) notFull.await();
      items.add(item);
      notEmpty.signal();
    } finally {
      lock.unlock();
    }
  }
  T take() throws InterruptedException {
    lock.lockInterruptibly();
    try {
      while (items.isEmpty()) notEmpty.await();
      T item = items.remove();
      notFull.signal();
      return item;
    } finally {
      lock.unlock();
    }
  }
}`}</pre>
        <h3>Print A, B, C in turn</h3>
        <pre>{`final class Turns {
  private final Semaphore[] turn = { new Semaphore(1), new Semaphore(0), new Semaphore(0) };

  void run(int me, int rounds, Consumer<Character> print) throws InterruptedException {
    for (int i = 0; i < rounds; i++) {
      turn[me].acquire();
      print.accept((char) ('A' + me));
      turn[(me + 1) % 3].release();
    }
  }
}`}</pre>
        <h3>A cache that loads each key once</h3>
        <pre>{`final class OnceCache<K, V> {
  private final ConcurrentHashMap<K, CompletableFuture<V>> map = new ConcurrentHashMap<>();
  private final Function<K, V> load;

  OnceCache(Function<K, V> load) { this.load = load; }

  V get(K key) {
    CompletableFuture<V> mine = new CompletableFuture<>();
    CompletableFuture<V> other = map.putIfAbsent(key, mine);
    if (other != null) return other.join();          // someone is loading it, or has
    try {
      V value = load.apply(key);
      mine.complete(value);
      return value;
    } catch (RuntimeException e) {
      map.remove(key, mine);                         // don't keep the failure
      mine.completeExceptionally(e);
      throw e;
    }
  }
}`}</pre>
        <p>
          Why not simply {c("computeIfAbsent")}? For a quick load, do. For a slow one, it blocks other keys that happen to sit in the same part of the map. This is also the answer to a cache stampede inside one server.
        </p>
      </Prose>
    ),
  },
  {
    id: "find-it",
    title: "Find it in production",
    description: "Signs of concurrency bugs in production and what to look at: thread dumps, lock contention, pool metrics, and how to write a test that finds a race.",
    body: (
      <Prose>
        <Table
          head={["You see", "It may be", "Look at"]}
          rows={[
            ["CPU idle, requests hang", "Deadlock, or a pool that waits for itself", <>Three thread dumps, 5 s apart: {c("jcmd <pid> Thread.print")}</>],
            ["One core at 100%, nothing gets done", "A loop that never sees its stop flag, or livelock", "The same dump: one thread always in the same method"],
            ["More threads don’t make it faster", "Everyone waits for one lock", <>Threads in state {c("BLOCKED")}. Java Flight Recorder, event {c("jdk.JavaMonitorEnter")}</>],
            ["Memory grows, no leak in your objects", "A queue without a limit", <>The pool’s queue length, metric {c("executor.queued")}</>],
            ["Numbers a little too low, now and then", "Lost updates", <>Search for {c("++")} and for get-then-put on shared fields</>],
            ["A user sees someone else’s data", "ThreadLocal not removed, or state in a singleton bean", "Fields in beans, filters without finally"],
            ["A job stopped days ago, no error", "An exception ended the schedule", "Time since the last good run"],
          ]}
        />
        <p>
          Virtual threads aren’t in a normal thread dump. Use {c("jcmd <pid> Thread.dump_to_file -format=json dump.json")}.
        </p>
        <h3>A test that has a chance</h3>
        <pre>{`int threads = 16, times = 10_000;
var start = new CountDownLatch(1);
try (var pool = Executors.newFixedThreadPool(threads)) {
  for (int i = 0; i < threads; i++)
    pool.submit(() -> {
      start.await();                         // all start at the same moment
      for (int k = 0; k < times; k++) counter.increment();
      return null;
    });
  start.countDown();
}                                            // close() waits for all
assertEquals(threads * times, counter.get());`}</pre>
        <ul>
          <li>Check the {b("rule")} at the end, not single steps: the sum, the size, “never more than N”.</li>
          <li>It can only find a race, never prove there is none. For low-level code there’s {b("jcstress")}, the tool the JDK team uses.</li>
          <li>Don’t use {c("Thread.sleep")} to “make it work”. Use it only in tests, to widen a gap on purpose.</li>
        </ul>
        <Callout title="See every order">
          In the <Link href="/java-concurrency/lab#free">full lab</Link> you can do what no test can: step each thread yourself, or try all possible orders of a small class.
        </Callout>
      </Prose>
    ),
  },
];

export const quiz: QuizQuestion[] = [
  {
    label: "volatile",
    question: "Several request threads run hits++ on a volatile int. What’s wrong?",
    options: [
      { text: "Nothing: volatile makes it safe", why: "It makes the newest value visible. Two threads can still read the same one before either writes." },
      { text: "Updates can get lost", why: "Reading and writing are two steps. Use AtomicInteger, or LongAdder.", right: true },
      { text: "Other threads may never see the value", why: "That’s what volatile does prevent." },
    ],
  },
  {
    label: "Maps",
    question: "Which one is safe when two threads run it for the same key?",
    options: [
      { text: "if (!map.containsKey(k)) map.put(k, load(k))", why: "Two calls with a gap between them. Both can find nothing, on any kind of map." },
      { text: "map.computeIfAbsent(k, this::load)", why: "Looking and creating is one step for that key, in a ConcurrentHashMap.", right: true },
      { text: "map.put(k, map.getOrDefault(k, load(k)))", why: "Get and put are two calls again, and load runs every time." },
    ],
  },
  {
    label: "Locks",
    question: "Method a() is synchronized. Method b() changes the same field, without a lock. Is the field protected?",
    options: [
      { text: "Yes, while a() runs nobody can touch it", why: "The lock only stops those who ask for it. b() doesn’t." },
      { text: "No", why: "Everyone who touches the field has to take the same lock, also those who only read.", right: true },
      { text: "Yes, if the field is private", why: "private is about classes, not about threads." },
    ],
  },
  {
    label: "Deadlock",
    question: "Two methods lock A then B, and B then A. What removes the deadlock for good?",
    options: [
      { text: "The same order in both methods", why: "No circle, no deadlock.", right: true },
      { text: "More threads", why: "They would wait as well." },
      { text: "Replacing synchronized with ReentrantLock", why: "Only if you also use tryLock with a time limit, and give back what you hold." },
    ],
  },
  {
    label: "Thread pool",
    question: "ThreadPoolExecutor with core 10, max 100 and new LinkedBlockingQueue<>(). 500 slow tasks come in. How many threads run?",
    options: [
      { text: "100", why: "Extra threads start only when the queue is full. This one never is." },
      { text: "10", why: "The other 490 wait in a queue without a limit.", right: true },
      { text: "500", why: "That would be a cached pool, or virtual threads." },
    ],
  },
  {
    label: "wait and notify",
    question: "Why does wait() belong in a while loop?",
    options: [
      { text: "Because wait() returns after a fixed time", why: "Only if you give it a time." },
      { text: "Because when it goes on, the condition may be false again", why: "Another thread can be faster, and Java also allows waking up for no reason.", right: true },
      { text: "Because notify() needs several calls", why: "One call is enough to wake one. Whether it can go on is another question." },
    ],
  },
  {
    label: "Futures",
    question: "future.orTimeout(1, SECONDS) runs out while the task waits for a slow server. What frees the pool thread?",
    options: [
      { text: "orTimeout interrupts it", why: "It only completes the future with an exception. The thread knows nothing about it." },
      { text: "A timeout on the HTTP call itself", why: "The one who waits needs the limit.", right: true },
      { text: "future.cancel(true)", why: "For a CompletableFuture that’s just another way to complete it. Nobody is interrupted." },
    ],
  },
  {
    label: "ThreadLocal",
    question: "After a login, a filter puts the user into a ThreadLocal. Now and then somebody sees another user’s name. Why?",
    options: [
      { text: "ThreadLocal isn’t thread-safe", why: "Each thread has its own value. That part works." },
      { text: "The pool reuses the thread, and nobody called remove()", why: "The next request on that thread finds the old value. remove() in finally, or a ScopedValue.", right: true },
      { text: "Two requests ran on one thread at once", why: "A thread runs one request at a time. The old value stayed behind from the one before." },
    ],
  },
  {
    label: "LRU cache",
    question: "Why isn’t a read lock enough for get() in an LRU cache?",
    options: [
      { text: "A read lock doesn’t make changes visible", why: "It does, to whoever takes the lock afterwards." },
      { text: "get() moves the entry in the list, and two of them can do that at once", why: "It’s a write in disguise. Take the exclusive lock, or note the read and sort it in later.", right: true },
      { text: "Read locks can’t be taken twice", why: "They can, and that’s the problem here: two readers at the same time." },
    ],
  },
  {
    label: "Two servers",
    question: "synchronized void book(seat) works in all tests. In production, with two pods, a seat is sold twice. What now?",
    options: [
      { text: "A static lock object", why: "One per JVM, so there are still two of them." },
      { text: "UPDATE … WHERE owner IS NULL, and check the number of rows", why: "Both pods share the database, so that’s where the decision belongs.", right: true },
      { text: "A ConcurrentHashMap of locks per seat", why: "Each pod has a map of its own." },
    ],
  },
];
