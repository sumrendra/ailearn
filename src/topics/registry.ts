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
];

export function getTopic(slug: string): TopicMeta | undefined {
  return TOPICS.find((t) => t.slug === slug);
}
