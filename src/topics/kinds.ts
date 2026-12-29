/**
 * Every lab challenge by the kind of problem it is, across topics, for the Labs page.
 * A new challenge must be added to exactly one kind (kinds.test.ts checks this).
 */
export interface Kind {
  id: string;
  title: string;
  note: string;
  /** topic: its challenge ids */
  items: Readonly<Record<string, readonly string[]>>;
}

export const KINDS: readonly Kind[] = [
  {
    id: "traffic",
    title: "Too much traffic",
    note: "It works until more people come. Find what runs out first.",
    items: {
      "system-design": ["ten-x", "images", "write-heavy", "add-shard", "morning-rush", "noisy"],
      kafka: ["blackfriday", "idle", "hotkey", "slow-lag", "share-group"],
      databases: ["hot-row", "too-many"],
      kubernetes: ["spike", "fit-it"],
      "api-design": ["live", "balance"],
      cloud: ["burst", "hot", "upload"],
      "llm-production": ["rate-limit", "night-job"],
    },
  },
  {
    id: "slow",
    title: "Slow or stuck",
    note: "Nothing has crashed, but everyone is waiting. Find out for what.",
    items: {
      "spring-boot": ["n-plus-one", "payment-in-tx", "pool-lock", "bigger-pool", "waiting-threads", "pinned"],
      "java-concurrency": ["stop", "transfer", "queue", "pool"],
      databases: ["missing-index", "column-order", "function", "covering", "stale-stats", "deep-page", "queue"],
      "system-design": ["no-wait", "one-slow"],
      kafka: ["poll-limit", "poison"],
      microservices: ["cascade", "bulkhead", "storm", "declines", "which-service"],
      payments: ["storm"],
      "api-design": ["screen", "export", "nplus", "deadline"],
      cloud: ["cold"],
      "llm-production": ["slow-start", "hang"],
    },
  },
  {
    id: "failure",
    title: "Something dies",
    note: "A server, a broker, a zone or another service goes down. Keep working.",
    items: {
      "system-design": ["lose-one", "db-failover", "no-spof", "lose-zone"],
      cloud: ["standby"],
      microservices: ["email-down"],
      kafka: ["lose", "failsafe", "twodown", "outage"],
      kubernetes: ["node-failure"],
      production: ["rollback", "storm", "again"],
      agents: ["flaky"],
      "llm-production": ["outage"],
    },
  },
  {
    id: "blind",
    title: "Nobody noticed, or nobody knows why",
    note: "The graphs are green, the pager is wrong, or the reason can’t be found.",
    items: {
      production: ["average", "sli", "page", "burn", "labels", "trace"],
    },
  },
  {
    id: "messages",
    title: "Lost or done twice",
    note: "A call or a message got lost, or arrived twice.",
    items: {
      payments: ["double-click", "timeout", "webhook-dup", "outbox", "consumers", "stuck"],
      microservices: ["half-way", "twice"],
      kafka: ["replay", "commit", "fees"],
      "api-design": ["twice", "errors"],
      cloud: ["twice", "poison"],
      agents: ["double-refund"],
    },
  },
  {
    id: "data",
    title: "Wrong or half-saved data",
    note: "Two things happened at once, or only half of the work was done.",
    items: {
      "spring-boot": ["checked", "self-call", "oversold", "deadlock"],
      "java-concurrency": ["count", "create", "publish", "turns", "lru", "limit", "booking"],
      "low-level-design": ["split", "status", "rule", "key", "win", "gate", "settle"],
      databases: ["retry", "write-skew", "report"],
      "api-design": ["pages", "lost"],
      kafka: ["retry-order"],
      "system-design": ["missing-comment"],
      payments: ["overdraft", "saga", "out-of-order", "cents"],
      microservices: ["no-parcel", "refund-failed", "cancelled"],
    },
  },
  {
    id: "releases",
    title: "Releases, restarts and memory",
    note: "It broke when a new version went out, or it keeps restarting.",
    items: {
      kubernetes: ["zero-downtime", "bad-deploy", "graceful-shutdown", "drain-safely", "slow-start", "no-endpoints", "oom-kills"],
      microservices: ["renamed"],
      production: ["canary", "flag", "schema"],
      "api-design": ["change", "proto"],
      kafka: ["rebalance", "schema"],
      "spring-boot": ["leak", "small-heap", "oom-killed"],
      databases: ["release", "bloat"],
      "login-security": ["key-change"],
      "llm-production": ["bad-release", "silent-upgrade"],
    },
  },
  {
    id: "cost",
    title: "The bill is too high",
    note: "Everything works. Find out what you pay for, and what you could leave out.",
    items: {
      cloud: ["nat", "scan"],
      "llm-production": ["prompt-cache"],
    },
  },
  {
    id: "ai-answers",
    title: "AI gets it wrong",
    note: "The answer is made up, out of date or in the wrong shape.",
    items: {
      "llm-internals": ["greedy", "confident", "tail", "nucleus", "surprise"],
      rag: ["exact-ids", "boundaries", "ranked-low", "lost-middle", "abstain", "versions", "multihop", "aggregate", "cache", "freshness"],
      agents: ["loop", "tool-choice", "bad-args", "big-output", "router"],
      "llm-production": ["wrong-cache", "bad-json"],
    },
  },
  {
    id: "code",
    title: "Code that’s hard to change",
    note: "It works today. Then a new wish comes, or a test, and too much has to be opened.",
    items: {
      "low-level-design": ["fee", "extras", "tell", "clock", "single"],
    },
  },
  {
    id: "security",
    title: "Security and permissions",
    note: "Someone sees, sends or deletes what they shouldn’t.",
    items: {
      "login-security": ["stolen-passwords", "phishing", "leaked-table", "stolen-code", "bad-script", "other-site", "forged-token", "logged-out", "stolen-refresh", "other-account", "inside", "webhook"],
      cloud: ["keys"],
      "api-design": ["deep"],
      rag: ["acl", "injection"],
      agents: ["injection", "egress", "drop-table", "insist"],
      "llm-production": ["cache-leak", "card-numbers"],
    },
  },
  {
    id: "design",
    title: "Design the whole thing",
    note: "Everything at once. Do these last, or as a mock interview.",
    items: {
      "system-design": ["url-shortener", "news-feed", "notifications"],
      "api-design": ["ship-it"],
      production: ["ship-it"],
      cloud: ["ship-it"],
      "low-level-design": ["plan", "ship-it"],
      "spring-boot": ["ship-it"],
      "java-concurrency": ["ship-it"],
      databases: ["ship-it"],
      "login-security": ["ship-it"],
      kafka: ["ship-it"],
      microservices: ["ship-it"],
      payments: ["ship-it"],
      rag: ["ship-it"],
      agents: ["ship-it"],
      "llm-production": ["ship-it"],
    },
  },
];
