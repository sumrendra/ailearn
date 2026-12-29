"use client";

/** Every lab: its front page, its challenges as one-question screens, and its control room as free play. */
import type { ReactNode } from "react";
import { agentCases } from "@/engines/agents/cases";
import { authCases } from "@/engines/auth/cases";
import { llmCases as llmServiceCases } from "@/engines/llmops/cases";
import type { CaseTopic } from "@/engines/cases/cases";
import { consumerCases } from "@/engines/consumer/cases";
import { dbCases } from "@/engines/db/cases";
import { apiCases } from "@/engines/api/cases";
import { cloudCases } from "@/engines/cloud/cases";
import { prodCases } from "@/engines/prod/cases";
import { designCases } from "@/engines/design/cases";
import { k8sCases } from "@/engines/k8s/cases";
import { kafkaCases } from "@/engines/kafka/cases";
import { llmCases } from "@/engines/llm/cases";
import { microCases } from "@/engines/micro/cases";
import { paymentCases } from "@/engines/payments/cases";
import { ragCases } from "@/engines/rag/cases";
import { springCases } from "@/engines/spring/cases";
import { threadCases } from "@/engines/threads/cases";
import { systemCases } from "@/engines/system/cases";
import { AgentsLab } from "../AgentsLab";
import { LlmServiceLab } from "../LlmServiceLab";
import { SecurityLab } from "../SecurityLab";
import { ArchitectureLab } from "../ArchitectureLab";
import { ConsumerLab } from "../ConsumerLab";
import { DatabaseLab } from "../DatabaseLab";
import { ApiLab } from "../ApiLab";
import { DRILL_HREF, IncidentDrill } from "../IncidentDrill";
import { OnCallLab } from "../OnCallLab";
import { CloudLab } from "../CloudLab";
import { DesignLab } from "../DesignLab";
import { K8sClusterLab } from "../K8sClusterLab";
import { KafkaClusterLab } from "../KafkaClusterLab";
import { LlmPlayground } from "../LlmPlayground";
import { PaymentsLab } from "../PaymentsLab";
import { RagLab } from "../RagLab";
import { ServicesLab } from "../ServicesLab";
import { SpringLab } from "../SpringLab";
import { ThreadsLab } from "../ThreadsLab";
import { CaseScreen } from "./CaseScreen";
import { LabRoom, useHash } from "./LabRoom";
import styles from "./case.module.css";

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

export function ThreadsRoom() {
  return (
    <CaseRoom
      topic="java-concurrency"
      name="Threads Lab"
      intro="Small Java classes that several threads use at once. Each works most of the time. Change the code, and see how it does in 240 different orders of the threads."
      freeText="every class, with every way to write it. You are the scheduler, and choose which thread goes next."
      cases={threadCases}
      free={<ThreadsLab />}
    />
  );
}

export function ApiRoom() {
  return (
    <CaseRoom
      topic="api-design"
      name="API Lab"
      intro="Fourteen weak spots in one food delivery API, in REST, GraphQL and gRPC. Change it, and see how 240 calls end: with bad networks, old apps, impatient people and strangers."
      freeText="every part of the API, with every way to build it, and the requests or the code for it."
      cases={apiCases}
      free={<ApiLab />}
    />
  );
}

export function CloudRoom() {
  return (
    <CaseRoom
      topic="cloud"
      name="Cloud Lab"
      intro="Eleven set-ups on AWS and Google Cloud, each with one weak spot that interviews like to ask about. Change it, and see how 240 cases end, and what it costs."
      freeText="every set-up, with every way to build it, and its bill."
      cases={cloudCases}
      free={<CloudLab />}
    />
  );
}

export function DesignRoom() {
  return (
    <CaseRoom
      topic="low-level-design"
      name="Design Lab"
      intro="Small Java designs from machine coding rounds. Each has a weak spot. Change it, and see how it does in 240 test cases, and what the interviewer’s next wish would cost."
      freeText="every design, with every way to write it, today and with the next wish."
      cases={designCases}
      free={<DesignLab />}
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

export function SecurityRoom() {
  return (
    <CaseRoom
      topic="login-security"
      name="Security Lab"
      intro="A payments app, on a day with far too many attackers. Something gets through in each challenge. Change something, and see what it does to 240 requests, from attackers and from honest customers."
      freeText="the whole app, with every protection and every attack."
      cases={authCases}
      free={<SecurityLab />}
    />
  );
}

export function LlmServiceRoom() {
  return (
    <CaseRoom
      topic="llm-production"
      name="LLM Service Lab"
      intro="The support assistant of a payments app, built on somebody else’s models. Something is wrong in each challenge. Change something, and see what it does to 240 customers’ questions."
      freeText="the whole service, with every setting and every fault."
      cases={llmServiceCases}
      free={<LlmServiceLab />}
    />
  );
}

/* Two boards, one list of challenges: first the cluster, then the consumers that read from it. */
const KAFKA_ALL = [...kafkaCases.challenges, ...consumerCases.challenges];
const CLUSTER_CASES: CaseTopic = { ...kafkaCases, challenges: KAFKA_ALL };
const CONSUMER_CASES: CaseTopic = { ...consumerCases, challenges: KAFKA_ALL };
const isConsumer = (id: string | null) => consumerCases.challenges.some((c) => c.id === id);
const KAFKA_BOARDS = [
  { href: "#free", label: "Open the cluster board", text: "Brokers, topics, producers and groups. Kill brokers, add partitions and consumers, and watch it react." },
  { href: "#free&board=consumer", label: "Open the consumer board", text: "One consumer group and 20 minutes of a bank’s payments, with every setting and every fault." },
];
const KAFKA_SECTIONS = { [kafkaCases.challenges[0].id]: "The cluster", [consumerCases.challenges[0].id]: "The consumers" };

function KafkaBoard() {
  const params = new URLSearchParams(useHash());
  const consumer = params.get("board") === "consumer" || isConsumer(params.get("do"));
  const tools = (
    <span className={styles.boards}>
      {KAFKA_BOARDS.map((b, i) => (
        <a key={b.href} href={b.href} aria-current={consumer === (i === 1) ? "page" : undefined}>
          {i ? "Consumers" : "Cluster"}
        </a>
      ))}
    </span>
  );
  return consumer ? <ConsumerLab tools={tools} /> : <KafkaClusterLab tools={tools} />;
}

export function KafkaRoom() {
  return (
    <LabRoom
      topic="kafka"
      name="Kafka Lab"
      intro="First a small Kafka cluster that takes a shop’s orders, then the consumers that book a bank’s payments. Something goes wrong in each challenge. Change something, and see what it does."
      freeText=""
      boards={KAFKA_BOARDS}
      sections={KAFKA_SECTIONS}
      challenges={KAFKA_ALL}
      challenge={(p) => <CaseScreen topic="kafka" cases={isConsumer(p.id) ? CONSUMER_CASES : CLUSTER_CASES} {...p} />}
      free={<KafkaBoard />}
    />
  );
}

/* The On-Call Lab has a second board: incidents against the clock. */
const PROD_BOARDS = [
  { href: DRILL_HREF, label: "Take the pager", text: "Five incidents against the clock. Every look and every move costs minutes, and bookings. Find out what to do first." },
  { href: "#free", label: "Open the full lab", text: "No challenge, just every set-up with every setting: alerts, traces, releases, retries." },
];
const PROD_SECTIONS = { average: "See it", rollback: "Get out of it", canary: "Don’t break it" };

function ProdBoard() {
  const drill = new URLSearchParams(useHash()).get("board") === "drill";
  const tools = (
    <span className={styles.boards}>
      {PROD_BOARDS.map((b, i) => (
        <a key={b.href} href={b.href} aria-current={drill === (i === 0) ? "page" : undefined}>
          {i ? "Set-ups" : "Incidents"}
        </a>
      ))}
    </span>
  );
  return drill ? <IncidentDrill tools={tools} /> : <OnCallLab tools={tools} />;
}

export function ProductionRoom() {
  return (
    <LabRoom
      topic="production"
      name="On-Call Lab"
      intro="You’re on call for an app that sells cinema tickets. First see what’s wrong, then get out of it, then release so that it doesn’t happen. Something is badly set up in each challenge. Change it, and see how 240 cases go."
      freeText=""
      boards={PROD_BOARDS}
      sections={PROD_SECTIONS}
      challenges={prodCases.challenges}
      challenge={(p) => <CaseScreen topic="production" cases={prodCases} {...p} />}
      free={<ProdBoard />}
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
