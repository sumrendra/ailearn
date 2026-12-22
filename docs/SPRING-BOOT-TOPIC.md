# Topic 9: "Inside a Spring Boot service"

> Status: built and deployed 2026-12-22. Step 4 of [INTERVIEW-READINESS.md](./INTERVIEW-READINESS.md). Slug `spring-boot`, engine `src/engines/spring`.

**One-sentence model:** one request borrows a thread, a database connection and some heap, and gives them back at the end. Nearly every production problem in a Spring Boot service is something being held too long, or two requests touching the same thing at once.

## Scope

- **In:** what happens inside one JVM: threads, the Spring proxy, transactions, JPA, the connection pool, shared state, memory.
- **Out, and linked instead:** timeouts, retries and breakers → Microservices; pods, probes and limits → Kubernetes; replicas and shards → System Design; idempotency → Payments.

## The simulation

One discrete-event simulation of **60 seconds in one pod** (1 GB, 4 cores). Three endpoints: a product page (needs only a thread), an order list (database) and checkout (database plus a Payment call). Simulated, not scripted: Tomcat threads or virtual threads on 4 carriers, a Hikari pool with a 30 s wait, a 4-core database that slows down with too many active connections, row locks with deadlock detection after 1 s, a heap that is collected when full, and a container limit.

So these emerge by themselves:
- `REQUIRES_NEW` inside a transaction locks up the whole pool, then all threads, then pages that don't use the database;
- moving Payment out of `@Transactional` doesn't free the connection while `open-in-view` is on;
- `synchronized` still oversells, because the lock ends before the commit and the second pod doesn't have it;
- 800 platform threads fix the waiting and get the pod OOMKilled.

## Lab: "Spring Lab"

| Area | Settings |
|---|---|
| Tomcat | 200 threads / 800 / virtual; Java 21 / 25 |
| `@Transactional` | Called with `this.` / through the proxy; rolls back on runtime / all exceptions; Payment inside / outside; audit log in `REQUIRES_NEW` / same transaction |
| JPA | Lazy loading / join fetch; open-in-view |
| HikariCP | 5 / 10 / 20 / 100 connections |
| Database | Stock: read then write / `synchronized` / one SQL update; row lock order |
| Heap | 25 / 50 / 75 / 100% of the container; cache unbounded / bounded |

**KPIs:** requests answered, p99 without Payment, longest wait for a connection, time in GC, wrong data.

**Challenges (14):** N+1; payment inside the transaction (and open-in-view); the pool that locks itself; a bigger pool is slower; threads that only wait; pinned; the exception that didn't roll back; the annotation that did nothing; the last item sold twice; deadlock; leak; heap too small; OOMKilled; ship it.

## Explain (22 steps, 6 parts)

One request; two hundred threads; ten connections; transactions that aren't; two requests at once; memory. Two scenes: `spring-live` (`live-scene.ts`) replays the simulation, `spring-story` (`story-scene.ts`) plays single scripted stories on the shared sequence renderer.

The numbers in the text were read off the simulation. After changing a state or a constant, check the text again.

## Facts checked (December 2026)

Spring Boot 4.2 (Java 17 to 27), Spring Framework 7, HikariCP, OpenJDK JEPs 444, 491, 523:
- `server.tomcat.threads.max` 200 and no effect with virtual threads; `spring.jpa.open-in-view` true; Hikari 10 connections, 30 s wait;
- only calls through the proxy are intercepted; checked exceptions don't roll back by default; `@EnableTransactionManagement(rollbackOn = ALL_EXCEPTIONS)` since 6.2;
- the framework docs warn that `REQUIRES_NEW` can deadlock the pool;
- since JDK 24, `synchronized` no longer pins a virtual thread; native frames still do;
- since JDK 27, G1 is the default everywhere; before, small containers got Serial.
