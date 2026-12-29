# Courses and menu: review (2026-12-23)

> Status: the menu (section 2) is built, 2026-12-23. Of the courses (section 1), Databases, the deeper Kafka course, Java concurrency and LLM features in production are built; login and API security followed the same day. Low-level design, Cloud services and API design were added 2026-12-28 after a second gap analysis, GAPS-2026-12, and Running it in production 2026-12-29.

Written for: senior, SDE-3 or staff backend roles (Java/Spring, Kafka, Kubernetes, fintech) with production GenAI.

## 1. Are nine courses enough?

No. The nine are deep enough for most of what they cover, but whole interview subjects are missing. A word search over all course text on 2026-12-23:

| Subject | What the site has today |
|---|---|
| Database internals: MVCC, B-tree, LSM, query plans, covering or composite indexes, write skew, phantom reads | No mention at all. Isolation levels and row locks appear briefly in Payments and Spring Boot. |
| Login and API security: OAuth, OIDC, JWT, mTLS, OWASP | No mention at all |
| Java memory model: happens-before, `volatile`, semaphores and latches, structured concurrency | None in the Java material. Races and deadlocks are in Spring Boot; `CompletableFuture` and `ConcurrentHashMap` get two mentions each. |
| LLM operations: golden sets, prompt caching, provider fallback, batching | Scattered single mentions in RAG, Agents and LLM internals |
| Observability: OpenTelemetry, golden signals | No mention. Tracing is explained in Microservices. |
| Kafka beyond the basics: transactions, dead-letter topics, schema registry | One mention each of transactions and dead letters, none of schema registry |

### Proposed order

1. **New: Databases: transactions and indexes.** The largest gap. *Built 2026-12-23: 24 steps, a lab with 15 challenges, 14 drill questions. The first row of the table above is covered by it.*
2. **Deepen Kafka.** Transactions, retry and dead-letter topics, rebalance protocols, schemas, reading lag. It is the oldest course, with 7 challenges. *Built 2026-12-23: 36 steps (18 new), a second lab board with 11 new challenges, 6 new reference sections, 15 drill questions, 12 quiz questions.*
3. **New: Java concurrency.** Ends in the classics of coding rounds: a thread-safe LRU cache, a rate limiter, a booking race. *Built 2026-12-23 as `java-concurrency`: 28 steps, a lab with 12 challenges in which you are the scheduler, 12 drill questions. The “Java memory model” row above is covered by it.*
4. **New: LLM features in production.** Evals, routing, caching, fallback, streaming, traces and cost. *Built 2026-12-23 as `llm-production`: 30 steps, a lab with 13 challenges (240 questions through one service, two providers and a shared token limit), 12 drill questions. The “LLM operations” row above is covered by it. Provider facts (cache prices, minimum sizes, batch discounts) carry the date December 2026 and need a check now and then.*
5. **New: Login and API security.** Short. *Built 2026-12-23 as `login-security`: 34 steps, a lab with 14 challenges (240 requests from customers and attackers; turning customers away counts as a failure too), 12 drill questions. Standards were checked in December 2026; see LOGIN-SECURITY-TOPIC. This was the last course on the list.*

Leave the other courses as they are. This page first left low-level design out, because writing the code is best practised in an IDE. GAPS-2026-12 changed that: the lab shows what a design costs when the next wish arrives, which an IDE doesn't.

## 2. The menu

### What breaks today

- The header lists all nine courses. That row is already most of the width at 1280 px, and scrolls sideways on a phone.
- The home page is 4,766 px tall on a phone, about six screens, and grows by about 500 px per course.
- Inside a course there is no link to any other course, only Home and search.
- Courses are in the order they were built. The area labels overlap: Payments and Microservices are both "System design", which is also a course.
- 102 challenges and 9 interview drills can only be reached one course at a time.

### Options

| Option | Good | Bad |
|---|---|---|
| Keep the row, let it wrap or scroll | No work | Fails at about 11 courses |
| Everything behind a ☰ button | Scales | Hidden menus make content harder to find on desktop (NN/g) |
| Docs-style left sidebar | Scales, always visible | Takes width from the diagrams and labs, which need it most |
| **Three fixed links, grouped course list** | Scales to about 30 courses; same on phone | One click more to reach a course |

### Recommendation

- **Header, everywhere:** Courses, Labs, Interview, then search. It never grows.
- **Courses** opens a panel with three groups, each course with its progress:
  - *Java, databases and security*: Spring Boot, Java concurrency, Low-level design, Databases, Login and security
  - *Distributed systems*: System design, AWS and GCP, Microservices, Kafka, Payments, Kubernetes, Running it in production
  - *AI engineering*: LLM internals, RAG, AI agents, LLM in production
- **Labs:** all challenges on one page, by course and by kind of problem, with what's solved.
- **Interview:** all drills on one page (`/interview-prep`), for the evening before.
- **Inside a course:** the course name becomes a switcher; the five tabs stay.
- **Home:** "Continue where you stopped" first, then the three groups as short rows, in study order.
- **Phone:** the same three links in the header; course tabs on a second row.

Course addresses do not change. If a group passes about 8 courses, split that group; don't add a level.

### Sources

- [Flat vs. deep hierarchies, NN/g](https://www.nngroup.com/articles/flat-vs-deep-hierarchy/): group a long list; don't nest it deeper.
- [Mega menus, NN/g](https://www.nngroup.com/articles/mega-menus-work-well/): show all options at once, in medium-sized groups.
- [Hamburger menus, NN/g](https://www.nngroup.com/articles/hamburger-menus/): hidden menus cost discoverability; on phones show four or fewer links.
- [Category names, NN/g](https://www.nngroup.com/articles/category-names-suck/): plain names that don't overlap.
- [Hello Interview](https://www.hellointerview.com/) (Learn, Practice) and [roadmap.sh](https://roadmap.sh/) (groups by role and by skill).
