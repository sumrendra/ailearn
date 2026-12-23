# AILearn roadmap: System Design lab v2, Kubernetes, next topics

> Status: **approved 2026-12-14** (lane board, shell first). **Done:** A (shared lab shell, Kafka moved onto it), B (`engines/system/architecture.ts`, 36 tests), K1 (`engines/k8s/*` by Gemini, reviewed, 27 tests). C (Architecture Lab, "Design it" part, Building blocks page) — **deployed 2026-12-15 at `a5cdcde`**. K2/K3 (Kubernetes topic: Explain with 16 steps on `engines/k8s/scene.ts`, Cluster Lab with a live kubectl prompt, 9 reference pages, quiz) deployed 2026-12-15 at `29f14d3`. **Next:** topics from §5 (Raft, database internals, RAG, containers). Known gap: the lab board scrolls sideways in narrow panes (phone layouts are Phase 5). Note for K3: polish the K8s challenge goal texts (some give the answer away). Builds on [REDESIGN-PLAN.md](./REDESIGN-PLAN.md) and [CONTENT-DESIGN.md](./CONTENT-DESIGN.md).
> Live now: Kafka, LLM internals, System Design ("How systems scale").

## 1. What's wrong with the Capacity Lab today

The Kafka lab feels practical because **you build the system**:
- a toolbar (`+ Broker`, `+ Topic`, `+ Producer`, `+ Consumer group`);
- a board where every component is a clickable box;
- an inspector to change the selected component, plus failure actions and an event log.

The Capacity Lab is a **fixed pipeline with sliders** (Users → LB → App → Cache → DB, plus a queue). You can't:
- add or remove components;
- choose what connects to what;
- add a CDN, gateway, object storage or a second service;
- put a component on the wrong path and see why that's wrong.

It teaches tuning, but not designing.

## 2. System Design lab v2: "Architecture Lab"

### 2.1 The experience

```
┌ Architecture Lab ─────────────────────────────────────────────────────────┐
│ + Client  + CDN  + Gateway  + Load balancer  + Service  + Cache  + Database │
│ + Queue  + Workers  + Object storage    Templates ▾   Share link   0.75×   │
├────────────────────────────────────────────────────────┬──────────────────┤
│  EDGE        COMPUTE          DATA            ASYNC    │ Inspector        │
│ ┌──────┐   ┌───────────┐   ┌─────────┐               │  App service     │
│ │Users │──▶│ LB        │──▶│ Cache   │               │  instances  [4]  │
│ │5k r/s│   └───────────┘   │ hit 85% │               │  size  S  [L]    │
│ └──────┘   ┌───────────┐   └─────────┘   ┌───────┐   │  sends to:       │
│ ┌──────┐   │ API ×4 72%│──▶┌─────────┐──▶│Queue  │   │   ☑ Cache        │
│ │ CDN  │   └───────────┘   │ DB P+2R │   │Workers│   │   ☑ Database     │
│ └──────┘   SPOF ⚠          │ 91% ◀ bottleneck      │   │   ☐ Queue        │
│                            └─────────┘   └───────┘   │  [Kill one] [Slow]│
├────────────────────────────────────────────────────────┴──────────────────┤
│ traffic 5000/s  p50 38 ms  p99 410 ms  errors 0.2%  cost $1,840/mo       │
│ Event log · Challenges (0/8) · Warnings: single load balancer is a SPOF   │
└───────────────────────────────────────────────────────────────────────────┘
```

- **Add** components from the toolbar. They drop into the right lane: Edge, Compute, Data or Async. Lanes give a tidy auto-layout that also stacks well on phones, so there is no fiddly free-form dragging. Free dragging can come later if it's missed.
- **Connect** components in the inspector's "sends to" list, which only offers valid targets. An invalid link explains itself (for example, "Workers read from a queue; users can't call them directly"). Desktop can add drag-to-connect from a port later.
- **Traffic mix:** reads, writes and static assets, each following its own route through the graph:
  - static assets stop at the CDN;
  - reads are served by the cache or fall through to replicas;
  - writes go to the primary, or are enqueued and acknowledged early.
- **Break things** from the inspector:
  - kill an instance, slow a node or partition a link;
  - fail the DB primary;
  - start a traffic spike or a cold cache.
- **Live analysis**, so the lab acts as a reviewer, not just a simulator:
  - a bottleneck badge;
  - **single-point-of-failure warnings**;
  - p50/p99, errors and cost.
- **Templates** load a starting design: Monolith, Classic 3-tier, Read-heavy (feed), Write-heavy (ingest), Media (CDN + object storage).
- **Share link:** the design is encoded in the URL, so there are no accounts.
- **Challenges** (about 8):
  - 10× traffic under budget;
  - lose a server with no errors;
  - survive a DB primary failure;
  - serve 1 TB/day of images cheaply;
  - absorb a Black Friday spike;
  - fix a hot shard;
  - eliminate every SPOF;
  - get p99 under 200 ms at 20k req/s.

### 2.2 Engine

The new engine is `engines/system/architecture.ts`, which generalises today's `scaling.ts`:
- A typed graph of nodes (kind, instances, size, settings) and edges.
- A validation table of allowed edges.
- Per-node arrival rate is computed by routing each request class through the graph. Cache hits split the flow, replicas share reads, and writes cost the primary plus replication.
- Per-node utilisation feeds the same latency curve and timeout/backlog model already tested in `scaling.ts`.
- Outputs: path latency (p50/p99), errors, cost, bottleneck, SPOFs and an event log.
- Pure TypeScript with unit tests, like the other engines. `scaling.ts` stays as it is for the Explain diagrams, so the deployed content doesn't change.

### 2.3 Content changes (small)

- Explain keeps its two parts. A short **third part, "Design it"**, adds 3–4 steps: how to read a design for bottlenecks and SPOFs. Each step has a button that opens the matching template in the lab.
- Reference gets a "Building blocks" page with one card per component (what it does, when to add it, rough numbers) and a "Back-of-envelope numbers" page.
- Later topics (see §4) can reuse lab templates as worked case studies: URL shortener, news feed, chat.

## 3. Kubernetes topic: "How Kubernetes runs your app"

**One-sentence model:** you declare the state you want, and controllers keep nudging the cluster until reality matches.

### 3.1 Explain (about 16 steps, 3 parts), built around one live cluster diagram

1. **Desired vs actual.** Covers:
   - nodes and pods;
   - how the scheduler places pods using resource requests;
   - Pending when nothing fits;
   - the reconcile loop: kill a pod and a new one appears.
2. **Shipping changes.** Covers:
   - how Deployment, ReplicaSet and Pod relate;
   - rolling updates (`maxSurge`/`maxUnavailable`);
   - a bad image causing CrashLoopBackOff, then a rollback;
   - readiness probes keeping traffic off pods that aren't ready.
3. **Traffic and scale.** Covers:
   - Services and labels;
   - Ingress;
   - HPA reacting to load;
   - limits and OOMKilled;
   - draining a node;
   - PodDisruptionBudgets.

### 3.2 Cluster Lab

Same shell as Kafka and Architecture.
- **Toolbar:** `+ Node` (size), `+ Deployment` (image, replicas, requests/limits, probes), `+ Service`, `+ HPA`.
- **Board:** nodes as columns, with pods coloured by phase (Pending, Running, CrashLoop, Terminating). Services sit above, with traffic dots to Ready pods only.
- **Actions:** kill a pod, kill or drain a node, roll out a new version (good or bad image), spike the load.
- **Live YAML / kubectl panel:** the inspector shows the YAML for the selected object and a `kubectl get pods` view of the current state. What you click maps to what you'd type at work.
- **Challenges:**
  - a zero-downtime rollout;
  - survive a node failure;
  - fit the workload on the fewest nodes;
  - autoscale through a spike;
  - recover from a bad deploy.
- **Reference:**
  - objects cheat sheet;
  - troubleshooting (Pending, CrashLoopBackOff, OOMKilled, ImagePullBackOff);
  - Helm basics;
  - "Try it on a real cluster": the minikube walkthrough, reused from the old path (git `4f7f3ee`, `docs/K8S-LAB.md`).

### 3.3 Engine

`engines/k8s/cluster.ts`:
- scheduler (bin-packing by requests);
- controllers for ReplicaSet, Deployment rollout, HPA and node lifecycle;
- pod phases and probes;
- Service endpoints;
- deterministic seeded RNG and unit tests.

This is a self-contained, well-specified engine, so it's a **good task to delegate to Gemini**, using the same worktree, brief and review flow as before.

## 4. Phases

| Phase | What | Who | Ships |
|---|---|---|---|
| **A** | Shared **lab shell**: toolbar, lane board, inspector, event log and challenges extracted from the Kafka lab, so the three labs share one UI. Kafka is moved onto it with no visible change. | Claude | (internal) |
| **B** | Architecture engine and tests | Claude (in parallel with K1) | |
| **K1** | Kubernetes engine and tests | Gemini, reviewed by Claude | |
| **C** | Architecture Lab UI: templates, share link, SPOF warnings, challenges. The SD "Design it" part and the 2 reference pages. | Claude, with Gemini for renderers | **Deploy 1**: SD v2 |
| **K2** | Kubernetes Explain (scenes on the K8s engine), reference, quiz | Claude | |
| **K3** | Kubernetes Cluster Lab with the YAML/kubectl panel | Claude, with Gemini for the board renderer | **Deploy 2**: Kubernetes |

- A and K1 start together. K1 doesn't depend on the shell.
- Each deploy follows the same checks and rollback tag/image as before, and needs your yes.

## 5. Topics after that (re-ranked 2026-12-15, research-based)

Ranked for the owner's profile: 8 years of backend in banking and fintech (Java/Spring, Python), Kafka, Kubernetes, and production GenAI (Gemini ADK, MCP, text-to-SQL). The target is senior, SDE-3 or staff backend roles at product companies. That profile is common among the site's intended readers.

**What 2026 loops test, per the research:**
- System design is the main filter: 2–3 rounds at senior level, centred on failure handling (partial failures, idempotency, retries, sagas).
- A deep-dive round goes 45–60 minutes into a technology from your CV.
- Indian product companies add a 90-minute machine-coding/LLD round and Java concurrency questions.
- GenAI system design is now its own round: RAG at scale, agents with tool safety, evals, guardrails and cost.
- Meta (since Oct 2025) and Google (2026 pilot) run AI-assisted coding rounds, which grade verification and communication.

| # | Topic | Why it's ranked here | Diagram + lab |
|---|---|---|---|
| 1 | **RAG: how retrieval makes LLMs useful** (deployed 2026-12-15 at `82d162a`) | The most common GenAI design question. "RAG patterns" is on the CV with nothing to back it. Follows on from LLM internals. | Query → embedding → nearest neighbours in a 2-D vector space → chunks → prompt → cited answer. Lab: chunk size, top-k, hybrid search, reranker, and live recall/faithfulness scores on a small corpus. |
| 2 | **Payments: idempotency, sagas, outbox, ledgers** (deployed 2026-12-16 at `883b17b`) | The classic senior design question and the owner's home domain. The CV claims "distributed transaction patterns, zero data loss", which deep-dive rounds will probe. | A payment flowing through API → ledger → PSP. Lab: inject timeouts, duplicate retries, and a crash between commit and publish; toggle idempotency keys, outbox, saga compensation; run reconciliation. |
| 3 | **AI agents: tools, MCP, guardrails** (deployed 2026-12-16 at `0d72020`) | Agent design questions (tool safety, budgets, MCP vs function calling, evals) are now standard. MCP and ADK are on the CV. | The agent loop (plan → call tool → observe) with MCP servers. Lab: tasks, step/cost budgets, tool failures, prompt injection hidden in tool output, retry-safe write tools, a trace view. |
| 4 | **Database transactions and indexes** (built 2026-12-23 as `databases`) | Isolation anomalies (lost update, write skew), MVCC, B-tree vs LSM and query plans come up in DB rounds and deep dives. Fintech ledgers make it concrete. | Two transactions interleaving on a timeline. Pick an isolation level and watch which anomalies happen. Index lab: scan vs B-tree lookup. |
| 5 | **Java concurrency, visually** (built 2026-12-23 as `java-concurrency`) | SDE-3 loops in India (Walmart, Flipkart, PhonePe…) test threads, locks, CAS, ConcurrentHashMap, executors and virtual threads, including in machine coding. | Threads interleaving over shared state. Race → lock → deadlock → CAS. Lab: thread pool size, contention, virtual vs platform threads. |
| 6 | **LLM features in production** (built 2026-12-23 as `llm-production`) | The second half of GenAI design: latency (time to first token, streaming), semantic caching, model routing, rate limits, cost, evals, guardrails. | A request path with model router, cache and guard. Lab: traffic, model mix and cache hit rate vs p95, cost and quality. |
| 7 | **Login and API security** (built 2026-12-23 as `login-security`) | “How do you secure this?” comes up in every design round: JWTs and logging out, OAuth and PKCE, XSS and CSRF, whose data it is, services among themselves. | One conversation at a time, plus password cracking, token checks and time until a thief is out. Lab: a day of attackers and customers vs 19 protections. |
| 8 | **Resilience: timeouts, retries, circuit breakers, rate limiting** | Every design round's failure questions. The CV claims Hystrix and 99.9%+ uptime. Includes the rate-limiter algorithms (a classic HLD prompt). | A call chain under a slow dependency: retry storms, backoff with jitter, breaker states, token bucket vs sliding window. |
| 9 | **Consensus and replication (Raft, quorums)** | Staff-level depth, and links to Kafka's KRaft. Asked less often than 1–7. | Raft leader election and log replication under partitions. |

**After that:**
- Design case studies as guided Architecture Lab walkthroughs: payment system, notification service, chat, URL shortener. These are cheap once 2 and 7 exist.
- LLD / machine coding (patterns, extensible classes). This is a practice skill, so it fits the site's format less well.
- Observability; containers from scratch.

**Dropped from the old list:** "How a web request travels" (rarely asked at senior level). "Event-driven patterns" (outbox and saga move into topic 2).

**Not courses, but interview edge:**
- **Know your CV mechanisms.** For "zero data loss", "guaranteed delivery", "99.99% uptime", "26M daily transactions" and the MCP/text-to-SQL work, be able to explain how each was achieved and its trade-offs. Topics 2, 3 and 4 map onto these claims.
- **Practise AI-assisted coding.** Solve problems with an assistant while narrating, verifying and testing its output. That's what the new rounds grade.
- **Keep Java current.** Java 17/21 (records, sealed types, virtual threads), given the Java 8-heavy history.
- **Keep one DSA round warm.** Every loop still has at least one coding round without AI.
- **Prepare leadership stories.** 3–4 STAR stories for the Newgen team-lead role and the Wayfair GenAI work.

## 6. Decisions needed

1. **Lab layout:** lane board with click-to-add and inspector connections (recommended), or a free-form drag canvas.
2. **Order:** shared shell first, then SD v2 and the K8s engine in parallel (recommended), or Kubernetes first.
3. **Next topics after Kubernetes:** re-ranked in §5 (2026-12-15); confirm the order.
