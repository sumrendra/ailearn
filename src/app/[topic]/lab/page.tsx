import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AgentsRoom, ApiRoom, CloudRoom, DatabaseRoom, DesignRoom, KafkaRoom, KubernetesRoom, LlmRoom, LlmServiceRoom, PaymentsRoom, ProductionRoom, RagRoom, SecurityRoom, ServicesRoom, SpringRoom, SystemRoom, ThreadsRoom } from "@/components/lab/case/rooms";
import { getTopic } from "@/topics/registry";

type Props = PageProps<"/[topic]/lab">;

const DESCRIPTIONS: Record<string, string> = {
  kafka: "A Kafka cluster and a consumer group you can break: dead brokers, hot partitions, rebalances, the poll limit, bad records, outages, retry topics, transactions and schema changes, with 18 interview-style challenges.",
  "llm-internals": "Drive a toy language model: pick a prompt, change temperature and top-p, and generate text one token at a time.",
  agents: "An AI helpdesk agent you can break: loops, wrong tools, bad arguments, flaky and retried writes, huge outputs, prompt injection, destructive SQL and pushy customers, across 300 tickets, with 12 interview-style challenges.",
  "llm-production": "An LLM support assistant you can break: slow replies, wrong and leaked cache answers, token limits, dead calls, a provider outage, broken JSON, bad prompt releases and silent model upgrades, across 240 questions, with 13 interview-style challenges.",
  microservices: "Six services you can break: a hanging bank, retry storms, a breaker that trips on the wrong thing, crashes, lost and repeated messages and failed refunds, over 60 seconds of traffic, with 13 interview-style challenges.",
  "spring-boot": "A Spring Boot service you can break: N+1 queries, a pool that locks itself, pinned virtual threads, transactions that don’t roll back, races, deadlocks, leaks and OOMKilled pods, over 60 seconds of traffic, with 14 interview-style challenges.",
  "java-concurrency": "Small Java classes you can break: lost updates, a stop flag nobody sees, double-checked locking, deadlocks, wait and notify, a pool that waits for itself, an LRU cache, a rate limiter and a booking race. Choose which thread runs next, or try every order, with 12 interview-style challenges.",
  "login-security": "A payments app you can attack: stolen passwords, a copied login page, a leaked table, stolen codes and tokens, bad scripts, hidden forms, forged JWTs, other people’s accounts, hacked services and webhooks that point inside, across 240 requests, with 14 interview-style challenges.",
  "api-design": "A food delivery API you can change: orders sent twice, lists that skip rows, lost edits, wrong status codes, breaking changes, long reports, live updates, GraphQL N+1 and query cost, protobuf field numbers, gRPC deadlines and load balancing, with 14 interview-style challenges.",
  production: "A cinema ticket app you’re on call for: averages that hide slow customers, noisy alerts, burn rates, lost traces, a retry storm, canaries, flags and a schema change with no way back. 240 cases per set-up, 13 interview-style challenges, and five incidents against the clock.",
  cloud: "Set-ups on AWS and Google Cloud you can change: a leaked access key, cold starts, too many database connections, payments sent twice, dead-letter queues, uploads to S3, Multi-AZ or a read replica, DynamoDB keys, the NAT bill and the cost of a BigQuery query, with 11 interview-style challenges.",
  "low-level-design": "Small Java designs you can change: prices in two places, a lost cent, impossible states, a class for every mix, tests that depend on the hour, two gates and one spot. 240 test cases run on every version, and you see what the next wish costs, with 14 interview-style challenges.",
  databases: "A PostgreSQL database you can break: missing indexes, wrong column order, stale statistics, deep pages, write skew, hot rows, queues, bloat and a release that blocks the table, over 60 seconds of traffic, with 15 interview-style challenges.",
  payments: "A payment system you can break: double clicks, lost PSP responses, duplicate and stale webhooks, crashes between writes, races and float maths, across 400 checkouts, with 12 interview-style challenges.",
  rag: "A RAG pipeline you can rebuild: chunking, hybrid search, reranking, filters, prompt rules, caching and routing, scored live on 25 test questions, with 13 interview-style challenges.",
  kubernetes: "A Kubernetes cluster simulator: add nodes, deployments and services, roll out new versions, kill pods and nodes, autoscale, and run kubectl against it.",
  "system-design": "Build a system from load balancers, services, caches, databases, CDNs and queues, send traffic through it, break parts of it, and watch latency, errors, cost and single points of failure.",
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const meta = getTopic((await params).topic);
  if (!meta) return {};
  return { title: meta.labName.startsWith(meta.short.split(" ")[0]) ? meta.labName : `${meta.short} ${meta.labName}`, description: DESCRIPTIONS[meta.slug], alternates: { canonical: `/${meta.slug}/lab` } };
}

const ROOMS: Record<string, () => React.ReactNode> = {
  kafka: KafkaRoom,
  "llm-internals": LlmRoom,
  "system-design": SystemRoom,
  kubernetes: KubernetesRoom,
  rag: RagRoom,
  payments: PaymentsRoom,
  microservices: ServicesRoom,
  "spring-boot": SpringRoom,
  "java-concurrency": ThreadsRoom,
  "api-design": ApiRoom,
  production: ProductionRoom,
  cloud: CloudRoom,
  "low-level-design": DesignRoom,
  databases: DatabaseRoom,
  "login-security": SecurityRoom,
  agents: AgentsRoom,
  "llm-production": LlmServiceRoom,
};

export default async function LabPage({ params }: Props) {
  const meta = getTopic((await params).topic);
  const Room = meta ? ROOMS[meta.slug] : undefined;
  if (!meta || !Room) notFound();
  return (
    <main>
      <h1 className="srOnlyTitle">{meta.title}: {meta.labName}</h1>
      <Room />
    </main>
  );
}
