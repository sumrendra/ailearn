"use client";

/** Every lab: its front page, its challenges as one-question screens, and its control room as free play. */
import type { ReactNode } from "react";
import { agentCases } from "@/engines/agents/cases";
import type { CaseTopic } from "@/engines/cases/cases";
import { dbCases } from "@/engines/db/cases";
import { k8sCases } from "@/engines/k8s/cases";
import { kafkaCases } from "@/engines/kafka/cases";
import { llmCases } from "@/engines/llm/cases";
import { microCases } from "@/engines/micro/cases";
import { paymentCases } from "@/engines/payments/cases";
import { ragCases } from "@/engines/rag/cases";
import { springCases } from "@/engines/spring/cases";
import { systemCases } from "@/engines/system/cases";
import { AgentsLab } from "../AgentsLab";
import { ArchitectureLab } from "../ArchitectureLab";
import { DatabaseLab } from "../DatabaseLab";
import { K8sClusterLab } from "../K8sClusterLab";
import { KafkaClusterLab } from "../KafkaClusterLab";
import { LlmPlayground } from "../LlmPlayground";
import { PaymentsLab } from "../PaymentsLab";
import { RagLab } from "../RagLab";
import { ServicesLab } from "../ServicesLab";
import { SpringLab } from "../SpringLab";
import { CaseScreen } from "./CaseScreen";
import { LabRoom } from "./LabRoom";

interface RoomText {
  topic: string;
  name: string;
  intro: string;
  freeText: string;
}

function CaseRoom({ cases, free, ...text }: RoomText & { cases: CaseTopic; free: ReactNode }) {
  return <LabRoom {...text} challenges={cases.challenges} challenge={(p) => <CaseScreen topic={text.topic} cases={cases} {...p} />} free={free} />;
}

export function ServicesRoom() {
  return (
    <CaseRoom
      topic="microservices"
      name="Services Lab"
      intro="An online shop made of six small services. Something is wrong in each challenge. Change something, and see what it does to 60 seconds of traffic."
      freeText="the whole shop, with every setting and every fault."
      cases={microCases}
      free={<ServicesLab />}
    />
  );
}

export function SpringRoom() {
  return (
    <CaseRoom
      topic="spring-boot"
      name="Spring Lab"
      intro="One Spring Boot service, running in a pod with 1 GB of memory. Something is wrong in each challenge. Change something, and see what it does to 60 seconds of traffic."
      freeText="the whole service, with every setting and every fault."
      cases={springCases}
      free={<SpringLab />}
    />
  );
}

export function DatabaseRoom() {
  return (
    <CaseRoom
      topic="databases"
      name="Database Lab"
      intro="The PostgreSQL database of a payment company: four cores, 10 million payments. Something is wrong in each challenge. Change something, and see what it does to 60 seconds of traffic."
      freeText="the whole database, with every setting and every fault."
      cases={dbCases}
      free={<DatabaseLab />}
    />
  );
}

export function PaymentsRoom() {
  return (
    <CaseRoom
      topic="payments"
      name="Payments Lab"
      intro="A shop that charges cards. Something goes wrong with the money in each challenge. Change something, and see what it does to 400 payments."
      freeText="the whole payment system, with every setting and every fault."
      cases={paymentCases}
      free={<PaymentsLab />}
    />
  );
}

export function RagRoom() {
  return (
    <CaseRoom
      topic="rag"
      name="RAG Lab"
      intro="A support bot that answers from a payment company’s documents. It gets something wrong in each challenge. Change something, and see how it does on the test questions."
      freeText="the whole pipeline, with every setting, and your own questions."
      cases={ragCases}
      free={<RagLab />}
    />
  );
}

export function AgentsRoom() {
  return (
    <CaseRoom
      topic="agents"
      name="Agents Lab"
      intro="An AI agent that handles a travel company’s support tickets. It does something wrong in each challenge. Change something, and see what it does to 300 tickets."
      freeText="the whole agent, with every setting and every fault."
      cases={agentCases}
      free={<AgentsLab />}
    />
  );
}

export function KafkaRoom() {
  return (
    <CaseRoom
      topic="kafka"
      name="Cluster Lab"
      intro="A shop sends its orders through a small Kafka cluster. Something goes wrong in each challenge. Change something, and see what it does to 30 seconds of orders."
      freeText="the whole cluster. Kill brokers, add partitions and consumers, and watch it react."
      cases={kafkaCases}
      free={<KafkaClusterLab />}
    />
  );
}

export function KubernetesRoom() {
  return (
    <CaseRoom
      topic="kubernetes"
      name="Cluster Lab"
      intro="A web app on a small Kubernetes cluster. Something goes wrong in each challenge. Change something, and see how the pods and the users fare."
      freeText="the whole cluster, with kubectl. Break it, scale it, drain it."
      cases={k8sCases}
      free={<K8sClusterLab />}
    />
  );
}

export function SystemRoom() {
  return (
    <CaseRoom
      topic="system-design"
      name="Architecture Lab"
      intro="A website that outgrows its design. Something is too slow, too fragile or too expensive in each challenge. Change the design, and see how the traffic copes."
      freeText="an empty board, templates and every part. Build your own design and share it."
      cases={systemCases}
      free={<ArchitectureLab />}
    />
  );
}

export function LlmRoom() {
  return (
    <CaseRoom
      topic="llm-internals"
      name="Playground"
      intro="A toy language model that writes one word at a time. Each challenge is about how it picks that word. Turn a dial, and see 100 picks."
      freeText="the model with all its dials, one word at a time."
      cases={llmCases}
      free={<LlmPlayground />}
    />
  );
}
