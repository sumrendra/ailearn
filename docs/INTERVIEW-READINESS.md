# Interview readiness: review and plan (2026-12-17)

> Status: **proposal, waiting for the owner's OK.** It came from a real interview where saga was asked, and from a review of the Kubernetes and System Design topics against 2026 interview patterns.

## 1. The decision: where saga (and similar questions) belong

**Short answer:**
- **In the interview, saga is asked in two rounds:**
  - **the system design round**, inside a design ("design the order flow");
  - **the microservices or Spring deep-dive round**, on its own ("saga vs 2PC?", "orchestration or choreography?", "what if a compensation fails?").
- **On the site, its home is a new Microservices topic,** not System Design:
  - System Design already has 22 steps about *scale* (load, caching, sharding, failure).
  - Saga, outbox, circuit breakers and tracing are about *correctness and failure across service boundaries*. That's a different mental model, and it needs a different diagram: services talking, not one request path.
  - The cost of putting it in System Design: that topic grows to about 40 steps and stops being precise.
- **Cross-links keep it connected.** The System Design "Design it" checklist gets a line: "more than one service writes? → saga/outbox (Microservices)". Payments keeps its money-specific saga step and links to the general one.

**Rule for future questions:**

| The question is about… | Topic |
|---|---|
| How it holds up under load, or what to add as traffic grows (LB, cache, DB, CDN, queues, regions) | System Design |
| How services talk, and how they stay correct when one fails (sagas, outbox, retries/breakers, gateway, tracing, versioning) | Microservices |
| What happens *inside one service* (threads, pools, JVM memory, Spring proxies, transactions, JPA) | Java & Spring Boot |
| How the platform runs it (pods, rollouts, probes, scaling) | Kubernetes |
| Money-specific correctness (idempotency keys, ledgers, webhooks, reconciliation) | Payments |

## 2. New topics: two, not one

One topic for "Java + Spring Boot + microservices" would mix two different pictures: the inside of one service, and many services on a network. Each needs its own diagram and lab, so it becomes two topics. Each keeps to the site's size: about 16–18 steps, a lab with about 10 challenges, reference pages and a quiz.

### 2.1 Microservices with Spring Boot (build first)

- **Diagram:** an order flow across Order, Payment, Inventory and Shipping services, plus a gateway, Kafka and per-service databases. Calls and events animate between them.
- **Explain, 3 parts:**
  1. **Splitting and talking:**
     - why split, and database-per-service;
     - sync (REST/gRPC) vs async (Kafka) calls;
     - the API gateway;
     - service discovery and config.
  2. **When a call fails:**
     - timeouts;
     - retries with backoff and jitter;
     - the circuit breaker (Resilience4j states);
     - bulkheads;
     - fallbacks and cascading failure.
  3. **Correctness across services:**
     - why no ACID across services, and 2PC's problems;
     - saga, both choreography and orchestration;
     - compensations, and what if a compensation fails;
     - the outbox (links to Payments for depth);
     - idempotent consumers;
     - CQRS in one step;
     - distributed tracing (trace and span IDs).
- **Lab: a live order system.** Inject a slow Payment, Inventory down, a crash mid-saga, duplicate events, or a retry storm. Toggle timeouts, breaker, bulkhead, saga style, outbox and idempotency.
- **Lab KPIs:** success %, p99, orders stuck, money/stock inconsistencies, calls/s.
- **Challenge ideas:**
  - cascading failure;
  - a stuck saga;
  - a compensation that fails;
  - choreography spaghetti;
  - a retry storm;
  - a breaker that never closes;
  - a tracing hunt ("which service made p99 2 s?");
  - a breaking API change.

### 2.2 Inside a Spring Boot service (Java and Spring)

- **Diagram:** one request inside one JVM. Tomcat thread pool → controller → Spring proxy (`@Transactional`) → repository → HikariCP pool → DB. The heap and GC are shown alongside.
- **Explain:**
  - **Threads:**
    - thread-per-request;
    - pool exhaustion behind a slow dependency;
    - virtual threads, and when they help or pin.
  - **Proxies:**
    - why `@Transactional` and `@Async` don't work on self-calls;
    - propagation;
    - rollback on checked exceptions.
  - **Data access:**
    - JPA N+1 and its fixes;
    - holding a DB connection across a remote call;
    - pool sizing.
  - **Memory:**
    - heap vs metaspace;
    - leak vs undersized heap;
    - GC pauses;
    - container memory limits (links to Kubernetes OOMKilled).
  - **Shared state:**
    - a race;
    - `synchronized` vs CAS;
    - `ConcurrentHashMap`;
    - deadlock.
- **Lab: a single service under load.**
  - **Controls:** request rate, downstream latency, Tomcat threads, Hikari pool size, virtual threads, `@Transactional` scope, fetch strategy, heap size.
  - **KPIs:** throughput, p99, threads busy, connections waiting, GC time.
  - **Challenges:**
    - pool starvation;
    - N+1 under load;
    - the transaction that never rolled back;
    - a self-invocation bug;
    - virtual-thread pinning;
    - a memory leak vs a heap that's too small;
    - a deadlock.
- **Reference:** the Java trivia interviewers still ask (HashMap internals, `equals`/`hashCode`, immutability, Java 17–25 features, bean lifecycle, auto-configuration), kept short.

This replaces roadmap §5 #5 (Java concurrency) and #7 (resilience), which fold into these two topics.

## 3. Kubernetes: what to improve for interviews

The 8 lab challenges cover troubleshooting well. The gaps are questions backend candidates are asked about *their own service on Kubernetes*:

| Gap | Why it's asked | Fix |
|---|---|---|
| **Graceful shutdown**: SIGTERM, `preStop`, `terminationGracePeriodSeconds`, endpoint removal lag; Spring `server.shutdown=graceful` | "How do you deploy without dropping in-flight requests?" A readiness probe alone doesn't solve it. | Explain step and a lab challenge (the engine needs an endpoint-removal delay) |
| **Liveness vs readiness vs startup probes** | "What's wrong with this liveness probe?" A slow-starting app killed in a loop is a classic. | Explain step and a lab challenge (add a startup probe) |
| **What happens on `kubectl apply`**: API server → etcd → controllers → scheduler → kubelet → kube-proxy | The most common "explain the architecture" opener | One Explain step at the start (the diagram already has the pieces) |
| **ConfigMaps and Secrets**: changes don't restart pods; Secrets are base64, not encrypted; mounted files update but env vars don't | Common follow-ups for Spring config | Reference page and one quiz item |
| **StatefulSet vs Deployment**; PVCs | "How would you run Postgres/Kafka on Kubernetes?" | Reference section and a quiz item |
| **Ingress → Gateway API**: ingress-nginx was retired in March 2026 | Current, and a sign you keep up | Update the networking reference |
| **NetworkPolicy and RBAC basics** | Security follow-ups | Short reference section (no engine work) |

**Across every topic:** add an **Interview drill** page. For each top question it gives:
- what the interviewer is testing;
- a 30-second answer;
- the usual follow-ups;
- a "practise it" link to the step or lab challenge.

This page would have helped most in the interview that started this review. Kubernetes and Payments (saga) get theirs first.

## 4. System Design: deepen, don't split (yet)

The current topic is good on scale and failure. Gaps for 2026 interviews, especially the "cloud readiness" side:

- **Traffic at the edge:**
  - L4 vs L7 load balancers;
  - algorithms: round robin, least connections, consistent hashing;
  - health checks and connection draining;
  - sticky sessions and why to avoid them;
  - DNS/GeoDNS/anycast;
  - **rate limiting** (token bucket vs sliding window; a classic design prompt).
- **Availability on a cloud:**
  - zones and regions;
  - active-passive vs active-active;
  - RTO/RPO;
  - autoscaling groups.
- **Data at scale:**
  - consistent hashing for shards and caches;
  - replication lag (read-your-writes);
  - CAP/PACELC in practice;
  - quorums.
- **Interview method:** requirements → estimates → API → data model → design → deep dives. Shown on 3 worked case studies (URL shortener, news feed, notification service) as guided Architecture Lab templates.
- **Lab:**
  - LB algorithm and health-check settings;
  - an AZ outage;
  - a rate limiter at the gateway;
  - a replica-lag read;
  - **new challenges:** lose a zone, stop a noisy client, consistent hashing vs `mod N` on reshard, read-your-writes.

If this pushes System Design past about 30 steps, split it into **"Scale"** (current Parts 1–2 plus edge traffic) and **"Data & availability"**, with the case studies in both labs.

## 5. Proposed order

1. **Kubernetes interview pass** (small, done 2026-12-18): the 3 Explain steps, 2 lab challenges, reference updates and the Interview drill page.
2. **Microservices with Spring Boot** (large, built 2026-12-18, see [MICROSERVICES-TOPIC.md](./MICROSERVICES-TOPIC.md)): the new topic. Saga lands here, and Payments' Interview drill links to it.
3. **System Design deepening** (medium–large, built 2026-12-19, see [SYSTEM-DESIGN-PASS.md](./SYSTEM-DESIGN-PASS.md)).
4. **Inside a Spring Boot service** (large, built 2026-12-22, see [SPRING-BOOT-TOPIC.md](./SPRING-BOOT-TOPIC.md)).

Each needs its own deploy approval, as always.
