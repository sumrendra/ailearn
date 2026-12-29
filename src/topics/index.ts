import type { TopicContent } from "./types";

/** Content modules, loaded on demand so each route only pulls in its own topic. */
const LOADERS: Record<string, () => Promise<{ content: TopicContent }>> = {
  kafka: () => import("./kafka/content"),
  "llm-internals": () => import("./llm-internals/content"),
  "system-design": () => import("./system-design/content"),
  kubernetes: () => import("./kubernetes/content"),
  rag: () => import("./rag/content"),
  payments: () => import("./payments/content"),
  microservices: () => import("./microservices/content"),
  "spring-boot": () => import("./spring-boot/content"),
  "java-concurrency": () => import("./java-concurrency/content"),
  "api-design": () => import("./api-design/content"),
  production: () => import("./production/content"),
  cloud: () => import("./cloud/content"),
  "low-level-design": () => import("./low-level-design/content"),
  databases: () => import("./databases/content"),
  agents: () => import("./agents/content"),
  "login-security": () => import("./login-security/content"),
  "llm-production": () => import("./llm-production/content"),
};

export async function getContent(slug: string): Promise<TopicContent | null> {
  const load = LOADERS[slug];
  return load ? (await load()).content : null;
}

export function stepCount(c: TopicContent): number {
  return c.parts.reduce((n, p) => n + p.steps.length, 0);
}
