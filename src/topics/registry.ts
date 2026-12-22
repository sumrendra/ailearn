/**
 * The list of published topics. Home, sitemap, topic routes and redirects all read from here.
 * Adding a topic = add an entry here + a folder under src/topics/<slug>/ (Phase 2).
 */
export interface TopicMeta {
  slug: string;
  title: string;
  /** Short name for navigation, e.g. "Kafka". */
  short: string;
  /** Short label above the title on cards, e.g. "Distributed systems". */
  area: string;
  /** One-line promise shown on cards and in search results. */
  summary: string;
  /** The whole idea in one sentence (shown on the topic overview). */
  model: string;
  minutes: number;
  /** What the Lab tab is called for this topic. */
  labName: string;
  diagrams: number;
}

export const TOPICS: readonly TopicMeta[] = [
  {
    slug: "kafka",
    title: "Apache Kafka",
    short: "Kafka",
    area: "Distributed systems",
    summary:
      "The log, partitions and keys, consumer groups and rebalances, then replication, acks and what really happens when a broker dies.",
    model:
      "A topic is a set of append-only logs. Producers append by key, consumers in a group divide the logs between them and track their own position, and every log is copied to several brokers so a crash loses nothing.",
    minutes: 25,
    labName: "Cluster Lab",
    diagrams: 2,
  },
  {
    slug: "llm-internals",
    title: "How an LLM writes",
    short: "LLM internals",
    area: "AI",
    summary:
      "Tokens, embeddings, attention and transformer blocks, then temperature, sampling, the KV cache and the context window, one token at a time.",
    model:
      "An LLM splits text into tokens, turns each into a vector, refines every vector through dozens of identical blocks where each token looks back at the ones before it, turns the last one into a probability for every possible next token, picks one, and repeats.",
    minutes: 25,
    labName: "Playground",
    diagrams: 1,
  },
  {
    slug: "system-design",
    title: "How systems scale",
    short: "System design",
    area: "System design",
    summary:
      "Load balancers, caches, replicas, shards, zones and regions: which problem each one solves, and what breaks when traffic grows or a whole zone goes dark.",
    model:
      "Every request passes through a chain of components, and the most loaded one sets your limit. Scaling means finding that bottleneck and moving work away from it: spread it across more machines, skip it with a cache, split the data across databases, or defer it onto a queue.",
    minutes: 40,
    labName: "Architecture Lab",
    diagrams: 4,
  },
  {
    slug: "kubernetes",
    title: "How Kubernetes runs your app",
    short: "Kubernetes",
    area: "Infrastructure",
    summary:
      "Nodes, pods and the scheduler, Deployments and rolling updates, Services, autoscaling, and what really happens when a pod crashes or a node dies.",
    model:
      "You declare the state you want: this image, this many copies, this much CPU each. Controllers in the cluster keep comparing that with what is actually running and nudge it, one step at a time, until reality matches, and keep doing so when things break.",
    minutes: 25,
    labName: "Cluster Lab",
    diagrams: 1,
  },
  {
    slug: "rag",
    title: "How RAG works",
    short: "RAG",
    area: "AI",
    summary:
      "Chunking, embeddings, hybrid search, reranking and the prompt, then the production failures interviews ask about: stale docs, leaks, injection, hallucination, cost.",
    model:
      "A language model only knows what is in its prompt. RAG finds the few passages of your own data most likely to hold the answer and puts them there. Every quality problem is either the right passage not being found, or the model not using it properly.",
    minutes: 25,
    labName: "RAG Lab",
    diagrams: 1,
  },
  {
    slug: "payments",
    title: "How payments stay correct",
    short: "Payments",
    area: "System design",
    summary:
      "Idempotency keys, timeouts that hide a success, webhooks, the outbox, sagas, ledgers and reconciliation: how real payment systems avoid charging twice or losing money.",
    model:
      "In a payment system every network call can fail after it succeeded. So every step must be safe to repeat, every event is recorded before it's announced, every multi-step flow has an undo, money moves only as balanced entries, and a reconciler checks it all against the bank.",
    minutes: 25,
    labName: "Payments Lab",
    diagrams: 1,
  },
  {
    slug: "microservices",
    title: "How microservices work together",
    short: "Microservices",
    area: "System design",
    summary:
      "Timeouts, retries, circuit breakers, bulkheads, sagas, the outbox and safe event changes, with Spring Boot: how to keep many services working when one of them isn’t.",
    model:
      "Splitting an app turns function calls into network calls and one transaction into several. So every call needs a limit (timeout, few retries, breaker, bulkhead), and every change that spans services needs a way to finish or undo itself (saga, outbox, idempotent steps).",
    minutes: 30,
    labName: "Services Lab",
    diagrams: 2,
  },
  {
    slug: "spring-boot",
    title: "Inside a Spring Boot service",
    short: "Spring Boot",
    area: "Java",
    summary:
      "Threads and virtual threads, the connection pool, @Transactional and its traps, N+1 queries, races and deadlocks, heap and GC: what goes wrong inside one Java service, and how to fix it.",
    model:
      "One request borrows a thread, a database connection and some heap, and gives them back at the end. Nearly every production problem is something being held too long, or two requests touching the same data at once.",
    minutes: 30,
    labName: "Spring Lab",
    diagrams: 2,
  },
  {
    slug: "agents",
    title: "How AI agents use tools safely",
    short: "AI agents",
    area: "AI",
    summary:
      "The agent loop, tools and MCP, budgets and loop limits, tool errors and idempotent writes, context, prompt injection, guardrails, human approvals and cost: what agent design interviews ask.",
    model:
      "An agent is a loop: the model proposes a tool call, your code runs it and feeds the result back, until the model answers. The model is the part you can't trust, so everything that keeps the loop safe, cheap and finite lives in your code around it.",
    minutes: 25,
    labName: "Agents Lab",
    diagrams: 1,
  },
];

export function getTopic(slug: string): TopicMeta | undefined {
  return TOPICS.find((t) => t.slug === slug);
}
