# Topic 8: "How microservices work together" (with Spring Boot)

> Status: built and deployed 2026-12-18. Step 2 of [INTERVIEW-READINESS.md](./INTERVIEW-READINESS.md). Slug `microservices`, engine `src/engines/micro`.

**One-sentence model:** splitting an app turns function calls into network calls and one transaction into several, so every call needs a limit (timeout, retry budget, breaker, bulkhead) and every multi-service change needs a way to finish or undo itself (saga, outbox, idempotent steps).

## Scope

- **In:** how services talk, what happens when one is slow or down, and how data stays correct across them.
- **Out, and linked instead:**
  - scale (load balancers, caches, shards) → System Design;
  - PSPs, webhooks, ledgers → Payments;
  - threads, JPA, `@Transactional` inside one service → the later "Inside a Spring Boot service" topic;
  - pods and probes → Kubernetes.

## What interviews ask

Scenario-first, per the 2026 guides and the owner's own interview:
- "Payment is slow and now the whole site is down. Why, and what do you change?"
- "Order succeeded, payment succeeded, shipping failed. Now what?"
- Saga vs 2PC; orchestration vs choreography; what if the compensation fails; sagas have no isolation, so what do you do?
- Retry vs circuit breaker, and which wraps which.
- "Checkout takes 2 seconds. Which service is it?"
- How do you change an event without breaking its consumers?

## The simulation

One discrete-event simulation of **60 seconds at a shop**: 12 checkouts/s and 8 order-history views/s through a gateway into an Order service with **30 worker threads**, which calls Inventory, Payment, Shipping, Loyalty and Email. Thread pools, queues, timeouts, retries and breaker windows are simulated, not scripted, so:
- a slow Payment really does use up the Order service's threads, and history pages fail too;
- a retry storm really does keep Payment down after the original fault has ended;
- a call that timed out may still have charged the card.

Each order has its own seeded luck, the same under every config, so a fix visibly saves specific orders. Every order keeps a trace (spans) and a step list.

## Lab: "Services Lab"

**Board:** Gateway → Order service → Inventory / Payment / Shipping / Loyalty → Kafka → Email. Under it, the 60 seconds as a strip: checkouts ok and failed per second, the fault window, and when the breaker was open.

| Area | Settings |
|---|---|
| Gateway | Retry failed requests (on/off) |
| Calls between services | Timeout (none / 0.3 s / 1 s / 3 s); retries (off / immediate ×3 / backoff + jitter ×3); breaker (off / counts every error / counts only real failures); bulkhead for Payment |
| Loyalty | Fallback (continue without points) |
| Email | In the request / by event |
| Checkout saga | None / choreography / orchestration |
| Reliability | Outbox; idempotent steps; retry failed compensations + dead-letter; pending lock |
| Event format | Rename in place / add, then remove |
| Tracing | On/off |

**KPIs:** checkouts ok, history pages ok, p99 checkout, orders left half-done, duplicate effects.

**Challenges (13):**

| # | Challenge | Pattern |
|---|---|---|
| 1 | Email is down, so nobody can buy | Sync vs async coupling |
| 2 | One slow service takes everything down | Timeouts, cascading failure |
| 3 | Slow, but not broken | Bulkhead |
| 4 | The outage that outlives its cause | Retry storm, one retry layer, backoff |
| 5 | The breaker that trips on declined cards | What counts as a failure |
| 6 | Which service is slow? | Tracing, then fallback |
| 7 | Charged, but no parcel | Saga and compensation |
| 8 | Crashed half-way | Durable progress: outbox or orchestrator |
| 9 | The refund that failed | Retriable compensations, dead-letter |
| 10 | Shipped twice | Idempotent steps |
| 11 | Cancelled, then shipped | No isolation: pending lock |
| 12 | The renamed field | Expand, then contract |
| 13 | Ship it | Everything |

## Explain (17 steps, 3 parts)

Two scenes on the same engine:
- **micro-live** replays a short run: services, thread pool filling up, breaker state, success over time.
- **micro-saga** is the sequence diagram of one order (renderer shared with Payments).

1. **Splitting and talking:** one app or many; database per service; the gateway; call or event.
2. **When a service is slow:** the cascade; timeouts; retries and the storm; breaker; bulkhead; fallback.
3. **One order, many databases:** no shared transaction and why not 2PC; the saga; choreography vs orchestration; crash half-way; failed compensation; isolation; tracing and changing events.

## Reference

Interview drill; talking between services; resilience with Spring (framework annotations and Resilience4j); sagas and consistency; tracing and contracts; when not to split; glossary.
