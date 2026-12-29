import assert from "node:assert/strict";
import { test } from "node:test";
import { agentCases } from "../engines/agents/cases.ts";
import { consumerCases } from "../engines/consumer/cases.ts";
import { k8sCases } from "../engines/k8s/cases.ts";
import { kafkaCases } from "../engines/kafka/cases.ts";
import { authCases } from "../engines/auth/cases.ts";
import { llmCases } from "../engines/llm/cases.ts";
import { llmCases as llmOpsCases } from "../engines/llmops/cases.ts";
import { microCases } from "../engines/micro/cases.ts";
import { paymentCases } from "../engines/payments/cases.ts";
import { ragCases } from "../engines/rag/cases.ts";
import { dbCases } from "../engines/db/cases.ts";
import { threadCases } from "../engines/threads/cases.ts";
import { apiCases } from "../engines/api/cases.ts";
import { prodCases } from "../engines/prod/cases.ts";
import { cloudCases } from "../engines/cloud/cases.ts";
import { designCases } from "../engines/design/cases.ts";
import { springCases } from "../engines/spring/cases.ts";
import { systemCases } from "../engines/system/cases.ts";
import { KINDS } from "../topics/kinds.ts";
import { GROUPS, TOPICS } from "../topics/registry.ts";

test("every topic is in exactly one menu group", () => {
  assert.deepEqual(GROUPS.flatMap((g) => g.slugs).sort(), TOPICS.map((t) => t.slug).sort());
});

test("every lab challenge has exactly one kind of problem", () => {
  const labs = {
    agents: agentCases, kubernetes: k8sCases, kafka: { challenges: [...kafkaCases.challenges, ...consumerCases.challenges] }, "llm-internals": llmCases, microservices: microCases,
    payments: paymentCases, rag: ragCases, "spring-boot": springCases, "java-concurrency": threadCases, "api-design": apiCases, production: prodCases, cloud: cloudCases, "low-level-design": designCases, databases: dbCases, "login-security": authCases, "system-design": systemCases, "llm-production": llmOpsCases,
  };
  assert.deepEqual(Object.keys(labs).sort(), TOPICS.map((t) => t.slug).sort());
  const all = Object.entries(labs).flatMap(([slug, l]) => l.challenges.map((c) => `${slug}/${c.id}`));
  const kinds = KINDS.flatMap((k) => Object.entries(k.items).flatMap(([slug, ids]) => ids.map((id) => `${slug}/${id}`)));
  assert.deepEqual(kinds.sort(), all.sort());
});

test("a kind and a topic never share a link on the Labs page", () => {
  assert.ok(!KINDS.some((k) => TOPICS.some((t) => t.slug === k.id)));
});
