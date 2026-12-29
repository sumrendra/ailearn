/**
 * Registry of the diagrams the step player can mount. Each entry says how to create the engine,
 * what its stats bar shows, and its legend. Engines are DOM-free, so this module runs on the server
 * too (for the first frame) and in the browser.
 */
import type { Engine, EngineOptions, Theme } from "@/engines/types";
import { FlowEngine, KEYS } from "@/engines/kafka/flow";
import { ReplicationEngine } from "@/engines/kafka/replication";
import { LlmEngine } from "@/engines/llm/generation";
import { ScalingEngine } from "@/engines/system/scaling";
import { EdgeScene } from "@/engines/system/edge-scene";
import { DataScene } from "@/engines/system/data-scene";
import { ZonesScene } from "@/engines/system/zones-scene";
import { K8sScene } from "@/engines/k8s/scene";
import { RagScene } from "@/engines/rag/scene";
import { AgentsScene, formatAgentOutcome } from "@/engines/agents/scene";
import { PaymentsScene } from "@/engines/payments/scene";
import { LiveScene, pctLabel } from "@/engines/micro/live-scene";
import { SagaScene } from "@/engines/micro/saga-scene";
import { LiveScene as SpringLiveScene } from "@/engines/spring/live-scene";
import { StoryScene } from "@/engines/spring/story-scene";
import { LookupScene } from "@/engines/db/lookup-scene";
import { GroupScene } from "@/engines/consumer/group-scene";
import { ConsumerStoryScene } from "@/engines/consumer/story-scene";
import { DbLiveScene } from "@/engines/db/live-scene";
import { DbStoryScene } from "@/engines/db/story-scene";
import { PoolScene } from "@/engines/threads/pool-scene";
import { RunScene } from "@/engines/threads/run-scene";
import { ThreadStoryScene } from "@/engines/threads/story-scene";
import { ProdScene } from "@/engines/prod/scene";
import { ApiCardsScene } from "@/engines/api/cards-scene";
import { PagesScene } from "@/engines/api/pages-scene";
import { ApiStoryScene } from "@/engines/api/story-scene";
import { CloudCardsScene } from "@/engines/cloud/cards-scene";
import { CostScene } from "@/engines/cloud/cost-scene";
import { CloudStoryScene } from "@/engines/cloud/story-scene";
import { CardsScene } from "@/engines/design/cards-scene";
import { PlanScene } from "@/engines/design/plan-scene";
import { DesignStoryScene } from "@/engines/design/story-scene";
import { CallScene } from "@/engines/llmops/call-scene";
import { CacheScene } from "@/engines/llmops/cache-scene";
import { EvalScene } from "@/engines/llmops/eval-scene";
import { LimitScene } from "@/engines/llmops/limit-scene";
import { PasswordScene } from "@/engines/auth/password-scene";
import { StayScene } from "@/engines/auth/stay-scene";
import { AuthStoryScene } from "@/engines/auth/story-scene";
import { TokenScene } from "@/engines/auth/token-scene";
import { LlmStoryScene } from "@/engines/llmops/story-scene";
import { big, fmtMs } from "@/engines/db/plan";
import type { SceneId, SceneState } from "@/topics/types";

export type AnyEngine = Engine<SceneState>;

export interface BarItem {
  label: string;
  value: string;
  tone?: "up" | "down" | "bad";
}

export interface SceneDef {
  create(options: EngineOptions): AnyEngine;
  /** Stats shown under the diagram. `state` is the last state passed to setState. */
  bar(engine: AnyEngine, state: SceneState): BarItem[];
  legend?: ReadonlyArray<{ label: string; color: string }>;
  /** Handle a click/tap inside the diagram (target = the clicked SVG element). */
  onPointer?(engine: AnyEngine, target: Element): void;
}

export const SCENES: Record<SceneId, SceneDef> = {
  "kafka-flow": {
    create: (o) => new FlowEngine(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as FlowEngine).metrics();
      const items: BarItem[] = [
        { label: "in", value: `${m.rate.toFixed(1)}/s` },
        { label: "capacity", value: `${m.capacity.toFixed(1)}/s` },
        { label: "lag", value: `${m.lag}${m.trend === "up" ? " ↑" : m.trend === "down" ? " ↓" : ""}`, tone: m.trend || undefined },
      ];
      if (m.redelivered) items.push({ label: "redelivered", value: String(m.redelivered), tone: "up" });
      return items;
    },
    legend: KEYS.map((k) => ({ label: k.k, color: k.c })),
  },
  "kafka-replication": {
    create: (o) => new ReplicationEngine(o) as unknown as AnyEngine,
    bar: (e, s) => {
      const st = (e as unknown as ReplicationEngine).stats;
      return [
        { label: "acks", value: String(s.acks ?? "all") },
        { label: "acknowledged", value: String(st.acked) },
        { label: "acked & lost", value: String(st.lost), tone: st.lost ? "bad" : undefined },
      ];
    },
  },
  "llm-generation": {
    create: (o) => new LlmEngine(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as LlmEngine).metrics();
      return [
        { label: "tokens", value: String(m.tokens) },
        { label: "temperature", value: m.temp.toFixed(1) },
        { label: "top-p", value: m.topP.toFixed(2) },
      ];
    },
    onPointer: (e, target) => {
      const row = target.closest("[data-row]");
      if (row) (e as unknown as LlmEngine).setAttention(Number(row.getAttribute("data-row")));
    },
  },
  "system-scaling": {
    create: (o) => new ScalingEngine(o) as unknown as AnyEngine,
    bar: (e, s) => {
      const m = (e as unknown as ScalingEngine).metrics();
      const items: BarItem[] = [
        { label: "traffic", value: `${Math.round(m.rps)}/s` },
        { label: "p50", value: `${m.p50} ms` },
        { label: "p99", value: `${m.p99} ms`, tone: m.p99 >= 1000 ? "bad" : m.p99 > 400 ? "up" : undefined },
        { label: "errors", value: `${(m.errorRate * 100).toFixed(m.errorRate > 0 && m.errorRate < 0.1 ? 1 : 0)}%`, tone: m.errorRate > 0.01 ? "bad" : undefined },
      ];
      if (s.slowWork) items.push({ label: "write p50", value: `${m.writeP50} ms`, tone: m.writeP50 > 200 ? "up" : undefined });
      items.push({ label: "cost", value: `$${m.costPerMonth.toLocaleString("en-US")}/mo` });
      return items;
    },
  },
  "k8s-cluster": {
    create: () => new K8sScene() as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as K8sScene).metrics();
      const items: BarItem[] = [
        { label: "desired", value: String(m.desired) },
        { label: "ready", value: String(m.ready), tone: m.ready < m.desired ? "up" : undefined },
      ];
      if (m.pending) items.push({ label: "pending", value: String(m.pending), tone: "up" });
      if (m.restarts) items.push({ label: "restarts", value: String(m.restarts), tone: "bad" });
      items.push({ label: "requests ok", value: `${(m.successRate * 100).toFixed(m.successRate >= 0.999 ? 0 : 1)}%`, tone: m.successRate < 0.99 ? "bad" : undefined });
      items.push({ label: "nodes ready", value: `${m.nodesReady}/${m.nodesTotal}`, tone: m.nodesReady < m.nodesTotal ? "bad" : undefined });
      return items;
    },
  },
  "rag-pipeline": {
    create: (o) => new RagScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as RagScene).metrics();
      const items: BarItem[] = [];
      if (m.goldRank != null) items.push({ label: "answer at rank", value: String(m.goldRank), tone: m.goldRank > m.k ? "bad" : undefined });
      items.push({ label: "top relevance", value: m.topRelevance.toFixed(2) });
      items.push({ label: "prompt", value: `${m.contextTokens} tok` });
      items.push({ label: "latency", value: `${m.latencyMs} ms` });
      items.push({ label: "per 1k", value: `$${m.costPer1k.toFixed(2)}` });
      return items;
    },
  },
  "payments-sequence": {
    create: (o) => new PaymentsScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as PaymentsScene).metrics();
      const outcome = m.outcome === "paid" ? "paid" : m.outcome === "refunded" ? "refunded" : m.outcome === "failed" ? "failed" : "in limbo";
      return [
        { label: "step", value: `${m.stepIndex}/${m.totalSteps}` },
        { label: "card charges", value: String(m.charges), tone: m.charges > 1 ? "bad" : undefined },
        { label: "outcome", value: m.stepIndex >= m.totalSteps ? outcome : "…", tone: m.stepIndex >= m.totalSteps && m.incidents ? "bad" : undefined },
        { label: "incidents", value: m.stepIndex >= m.totalSteps ? String(m.incidents) : "…", tone: m.stepIndex >= m.totalSteps && m.incidents ? "bad" : undefined },
      ];
    },
  },
  "system-edge": {
    create: (o) => new EdgeScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as EdgeScene).metrics();
      return [
        { label: "customers ok", value: pctLabel(m.ok), tone: m.ok < 0.97 ? "bad" : undefined },
        { label: "p99", value: `${m.p99} ms`, tone: m.p99 >= 500 ? "bad" : undefined },
        { label: "waiting", value: String(m.waiting), tone: m.waiting > 5 ? "bad" : undefined },
        ...(m.rejected ? [{ label: "turned away", value: pctLabel(m.rejected) }] : []),
      ];
    },
  },
  "system-data": {
    create: (o) => new DataScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as DataScene).metrics();
      if (m.mode === "keys") return [{ label: "keys moved", value: `${m.moved} of 60`, tone: m.moved > 24 ? "bad" : undefined }];
      return [
        { label: "step", value: `${m.stepIndex}/${m.totalSteps}` },
        { label: "result", value: m.verdict, tone: m.ok ? undefined : "bad" },
      ];
    },
  },
  "system-zones": {
    create: (o) => new ZonesScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as ZonesScene).metrics();
      if (m.layout) return [{ label: "open to the internet", value: "the load balancer only" }];
      return [
        { label: "traffic", value: `${Math.round(m.demand)}/s` },
        { label: "servers busy", value: m.capacity ? `${Math.round(m.busy * 100)}%` : "none up", tone: m.busy > 1 || !m.capacity ? "bad" : undefined },
        { label: "failing", value: pctLabel(m.failed), tone: m.failed > 0.01 ? "bad" : undefined },
      ];
    },
  },
  "micro-live": {
    create: (o) => new LiveScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as LiveScene).metrics();
      if (m.table)
        return [
          { label: "apps to deploy", value: m.layout === "monolith" ? "1" : "6" },
          { label: "databases", value: m.dbs === "shared" ? "1" : "6" },
        ];
      return [
        { label: "checkouts ok", value: pctLabel(m.checkoutOk), tone: m.checkoutOk < 0.9 ? "bad" : undefined },
        { label: "history ok", value: pctLabel(m.viewsOk), tone: m.viewsOk < 0.9 ? "bad" : undefined },
        { label: "threads", value: `${m.threads}/30`, tone: m.threads >= 30 ? "bad" : undefined },
        { label: "waiting", value: String(m.waiting), tone: m.waiting ? "bad" : undefined },
      ];
    },
  },
  "micro-saga": {
    create: (o) => new SagaScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as SagaScene).metrics();
      const done = m.stepIndex >= m.totalSteps;
      return [
        { label: "step", value: `${m.stepIndex}/${m.totalSteps}` },
        { label: "order", value: done ? m.status : "…", tone: done && m.incident ? "bad" : undefined },
        { label: "charged", value: done ? `${m.charges}×` : "…" },
        { label: "refunded", value: done ? `${m.refunds}×` : "…" },
        { label: "parcels", value: done ? String(m.shipments) : "…" },
      ];
    },
  },
  "spring-live": {
    create: (o) => new SpringLiveScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as SpringLiveScene).metrics();
      const ok: BarItem = { label: "requests ok", value: m.up ? pctLabel(m.ok) : "down", tone: !m.up || m.ok < 0.97 ? "bad" : undefined };
      if (m.view === "memory")
        return [
          ok,
          { label: "in use after GC", value: m.up ? `${Math.round(m.live)} of ${m.heap} MB` : "…", tone: m.live > 0.8 * m.heap ? "bad" : undefined },
          { label: "time in GC", value: pctLabel(m.gcShare), tone: m.gcShare > 0.15 ? "bad" : undefined },
        ];
      return [
        ok,
        { label: "threads", value: m.threadMax ? `${m.threads}/${m.threadMax}` : String(m.threads), tone: m.threadMax && m.threads >= m.threadMax ? "bad" : undefined },
        { label: "connections", value: `${m.conns}/${m.connMax}`, tone: m.connWait ? "bad" : undefined },
        { label: "wait for one", value: String(m.connWait), tone: m.connWait ? "bad" : undefined },
      ];
    },
  },
  "spring-story": {
    create: (o) => new StoryScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as StoryScene).metrics();
      const done = m.stepIndex >= m.totalSteps;
      return [
        { label: "step", value: `${m.stepIndex}/${m.totalSteps}` },
        { label: "result", value: done ? m.label : "…", tone: done && !m.ok ? "bad" : undefined },
      ];
    },
  },
  "db-lookup": {
    create: (o) => new LookupScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as LookupScene).metrics();
      const off = m.estimate.rows > 100 * m.estimate.est;
      return [
        { label: "plan", value: m.name },
        { label: "time", value: fmtMs(m.ms), tone: m.ms >= 50 && m.name !== "hash join" ? "bad" : undefined },
        { label: "pages read", value: big(m.pages) },
        { label: "rows looked at", value: big(m.looked) },
        { label: "sent", value: big(m.returned) },
        ...(off ? [{ label: "expected", value: big(m.estimate.est), tone: "bad" as const }] : []),
      ];
    },
  },
  "db-story": {
    create: (o) => new DbStoryScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as DbStoryScene).metrics();
      const done = m.stepIndex >= m.totalSteps;
      return [
        { label: "step", value: `${m.stepIndex}/${m.totalSteps}` },
        { label: "result", value: done ? m.label : "…", tone: done && !m.ok ? "bad" : undefined },
      ];
    },
  },
  "db-live": {
    create: (o) => new DbLiveScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as DbLiveScene).metrics();
      return [
        { label: "done in time", value: pctLabel(m.ok), tone: m.ok < 0.97 ? "bad" : undefined },
        { label: "cores in use", value: pctLabel(m.cpu), tone: m.cpu > 0.95 ? "bad" : undefined },
        { label: "sessions waiting", value: String(m.waiting), tone: m.waiting > 5 ? "bad" : undefined },
      ];
    },
  },
  "kafka-group": {
    create: (o) => new GroupScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as GroupScene).metrics();
      return [
        { label: "went well", value: pctLabel(m.ok), tone: m.ok < 0.97 ? "bad" : undefined },
        { label: "lag", value: m.lag.toLocaleString("en-US"), tone: m.lag > 1000 ? "bad" : undefined },
        { label: "instances working", value: `${m.working}/${m.instances}`, tone: m.working < m.instances / 2 && m.lag > 50 ? "bad" : undefined },
      ];
    },
  },
  "kafka-story": {
    create: (o) => new ConsumerStoryScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as ConsumerStoryScene).metrics();
      const done = m.stepIndex >= m.totalSteps;
      return [
        { label: "step", value: `${m.stepIndex}/${m.totalSteps}` },
        { label: "result", value: done ? m.label : "…", tone: done && !m.ok ? "bad" : undefined },
      ];
    },
  },
  "threads-run": {
    create: (o) => new RunScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as RunScene).metrics();
      return [
        { label: "step", value: `${m.step}/${m.steps}` },
        { label: "this order", value: m.done ? (m.ok ? "right" : "wrong") : "…", tone: m.done && !m.ok ? "bad" : undefined },
        { label: "wrong in", value: m.done ? `${m.broken} of 240 orders` : "…", tone: m.done && m.broken ? "bad" : undefined },
      ];
    },
  },
  "threads-pool": {
    create: (o) => new PoolScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as PoolScene).metrics();
      return [
        { label: "threads", value: String(m.threads) },
        { label: "waiting", value: String(m.queue), tone: m.queue > 100 ? "bad" : undefined },
        { label: "refused", value: String(m.rejected), tone: m.rejected ? "bad" : undefined },
      ];
    },
  },
  "threads-story": {
    create: (o) => new ThreadStoryScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as ThreadStoryScene).metrics();
      const done = m.stepIndex >= m.totalSteps;
      return [
        { label: "step", value: `${m.stepIndex}/${m.totalSteps}` },
        { label: "result", value: done ? m.label : "…", tone: done && !m.ok ? "bad" : undefined },
      ];
    },
  },
  prod: {
    create: (o) => new ProdScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as ProdScene).story();
      if (!m) return [];
      const done = m.stepIndex >= m.totalSteps;
      return [
        { label: "step", value: `${m.stepIndex}/${m.totalSteps}` },
        { label: "result", value: done ? m.label : "…", tone: done && !m.ok ? "bad" : undefined },
      ];
    },
  },
  "api-cards": { create: (o) => new ApiCardsScene(o) as unknown as AnyEngine, bar: () => [] },
  "api-pages": {
    create: (o) => new PagesScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as PagesScene).metrics();
      return [
        { label: "page", value: m.done ? "2" : "1" },
        { label: "rows read for it", value: String(m.read), tone: m.read > 4 ? "bad" : undefined },
        { label: "seen twice", value: String(m.twice), tone: m.twice ? "bad" : undefined },
      ];
    },
  },
  "api-story": {
    create: (o) => new ApiStoryScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as ApiStoryScene).metrics();
      const done = m.stepIndex >= m.totalSteps;
      return [
        { label: "step", value: `${m.stepIndex}/${m.totalSteps}` },
        { label: "result", value: done ? m.label : "…", tone: done && !m.ok ? "bad" : undefined },
      ];
    },
  },
  "cloud-cards": { create: (o) => new CloudCardsScene(o) as unknown as AnyEngine, bar: () => [] },
  "cloud-story": {
    create: (o) => new CloudStoryScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as CloudStoryScene).metrics();
      const done = m.stepIndex >= m.totalSteps;
      return [
        { label: "step", value: `${m.stepIndex}/${m.totalSteps}` },
        { label: "result", value: done ? m.label : "…", tone: done && !m.ok ? "bad" : undefined },
      ];
    },
  },
  "cloud-cost": {
    create: (o) => new CostScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as CostScene).metrics();
      return [
        { label: "requests/s", value: String(m.rate) },
        { label: "Lambda", value: `$${m.lambda}` },
        { label: "containers", value: `$${m.fargate}` },
      ];
    },
  },
  "design-plan": {
    create: (o) => new PlanScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as PlanScene).metrics();
      return [
        { label: "minute", value: String(m.minute) },
        { label: "steps done", value: `${m.done}/${m.of}` },
        { label: "it runs", value: m.runsAt !== null && m.minute >= m.runsAt ? `since minute ${m.runsAt}` : m.over ? "never" : "not yet", tone: m.over && m.runsAt === null ? "bad" : undefined },
      ];
    },
  },
  "design-cards": {
    create: (o) => new CardsScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as CardsScene).metrics();
      if (!m.wish) return [];
      return [
        { label: "old classes opened", value: m.settled ? String(m.opened) : "…", tone: m.settled && m.opened ? "bad" : undefined },
        { label: "new classes", value: m.settled ? String(m.added) : "…" },
      ];
    },
  },
  "design-story": {
    create: (o) => new DesignStoryScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as DesignStoryScene).metrics();
      const done = m.stepIndex >= m.totalSteps;
      return [
        { label: "step", value: `${m.stepIndex}/${m.totalSteps}` },
        { label: "result", value: done ? m.label : "…", tone: done && !m.ok ? "bad" : undefined },
      ];
    },
  },
  "llm-call": {
    create: (o) => new CallScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as CallScene).metrics();
      return [
        { label: "customer sees first words after", value: `${m.firstS.toFixed(1)} s`, tone: m.firstS > 5 ? "bad" : undefined },
        { label: "last word", value: `${m.lastS.toFixed(1)} s` },
        { label: "cost", value: `${m.cents.toFixed(2)}¢` },
      ];
    },
  },
  "llm-cache": {
    create: (o) => new CacheScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as CacheScene).metrics();
      if (m.mode === "prompt")
        return [
          { label: "tokens in the prompt", value: m.tokens.toLocaleString("en-US") },
          { label: "from the cache", value: m.done ? m.cached.toLocaleString("en-US") : "…", tone: m.done && !m.cached ? "bad" : undefined },
        ];
      return [
        { label: "most alike", value: `${Math.round(m.best * 100)}%` },
        { label: "needed", value: `${Math.round(m.threshold * 100)}%` },
      ];
    },
  },
  "llm-limit": {
    create: (o) => new LimitScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as LimitScene).metrics();
      return [
        { label: "second", value: String(Math.floor(m.t)) },
        { label: "answered", value: String(m.answered) },
        { label: "429s", value: String(m.rejected) },
        { label: "customers with an error", value: String(m.gaveUp), tone: m.gaveUp ? "bad" : undefined },
      ];
    },
  },
  "llm-eval": {
    create: (o) => new EvalScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as EvalScene).metrics();
      if (m.view === "set") return [{ label: "right", value: `${m.a} of 40` }];
      if (m.view === "compare")
        return [
          { label: "prompt 1", value: `${m.a} of 40` },
          { label: "prompt 2", value: `${m.b} of 40` },
        ];
      if (m.view === "judge") return [{ label: "choices that changed with the order", value: String(m.flips), tone: m.flips ? "bad" : undefined }];
      return [];
    },
  },
  "llm-story": {
    create: (o) => new LlmStoryScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as LlmStoryScene).metrics();
      const done = m.stepIndex >= m.totalSteps;
      return [
        { label: "step", value: `${m.stepIndex}/${m.totalSteps}` },
        { label: "result", value: done ? m.label : "…", tone: done && !m.ok ? "bad" : undefined },
      ];
    },
  },
  "auth-story": {
    create: (o) => new AuthStoryScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as AuthStoryScene).metrics();
      const done = m.stepIndex >= m.totalSteps;
      return [
        { label: "step", value: `${m.stepIndex}/${m.totalSteps}` },
        { label: "result", value: done ? m.label : "…", tone: done && !m.ok ? "bad" : undefined },
      ];
    },
  },
  "auth-password": {
    create: (o) => new PasswordScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as PasswordScene).metrics();
      return [{ label: "guesses for one password in a day", value: `about 10^${Math.round(m.guesses)}` }];
    },
  },
  "auth-token": {
    create: (o) => new TokenScene(o) as unknown as AnyEngine,
    bar: () => [],
  },
  "auth-stay": {
    create: (o) => new StayScene(o) as unknown as AnyEngine,
    bar: () => [],
  },
  "agents-trace": {
    create: (o) => new AgentsScene(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as AgentsScene).metrics();
      const done = m.stepIndex >= m.totalSteps;
      return [
        { label: "step", value: `${m.stepIndex}/${m.totalSteps}` },
        { label: "model turns", value: String(m.turns), tone: m.turns > 10 ? "bad" : undefined },
        { label: "cost", value: `${(m.cost * 100).toFixed(1)}¢`, tone: m.cost > 0.1 ? "bad" : undefined },
        { label: "outcome", value: done ? formatAgentOutcome(m.outcome) : "…", tone: done && m.outcome !== "solved" ? "bad" : undefined },
      ];
    },
  },
};

/** Light-theme colours, used for the server-rendered first frame (the browser repaints with the real theme). */
export const LIGHT_THEME: Theme = {
  ink: "#1a1c20", muted: "#676c75", line: "#e2e0d8", lane: "#efede6", surface: "#ffffff",
  accent: "#3451d1", accent2: "#c2410c", accentSoft: "#e9edfb", warn: "#c2410c", bad: "#b42318", ok: "#15803d",
};
