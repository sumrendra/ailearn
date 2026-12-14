import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { KafkaClusterLab } from "@/components/lab/KafkaClusterLab";
import { LlmPlayground } from "@/components/lab/LlmPlayground";
import { CapacityLab } from "@/components/lab/CapacityLab";
import { getTopic } from "@/topics/registry";

type Props = PageProps<"/[topic]/lab">;

const DESCRIPTIONS: Record<string, string> = {
  kafka: "A Kafka cluster simulator: add brokers, create topics, start producers and consumer groups, then kill brokers and watch elections, ISR changes and lost or rejected writes.",
  "llm-internals": "Drive a toy language model: pick a prompt, change temperature and top-p, and generate text one token at a time.",
  "system-design": "A capacity simulator: set traffic, add servers, caches, replicas, shards and queues, break things, and watch latency, errors and cost.",
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const meta = getTopic((await params).topic);
  if (!meta) return {};
  return { title: `${meta.short} ${meta.labName}`, description: DESCRIPTIONS[meta.slug], alternates: { canonical: `/${meta.slug}/lab` } };
}

export default async function LabPage({ params }: Props) {
  const meta = getTopic((await params).topic);
  if (!meta) notFound();
  return (
    <main>
      <h1 className="srOnlyTitle">{meta.title}: {meta.labName}</h1>
      {meta.slug === "kafka" ? <KafkaClusterLab /> : meta.slug === "system-design" ? <CapacityLab /> : <LlmPlayground />}
    </main>
  );
}
