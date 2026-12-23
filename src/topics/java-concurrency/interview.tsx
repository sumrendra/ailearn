import { Drill, Prose } from "@/components/content";
import type { RefSection } from "../types";

export const drill: RefSection = {
  id: "interview-drill",
  title: "Interview drill",
  description: "The Java concurrency questions senior backend interviews ask most: volatile, happens-before, locks, deadlocks, thread pools, CompletableFuture and virtual threads, each with a 30-second answer and a follow-up.",
  body: (
    <Prose>
      <p>Answer out loud first, then open the answer. Each question links to the step or lab challenge where you can see it happen.</p>

      <Drill
        q="What does volatile do, and what doesn’t it do?"
        tests="Visibility against atomicity. Many answers stop after the first half."
        follow="Where would you use it? (A stop flag, a reference to an immutable config object that gets replaced, the field in double-checked locking.)"
        href="/java-concurrency/lab#c=stop"
        where="Lab: The worker that never stops"
      >
        A write to a volatile field is visible to every later read of it, and so is everything the writer did before. Without it, a thread may keep using an old value for as long as it likes. What volatile doesn’t do is make several steps one: count++ on a volatile field
        still loses updates, because two threads can read the same number. For that I need an atomic class or a lock.
      </Drill>

      <Drill
        q="Explain happens-before."
        tests="Whether you know the memory model, or only “the CPU cache”."
        follow="Does Thread.sleep() give you happens-before? (No. The specification says that sleep and yield have no such effect.)"
        href="/java-concurrency/explain#5"
        where="Explain: The rule that connects two threads"
      >
        It’s the promise Java makes between two threads: if A happens before B, then B sees A and everything before it. I get it from giving back a lock and taking the same one, from a volatile write and read, from start and join, and from the classes in
        java.util.concurrent. If two threads use a field, one of them writes, and nothing connects them like this, it’s a data race, and I can’t say what the reader will see.
      </Drill>

      <Drill
        q="Is this code thread-safe? It uses a ConcurrentHashMap."
        tests="Whether you spot check-then-act. The most common code question of all."
        follow="What if the value takes two seconds to load? (computeIfAbsent would block other keys in the same bin. Put a CompletableFuture into the map instead, and load outside.)"
        href="/java-concurrency/lab#c=create"
        where="Lab: The wallet that was created twice"
      >
        The map is, the code around it perhaps not. I look for two calls that belong together: containsKey and put, or get and put. Another thread can come in between. I replace them with one call: computeIfAbsent, merge or compute. And I check the values: the map protects
        its entries, not the objects inside them.
      </Drill>

      <Drill
        q="How do you find a deadlock in production, and how do you prevent it?"
        tests="Practice. Have you ever read a thread dump?"
        follow="The dump shows no deadlock, and still nothing moves. What else? (A pool whose tasks wait for tasks of the same pool, all connections in use, or a call without a timeout.)"
        href="/java-concurrency/lab#c=transfer"
        where="Lab: Two transfers, and both hang"
      >
        Requests hang and the CPU is idle, so I take a thread dump with jcmd. It names the threads and the locks they hold and want. For now I restart that instance. To prevent it, everybody takes the locks in the same order, for example by account ID. Where I can’t know the order, I use
        tryLock with a time limit and give back what I have. And I never call another service while holding a lock.
      </Drill>

      <Drill
        q="synchronized or ReentrantLock?"
        tests="Whether you choose for a reason."
        follow="And with virtual threads? (Before Java 24, blocking inside synchronized kept the carrier thread busy. Since 24 that’s fixed, so it’s no longer a reason.)"
        href="/java-concurrency/reference/locks"
        where="Reference: Locks"
      >
        synchronized, unless I need something it can’t do: giving up after a while with tryLock, waiting that can be interrupted, several conditions, or a fair order. ReentrantLock has all that, but I have to unlock in finally. Speed hardly ever decides it. How long I hold the lock matters
        far more than which one it is.
      </Drill>

      <Drill
        q="How does a ThreadPoolExecutor decide when to start a thread?"
        tests="The famous trap: the queue comes before the extra threads."
        follow="How would you size it? (Tasks per second times seconds per task, for tasks that wait. One per core for tasks that compute. Never more than what they wait for can take.)"
        href="/java-concurrency/explain#16"
        where="Explain: Up to 50 threads"
      >
        Up to the core size, each task starts a thread. After that, tasks go into the queue. Only when the queue is full come more threads, up to the maximum, and then the rejection policy. So with an unlimited queue the maximum has no effect, and memory fills up instead. I set a limit on the queue,
        often core equal to max, and I decide what a refusal means: a 503, or CallerRunsPolicy for a batch job.
      </Drill>

      <Drill
        q="What can go wrong with CompletableFuture?"
        tests="Experience. Everybody knows the methods."
        follow="How is structured concurrency better? (Tasks can’t outlive their block, and when one fails, the others are interrupted. It’s a preview up to Java 27 and final in 28.)"
        href="/java-concurrency/explain#21"
        where="Explain: What does orTimeout stop?"
      >
        Four things. Without an executor it runs in the common pool, with about one thread per core, and a few blocking calls fill that. orTimeout ends the future, not the work, so the thread stays busy. An exception disappears if nobody calls join or handles it. And thread-bound data, such as the
        security context or the log ID, isn’t there on the other thread.
      </Drill>

      <Drill
        q="Do virtual threads replace thread pools?"
        tests="Whether you see what the pool did besides saving threads."
        follow="When don’t they help? (For work that computes. There are still only as many cores.)"
        href="/spring-boot/explain"
        where="Spring Boot: Waiting without a thread"
      >
        For tasks that mostly wait, yes: one virtual thread per task, and never pool them. But the pool was also a limit. Without it, ten thousand threads run into a database with ten connections. So I add the limit on purpose, with a semaphore around the call. For tasks that compute, a pool with one thread per
        core is still right.
      </Drill>

      <Drill
        q="Write a thread-safe LRU cache."
        tests="Correct first, then fast. And whether you notice that get() writes."
        follow="It’s a bottleneck now. What do you do? (Split it by hash into several caches with their own locks. Or note the reads in a buffer and sort them in later, as Caffeine does.)"
        href="/java-concurrency/reference/coding-round"
        where="Reference: Coding round classics"
      >
        A map for finding an entry, and a doubly linked list for the order of use. get moves the entry to the end, put adds it there and removes the first one when it’s full. One lock around both, because map and list must always agree. A read lock isn’t enough for get, since it changes the list. In Java,
        a LinkedHashMap in access order does all that in ten lines.
      </Drill>

      <Drill
        q="Write a rate limiter for many threads."
        tests="Check-then-act again, and time."
        follow="Now there are five servers. (Move the bucket into Redis and run check and decrement in one Lua script. Or give each server a fifth of the limit, if a rough limit is enough.)"
        href="/java-concurrency/lab#c=limit"
        where="Lab: One request too many"
      >
        A token bucket: the number of tokens and the time of the last call. On each call I add the tokens for the time that has passed, up to the capacity, and take one if there is one. All that is one step, under a lock or with compareAndSet on one immutable state object. I don’t need a thread that refills. I
        pass the clock in, so that I can test it.
      </Drill>

      <Drill
        q="Two people book the last seat at the same moment. How do you prevent it?"
        tests="Whether you think beyond one JVM."
        follow="The payment takes a minute. Do you lock the seat that long? (No. Reserve it with an expiry time, take the money, then confirm. If the time runs out, the seat is free again.)"
        href="/java-concurrency/lab#c=booking"
        where="Lab: Seat 12A, sold twice"
      >
        synchronized works in one JVM, and we have several. So the database decides: UPDATE seats SET owner = me WHERE id = 12A AND owner IS NULL, and one changed row means I have it. Or a unique key on the seat, and the second insert fails. A Redis lock can take pressure off, but it can expire at a bad moment, so
        the check in the database stays.
      </Drill>

      <Drill
        q="How do you test concurrent code?"
        tests="Honesty about what a test can show."
        follow="What helps more than tests? (Less shared state, immutable objects, finished classes from java.util.concurrent, and a comment on each shared field that says which lock protects it.)"
        href="/java-concurrency/reference/find-it"
        where="Reference: Find it in production"
      >
        Many threads, a latch so that they all start together, many rounds, and at the end I check the rule: the sum is right, never more than N at once. It can find a race, but not prove there is none. For low-level code there’s jcstress. In production I watch the queue lengths of the pools, blocked
        threads, and the time since each job last ran well.
      </Drill>
    </Prose>
  ),
};
