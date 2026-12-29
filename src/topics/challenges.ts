import { CHALLENGES as AGENTS } from "@/engines/agents/lab";
import { CHALLENGES as AUTH } from "@/engines/auth/lab";
import { CHALLENGES as CONSUMERS } from "@/engines/consumer/lab";
import { CHALLENGES as K8S } from "@/engines/k8s/cluster";
import { CHALLENGES as KAFKA } from "@/engines/kafka/cluster-lab";
import { PLAYGROUND_CHALLENGES as LLM } from "@/engines/llm/playground-challenges";
import { CHALLENGES as LLM_OPS } from "@/engines/llmops/lab";
import { CHALLENGES as MICRO } from "@/engines/micro/lab";
import { CHALLENGES as PAYMENTS } from "@/engines/payments/lab";
import { CHALLENGES as RAG } from "@/engines/rag/lab";
import { CHALLENGES as API } from "@/engines/api/lab";
import { CHALLENGES as PRODUCTION } from "@/engines/prod/lab";
import { CHALLENGES as CLOUD } from "@/engines/cloud/lab";
import { CHALLENGES as DESIGN } from "@/engines/design/lab";
import { CHALLENGES as DATABASES } from "@/engines/db/lab";
import { CHALLENGES as SPRING } from "@/engines/spring/lab";
import { CHALLENGES as THREADS } from "@/engines/threads/lab";
import { CHALLENGES as SYSTEM } from "@/engines/system/architecture";

/** Every topic's lab challenges. Server-side only: it pulls in all the engines. */
export const LAB_CHALLENGES: Record<string, ReadonlyArray<{ id: string; title: string; goal: string }>> = {
  kafka: [...KAFKA, ...CONSUMERS],
  "llm-internals": LLM,
  "system-design": SYSTEM,
  kubernetes: K8S,
  rag: RAG,
  payments: PAYMENTS,
  microservices: MICRO,
  "spring-boot": SPRING,
  "java-concurrency": THREADS,
  "api-design": API,
  production: PRODUCTION,
  cloud: CLOUD,
  "low-level-design": DESIGN,
  databases: DATABASES,
  "login-security": AUTH,
  agents: AGENTS,
  "llm-production": LLM_OPS,
};
