/**
 * The list of published topics. Home, sitemap, topic routes and redirects all read from here.
 * Adding a topic = an entry here, its slug in GROUPS below, and a folder under src/topics/<slug>/.
 */
export interface TopicMeta {
  slug: string;
  title: string;
  /** The name used in menus, lists and search, e.g. "Kafka". */
  short: string;
  /** One-line promise shown on the home page and in search results. */
  summary: string;
  /** The whole idea in one sentence (shown on the topic overview). */
  model: string;
  minutes: number;
  /** What the Lab tab is called for this topic. */
  labName: string;
}

export const TOPICS: readonly TopicMeta[] = [
  {
    slug: "kafka",
    title: "Apache Kafka",
    short: "Kafka",
    summary:
      "The log, partitions, keys and replication. Then inside a consumer group: rebalances, lag, bad records, retries, transactions, schemas and share groups.",
    model:
      "A topic is a set of append-only logs. Producers append by key, consumers in a group divide the logs between them and track their own position, and every log is copied to several brokers so a crash loses nothing.",
    minutes: 50,
    labName: "Kafka Lab",
  },
  {
    slug: "llm-internals",
    title: "How an LLM writes",
    short: "LLM internals",
    summary:
      "Tokens, embeddings, attention and transformer blocks, then temperature, sampling, the KV cache and the context window, one token at a time.",
    model:
      "An LLM splits text into tokens, turns each into a vector, refines every vector through dozens of identical blocks where each token looks back at the ones before it, turns the last one into a probability for every possible next token, picks one, and repeats.",
    minutes: 25,
    labName: "Playground",
  },
  {
    slug: "system-design",
    title: "How systems scale",
    short: "System design",
    summary:
      "Load balancers, caches, replicas, shards, zones and regions: which problem each one solves, and what breaks when traffic grows or a whole zone goes dark.",
    model:
      "Every request passes through a chain of components, and the most loaded one sets your limit. Scaling means finding that bottleneck and moving work away from it: spread it across more machines, skip it with a cache, split the data across databases, or defer it onto a queue.",
    minutes: 40,
    labName: "Architecture Lab",
  },
  {
    slug: "api-design",
    title: "API design: REST, GraphQL and gRPC",
    short: "API design",
    summary:
      "The API round of a backend interview: status codes, idempotency keys, ETags, cursor paging, changes that don’t break old apps, long work and live updates. Then GraphQL with N+1 and query limits, and gRPC with field numbers and deadlines.",
    model:
      "An API is a promise to programs that you can’t see. Decide what a repeated call does, what an old client sees after your change, and how much one call may cost. The style, REST, GraphQL or gRPC, comes last.",
    minutes: 40,
    labName: "API Lab",
  },
  {
    slug: "cloud",
    title: "Cloud services: AWS and GCP",
    short: "AWS and GCP",
    summary:
      "The cloud part of a backend interview: roles instead of keys, Lambda or containers, SQS and dead-letter queues, S3 uploads, Multi-AZ and read replicas, DynamoDB keys, private networks and the bill. With the Google Cloud name for each.",
    model:
      "Every cloud service is a building block you know already, with a limit and a price on it. Say which block you need and why, then name the service, then its limit, what happens when it’s reached, and what it costs.",
    minutes: 35,
    labName: "Cloud Lab",
  },
  {
    slug: "production",
    title: "Running it in production",
    short: "Production",
    summary:
      "The part after “it works”: p99 and the four golden signals, SLOs and error budgets, alerts that only ring when it matters, logs and traces, the first minutes of an incident, canaries, feature flags and releases you can undo.",
    model:
      "Measure what customers feel, promise a number for it, and wake somebody only when the promise is in danger. When it breaks, stop the harm first and look for the reason afterwards. And release so that a mistake reaches few people and can be undone.",
    minutes: 45,
    labName: "On-Call Lab",
  },
  {
    slug: "kubernetes",
    title: "How Kubernetes runs your app",
    short: "Kubernetes",
    summary:
      "Nodes, pods and the scheduler, Deployments and rolling updates, Services, autoscaling, and what really happens when a pod crashes or a node dies.",
    model:
      "You declare the state you want: this image, this many copies, this much CPU each. Controllers in the cluster keep comparing that with what is actually running and nudge it, one step at a time, until reality matches, and keep doing so when things break.",
    minutes: 25,
    labName: "Cluster Lab",
  },
  {
    slug: "rag",
    title: "How RAG works",
    short: "RAG",
    summary:
      "Chunking, embeddings, hybrid search, reranking and the prompt, then the production failures interviews ask about: stale docs, leaks, injection, hallucination, cost.",
    model:
      "A language model only knows what is in its prompt. RAG finds the few passages of your own data most likely to hold the answer and puts them there. Every quality problem is either the right passage not being found, or the model not using it properly.",
    minutes: 25,
    labName: "RAG Lab",
  },
  {
    slug: "payments",
    title: "How payments stay correct",
    short: "Payments",
    summary:
      "Idempotency keys, timeouts that hide a success, webhooks, the outbox, sagas, ledgers and reconciliation: how real payment systems avoid charging twice or losing money.",
    model:
      "In a payment system every network call can fail after it succeeded. So every step must be safe to repeat, every event is recorded before it's announced, every multi-step flow has an undo, money moves only as balanced entries, and a reconciler checks it all against the bank.",
    minutes: 25,
    labName: "Payments Lab",
  },
  {
    slug: "microservices",
    title: "How microservices work together",
    short: "Microservices",
    summary:
      "Timeouts, retries, circuit breakers, bulkheads, sagas, the outbox and safe event changes, with Spring Boot: how to keep many services working when one of them isn’t.",
    model:
      "Splitting an app turns function calls into network calls and one transaction into several. So every call needs a limit (timeout, few retries, breaker, bulkhead), and every change that spans services needs a way to finish or undo itself (saga, outbox, idempotent steps).",
    minutes: 30,
    labName: "Services Lab",
  },
  {
    slug: "spring-boot",
    title: "Inside a Spring Boot service",
    short: "Spring Boot",
    summary:
      "Threads and virtual threads, the connection pool, @Transactional and its traps, N+1 queries, races and deadlocks, heap and GC: what goes wrong inside one Java service, and how to fix it.",
    model:
      "One request borrows a thread, a database connection and some heap, and gives them back at the end. Nearly every production problem is something being held too long, or two requests touching the same data at once.",
    minutes: 30,
    labName: "Spring Lab",
  },
  {
    slug: "java-concurrency",
    title: "Java concurrency",
    short: "Java concurrency",
    summary:
      "Races, visibility and happens-before, locks and deadlocks, wait and notify, thread pools, CompletableFuture and structured concurrency, up to the coding-round classics: an LRU cache, a rate limiter and a booking race.",
    model:
      "Your code has to be right in every order the threads can run in, not only in the one you tested. For each piece of data that threads share, say what protects it: one lock, one atomic step, or that it never changes.",
    minutes: 40,
    labName: "Threads Lab",
  },
  {
    slug: "low-level-design",
    title: "Low-level design",
    short: "Low-level design",
    summary:
      "The machine coding round: from half a page of text to Java classes that run. Who owns which rule, the patterns that pay off, states, money, tests, and what a new wish costs.",
    model:
      "Give every rule one home, next to the data it guards, and put an interface only where a second version is coming. Then a new wish is a new class, and nothing that works has to be opened. In the round itself, get one small flow running first and add to it.",
    minutes: 45,
    labName: "Design Lab",
  },
  {
    slug: "databases",
    title: "Inside a database",
    short: "Databases",
    summary:
      "B-trees and which columns to index, how to read EXPLAIN, isolation levels and what each one lets through, locks, vacuum and safe migrations: what makes one database slow or wrong, and how to fix it.",
    model:
      "A query is fast when an index leads straight to its rows, so nearly nothing else is read. Data stays right when two transactions that depend on the same rows are made to notice each other. Nearly every database problem is one of these two missing.",
    minutes: 35,
    labName: "Database Lab",
  },
  {
    slug: "login-security",
    title: "Login and API security",
    short: "Login and security",
    summary:
      "Passwords and passkeys, sessions and JWTs, logging out, OAuth and OpenID Connect, XSS and CSRF, whose account it is, mutual TLS and SSRF: how each attack works, and what really stops it.",
    model:
      "Every request has to answer two questions: who are you, and may you do this with this thing? Each service checks the answers itself, because everything it receives, a token, an id, a header or a web address, could have been written by an attacker.",
    minutes: 45,
    labName: "Security Lab",
  },
  {
    slug: "llm-production",
    title: "LLM features in production",
    short: "LLM in production",
    summary:
      "Streaming, prompt and answer caches, token limits, timeouts, a second provider, reliable JSON, golden sets, safe releases and traces: how to keep an LLM feature fast, right and affordable.",
    model:
      "To your code, a model is a slow call that costs money per token, fails now and then, and can be wrong with full confidence. So the work is around it: send less, show words early, have a plan for each failure, check what comes back, and measure every change on questions with known answers.",
    minutes: 40,
    labName: "LLM Service Lab",
  },
  {
    slug: "agents",
    title: "How AI agents use tools safely",
    short: "AI agents",
    summary:
      "The agent loop, tools and MCP, budgets and loop limits, tool errors and idempotent writes, context, prompt injection, guardrails, human approvals and cost: what agent design interviews ask.",
    model:
      "An agent is a loop: the model proposes a tool call, your code runs it and feeds the result back, until the model answers. The model is the part you can't trust, so everything that keeps the loop safe, cheap and finite lives in your code around it.",
    minutes: 25,
    labName: "Agents Lab",
  },
];

/** The menu: every topic in one group, in study order. A group past about 8 topics should be split. */
export const GROUPS: ReadonlyArray<{ title: string; slugs: readonly string[] }> = [
  { title: "Java, databases and security", slugs: ["spring-boot", "java-concurrency", "low-level-design", "databases", "login-security"] },
  { title: "Distributed systems", slugs: ["system-design", "api-design", "cloud", "microservices", "kafka", "payments", "kubernetes", "production"] },
  { title: "AI engineering", slugs: ["llm-internals", "rag", "agents", "llm-production"] },
];

export function getTopic(slug: string): TopicMeta | undefined {
  return TOPICS.find((t) => t.slug === slug);
}
