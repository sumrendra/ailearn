import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { KafkaClusterLab } from "@/components/lab/KafkaClusterLab";
import { LlmPlayground } from "@/components/lab/LlmPlayground";
import { ArchitectureLab } from "@/components/lab/ArchitectureLab";
import { K8sClusterLab } from "@/components/lab/K8sClusterLab";
import { RagLab } from "@/components/lab/RagLab";
import { PaymentsLab } from "@/components/lab/PaymentsLab";
import { ServicesLab } from "@/components/lab/ServicesLab";
import { SpringLab } from "@/components/lab/SpringLab";
import { AgentsLab } from "@/components/lab/AgentsLab";
import { getTopic } from "@/topics/registry";

type Props = PageProps<"/[topic]/lab">;

const DESCRIPTIONS: Record<string, string> = {
  kafka: "A Kafka cluster simulator: add brokers, create topics, start producers and consumer groups, then kill brokers and watch elections, ISR changes and lost or rejected writes.",
  "llm-internals": "Drive a toy language model: pick a prompt, change temperature and top-p, and generate text one token at a time.",
  agents: "An AI helpdesk agent you can break: loops, wrong tools, bad arguments, flaky and retried writes, huge outputs, prompt injection, destructive SQL and pushy customers, across 300 tickets, with 12 interview-style challenges.",
  microservices: "Six services you can break: a hanging bank, retry storms, a breaker that trips on the wrong thing, crashes, lost and repeated messages and failed refunds, over 60 seconds of traffic, with 13 interview-style challenges.",
  "spring-boot": "A Spring Boot service you can break: N+1 queries, a pool that locks itself, pinned virtual threads, transactions that don’t roll back, races, deadlocks, leaks and OOMKilled pods, over 60 seconds of traffic, with 14 interview-style challenges.",
  payments: "A payment system you can break: double clicks, lost PSP responses, duplicate and stale webhooks, crashes between writes, races and float maths, across 400 checkouts, with 12 interview-style challenges.",
  rag: "A RAG pipeline you can rebuild: chunking, hybrid search, reranking, filters, prompt rules, caching and routing, scored live on 25 test questions, with 13 interview-style challenges.",
  kubernetes: "A Kubernetes cluster simulator: add nodes, deployments and services, roll out new versions, kill pods and nodes, autoscale, and run kubectl against it.",
  "system-design": "Build a system from load balancers, services, caches, databases, CDNs and queues, send traffic through it, break parts of it, and watch latency, errors, cost and single points of failure.",
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const meta = getTopic((await params).topic);
  if (!meta) return {};
  return { title: meta.labName.startsWith(meta.short) ? meta.labName : `${meta.short} ${meta.labName}`, description: DESCRIPTIONS[meta.slug], alternates: { canonical: `/${meta.slug}/lab` } };
}

export default async function LabPage({ params }: Props) {
  const meta = getTopic((await params).topic);
  if (!meta) notFound();
  return (
    <main>
      <h1 className="srOnlyTitle">{meta.title}: {meta.labName}</h1>
      {meta.slug === "kafka" ? (
        <KafkaClusterLab />
      ) : meta.slug === "system-design" ? (
        <ArchitectureLab />
      ) : meta.slug === "kubernetes" ? (
        <K8sClusterLab />
      ) : meta.slug === "rag" ? (
        <RagLab />
      ) : meta.slug === "payments" ? (
        <PaymentsLab />
      ) : meta.slug === "microservices" ? (
        <ServicesLab />
      ) : meta.slug === "spring-boot" ? (
        <SpringLab />
      ) : meta.slug === "agents" ? (
        <AgentsLab />
      ) : (
        <LlmPlayground />
      )}
    </main>
  );
}
