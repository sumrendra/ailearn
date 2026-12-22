import { Drill, Prose } from "@/components/content";
import type { RefSection } from "../types";

export const drill: RefSection = {
  id: "interview-drill",
  title: "Interview drill",
  description: "The Spring Boot and Java questions backend interviews ask most, each with what’s being tested, a 30-second answer, a follow-up and where to practise it.",
  body: (
    <Prose>
      <p>Answer out loud first, then open the answer. Each question links to the step or lab challenge where you can see it happen.</p>

      <Drill
        q="The API is slow, but the CPU is at 5%. Where do you look?"
        tests="Whether you know that threads can be busy waiting."
        follow="How do you prove it? (Two or three thread dumps, a few seconds apart. Hundreds of threads on the same line in an HTTP client or in HikariPool.getConnection is the answer.)"
        href="/spring-boot/lab#c=waiting-threads"
        where="Lab: 200 threads, all waiting"
      >
        Low CPU and high latency means waiting. I’d check the busy Tomcat threads, then the pool’s pending connections, then the latency of what we call. If all 200 threads are busy, I multiply: requests per second times
        seconds each. Usually one slow dependency holds the threads, and the fix is a timeout and a limit on that call, not more threads.
      </Drill>

      <Drill
        q="How does @Transactional work, and when does it not work?"
        tests="The proxy. Everything else follows from it."
        follow="How would you notice? (Turn on TRACE logging for org.springframework.transaction.interceptor, or write a test that throws and then checks the table.)"
        href="/spring-boot/lab#c=self-call"
        where="Lab: The annotation that did nothing"
      >
        Spring wraps the bean in a proxy that begins a transaction before the method and commits or rolls back after it. So it does nothing when the call doesn’t come through the proxy: a call with this from the same
        class, a private method, or an object I created with new. It also commits when I catch the exception myself, or when the exception is a checked one.
      </Drill>

      <Drill
        q="Does a transaction roll back on every exception?"
        tests="A default that surprises almost everyone."
        follow="Can you change it for the whole app? (Yes, with @EnableTransactionManagement(rollbackOn = ALL_EXCEPTIONS), since Spring 6.2.)"
        href="/spring-boot/lab#c=checked"
        where="Lab: The exception that didn’t roll back"
      >
        No. By default only on RuntimeException and Error. A checked exception commits, because Spring treats it as a possible result. I either set rollbackFor = Exception.class or make business exceptions unchecked.
      </Drill>

      <Drill
        q="What is REQUIRES_NEW, and what can go wrong with it?"
        tests="Whether you’ve thought about connections, not only about the definition."
        follow="And NESTED? (It uses a savepoint in the same transaction, so it needs no second connection. But if the outer one rolls back, it’s gone too.)"
        href="/spring-boot/lab#c=pool-lock"
        where="Lab: The pool that locks itself"
      >
        It pauses the running transaction and starts an independent one, so an audit row can survive a rollback. The paused one keeps its connection, so every request needs two. Under load, all ten connections are held by requests
        that wait for a second one, and nothing moves until the 30-second timeout.
      </Drill>

      <Drill
        q="What is the N+1 problem, and how do you find it?"
        tests="JPA in practice."
        follow="Why not make it EAGER? (Then it loads always, also where nobody needs it, and with a JPQL query it’s still N+1.)"
        href="/spring-boot/lab#c=n-plus-one"
        where="Lab: 51 queries for one page"
      >
        One query loads 50 orders, and then touching the items of each order runs one more, so 51. Each is fast, so the slow-query log shows nothing. I’d log or count the statements per request, ideally in a test. The fix is a join fetch or an
        entity graph, a batch size when there’s paging, or a DTO query that selects just the columns I need.
      </Drill>

      <Drill
        q="HikariPool: “Connection is not available, request timed out after 30000 ms.” What now?"
        tests="Whether you raise the pool by reflex."
        follow="How big should the pool be? (Start with cores of the database × 2 + 1, and count it across all pods.)"
        href="/spring-boot/lab#c=payment-in-tx"
        where="Lab: Ten connections, and nobody uses them"
      >
        First I ask who holds the connections, with leakDetectionThreshold and a thread dump. The usual reasons are an HTTP call inside a transaction, open-in-view, an N+1, or REQUIRES_NEW. A larger pool only helps if the database is idle and
        each request already holds its connection for a short time. Otherwise it moves the queue into the database and makes it slower.
      </Drill>

      <Drill
        q="Would you turn on virtual threads?"
        tests="That you know what they solve, and what they don’t."
        follow="What’s pinning? (A virtual thread that can’t leave its carrier while it blocks. Up to Java 23 that happened inside synchronized; from Java 24 only in rare cases such as native code.)"
        href="/spring-boot/lab#c=pinned"
        where="Lab: Virtual threads made it worse"
      >
        For a service that mostly waits for a database and other services: yes, on Java 25. They make waiting cheap, so slow calls don’t use up the threads. They don’t speed up CPU work. And they remove an accidental limit: 200 threads also meant at most
        200 calls to Payment, so I’d add explicit limits. The connection pool stays at ten.
      </Drill>

      <Drill
        q="Two users buy the last item at the same moment. How do you prevent overselling?"
        tests="Races, and why the lock belongs in the database."
        follow="Optimistic or pessimistic? (Optimistic when conflicts are rare: no waiting, but retries. Pessimistic when they’re common.)"
        href="/spring-boot/lab#c=oversold"
        where="Lab: The last ticket, sold twice"
      >
        With one statement: UPDATE stock SET qty = qty - 1 WHERE id = ? AND qty &gt; 0, and I check that one row changed. @Transactional alone doesn’t help, because both can read 1. synchronized doesn’t either: it’s released before the commit, and it only
        works inside one pod. If I must calculate in Java, I use @Version and retry, or SELECT FOR UPDATE.
      </Drill>

      <Drill
        q="How do deadlocks happen, and what do you do about them?"
        tests="A concrete example, and a real fix."
        follow="Can you avoid them completely? (Not always. So also retry the whole transaction when the database picks yours as the victim.)"
        href="/spring-boot/lab#c=deadlock"
        where="Lab: Two carts, opposite order"
      >
        Two transactions lock the same rows in a different order: A has item 1 and wants 2, B has 2 and wants 1. The database notices and cancels one. The fix is a fixed order, for example always by ID, and short transactions. The same rule applies to locks in
        Java, except that the JVM won’t cancel anything for you.
      </Drill>

      <Drill
        q="The pod restarts every few hours. How do you find out why?"
        tests="The two kinds of “out of memory”."
        follow="How do you tell a leak from a heap that’s too small? (Look at what’s left after each GC. Climbing is a leak, flat and high is too small.)"
        href="/spring-boot/lab#c=oom-killed"
        where="Lab: Killed without a stack trace"
      >
        First kubectl describe pod. If it says OOMKilled with exit code 137, the container went over its limit: the heap plus everything beside it. So I lower MaxRAMPercentage or raise the limit. If the log has an OutOfMemoryError, the heap was full. Then I take a heap
        dump and look at the biggest retained objects in Eclipse MAT.
      </Drill>

      <Drill
        q="Are Spring beans thread-safe?"
        tests="That singletons are shared by all requests."
        follow="So where does per-request data go? (In parameters and local variables. For things like the current user, a request-scoped bean or the security context.)"
        href="/spring-boot/explain#17"
        where="Explain: Why not just synchronized?"
      >
        Spring does nothing to make them so. A bean is a singleton by default, and all request threads call the same object. That’s fine as long as it has no changing fields: only final dependencies. A counter or a “current order” in a field is a race.
      </Drill>
    </Prose>
  ),
};
