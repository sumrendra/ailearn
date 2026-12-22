import { formatKubectl } from "./kubectl.ts";
import type {
  AutoscalerConfig,
  AutoscalerView,
  ChallengeDef,
  ChallengeStatus,
  ClusterSnapshot,
  CreateDeploymentSpec,
  CreateHpaSpec,
  CreatePdbSpec,
  CreateServiceSpec,
  DeploymentRevisionView,
  DeploymentView,
  FlowEvent,
  HpaView,
  ImageSpec,
  KubectlContext,
  LabOptions,
  LastState,
  LogEvent,
  NodeSize,
  NodeStatus,
  NodeView,
  PdbView,
  PodPhase,
  PodStatus,
  PodTemplateSpec,
  PodView,
  ReplicaSetView,
  ResourceSpec,
  RolloutStrategy,
  ScenarioId,
  ServiceType,
  ServiceView,
} from "./types.ts";
import { formatYaml } from "./yaml.ts";

export type * from "./types.ts";

/** Compressed simulation timings vs real Kubernetes defaults. */
export const TIMING = Object.freeze({
  /** Delay before a Pending pod is placed by the scheduler (real: ~instant; sim: 0.5 s). */
  scheduleDelayS: 0.5,
  /** Time to pull an uncached image during ContainerCreating (sim: 2 s; 0 s if cached on node). */
  imagePullS: 2,
  /** Time from image pulled to container process running (sim: 1 s). */
  containerStartS: 1,
  /** Initial delay after container start before readiness probe passes (real: initialDelaySeconds; sim: 3 s). */
  readinessDelayS: 3,
  /** Graceful termination grace period for Terminating pods (real: 30 s; sim: 2 s). */
  terminationGraceS: 2,
  /** Missed heartbeat timeout before a dead node becomes NotReady (real: ~40 s; sim: 4 s). */
  nodeMonitorGraceS: 4,
  /** Time a NotReady node waits before pods are evicted (real: ~5 min; sim: 5 s). */
  podEvictionTimeoutS: 5,
  /** Base CrashLoopBackOff / ImagePullBackOff delay in seconds (real: 10 s; sim: 2 s). */
  crashLoopBackOffBaseS: 2,
  /** Maximum CrashLoopBackOff / ImagePullBackOff delay in seconds (real: 5 min; sim: 16 s). */
  crashLoopBackOffMaxS: 16,
  /** HPA evaluation interval (real: 15 s; sim: 3 s). */
  hpaSyncPeriodS: 3,
  /** HPA scale-down stabilization window (real: 5 min; sim: 12 s). */
  hpaScaleDownStabilizationS: 12,
  /** Cluster autoscaler node provisioning delay (real: minutes; sim: 8 s). */
  autoscalerProvisionS: 8,
  /** Time before missing image fails with ErrImagePull. */
  imagePullErrorS: 1.5,
  /** Duration error/OOMKilled state is displayed before backoff/restart. */
  errorHoldS: 0.5,
  /** Rolling window length for service traffic successRate. */
  trafficWindowS: 5,
  /** After a pod starts terminating, kube-proxy and load balancers keep sending it traffic this long, until they see the endpoint change (real: ~1–5 s; sim: 1.5 s). */
  endpointLagS: 1.5,
  /** A failing liveness probe restarts the container this long after it starts (real: initialDelaySeconds + failureThreshold × periodSeconds; sim: 4 s). */
  livenessKillS: 4,
  /** How long a startup probe tolerates a slow start before it gives up (real: failureThreshold × periodSeconds; sim: 30 s). */
  startupBudgetS: 30,
});

export const NODE_SIZES: Readonly<Record<NodeSize, { cpu: number; memory: number; cost: number }>> =
  Object.freeze({
    small: Object.freeze({ cpu: 2000, memory: 4096, cost: 40 }),
    medium: Object.freeze({ cpu: 4000, memory: 8192, cost: 80 }),
    large: Object.freeze({ cpu: 8000, memory: 16384, cost: 160 }),
  });

export const IMAGES: Readonly<Record<string, ImageSpec>> = Object.freeze({
  "web:1.0": Object.freeze({
    tag: "web:1.0",
    healthy: true,
    warmupS: 3,
    crashAfterS: null,
    leakMiPerS: 0,
    missing: false,
    description: "Healthy web server v1.0 (3 s startup warmup).",
  }),
  "web:1.1": Object.freeze({
    tag: "web:1.1",
    healthy: true,
    warmupS: 3,
    crashAfterS: null,
    leakMiPerS: 0,
    missing: false,
    description: "Healthy web server v1.1 (3 s startup warmup).",
  }),
  "web:2.0-bad": Object.freeze({
    tag: "web:2.0-bad",
    healthy: false,
    warmupS: 0,
    crashAfterS: 1.5,
    leakMiPerS: 0,
    missing: false,
    description: "Broken release: crashes 1.5 s after startup into CrashLoopBackOff.",
  }),
  "web:1.2-leak": Object.freeze({
    tag: "web:1.2-leak",
    healthy: true,
    warmupS: 3,
    crashAfterS: null,
    leakMiPerS: 40,
    missing: false,
    description: "Memory leak (~40 Mi/s): OOMKilled at memory limit or causes node eviction without one.",
  }),
  "web:1.0-typo": Object.freeze({
    tag: "web:1.0-typo",
    healthy: false,
    warmupS: 0,
    crashAfterS: null,
    leakMiPerS: 0,
    missing: true,
    description: "Non-existent image tag: fails with ErrImagePull -> ImagePullBackOff.",
  }),
  "worker:1.0": Object.freeze({
    tag: "worker:1.0",
    healthy: true,
    warmupS: 3,
    crashAfterS: null,
    leakMiPerS: 0,
    missing: false,
    description: "Healthy background worker.",
  }),
  "api:1.0": Object.freeze({
    tag: "api:1.0",
    healthy: true,
    warmupS: 3,
    crashAfterS: null,
    leakMiPerS: 0,
    missing: false,
    description: "Healthy backend API server.",
  }),
  "web:1.3-slow": Object.freeze({
    tag: "web:1.3-slow",
    healthy: true,
    warmupS: 9,
    crashAfterS: null,
    leakMiPerS: 0,
    missing: false,
    description: "Healthy, but takes ~9 s to start (a bigger cache to warm up).",
  }),
  "orders:1.0": Object.freeze({
    tag: "orders:1.0",
    healthy: true,
    warmupS: 9,
    crashAfterS: null,
    leakMiPerS: 0,
    missing: false,
    description: "Spring Boot orders service: healthy, but takes ~9 s to start (big context, cache warm-up).",
  }),
  "api:2.0": Object.freeze({
    tag: "api:2.0",
    healthy: true,
    warmupS: 3,
    crashAfterS: null,
    leakMiPerS: 0,
    missing: false,
    memoryMi: 640,
    description: "API v2.0 with an in-memory cache: steady at ~640 Mi (v1.0 used ~120 Mi).",
  }),
});

export const SCENARIOS: ReadonlyArray<{ id: ScenarioId; title: string }> = Object.freeze([
  Object.freeze({ id: "starter" as const, title: "Starter cluster (3 nodes + web)" }),
  Object.freeze({ id: "empty" as const, title: "Empty cluster (3 nodes)" }),
  Object.freeze({ id: "busy" as const, title: "Busy cluster (near capacity)" }),
]);

const SCENARIO_TITLES: Record<ScenarioId, string> = {
  starter: "Starter cluster (3 nodes + web)",
  empty: "Empty cluster (3 nodes)",
  busy: "Busy cluster (near capacity)",
};

export const CHALLENGES: ReadonlyArray<ChallengeDef> = Object.freeze([
  Object.freeze({
    id: "zero-downtime",
    title: "Zero-downtime rollout",
    goal: "Roll web out to web:1.1 without the success rate ever dropping below 99.5%.",
    hint: "Look at the deployment before you change the image. New pods take 3 s to warm up: who decides when they get traffic? And how many old pods may stop at once?",
    win: "Rolled out without dropping requests. A readiness probe keeps traffic off a pod until it can serve, and maxUnavailable: 0 keeps every old pod until its replacement is Ready.",
    instant: true,
    holdSeconds: 0,
  }),
  Object.freeze({
    id: "node-failure",
    title: "Survive a node failure",
    goal: "web runs a single replica. Get ready, then kill a node that runs a web pod, and keep success at 99% or more for 15 s afterwards.",
    hint: "With one replica, losing its node is a full outage until the pod is rescheduled. Run 2 or more replicas (the scheduler spreads them over nodes) and wait until they're Ready.",
    win: "Survived. The surviving replicas kept serving while the node controller marked the node NotReady, evicted its pod and the ReplicaSet replaced it elsewhere.",
    instant: false,
    holdSeconds: 15,
  }),
  Object.freeze({
    id: "bad-deploy",
    title: "Recover from a bad rollout",
    goal: "A rollout to web:2.0-bad is stuck. Get all 3 web replicas Ready on a working image within 30 s, without deleting the deployment.",
    hint: "Deployments keep their revision history. What does kubectl rollout undo do?",
    win: "Rolled back. The bad rollout stalled instead of replacing every pod, because new pods never became Ready, and rollout undo restored the previous template.",
    instant: true,
    holdSeconds: 0,
  }),
  Object.freeze({
    id: "fit-it",
    title: "Fit the pending workload",
    goal: "One deployment is stuck Pending in this busy cluster. Get every pod Running, with all 4 deployments at full replicas, on at most $160 a month of nodes.",
    hint: "Read the Pending pod's reason. analytics requests 2500m CPU, more than a small node has in total. Change the node shapes, or right-size the requests.",
    win: "Everything fits. A pod must fit on one node, so node shape matters as much as total capacity, and oversized requests strand capacity.",
    instant: true,
    holdSeconds: 0,
  }),
  Object.freeze({
    id: "spike",
    title: "Handle a 4× traffic spike",
    goal: "From 5 s, traffic to web quadruples to 240 req/s for 40 s. Keep success at 99% or more for 10 s during the spike, using at most 5 nodes.",
    hint: "The nodes only fit one more web pod. Something has to add pods as CPU rises (a HorizontalPodAutoscaler), and something has to add nodes for them (the cluster autoscaler, or a node you add).",
    win: "Spike absorbed. The HPA added pods as CPU rose, and the extra nodes gave them somewhere to run.",
    instant: false,
    holdSeconds: 10,
  }),
  Object.freeze({
    id: "drain-safely",
    title: "Drain a node safely",
    goal: "Drain a node for maintenance while web always keeps at least 2 Ready pods.",
    hint: "Draining evicts every pod on the node. A PodDisruptionBudget makes evictions wait while too few pods are Ready, but the drain can only finish if web has a spare replica.",
    win: "Drained safely. The PodDisruptionBudget held each eviction until a replacement was Ready elsewhere.",
    instant: true,
    holdSeconds: 0,
  }),
  Object.freeze({
    id: "no-endpoints",
    title: "Pods are Running, the Service fails",
    goal: "All 3 web pods are Running and Ready, yet every request through the web Service fails. Find out why and get success back to 99% or more for 10 s, without changing the web deployment.",
    hint: "A Service sends traffic only to Ready pods whose labels match its selector. Run kubectl get endpoints web, then compare kubectl describe svc web with the pods’ labels (kubectl describe pod).",
    win: "Fixed. The Service selected app=web-app, but the pods are labelled app=web, so it had no endpoints. When pods look healthy but a Service fails, check its endpoints first: empty endpoints mean a selector/label mismatch, or no pod passing its readiness probe. Fix the selector in place (kubectl set selector or patch): recreating a LoadBalancer Service can change its external IP.",
    instant: false,
    holdSeconds: 10,
  }),
  Object.freeze({
    id: "oom-kills",
    title: "Stop the OOMKills",
    goal: "Today’s releases left web and api restarting with OOMKilled. api must stay on api:2.0 (it ships a new cache). Get both to full replicas, all Ready, with memory limits still set, and no restarts for 20 s.",
    hint: "kubectl describe pod shows Last State: OOMKilled, exit code 137; kubectl top pods shows memory. Watch each one: does memory start above the limit, or climb until it hits it? The two need different fixes.",
    win: "Fixed, two different ways. api:2.0 simply needs ~640 Mi, so its request and limit had to grow to fit. web:1.2-leak grows ~40 Mi/s, so any limit only delays the next kill: roll it back and fix the leak. Exit code 137 means the kernel killed the process; look at memory over time before you raise a limit.",
    instant: false,
    holdSeconds: 20,
  }),
  Object.freeze({
    id: "graceful-shutdown",
    title: "Scale down without dropping requests",
    goal: "The spike is over. Scale web from 6 to 3 replicas and roll out web:1.1, with fewer than 0.5% of requests failing from your first change to the end.",
    hint: "Readiness is fine, yet every pod that stops takes some requests with it. When a pod starts terminating it leaves the endpoints, but kube-proxy and load balancers hear about that a moment later. What is the pod doing in that moment?",
    win: "No dropped requests. A preStop sleep keeps each old pod serving while the endpoint change spreads, and only then does it get SIGTERM. Readiness gets new pods in safely; preStop, graceful shutdown in the app and a terminationGracePeriodSeconds longer than both get old pods out safely. (The rollout that added the hook still dropped a few requests: the old pods didn’t have it yet.)",
    instant: true,
    holdSeconds: 0,
  }),
  Object.freeze({
    id: "slow-start",
    title: "A slow starter in a restart loop",
    goal: "orders is a Spring Boot service that needs about 9 s to start. Its pods keep restarting and never become Ready. Get all 3 Ready with success at 99% or more for 15 s, without removing the liveness probe.",
    hint: "Read the pod’s events: what kills the container, and how long after it starts? A liveness probe that starts checking before the app can answer kills it mid-startup. Kubernetes has a third kind of probe for exactly this phase.",
    win: "Fixed. The startup probe holds the liveness probe off until the app has started once, so a slow start is tolerated without making liveness slow to catch a hung app. In Spring Boot, point liveness at /actuator/health/liveness and readiness at /actuator/health/readiness.",
    instant: false,
    holdSeconds: 15,
  }),
]);

const K8S_ALPHABET = "bcdfghjklmnpqrstvwxz2456789";
const DNS_LABEL_RE = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const MAX_NODES = 20;
const MAX_REPLICAS = 50;
const MAX_EVENT_HISTORY = 200;
const BASE_CPU_MILLICORES = 20;
const CPU_PER_RPS_MILLICORES = 10;
const BASE_MEMORY_MI = 120;
const BASE_LATENCY_MS = 20;
const EPS = 1e-9;

function makePrng(seed = 0x12345678): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic 10-character Kubernetes-alphabet hash derived from a pod template. */
export function podTemplateHash(t: PodTemplateSpec): string {
  const canonical = JSON.stringify({
    image: t.image,
    reqCpu: t.requests.cpu,
    reqMem: t.requests.memory,
    limCpu: t.limits ? t.limits.cpu : null,
    limMem: t.limits ? t.limits.memory : null,
    probe: t.readinessProbe,
    ...(t.livenessProbe ? { live: true } : {}),
    ...(t.startupProbe ? { startup: true } : {}),
    ...((t.preStopS ?? 0) > 0 ? { preStop: t.preStopS } : {}),
  });
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
  }
  let out = "";
  let x = h1;
  let y = h2;
  for (let i = 0; i < 10; i++) {
    const val = i < 5 ? x : y;
    out += K8S_ALPHABET[val % K8S_ALPHABET.length];
    if (i < 5) x = Math.floor(x / K8S_ALPHABET.length) ^ (y >>> 3);
    else y = Math.floor(y / K8S_ALPHABET.length) ^ (x >>> 5);
  }
  return out;
}

function cloneResources(r: ResourceSpec): ResourceSpec {
  return { cpu: r.cpu, memory: r.memory };
}

function cloneTemplate(t: PodTemplateSpec): PodTemplateSpec {
  return {
    image: t.image,
    requests: cloneResources(t.requests),
    limits: t.limits ? cloneResources(t.limits) : null,
    readinessProbe: t.readinessProbe,
    livenessProbe: t.livenessProbe ?? false,
    startupProbe: t.startupProbe ?? false,
    preStopS: t.preStopS ?? 0,
  };
}

function templatesEqual(a: PodTemplateSpec, b: PodTemplateSpec): boolean {
  if (a.image !== b.image || a.readinessProbe !== b.readinessProbe) return false;
  if ((a.livenessProbe ?? false) !== (b.livenessProbe ?? false) || (a.startupProbe ?? false) !== (b.startupProbe ?? false)) return false;
  if ((a.preStopS ?? 0) !== (b.preStopS ?? 0)) return false;
  if (a.requests.cpu !== b.requests.cpu || a.requests.memory !== b.requests.memory) return false;
  if (a.limits === null && b.limits === null) return true;
  if (a.limits === null || b.limits === null) return false;
  return a.limits.cpu === b.limits.cpu && a.limits.memory === b.limits.memory;
}

function defaultStrategyFor(replicas: number): RolloutStrategy {
  return {
    maxSurge: Math.max(1, Math.ceil(replicas * 0.25)),
    maxUnavailable: Math.floor(replicas * 0.25),
  };
}

function sanitizeDnsName(raw: string): string {
  return (raw || "").trim().toLowerCase();
}

function compareNodeNames(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true });
}

interface NodeRecord {
  idNum: number;
  name: string;
  size: NodeSize;
  cost: number;
  allocatable: ResourceSpec;
  status: NodeStatus;
  alive: boolean;
  cordoned: boolean;
  draining: boolean;
  removeAfterDrain: boolean;
  cachedImages: string[];
  createdAt: number;
  killedAt: number | null;
  notReadyAt: number | null;
  evictedThisOutage: boolean;
  lastPdbWarnAt: number;
  nextPodIpSeq: number;
}

interface DeploymentRecord {
  name: string;
  replicas: number;
  template: PodTemplateSpec;
  strategy: RolloutStrategy;
  revision: number;
  history: DeploymentRevisionView[];
  createdAt: number;
}

interface ReplicaSetRecord {
  name: string;
  deployment: string;
  revision: number;
  template: PodTemplateSpec;
  desired: number;
  createdAt: number;
}

interface PodRecord {
  name: string;
  deployment: string;
  replicaSet: string;
  template: PodTemplateSpec;
  node: string | null;
  phase: PodPhase;
  status: PodStatus;
  ready: boolean;
  terminating: boolean;
  restarts: number;
  createdAt: number;
  startedAt: number | null;
  cpu: number;
  memory: number;
  reason: string | null;
  ip: string | null;
  pulling: boolean;
  starting: boolean;
  pullRemaining: number;
  startRemaining: number;
  termRemaining: number;
  errorHoldRemaining: number;
  backoffRemaining: number;
  backoffExponent: number;
  pullAttempt: number;
  oomCount: number;
  lastScheduleWarnAt: number;
  lastScheduleMsg: string | null;
  /** Why the container last terminated (shown by describe pod as Last State), or null if it never has. */
  lastState: LastState | null;
  /** When termination started, and whether the pod was serving then (it keeps getting traffic for endpointLagS). */
  terminatingAt: number;
  servedBeforeTerm: boolean;
  unhealthyEmitted: boolean;
}

interface ServiceRecord {
  name: string;
  selector: string;
  type: ServiceType;
  port: number;
  rps: number;
  clusterIp: string;
  externalIp: string | null;
  createdAt: number;
  served: number;
  failed: number;
  p50Ms: number;
  flowAcc: number;
  history: Array<{ t: number; ok: number; fail: number }>;
}

interface HpaRecord {
  name: string;
  deployment: string;
  min: number;
  max: number;
  targetCpu: number;
  createdAt: number;
  lastSyncAt: number;
  currentUtil: number | null;
  desiredReplicas: number;
  recommendations: Array<{ t: number; replicas: number }>;
}

interface PdbRecord {
  name: string;
  deployment: string;
  minAvailable: number;
  createdAt: number;
}

interface ChallengeTracker {
  rolloutStarted: boolean;
  minSuccessDuringRollout: number;
  killedWebNode: boolean;
  hadOutage: boolean;
  spikeStarted: boolean;
  spikeEnded: boolean;
  drainStarted: boolean;
  drainedNodeNames: Set<string>;
  drainedCompleted: boolean;
  minReadyWebDuringDrain: number;
  /** Deployment revision of web when a challenge started (no-endpoints must not change it). */
  startRevision: number;
  /** graceful-shutdown: served/failed counts of the web Service when the first tracked change happened. */
  shutdownBase: { served: number; failed: number } | null;
  /** graceful-shutdown: latched once too many requests failed, so waiting it out can’t dilute the ratio. */
  shutdownFailed: boolean;
}

/**
 * Deterministic, headless Kubernetes cluster simulation engine.
 * Models control-plane reconciliation (NodeLifecycle, Deployment, ReplicaSet, Scheduler,
 * Kubelet, HPA, Cluster Autoscaler, PDB-aware Drain) and Service traffic/metrics.
 */
export class K8sCluster {
  private readonly random: () => number;

  private t = 0;
  private nodes: NodeRecord[] = [];
  private deployments: DeploymentRecord[] = [];
  private replicaSets: ReplicaSetRecord[] = [];
  private pods: PodRecord[] = [];
  private services: ServiceRecord[] = [];
  private hpas: HpaRecord[] = [];
  private pdbs: PdbRecord[] = [];
  private autoscaler: AutoscalerConfig = { enabled: false, maxNodes: 6, nodeSize: "small" };
  private autoscalerUntil: number | null = null;

  private events: LogEvent[] = [];
  private eventHistory: LogEvent[] = [];
  private flows: FlowEvent[] = [];

  private nextNodeNum = 1;
  private nextSvcIpSeq = 10;
  private nextLbIpSeq = 10;

  private scenario: ScenarioId = "starter";
  private challenge: ChallengeDef | null = null;
  private won = false;
  private hold = 0;
  private done: Set<string> = new Set();
  private tracker: ChallengeTracker = this.freshTracker();

  constructor(options?: LabOptions) {
    this.random = options?.random ?? makePrng();
    this.load("starter");
  }

  load(scenario: ScenarioId): void {
    this.loadInternal(scenario, null);
  }

  startChallenge(id: string): void {
    const ch = CHALLENGES.find(c => c.id === id);
    if (!ch) return;
    this.loadInternal("starter", ch);
  }

  restartChallenge(): void {
    if (!this.challenge) return;
    this.loadInternal(this.scenario, this.challenge);
  }

  stopChallenge(): void {
    this.challenge = null;
    this.won = false;
    this.hold = 0;
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt < 0) return;
    if (dt === 0) {
      this.step(0);
      return;
    }
    let rem = dt;
    while (rem > EPS) {
      const slice = Math.min(rem, 0.1);
      this.step(slice);
      rem -= slice;
    }
  }

  private step(dt: number): void {
    this.t += dt;

    // 0. Challenge scripted events (e.g. spike)
    this.applyChallengeEvents();

    // 1. Node lifecycle
    this.reconcileNodes();

    // 2. Deployment controller
    this.reconcileDeployments();

    // 3. ReplicaSet controller
    this.reconcileReplicaSets();

    // 4. Scheduler
    this.reconcileScheduler();

    // 5. Kubelet per pod
    this.reconcileKubelet(dt);

    // 6. HPA & cluster autoscaler
    this.reconcileHpa();
    this.reconcileAutoscaler();

    // 7. Traffic, metrics, challenge check
    this.reconcileTraffic(dt);
    this.checkChallenge(dt);
  }

  // ------------------------------------------------------------------ Views

  snapshot(): ClusterSnapshot {
    const podViews = this.pods.map(p => this.toPodView(p));
    const podsByNode = new Map<string, PodView[]>();
    const unscheduledPods: PodView[] = [];
    for (const pv of podViews) {
      if (pv.node === null) {
        unscheduledPods.push(pv);
      } else {
        const list = podsByNode.get(pv.node);
        if (list) list.push(pv);
        else podsByNode.set(pv.node, [pv]);
      }
    }

    const nodes: NodeView[] = this.nodes.map(n => {
      const assigned = this.pods.filter(p => p.node === n.name);
      const reqCpu = assigned.reduce((a, p) => a + p.template.requests.cpu, 0);
      const reqMem = assigned.reduce((a, p) => a + p.template.requests.memory, 0);
      const usedCpu = assigned.reduce((a, p) => a + p.cpu, 0);
      const usedMem = assigned.reduce((a, p) => a + p.memory, 0);
      return {
        name: n.name,
        size: n.size,
        cost: n.cost,
        status: n.status,
        reachable: n.alive,
        cordoned: n.cordoned,
        draining: n.draining,
        cachedImages: [...n.cachedImages],
        allocatable: cloneResources(n.allocatable),
        requested: { cpu: reqCpu, memory: reqMem },
        used: { cpu: Math.round(usedCpu), memory: Math.round(usedMem) },
        age: Math.max(0, this.t - n.createdAt),
        pods: podsByNode.get(n.name) ?? [],
      };
    });

    const deployments = this.deployments.map(d => this.toDeploymentView(d));
    const services = this.services.map(s => this.toServiceView(s));
    const hpas = this.hpas.map(h => this.toHpaView(h));
    const pdbs = this.pdbs.map(p => this.toPdbView(p));

    const autoscaler: AutoscalerView = {
      enabled: this.autoscaler.enabled,
      maxNodes: this.autoscaler.maxNodes,
      nodeSize: this.autoscaler.nodeSize,
      provisioning: this.autoscalerUntil !== null,
      etaS: this.autoscalerUntil !== null ? Math.max(0, this.autoscalerUntil - this.t) : null,
    };

    const totalCost = this.nodes.reduce((a, n) => a + n.cost, 0);

    const c = this.challenge;
    const challenge: ChallengeStatus | null = c
      ? {
          id: c.id,
          title: c.title,
          goal: c.goal,
          hint: c.hint,
          win: c.win,
          instant: c.instant,
          holdSeconds: c.holdSeconds,
          won: this.won,
          hold: this.hold,
          failMsg: !this.won ? this.challengeFail(c.id) : null,
        }
      : null;

    return {
      t: this.t,
      nodes,
      unscheduledPods,
      deployments,
      services,
      hpas,
      pdbs,
      autoscaler,
      totalCost,
      challenge,
      completed: [...this.done],
    };
  }

  structureKey(): string {
    return JSON.stringify([
      this.nodes.map(n => [n.name, n.size, n.status, n.cordoned, n.draining]),
      this.deployments.map(d => [
        d.name,
        d.replicas,
        d.revision,
        d.template.image,
        d.template.readinessProbe,
        d.template.livenessProbe ?? false,
        d.template.startupProbe ?? false,
        d.template.preStopS ?? 0,
        d.template.requests.cpu,
        d.template.requests.memory,
        d.template.limits?.cpu ?? null,
        d.template.limits?.memory ?? null,
        d.strategy.maxSurge,
        d.strategy.maxUnavailable,
      ]),
      this.replicaSets.map(rs => [rs.name, rs.desired]),
      this.pods.map(p => [p.name, p.node, p.status, p.ready, p.terminating, p.restarts]),
      this.services.map(s => [s.name, s.selector, s.type, s.port, s.rps, this.endpointsFor(s.selector).map(e => e.name)]),
      this.hpas.map(h => [h.name, h.deployment, h.min, h.max, h.targetCpu]),
      this.pdbs.map(p => [p.name, p.deployment, p.minAvailable]),
      [this.autoscaler.enabled, this.autoscaler.maxNodes, this.autoscaler.nodeSize],
    ]);
  }

  drainEvents(): LogEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  drainFlows(): FlowEvent[] {
    const out = this.flows;
    this.flows = [];
    return out;
  }

  kubectl(command: string): string {
    return formatKubectl(this.buildKubectlContext(), command);
  }

  toYaml(kind: string, name: string): string {
    return formatYaml(
      {
        deployments: this.deployments.map(d => this.toDeploymentView(d)),
        services: this.services.map(s => this.toServiceView(s)),
        hpas: this.hpas.map(h => this.toHpaView(h)),
        pdbs: this.pdbs.map(p => this.toPdbView(p)),
        pods: this.pods.map(p => this.toPodView(p)),
      },
      kind,
      name,
    );
  }

  describe(): string {
    const totalNodes = this.nodes.length;
    const readyNodes = this.nodes.filter(n => n.status === "Ready").length;
    const notReadyNodes = totalNodes - readyNodes;
    const cordonedNodes = this.nodes.filter(n => n.cordoned).length;

    const nodeParts: string[] = [`${totalNodes} node${totalNodes === 1 ? "" : "s"}`];
    if (notReadyNodes > 0) nodeParts.push(`${notReadyNodes} NotReady`);
    if (cordonedNodes > 0) nodeParts.push(`${cordonedNodes} cordoned`);

    if (!this.deployments.length) {
      return `${nodeParts.join(" (")}${nodeParts.length > 1 ? ")" : ""}, no deployments.`;
    }

    const parts: string[] = [];
    const nodeSummary =
      nodeParts.length > 1 ? `${nodeParts[0]} (${nodeParts.slice(1).join(", ")})` : nodeParts[0];

    for (let i = 0; i < this.deployments.length; i++) {
      const d = this.deployments[i];
      const view = this.toDeploymentView(d);
      const prefix = i === 0 ? `${nodeSummary}, ` : "";
      let seg = `${prefix}${view.readyReplicas} of ${d.replicas} ${d.name} pods ready`;
      const activeOldPods = this.pods.some(
        p => p.deployment === d.name && p.replicaSet !== `${d.name}-${podTemplateHash(d.template)}`,
      );
      if (activeOldPods || view.updatedReplicas < d.replicas) {
        seg += `; rolling out ${d.template.image} (${view.updatedReplicas} of ${d.replicas} updated)`;
      }
      parts.push(seg);
    }

    const pendingPods = this.pods.filter(p => p.node === null && !p.terminating);
    if (pendingPods.length > 0) {
      const sampleReason = pendingPods.find(p => p.reason !== null)?.reason ?? "";
      let shortReason = "waiting to schedule";
      if (sampleReason.includes("Insufficient cpu")) shortReason = "not enough CPU";
      else if (sampleReason.includes("Insufficient memory")) shortReason = "not enough memory";
      else if (sampleReason.includes("unschedulable")) shortReason = "nodes cordoned";
      else if (sampleReason.includes("not-ready")) shortReason = "nodes NotReady";
      parts.push(`${pendingPods.length} pod${pendingPods.length === 1 ? "" : "s"} Pending: ${shortReason}`);
    }

    const brokenPods = this.pods.filter(
      p =>
        p.status === "CrashLoopBackOff" ||
        p.status === "ImagePullBackOff" ||
        p.status === "ErrImagePull" ||
        p.status === "OOMKilled",
    );
    if (brokenPods.length > 0) {
      parts.push(`${brokenPods.length} pod${brokenPods.length === 1 ? "" : "s"} in ${brokenPods[0].status}`);
    }

    return `${parts.join("; ")}.`;
  }

  // ------------------------------------------------------------------ Mutators

  addNode(size: NodeSize = "medium"): string | null {
    if (size !== "small" && size !== "medium" && size !== "large") {
      return `Invalid node size "${String(size)}". Choose small, medium, or large.`;
    }
    if (this.nodes.length >= MAX_NODES) {
      return `A ${MAX_NODES}-node limit keeps the lab responsive.`;
    }
    this.addNodeInternal(size, false);
    return null;
  }

  removeNode(name: string): string | null {
    const n = this.node(name);
    if (!n) return `Node ${name} does not exist.`;

    if (this.challenge?.id === "drain-safely") {
      this.tracker.drainStarted = true;
      if (this.pods.some(p => p.node === name && p.deployment === "web" && !p.terminating)) {
        this.tracker.drainedNodeNames.add(name);
      }
    }

    const podsOnNode = this.pods.filter(p => p.node === name);
    if (!podsOnNode.length) {
      this.nodes = this.nodes.filter(x => x.name !== name);
      if (this.tracker.drainedNodeNames.has(name)) {
        this.tracker.drainedCompleted = true;
      }
      this.emit("Node", name, "NodeRemoved", `Removed node ${name}.`, "info");
      return null;
    }

    n.cordoned = true;
    n.draining = true;
    n.removeAfterDrain = true;
    if (n.status === "NotReady") {
      for (const p of podsOnNode) {
        this.removePodImmediately(p);
      }
      this.nodes = this.nodes.filter(x => x.name !== name);
      if (this.tracker.drainedNodeNames.has(name)) {
        this.tracker.drainedCompleted = true;
      }
      this.emit("Node", name, "NodeRemoved", `Removed NotReady node ${name} and cleared its pods.`, "warn");
      return null;
    }

    this.emit("Node", name, "Draining", `Draining node ${name} before removal.`, "info");
    return null;
  }

  killNode(name: string): string | null {
    const n = this.node(name);
    if (!n) return `Node ${name} does not exist.`;
    if (!n.alive) return `Node ${name} is already unreachable.`;

    if (this.challenge?.id === "node-failure") {
      const hadWeb = this.pods.some(
        p => p.node === name && p.deployment === "web" && p.ready && !p.terminating,
      );
      if (hadWeb) {
        this.tracker.killedWebNode = true;
        const aliveWebReady = this.pods.some(p => {
          if (p.deployment !== "web" || !p.ready || p.terminating || p.node === null || p.node === name) {
            return false;
          }
          const other = this.node(p.node);
          return other !== undefined && other.alive && other.status === "Ready";
        });
        if (!aliveWebReady) {
          this.tracker.hadOutage = true;
        }
      }
    }

    n.alive = false;
    n.killedAt = this.t;
    n.evictedThisOutage = false;
    this.emit("Node", name, "NodeHeartbeatLost", `Node ${name} stopped sending heartbeats.`, "bad");
    return null;
  }

  restartNode(name: string): string | null {
    const n = this.node(name);
    if (!n) return `Node ${name} does not exist.`;
    if (n.alive) return `Node ${name} is already healthy.`;

    n.alive = true;
    n.status = "Ready";
    n.killedAt = null;
    n.notReadyAt = null;
    n.evictedThisOutage = false;

    for (const p of this.pods) {
      if (p.node !== name || p.terminating) continue;
      if (p.phase === "Running" && p.status === "Running") {
        if (!p.template.readinessProbe) {
          p.ready = true;
        } else if (p.startedAt !== null && this.t - p.startedAt >= this.readyAfterS(p) - EPS) {
          p.ready = true;
        }
      }
    }

    this.emit("Node", name, "NodeReady", `Node ${name} status is now: NodeReady.`, "ok");
    return null;
  }

  cordon(name: string): string | null {
    const n = this.node(name);
    if (!n) return `Node ${name} does not exist.`;
    if (n.cordoned) return null;
    n.cordoned = true;
    this.emit("Node", name, "SchedulingDisabled", `Node ${name} cordoned.`, "warn");
    return null;
  }

  uncordon(name: string): string | null {
    const n = this.node(name);
    if (!n) return `Node ${name} does not exist.`;
    n.cordoned = false;
    n.draining = false;
    n.removeAfterDrain = false;
    this.emit("Node", name, "NodeSchedulable", `Node ${name} uncordoned.`, "ok");
    return null;
  }

  drain(name: string): string | null {
    const n = this.node(name);
    if (!n) return `Node ${name} does not exist.`;

    if (this.challenge?.id === "drain-safely") {
      this.tracker.drainStarted = true;
      if (this.pods.some(p => p.node === name && p.deployment === "web" && !p.terminating)) {
        this.tracker.drainedNodeNames.add(name);
      }
    }

    n.cordoned = true;
    n.draining = true;
    this.emit("Node", name, "SchedulingDisabled", `Draining node ${name}: cordoned and evicting pods.`, "info");
    this.processNodeDrain(n);
    return null;
  }

  createDeployment(spec: CreateDeploymentSpec): string | null {
    return this.createDeploymentInternal(spec, false);
  }

  setImage(deployment: string, image: string): string | null {
    const d = this.deployment(deployment);
    if (!d) return `Deployment ${deployment} does not exist.`;
    const img = (image || "").trim();
    if (!img) return "Choose a container image.";
    if (d.template.image === img) return null;

    if (this.challenge?.id === "zero-downtime" && d.name === "web") {
      this.tracker.rolloutStarted = true;
    }

    this.pushRevision(d, { ...cloneTemplate(d.template), image: img });
    this.emit("Deployment", d.name, "ScalingReplicaSet", `Updated ${d.name} image to ${img} (revision ${d.revision}).`, "info");
    this.reconcileDeployments();
    this.reconcileReplicaSets();
    return null;
  }

  scale(deployment: string, n: number): string | null {
    const d = this.deployment(deployment);
    if (!d) return `Deployment ${deployment} does not exist.`;
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0 || n > MAX_REPLICAS) {
      return `Replicas must be an integer between 0 and ${MAX_REPLICAS}.`;
    }
    if (d.replicas === n) return null;
    const prev = d.replicas;
    d.replicas = n;
    this.emit(
      "Deployment",
      d.name,
      "ScalingReplicaSet",
      `Scaled deployment ${d.name} from ${prev} to ${n} replicas.`,
      "info",
    );
    this.reconcileDeployments();
    this.reconcileReplicaSets();
    return null;
  }

  setResources(deployment: string, requests: ResourceSpec, limits: ResourceSpec | null): string | null {
    const d = this.deployment(deployment);
    if (!d) return `Deployment ${deployment} does not exist.`;
    const err = this.validateResources(requests, limits);
    if (err) return err;

    const nextTemplate: PodTemplateSpec = {
      ...cloneTemplate(d.template),
      requests: cloneResources(requests),
      limits: limits ? cloneResources(limits) : null,
    };
    if (templatesEqual(d.template, nextTemplate)) return null;

    this.pushRevision(d, nextTemplate);
    this.emit(
      "Deployment",
      d.name,
      "ScalingReplicaSet",
      `Updated ${d.name} resources (requests ${requests.cpu}m/${requests.memory}Mi).`,
      "info",
    );
    this.reconcileDeployments();
    this.reconcileReplicaSets();
    return null;
  }

  setProbe(deployment: string, on: boolean): string | null {
    const d = this.deployment(deployment);
    if (!d) return `Deployment ${deployment} does not exist.`;
    if (d.template.readinessProbe === on) return null;

    if (this.challenge?.id === "zero-downtime" && d.name === "web") {
      this.tracker.rolloutStarted = true;
    }

    this.pushRevision(d, { ...cloneTemplate(d.template), readinessProbe: on });
    this.emit(
      "Deployment",
      d.name,
      "ScalingReplicaSet",
      `${on ? "Enabled" : "Disabled"} readinessProbe on ${d.name} (revision ${d.revision}).`,
      "info",
    );
    this.reconcileDeployments();
    this.reconcileReplicaSets();
    return null;
  }

  /** Liveness probe on/off: a template change, so it rolls out. */
  setLiveness(deployment: string, on: boolean): string | null {
    return this.changeTemplate(deployment, { livenessProbe: on }, `${on ? "Enabled" : "Disabled"} livenessProbe`);
  }

  /** Startup probe on/off: holds off liveness until the app has started once. */
  setStartupProbe(deployment: string, on: boolean): string | null {
    return this.changeTemplate(deployment, { startupProbe: on }, `${on ? "Enabled" : "Disabled"} startupProbe`);
  }

  /** preStop sleep in seconds (0 = none): the pod keeps serving that long after termination starts, before SIGTERM. */
  setPreStop(deployment: string, seconds: number): string | null {
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 30) return "preStop sleep must be between 0 and 30 seconds.";
    return this.changeTemplate(deployment, { preStopS: seconds }, seconds > 0 ? `Set preStop: sleep ${seconds}` : "Removed the preStop hook");
  }

  private changeTemplate(deployment: string, patch: Partial<PodTemplateSpec>, what: string): string | null {
    const d = this.deployment(deployment);
    if (!d) return `Deployment ${deployment} does not exist.`;
    const next: PodTemplateSpec = { ...cloneTemplate(d.template), ...patch };
    if (templatesEqual(d.template, next)) return null;
    this.pushRevision(d, next);
    this.emit("Deployment", d.name, "ScalingReplicaSet", `${what} on ${d.name} (revision ${d.revision}).`, "info");
    this.reconcileDeployments();
    this.reconcileReplicaSets();
    return null;
  }

  setStrategy(deployment: string, s: RolloutStrategy): string | null {
    const d = this.deployment(deployment);
    if (!d) return `Deployment ${deployment} does not exist.`;
    const err = this.validateStrategy(s, d.replicas);
    if (err) return err;
    d.strategy = { maxSurge: s.maxSurge, maxUnavailable: s.maxUnavailable };
    this.emit(
      "Deployment",
      d.name,
      "RolloutStrategyUpdated",
      `Updated ${d.name} strategy to maxSurge=${s.maxSurge}, maxUnavailable=${s.maxUnavailable}.`,
      "info",
    );
    return null;
  }

  rollback(deployment: string): string | null {
    const d = this.deployment(deployment);
    if (!d) return `Deployment ${deployment} does not exist.`;
    if (!d.history.length) {
      return `Deployment ${deployment} has no rollout history to roll back to.`;
    }
    const target = d.history[d.history.length - 1];
    const replaced = cloneTemplate(d.template);
    d.history.push({ revision: d.revision, template: replaced });
    d.revision += 1;
    d.template = cloneTemplate(target.template);

    this.emit(
      "Deployment",
      d.name,
      "DeploymentRollback",
      `Rolled back deployment ${d.name} to ${d.template.image} (revision ${d.revision}).`,
      "ok",
    );
    this.reconcileDeployments();
    this.reconcileReplicaSets();
    return null;
  }

  deleteDeployment(name: string): string | null {
    const d = this.deployment(name);
    if (!d) return `Deployment ${name} does not exist.`;
    this.deployments = this.deployments.filter(x => x.name !== name);
    this.replicaSets = this.replicaSets.filter(rs => rs.deployment !== name);
    this.pods = this.pods.filter(p => p.deployment !== name);
    this.emit("Deployment", name, "Deleted", `Deleted deployment ${name}.`, "warn");
    return null;
  }

  deletePod(name: string): string | null {
    const p = this.pods.find(x => x.name === name);
    if (!p) return `Pod ${name} does not exist.`;
    if (p.terminating) return `Pod ${name} is already terminating.`;
    this.beginPodTermination(p, `Deleting pod ${p.name}.`);
    return null;
  }

  createService(spec: CreateServiceSpec): string | null {
    return this.createServiceInternal(spec, false);
  }

  setTraffic(service: string, rps: number): string | null {
    const s = this.service(service);
    if (!s) return `Service ${service} does not exist.`;
    if (!Number.isFinite(rps) || rps < 0) {
      return "Traffic rate (rps) must be 0 or greater.";
    }
    s.rps = rps;
    this.emit("Service", s.name, "TrafficUpdated", `Service ${s.name} traffic set to ${rps} req/s.`, "info");
    return null;
  }

  /** Points a Service at pods labelled app=<selector> (kubectl set selector / patch); keeps its IPs. */
  setSelector(service: string, selector: string): string | null {
    const s = this.service(service);
    if (!s) return `Service ${service} does not exist.`;
    const sel = sanitizeDnsName(selector.replace(/^app=/, ""));
    if (!DNS_LABEL_RE.test(sel)) return "Give a selector like app=web.";
    if (s.selector === sel) return null;
    s.selector = sel;
    const n = this.endpointsFor(sel).length;
    this.emit("Service", s.name, "SelectorUpdated", `Service ${s.name} now selects app=${sel} (${n} Ready endpoint${n === 1 ? "" : "s"}).`, n ? "ok" : "warn");
    return null;
  }

  deleteService(name: string): string | null {
    if (!this.service(name)) return `Service ${name} does not exist.`;
    this.services = this.services.filter(s => s.name !== name);
    this.emit("Service", name, "Deleted", `Deleted service ${name}.`, "warn");
    return null;
  }

  createHpa(spec: CreateHpaSpec): string | null {
    const deployName = sanitizeDnsName(spec.deployment);
    const d = this.deployment(deployName);
    if (!d) return `Target deployment ${spec.deployment} does not exist.`;

    const name = sanitizeDnsName(spec.name ?? deployName);
    if (!DNS_LABEL_RE.test(name)) {
      return "Give the HPA a valid lowercase Kubernetes name.";
    }
    if (this.hpas.some(h => h.name === name || h.deployment === deployName)) {
      return `An HPA for deployment ${deployName} already exists.`;
    }
    if (!Number.isInteger(spec.min) || spec.min < 1 || spec.min > MAX_REPLICAS) {
      return `min replicas must be an integer between 1 and ${MAX_REPLICAS}.`;
    }
    if (!Number.isInteger(spec.max) || spec.max < spec.min || spec.max > MAX_REPLICAS) {
      return `max replicas must be an integer between ${spec.min} and ${MAX_REPLICAS}.`;
    }
    if (!Number.isFinite(spec.targetCpu) || spec.targetCpu < 1 || spec.targetCpu > 500) {
      return "targetCpu must be between 1% and 500%.";
    }

    this.hpas.push({
      name,
      deployment: deployName,
      min: spec.min,
      max: spec.max,
      targetCpu: Math.round(spec.targetCpu),
      createdAt: this.t,
      lastSyncAt: this.t - TIMING.hpaSyncPeriodS + 0.1,
      currentUtil: null,
      desiredReplicas: d.replicas,
      recommendations: [],
    });
    this.emit(
      "HorizontalPodAutoscaler",
      name,
      "Created",
      `Created HPA ${name} targeting Deployment/${deployName} (min=${spec.min}, max=${spec.max}, target=${Math.round(spec.targetCpu)}%).`,
      "ok",
    );
    return null;
  }

  deleteHpa(nameOrDeployment: string): string | null {
    const h = this.hpas.find(x => x.name === nameOrDeployment || x.deployment === nameOrDeployment);
    if (!h) return `HPA ${nameOrDeployment} does not exist.`;
    this.hpas = this.hpas.filter(x => x !== h);
    this.emit("HorizontalPodAutoscaler", h.name, "Deleted", `Deleted HPA ${h.name}.`, "warn");
    return null;
  }

  createPdb(spec: CreatePdbSpec): string | null {
    const target = sanitizeDnsName(spec.deployment ?? spec.selector ?? "");
    if (!target) return "Specify a target deployment selector for the PodDisruptionBudget.";
    const name = sanitizeDnsName(spec.name ?? `${target}-pdb`);
    if (!DNS_LABEL_RE.test(name)) {
      return "Give the PodDisruptionBudget a valid lowercase Kubernetes name.";
    }
    if (this.pdbs.some(p => p.name === name)) {
      return `A PodDisruptionBudget named ${name} already exists.`;
    }
    if (!Number.isInteger(spec.minAvailable) || spec.minAvailable < 0 || spec.minAvailable > MAX_REPLICAS) {
      return `minAvailable must be an integer between 0 and ${MAX_REPLICAS}.`;
    }

    this.pdbs.push({
      name,
      deployment: target,
      minAvailable: spec.minAvailable,
      createdAt: this.t,
    });
    this.emit(
      "PodDisruptionBudget",
      name,
      "Created",
      `Created PodDisruptionBudget ${name} for app=${target} (minAvailable=${spec.minAvailable}).`,
      "ok",
    );
    return null;
  }

  deletePdb(nameOrDeployment: string): string | null {
    const p = this.pdbs.find(x => x.name === nameOrDeployment || x.deployment === nameOrDeployment);
    if (!p) return `PodDisruptionBudget ${nameOrDeployment} does not exist.`;
    this.pdbs = this.pdbs.filter(x => x !== p);
    this.emit("PodDisruptionBudget", p.name, "Deleted", `Deleted PodDisruptionBudget ${p.name}.`, "warn");
    return null;
  }

  setAutoscaler(cfg: Partial<AutoscalerConfig>): string | null {
    const nextEnabled = cfg.enabled ?? this.autoscaler.enabled;
    const nextMax = cfg.maxNodes ?? this.autoscaler.maxNodes;
    const nextSize = cfg.nodeSize ?? this.autoscaler.nodeSize;

    if (!Number.isInteger(nextMax) || nextMax < 1 || nextMax > MAX_NODES) {
      return `maxNodes must be an integer between 1 and ${MAX_NODES}.`;
    }
    if (nextSize !== "small" && nextSize !== "medium" && nextSize !== "large") {
      return `Invalid nodeSize "${String(nextSize)}". Choose small, medium, or large.`;
    }

    this.autoscaler = { enabled: nextEnabled, maxNodes: nextMax, nodeSize: nextSize };
    if (!nextEnabled) {
      this.autoscalerUntil = null;
    }
    this.emit(
      "Cluster",
      "cluster-autoscaler",
      "ConfigUpdated",
      `Cluster autoscaler ${nextEnabled ? `enabled (maxNodes=${nextMax}, size=${nextSize})` : "disabled"}.`,
      "info",
    );
    return null;
  }

  // ------------------------------------------------------------------ Reconciliation loops

  private reconcileNodes(): void {
    for (const n of [...this.nodes]) {
      if (!n.alive && n.killedAt !== null) {
        if (n.status === "Ready" && this.t - n.killedAt >= TIMING.nodeMonitorGraceS - EPS) {
          n.status = "NotReady";
          n.notReadyAt = this.t;
          for (const p of this.pods) {
            if (p.node === n.name && !p.terminating) {
              p.ready = false;
              p.reason = "NodeLost";
            }
          }
          this.emit(
            "Node",
            n.name,
            "NodeNotReady",
            `Node ${n.name} status is now: NodeNotReady (missed heartbeat for ${TIMING.nodeMonitorGraceS}s).`,
            "bad",
          );
        }

        if (
          n.status === "NotReady" &&
          !n.evictedThisOutage &&
          n.notReadyAt !== null &&
          this.t - n.notReadyAt >= TIMING.podEvictionTimeoutS - EPS
        ) {
          n.evictedThisOutage = true;
          const nodePods = this.pods.filter(p => p.node === n.name);
          for (const p of nodePods) {
            this.removePodImmediately(p);
            this.emit(
              "Pod",
              p.name,
              "NodeNotReady",
              `Pod ${p.name} evicted from NotReady node ${n.name}; ReplicaSet will reschedule it.`,
              "warn",
            );
          }
        }
      }

      if (n.draining && n.status === "Ready" && n.alive) {
        this.processNodeDrain(n);
      }
    }
  }

  private processNodeDrain(n: NodeRecord): void {
    const activePods = this.pods.filter(p => p.node === n.name && !p.terminating);
    for (const p of activePods) {
      if (this.canEvictPod(p)) {
        this.beginPodTermination(p, `Evicting pod ${p.name} from ${n.name}.`, "Evicting");
      } else if (this.t - n.lastPdbWarnAt >= 2 - EPS) {
        n.lastPdbWarnAt = this.t;
        this.emit(
          "Pod",
          p.name,
          "EvictionBlocked",
          "Cannot evict pod as it would violate the pod's disruption budget.",
          "warn",
        );
      }
    }

    const remaining = this.pods.filter(p => p.node === n.name);
    if (!remaining.length) {
      n.draining = false;
      if (this.tracker.drainedNodeNames.has(n.name)) {
        this.tracker.drainedCompleted = true;
      }
      if (n.removeAfterDrain) {
        this.nodes = this.nodes.filter(x => x.name !== n.name);
        this.emit("Node", n.name, "NodeRemoved", `Node ${n.name} drained and removed.`, "ok");
      } else {
        this.emit("Node", n.name, "NodeDrained", `Node ${n.name} drained.`, "ok");
      }
    }
  }

  private canEvictPod(p: PodRecord): boolean {
    if (!p.ready) return true;
    const matchingPdbs = this.pdbs.filter(pdb => pdb.deployment === p.deployment);
    if (!matchingPdbs.length) return true;

    const currentHealthy = this.pods.filter(
      x => x.deployment === p.deployment && !x.terminating && x.ready,
    ).length;

    for (const pdb of matchingPdbs) {
      if (currentHealthy - 1 < pdb.minAvailable) {
        return false;
      }
    }
    return true;
  }

  private reconcileDeployments(): void {
    for (const d of this.deployments) {
      const targetRsName = `${d.name}-${podTemplateHash(d.template)}`;
      let newRS = this.replicaSets.find(rs => rs.name === targetRsName && rs.deployment === d.name);
      if (!newRS) {
        newRS = {
          name: targetRsName,
          deployment: d.name,
          revision: d.revision,
          template: cloneTemplate(d.template),
          desired: 0,
          createdAt: this.t,
        };
        this.replicaSets.push(newRS);
      } else {
        newRS.revision = d.revision;
      }

      const oldRSs = this.replicaSets
        .filter(rs => rs.deployment === d.name && rs !== newRS)
        .sort((a, b) => a.revision - b.revision);

      const oldHasActivity = oldRSs.some(
        rs => rs.desired > 0 || this.pods.some(p => p.replicaSet === rs.name),
      );

      if (!oldHasActivity) {
        newRS.desired = d.replicas;
        continue;
      }

      // Rolling update
      const R = d.replicas;
      const S =
        d.strategy.maxSurge === 0 && d.strategy.maxUnavailable === 0 && R > 0
          ? 1
          : d.strategy.maxSurge;
      const U = d.strategy.maxUnavailable;
      const maxTotal = R + S;
      const minAvailable = Math.max(0, R - U);

      // Like the real Deployment controller, terminating pods do not count towards maxSurge or the total
      const allDeployPods = this.pods.filter(p => p.deployment === d.name && !p.terminating);
      let totalReady = allDeployPods.filter(p => !p.terminating && p.ready).length;

      // 1. Scale down old ReplicaSets without violating minAvailable
      for (const oldRS of oldRSs) {
        if (oldRS.desired <= 0) continue;
        const oldActive = this.pods.filter(p => p.replicaSet === oldRS.name && !p.terminating);
        const unreadyActive = oldActive.filter(p => !p.ready).length;
        const readyActive = oldActive.length - unreadyActive;

        // Unready old pods don't contribute to Ready count, so scaling them down preserves minAvailable.
        let canDrop = 0;
        const sumDesired =
          newRS.desired + oldRSs.reduce((sum, r) => sum + r.desired, 0);

        if (unreadyActive > 0 && (sumDesired > R || allDeployPods.length >= maxTotal || newRS.desired < R)) {
          canDrop += unreadyActive;
        }
        const readySurplus = Math.max(0, totalReady - minAvailable);
        const readyDrop = Math.min(readyActive, readySurplus);
        canDrop += readyDrop;

        // Also handle scale-down of Deployment replicas while rolling out
        if (R === 0) {
          canDrop = oldRS.desired;
        }

        const actualDrop = Math.min(oldRS.desired, canDrop);
        if (actualDrop > 0) {
          oldRS.desired -= actualDrop;
          totalReady -= Math.min(readyDrop, actualDrop);
        }
      }

      // 2. If R shrunk below newRS.desired, cap newRS.desired
      if (newRS.desired > R) {
        newRS.desired = R;
      }

      // 3. Scale up newRS within maxTotal = R + S
      // a deleted pod still belongs to its ReplicaSet, which will replace it: its place isn't free
      const projectedTotal = Math.max(allDeployPods.length, newRS.desired + oldRSs.reduce((sum, r) => sum + r.desired, 0));
      if (newRS.desired < R && projectedTotal < maxTotal) {
        const up = Math.min(R - newRS.desired, maxTotal - projectedTotal);
        if (up > 0) {
          newRS.desired += up;
        }
      }
    }
  }

  private reconcileReplicaSets(): void {
    for (const rs of this.replicaSets) {
      const active = this.pods.filter(p => p.replicaSet === rs.name && !p.terminating);
      if (active.length < rs.desired) {
        const diff = rs.desired - active.length;
        for (let i = 0; i < diff; i++) {
          const pod = this.spawnPod(rs);
          this.emit(
            "ReplicaSet",
            rs.name,
            "SuccessfulCreate",
            `Created pod: ${pod.name}`,
            "info",
          );
        }
      } else if (active.length > rs.desired) {
        const excess = active.length - rs.desired;
        const ranked = [...active].sort((a, b) => this.compareDeletionPriority(a, b));
        for (let i = 0; i < excess; i++) {
          const victim = ranked[i];
          this.beginPodTermination(victim, `Scaled down replica set ${rs.name}: deleting pod ${victim.name}.`);
          this.emit(
            "ReplicaSet",
            rs.name,
            "SuccessfulDelete",
            `Deleted pod: ${victim.name}`,
            "info",
          );
        }
      }
    }
  }

  private compareDeletionPriority(a: PodRecord, b: PodRecord): number {
    // 1. Unscheduled/Pending first
    const aUnsched = a.node === null ? 0 : 1;
    const bUnsched = b.node === null ? 0 : 1;
    if (aUnsched !== bUnsched) return aUnsched - bUnsched;

    // 2. Non-Running phase first
    const aRunning = a.phase === "Running" ? 1 : 0;
    const bRunning = b.phase === "Running" ? 1 : 0;
    if (aRunning !== bRunning) return aRunning - bRunning;

    // 3. Not-Ready before Ready
    const aReady = a.ready ? 1 : 0;
    const bReady = b.ready ? 1 : 0;
    if (aReady !== bReady) return aReady - bReady;

    // 4. Newest first (highest createdAt deleted first)
    if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
    return b.name.localeCompare(a.name);
  }

  private reconcileScheduler(): void {
    const pending = this.pods
      .filter(p => p.node === null && !p.terminating && this.t - p.createdAt >= TIMING.scheduleDelayS - EPS)
      .sort((a, b) => a.createdAt - b.createdAt);

    for (const p of pending) {
      let notReadyCount = 0;
      let cordonedCount = 0;
      let cpuCount = 0;
      let memCount = 0;
      const candidates: Array<{ node: NodeRecord; score: number }> = [];

      for (const n of this.nodes) {
        if (n.status !== "Ready") {
          notReadyCount++;
          continue;
        }
        if (n.cordoned) {
          cordonedCount++;
          continue;
        }
        const assigned = this.pods.filter(x => x.node === n.name);
        const usedReqCpu = assigned.reduce((acc, x) => acc + x.template.requests.cpu, 0);
        const usedReqMem = assigned.reduce((acc, x) => acc + x.template.requests.memory, 0);

        const fitsCpu = usedReqCpu + p.template.requests.cpu <= n.allocatable.cpu;
        const fitsMem = usedReqMem + p.template.requests.memory <= n.allocatable.memory;
        if (!fitsCpu) cpuCount++;
        if (!fitsMem) memCount++;
        if (!fitsCpu || !fitsMem) continue;

        const freeCpuFrac = (n.allocatable.cpu - (usedReqCpu + p.template.requests.cpu)) / n.allocatable.cpu;
        const freeMemFrac = (n.allocatable.memory - (usedReqMem + p.template.requests.memory)) / n.allocatable.memory;
        const leastAllocated = (freeCpuFrac + freeMemFrac) / 2;
        const sameDeployCount = assigned.filter(x => x.deployment === p.deployment && !x.terminating).length;
        const sameRsCount = assigned.filter(x => x.replicaSet === p.replicaSet && !x.terminating).length;
        const score = -sameDeployCount * 10 - sameRsCount * 2 + leastAllocated;
        candidates.push({ node: n, score });
      }

      if (!candidates.length) {
        const totalNodes = this.nodes.length;
        const reasons: string[] = [];
        if (notReadyCount > 0) {
          reasons.push(`${notReadyCount} node(s) had untolerated taint {node.kubernetes.io/not-ready: }`);
        }
        if (cordonedCount > 0) {
          reasons.push(`${cordonedCount} node(s) were unschedulable`);
        }
        if (cpuCount > 0) {
          reasons.push(`${cpuCount} Insufficient cpu`);
        }
        if (memCount > 0) {
          reasons.push(`${memCount} Insufficient memory`);
        }
        const msg =
          totalNodes === 0
            ? "0/0 nodes are available: no nodes available."
            : `0/${totalNodes} nodes are available: ${reasons.join(", ")}.`;

        p.reason = msg;
        if (msg !== p.lastScheduleMsg || this.t - p.lastScheduleWarnAt >= 5 - EPS) {
          p.lastScheduleMsg = msg;
          p.lastScheduleWarnAt = this.t;
          this.emit("Pod", p.name, "FailedScheduling", msg, "warn");
        }
        continue;
      }

      candidates.sort((a, b) => {
        if (Math.abs(b.score - a.score) > 1e-9) return b.score - a.score;
        return compareNodeNames(a.node.name, b.node.name);
      });

      const best = candidates[0].node;
      p.node = best.name;
      p.ip = `10.244.${best.idNum}.${best.nextPodIpSeq++}`;
      p.reason = null;
      p.status = "ContainerCreating";
      p.pulling = true;

      this.emit(
        "Pod",
        p.name,
        "Scheduled",
        `Successfully assigned default/${p.name} to ${best.name}`,
        "info",
      );

      if (best.cachedImages.includes(p.template.image)) {
        p.pullRemaining = 0;
        p.pulling = false;
        p.starting = true;
        p.startRemaining = TIMING.containerStartS;
        this.emit(
          "Pod",
          p.name,
          "Pulled",
          `Container image "${p.template.image}" already present on machine`,
          "info",
        );
        this.emit("Pod", p.name, "Created", `Created container ${p.deployment}`, "info");
      } else {
        p.pullRemaining = TIMING.imagePullS;
        this.emit("Pod", p.name, "Pulling", `Pulling image "${p.template.image}"`, "info");
      }
    }
  }

  private reconcileKubelet(dt: number): void {
    const aliveNodes = new Set(this.nodes.filter(n => n.alive && n.status === "Ready").map(n => n.name));
    const toRemove: PodRecord[] = [];

    for (const p of this.pods) {
      if (p.node === null) continue;
      const n = this.node(p.node);
      if (!n || !aliveNodes.has(n.name)) continue;

      if (p.terminating) {
        p.status = "Terminating";
        p.ready = false;
        p.termRemaining -= dt;
        if (p.termRemaining <= EPS) {
          toRemove.push(p);
        }
        continue;
      }

      const imgSpec = IMAGES[p.template.image];
      const isMissing = imgSpec ? imgSpec.missing : true;

      if (p.status === "ContainerCreating") {
        if (p.pulling) {
          if (isMissing) {
            p.pullRemaining -= dt;
            if (p.pullRemaining <= TIMING.imagePullS - TIMING.imagePullErrorS + EPS) {
              p.pulling = false;
              p.status = "ErrImagePull";
              p.errorHoldRemaining = TIMING.errorHoldS;
              p.pullAttempt += 1;
              p.reason = `Failed to pull image "${p.template.image}": not found`;
              this.emit(
                "Pod",
                p.name,
                "Failed",
                `Failed to pull image "${p.template.image}": rpc error: code = NotFound desc = failed to pull and unpack image "${p.template.image}": not found`,
                "bad",
              );
            }
          } else {
            p.pullRemaining -= dt;
            if (p.pullRemaining <= EPS) {
              p.pulling = false;
              if (!n.cachedImages.includes(p.template.image)) {
                n.cachedImages.push(p.template.image);
              }
              this.emit("Pod", p.name, "Pulled", `Successfully pulled image "${p.template.image}"`, "info");
              this.emit("Pod", p.name, "Created", `Created container ${p.deployment}`, "info");
              p.starting = true;
              p.startRemaining = TIMING.containerStartS;
            }
          }
        } else if (p.starting) {
          p.startRemaining -= dt;
          if (p.startRemaining <= EPS) {
            p.starting = false;
            p.phase = "Running";
            p.status = "Running";
            p.startedAt = this.t;
            p.cpu = BASE_CPU_MILLICORES;
            p.memory = imgSpec?.memoryMi ?? BASE_MEMORY_MI;
            p.reason = null;
            p.unhealthyEmitted = false;
            p.ready = !p.template.readinessProbe;
            this.emit("Pod", p.name, "Started", `Started container ${p.deployment}`, "ok");
          }
        }
        continue;
      }

      if (p.status === "ErrImagePull") {
        p.errorHoldRemaining -= dt;
        if (p.errorHoldRemaining <= EPS) {
          const delay = Math.min(
            TIMING.crashLoopBackOffMaxS,
            TIMING.crashLoopBackOffBaseS * Math.pow(2, p.pullAttempt - 1),
          );
          p.status = "ImagePullBackOff";
          p.backoffRemaining = delay;
          this.emit(
            "Pod",
            p.name,
            "BackOff",
            `Back-off pulling image "${p.template.image}"`,
            "warn",
          );
        }
        continue;
      }

      if (p.status === "ImagePullBackOff") {
        p.backoffRemaining -= dt;
        if (p.backoffRemaining <= EPS) {
          p.status = "ContainerCreating";
          p.pulling = true;
          p.pullRemaining = TIMING.imagePullS;
          this.emit("Pod", p.name, "Pulling", `Pulling image "${p.template.image}"`, "info");
        }
        continue;
      }

      if (p.status === "Error" || p.status === "OOMKilled") {
        p.errorHoldRemaining -= dt;
        if (p.errorHoldRemaining <= EPS) {
          if (p.status === "OOMKilled" && p.oomCount === 1) {
            p.status = "ContainerCreating";
            p.starting = true;
            p.startRemaining = TIMING.containerStartS;
            this.emit("Pod", p.name, "Created", `Created container ${p.deployment}`, "info");
          } else {
            const delay = Math.min(
              TIMING.crashLoopBackOffMaxS,
              TIMING.crashLoopBackOffBaseS * Math.pow(2, p.backoffExponent),
            );
            p.backoffExponent += 1;
            p.status = "CrashLoopBackOff";
            p.backoffRemaining = delay;
            this.emit(
              "Pod",
              p.name,
              "BackOff",
              `Back-off restarting failed container ${p.deployment} in pod ${p.name} (${delay}s)`,
              "warn",
            );
          }
        }
        continue;
      }

      if (p.status === "CrashLoopBackOff") {
        p.backoffRemaining -= dt;
        if (p.backoffRemaining <= EPS) {
          p.status = "ContainerCreating";
          p.starting = true;
          p.startRemaining = TIMING.containerStartS;
          this.emit("Pod", p.name, "Created", `Created container ${p.deployment}`, "info");
        }
        continue;
      }

      if (p.status === "Running") {
        // Crash image (web:2.0-bad)
        if (imgSpec?.crashAfterS !== null && imgSpec?.crashAfterS !== undefined && p.startedAt !== null) {
          const upFor = this.t - p.startedAt;
          if (p.template.readinessProbe && !p.unhealthyEmitted && upFor >= 0.5 - EPS) {
            p.unhealthyEmitted = true;
            this.emit(
              "Pod",
              p.name,
              "Unhealthy",
              `Readiness probe failed: HTTP probe failed with statuscode: 500`,
              "warn",
            );
          }
          if (upFor >= imgSpec.crashAfterS - EPS) {
            p.status = "Error";
            p.ready = false;
            p.cpu = 0;
            p.memory = 0;
            p.restarts += 1;
            p.reason = "Error";
            p.lastState = { reason: "Error", exitCode: 1 };
            p.errorHoldRemaining = TIMING.errorHoldS;
            this.emit(
              "Pod",
              p.name,
              "BackOff",
              `Container ${p.deployment} in pod ${p.name} exited with error (code 1).`,
              "bad",
            );
            continue;
          }
        }

        // Memory leak (web:1.2-leak) grows usage; any image above its memory limit is OOMKilled
        if (imgSpec && imgSpec.leakMiPerS > 0) p.memory += imgSpec.leakMiPerS * dt;
        if (p.template.limits !== null && p.memory > p.template.limits.memory) {
          const usedMi = Math.round(p.memory);
          p.status = "OOMKilled";
          p.ready = false;
          p.cpu = 0;
          p.memory = 0;
          p.restarts += 1;
          p.oomCount += 1;
          p.reason = "OOMKilled";
          p.lastState = { reason: "OOMKilled", exitCode: 137 };
          p.errorHoldRemaining = TIMING.errorHoldS;
          this.emit(
            "Pod",
            p.name,
            "OOMKilling",
            `Memory cgroup out of memory: Killed container ${p.deployment} in pod ${p.name} (using ${usedMi}Mi, limit ${p.template.limits.memory}Mi).`,
            "bad",
          );
          continue;
        }

        // Liveness probe: an app that can't answer yet (still starting) is killed and restarted, unless a startup probe holds liveness off
        if (imgSpec?.healthy && p.template.livenessProbe && p.startedAt !== null) {
          const upFor = this.t - p.startedAt;
          const started = upFor >= imgSpec.warmupS - EPS;
          const killAt = p.template.startupProbe ? TIMING.startupBudgetS : TIMING.livenessKillS;
          if (!started && upFor >= killAt - EPS) {
            const probe = p.template.startupProbe ? "Startup" : "Liveness";
            this.emit(
              "Pod",
              p.name,
              "Unhealthy",
              `${probe} probe failed: Get "http://${p.ip ?? "pod"}:80/livez": connect: connection refused`,
              "warn",
            );
            this.emit("Pod", p.name, "Killing", `Container ${p.deployment} failed ${probe.toLowerCase()} probe, will be restarted`, "bad");
            p.status = "Error";
            p.ready = false;
            p.cpu = 0;
            p.memory = 0;
            p.restarts += 1;
            p.reason = "Error";
            p.lastState = { reason: "Error", exitCode: 143 };
            p.errorHoldRemaining = TIMING.errorHoldS;
            continue;
          }
        }

        // Readiness probe transition for healthy containers
        if (
          imgSpec?.healthy &&
          p.template.readinessProbe &&
          !p.ready &&
          p.startedAt !== null &&
          this.t - p.startedAt >= this.readyAfterS(p) - EPS
        ) {
          p.ready = true;
        }
      }
    }

    for (const p of toRemove) {
      this.removePodImmediately(p);
    }

    // Node-level memory pressure check (evicts highest-memory pod when un-limited leak exhausts node)
    for (const n of this.nodes) {
      if (!n.alive || n.status !== "Ready") continue;
      const nodePods = this.pods.filter(p => p.node === n.name && !p.terminating && p.status === "Running");
      let totalMem = nodePods.reduce((acc, p) => acc + p.memory, 0);
      while (totalMem > n.allocatable.memory && nodePods.length > 0) {
        nodePods.sort((a, b) => b.memory - a.memory);
        const victim = nodePods.shift();
        if (!victim) break;
        totalMem -= victim.memory;
        this.emit(
          "Pod",
          victim.name,
          "Evicted",
          `The node was low on resource: memory. Container ${victim.deployment} used ${Math.round(victim.memory)}Mi (node allocatable ${n.allocatable.memory}Mi).`,
          "bad",
        );
        this.removePodImmediately(victim);
      }
    }
  }

  private reconcileHpa(): void {
    for (const h of this.hpas) {
      const d = this.deployment(h.deployment);
      if (!d) continue;

      if (this.t - h.lastSyncAt < TIMING.hpaSyncPeriodS - EPS) continue;
      h.lastSyncAt = this.t;

      // Prune recommendations outside the stabilization window
      h.recommendations = h.recommendations.filter(
        r => this.t - r.t < TIMING.hpaScaleDownStabilizationS - EPS,
      );

      const activePods = this.pods.filter(
        p => p.deployment === d.name && !p.terminating && p.ready && p.status === "Running",
      );
      if (!activePods.length || d.template.requests.cpu <= 0) {
        h.currentUtil = null;
        continue;
      }

      const avgCpu = activePods.reduce((acc, p) => acc + p.cpu, 0) / activePods.length;
      const currentUtil = (avgCpu / d.template.requests.cpu) * 100;
      h.currentUtil = Math.round(currentUtil);

      const ratio = currentUtil / h.targetCpu;
      let rawDesired = d.replicas;
      if (Math.abs(1 - ratio) > 0.1) {
        rawDesired = Math.ceil(activePods.length * ratio);
      }
      rawDesired = Math.max(h.min, Math.min(h.max, rawDesired));

      h.recommendations.push({ t: this.t, replicas: rawDesired });
      const stabilized = Math.max(...h.recommendations.map(r => r.replicas));
      h.desiredReplicas = Math.max(h.min, Math.min(h.max, stabilized));

      if (h.desiredReplicas !== d.replicas) {
        const direction = h.desiredReplicas > d.replicas ? "above" : "below";
        d.replicas = h.desiredReplicas;
        this.emit(
          "HorizontalPodAutoscaler",
          h.name,
          "SuccessfulRescale",
          `New size: ${h.desiredReplicas}; reason: cpu resource utilization (percentage of request) ${direction} target (${Math.round(currentUtil)}% vs ${h.targetCpu}%)`,
          "ok",
        );
        this.reconcileDeployments();
        this.reconcileReplicaSets();
      }
    }
  }

  private reconcileAutoscaler(): void {
    if (!this.autoscaler.enabled || this.nodes.length >= this.autoscaler.maxNodes) {
      this.autoscalerUntil = null;
      return;
    }

    const needsNode = this.pods.some(
      p =>
        p.node === null &&
        !p.terminating &&
        p.reason !== null &&
        (p.reason.includes("Insufficient cpu") ||
          p.reason.includes("Insufficient memory") ||
          p.reason.includes("no nodes available")),
    );

    if (!needsNode) {
      this.autoscalerUntil = null;
      return;
    }

    if (this.autoscalerUntil === null) {
      this.autoscalerUntil = this.t + TIMING.autoscalerProvisionS;
      this.emit(
        "Cluster",
        "cluster-autoscaler",
        "TriggeredScaleUp",
        `Cluster autoscaler scaling up: provisioning 1 ${this.autoscaler.nodeSize} node (${TIMING.autoscalerProvisionS}s).`,
        "info",
      );
      return;
    }

    if (this.t >= this.autoscalerUntil - EPS) {
      this.autoscalerUntil = null;
      const added = this.addNodeInternal(this.autoscaler.nodeSize, true);
      this.emit(
        "Cluster",
        added.name,
        "ScaledUpGroup",
        `Cluster autoscaler added ${added.size} node ${added.name}.`,
        "ok",
      );
    }
  }

  private reconcileTraffic(dt: number): void {
    // Accumulate incoming rps per pod across all Services
    const podRps = new Map<string, number>();
    const svcEndpoints = new Map<string, PodRecord[]>();

    for (const s of this.services) {
      const eps = this.routedEndpointsFor(s.selector);
      svcEndpoints.set(s.name, eps);
      if (eps.length > 0 && s.rps > 0) {
        const share = s.rps / eps.length;
        for (const ep of eps) {
          podRps.set(ep.name, (podRps.get(ep.name) ?? 0) + share);
        }
      }
    }

    // Compute per-pod CPU demand, throttling, and success fraction
    const podOkFrac = new Map<string, number>();
    const podLatMs = new Map<string, number>();

    for (const p of this.pods) {
      const serving = this.stillServing(p);
      if ((p.status !== "Running" || p.terminating || p.node === null) && !(serving && p.node !== null)) {
        if (p.status !== "Running") p.cpu = 0;
        podOkFrac.set(p.name, 0);
        podLatMs.set(p.name, 0);
        continue;
      }
      const n = this.node(p.node);
      if (!n || !n.alive) {
        podOkFrac.set(p.name, 0);
        podLatMs.set(p.name, 0);
        continue;
      }

      const incoming = podRps.get(p.name) ?? 0;
      const img = IMAGES[p.template.image];
      const warmingUp =
        img !== undefined &&
        img.warmupS > 0 &&
        p.startedAt !== null &&
        this.t - p.startedAt < img.warmupS - EPS;
      const canServe = Boolean(img?.healthy) && !warmingUp;

      const demand = BASE_CPU_MILLICORES + CPU_PER_RPS_MILLICORES * incoming;
      const cpuLimit = p.template.limits ? p.template.limits.cpu : null;

      if (cpuLimit !== null && demand > cpuLimit) {
        p.cpu = cpuLimit;
        const ratio = demand / cpuLimit;
        podLatMs.set(p.name, Math.round(BASE_LATENCY_MS * (1 + 4 * (ratio - 1))));
        if (!canServe) {
          podOkFrac.set(p.name, 0);
        } else if (demand > 1.5 * cpuLimit) {
          podOkFrac.set(p.name, (1.5 * cpuLimit) / demand);
        } else {
          podOkFrac.set(p.name, 1);
        }
      } else {
        p.cpu = demand;
        podLatMs.set(p.name, BASE_LATENCY_MS);
        podOkFrac.set(p.name, canServe ? 1 : 0);
      }
    }

    // Tally per-service traffic, rolling window, p50, and sampled flows
    for (const s of this.services) {
      const eps = svcEndpoints.get(s.name) ?? [];
      const totalTickReq = s.rps * dt;
      let tickOk = 0;
      let tickFail = 0;

      if (s.rps <= 0) {
        s.p50Ms = eps.length > 0 ? BASE_LATENCY_MS : 0;
      } else if (eps.length === 0) {
        tickFail = totalTickReq;
        s.p50Ms = 0;
      } else {
        const shareReq = totalTickReq / eps.length;
        const lats: number[] = [];
        for (const ep of eps) {
          const frac = podOkFrac.get(ep.name) ?? 0;
          tickOk += shareReq * frac;
          tickFail += shareReq * (1 - frac);
          lats.push(podLatMs.get(ep.name) ?? BASE_LATENCY_MS);
        }
        lats.sort((a, b) => a - b);
        s.p50Ms = lats[Math.floor(lats.length / 2)];
      }

      s.served += tickOk;
      s.failed += tickFail;
      if (dt > 0) {
        s.history.push({ t: this.t, ok: tickOk, fail: tickFail });
      }
      while (s.history.length > 0 && this.t - s.history[0].t > TIMING.trafficWindowS + EPS) {
        s.history.shift();
      }

      // Sampled flow dots (max ~12/s per service)
      if (dt > 0 && s.rps > 0) {
        s.flowAcc += Math.min(s.rps, 12) * dt;
        while (s.flowAcc >= 1 - EPS) {
          s.flowAcc -= 1;
          if (!eps.length) {
            this.flows.push({ service: s.name, pod: null, ok: false });
          } else {
            const idx = Math.floor(this.random() * eps.length);
            const target = eps[idx];
            const frac = podOkFrac.get(target.name) ?? 0;
            this.flows.push({
              service: s.name,
              pod: target.name,
              ok: this.random() < frac,
            });
          }
        }
      }
    }
  }

  // ------------------------------------------------------------------ Scenarios & Challenges

  private loadInternal(scenario: ScenarioId, challenge: ChallengeDef | null): void {
    this.t = 0;
    this.nodes = [];
    this.deployments = [];
    this.replicaSets = [];
    this.pods = [];
    this.services = [];
    this.hpas = [];
    this.pdbs = [];
    this.autoscaler = { enabled: false, maxNodes: 6, nodeSize: "small" };
    this.autoscalerUntil = null;
    this.events = [];
    this.eventHistory = [];
    this.flows = [];
    this.nextNodeNum = 1;
    this.nextSvcIpSeq = 10;
    this.nextLbIpSeq = 10;
    this.scenario = scenario;
    this.challenge = null;
    this.won = false;
    this.hold = 0;
    this.tracker = this.freshTracker();

    if (challenge) {
      this.setupChallenge(challenge.id);
      this.challenge = challenge;
    } else if (scenario === "starter") {
      this.applyStarter();
    } else if (scenario === "empty") {
      this.addNodeInternal("medium", true);
      this.addNodeInternal("medium", true);
      this.addNodeInternal("medium", true);
    } else if (scenario === "busy") {
      this.applyBusy();
    }

    this.emit(
      "Cluster",
      "cluster",
      "Initialized",
      challenge ? `Challenge started: ${challenge.title}` : `Loaded scenario: ${SCENARIO_TITLES[scenario]}`,
      "info",
    );
  }

  private applyStarter(): void {
    this.addNodeInternal("medium", true);
    this.addNodeInternal("medium", true);
    this.addNodeInternal("medium", true);
    this.createDeploymentInternal(
      {
        name: "web",
        image: "web:1.0",
        replicas: 3,
        requests: { cpu: 250, memory: 256 },
        limits: { cpu: 500, memory: 512 },
        readinessProbe: true,
        preStopS: 2,
      },
      true,
    );
    this.createServiceInternal(
      { name: "web", selector: "web", type: "LoadBalancer", port: 80, rps: 60 },
      true,
    );
  }

  private applyBusy(): void {
    this.addNodeInternal("small", true);
    this.addNodeInternal("small", true);
    this.addNodeInternal("small", true);
    this.createDeploymentInternal(
      {
        name: "web",
        image: "web:1.0",
        replicas: 4,
        requests: { cpu: 500, memory: 512 },
        limits: { cpu: 1000, memory: 1024 },
        readinessProbe: true,
        preStopS: 2,
      },
      true,
    );
    this.createDeploymentInternal(
      {
        name: "api",
        image: "api:1.0",
        replicas: 3,
        requests: { cpu: 500, memory: 512 },
        limits: { cpu: 1000, memory: 1024 },
        readinessProbe: true,
        preStopS: 2,
      },
      true,
    );
    this.createDeploymentInternal(
      {
        name: "worker",
        image: "worker:1.0",
        replicas: 2,
        requests: { cpu: 1000, memory: 1024 },
        limits: { cpu: 2000, memory: 2048 },
        readinessProbe: true,
        preStopS: 2,
      },
      true,
    );
    this.createServiceInternal(
      { name: "web", selector: "web", type: "LoadBalancer", port: 80, rps: 80 },
      true,
    );
    this.createServiceInternal(
      { name: "api", selector: "api", type: "ClusterIP", port: 8080, rps: 60 },
      true,
    );
  }

  /** Advance silently to settle initial pods into steady Ready state, then reset clock/metrics/events. */
  private settleQuietly(seconds: number): void {
    const steps = Math.round(seconds / 0.1);
    for (let i = 0; i < steps; i++) {
      this.step(0.1);
    }
    this.resetClockAndLogs(seconds);
  }

  private resetClockAndLogs(elapsedOffset: number): void {
    this.t = 0;
    for (const n of this.nodes) n.createdAt -= elapsedOffset;
    for (const d of this.deployments) d.createdAt -= elapsedOffset;
    for (const rs of this.replicaSets) rs.createdAt -= elapsedOffset;
    for (const p of this.pods) {
      p.createdAt -= elapsedOffset;
      if (p.startedAt !== null) p.startedAt -= elapsedOffset;
    }
    for (const s of this.services) {
      s.createdAt -= elapsedOffset;
      s.served = 0;
      s.failed = 0;
      s.flowAcc = 0;
      s.history = [{ t: 0, ok: s.rps > 0 ? s.rps * 0.1 : 1, fail: 0 }];
    }
    this.events = [];
    this.eventHistory = [];
    this.flows = [];
  }

  private setupChallenge(id: string): void {
    switch (id) {
      case "zero-downtime": {
        this.addNodeInternal("medium", true);
        this.addNodeInternal("medium", true);
        this.addNodeInternal("medium", true);
        this.createDeploymentInternal(
          {
            name: "web",
            image: "web:1.0",
            replicas: 3,
            requests: { cpu: 250, memory: 256 },
            limits: { cpu: 500, memory: 512 },
            readinessProbe: false,
            preStopS: 2,
            strategy: { maxSurge: 1, maxUnavailable: 1 },
          },
          true,
        );
        this.createServiceInternal(
          { name: "web", selector: "web", type: "LoadBalancer", port: 80, rps: 60 },
          true,
        );
        this.settleQuietly(8);
        break;
      }
      case "node-failure": {
        this.addNodeInternal("medium", true);
        this.addNodeInternal("medium", true);
        this.addNodeInternal("medium", true);
        this.createDeploymentInternal(
          {
            name: "web",
            image: "web:1.0",
            replicas: 1,
            requests: { cpu: 250, memory: 256 },
            limits: { cpu: 500, memory: 512 },
            readinessProbe: true,
            preStopS: 2,
          },
          true,
        );
        this.createServiceInternal(
          { name: "web", selector: "web", type: "LoadBalancer", port: 80, rps: 60 },
          true,
        );
        this.settleQuietly(8);
        break;
      }
      case "bad-deploy": {
        this.addNodeInternal("medium", true);
        this.addNodeInternal("medium", true);
        this.addNodeInternal("medium", true);
        this.createDeploymentInternal(
          {
            name: "web",
            image: "web:1.0",
            replicas: 3,
            requests: { cpu: 250, memory: 256 },
            limits: { cpu: 500, memory: 512 },
            readinessProbe: true,
            preStopS: 2,
            strategy: { maxSurge: 0, maxUnavailable: 1 },
          },
          true,
        );
        this.createServiceInternal(
          { name: "web", selector: "web", type: "LoadBalancer", port: 80, rps: 60 },
          true,
        );
        this.settleQuietly(8);
        // Roll out bad image and advance 7s so 1 pod is in CrashLoopBackOff
        this.setImage("web", "web:2.0-bad");
        for (let i = 0; i < 70; i++) {
          this.step(0.1);
        }
        this.resetClockAndLogs(7);
        break;
      }
      case "no-endpoints": {
        this.addNodeInternal("medium", true);
        this.addNodeInternal("medium", true);
        this.addNodeInternal("medium", true);
        this.createDeploymentInternal(
          {
            name: "web",
            image: "web:1.0",
            replicas: 3,
            requests: { cpu: 250, memory: 256 },
            limits: { cpu: 500, memory: 512 },
            readinessProbe: true,
            preStopS: 2,
          },
          true,
        );
        this.createServiceInternal(
          { name: "web", selector: "web-app", type: "LoadBalancer", port: 80, rps: 60 },
          true,
        );
        this.settleQuietly(8);
        this.tracker.startRevision = this.deployment("web")?.revision ?? 0;
        break;
      }
      case "oom-kills": {
        this.addNodeInternal("medium", true);
        this.addNodeInternal("medium", true);
        this.addNodeInternal("medium", true);
        this.createDeploymentInternal(
          {
            name: "web",
            image: "web:1.0",
            replicas: 3,
            requests: { cpu: 250, memory: 256 },
            limits: { cpu: 500, memory: 512 },
            readinessProbe: true,
            preStopS: 2,
          },
          true,
        );
        this.createDeploymentInternal(
          {
            name: "api",
            image: "api:1.0",
            replicas: 2,
            requests: { cpu: 250, memory: 256 },
            limits: { cpu: 500, memory: 512 },
            readinessProbe: true,
            preStopS: 2,
          },
          true,
        );
        this.createServiceInternal(
          { name: "web", selector: "web", type: "LoadBalancer", port: 80, rps: 120 },
          true,
        );
        this.createServiceInternal(
          { name: "api", selector: "api", type: "ClusterIP", port: 8080, rps: 40 },
          true,
        );
        this.settleQuietly(8);
        // Ship both releases and let them run until both have been OOMKilled at least once
        this.setImage("api", "api:2.0");
        this.setImage("web", "web:1.2-leak");
        for (let i = 0; i < 200; i++) {
          this.step(0.1);
        }
        this.resetClockAndLogs(20);
        break;
      }
      case "graceful-shutdown": {
        this.addNodeInternal("medium", true);
        this.addNodeInternal("medium", true);
        this.addNodeInternal("medium", true);
        this.createDeploymentInternal(
          {
            name: "web",
            image: "web:1.0",
            replicas: 6,
            requests: { cpu: 250, memory: 256 },
            limits: { cpu: 500, memory: 512 },
            readinessProbe: true,
          },
          true,
        );
        this.createServiceInternal(
          { name: "web", selector: "web", type: "LoadBalancer", port: 80, rps: 90 },
          true,
        );
        this.settleQuietly(8);
        break;
      }
      case "slow-start": {
        this.addNodeInternal("medium", true);
        this.addNodeInternal("medium", true);
        this.addNodeInternal("medium", true);
        this.createDeploymentInternal(
          {
            name: "orders",
            image: "orders:1.0",
            replicas: 3,
            requests: { cpu: 250, memory: 512 },
            limits: { cpu: 500, memory: 1024 },
            readinessProbe: true,
            livenessProbe: true,
            preStopS: 2,
          },
          true,
        );
        this.createServiceInternal(
          { name: "orders", selector: "orders", type: "ClusterIP", port: 8080, rps: 60 },
          true,
        );
        // Let it go round the restart loop a couple of times before the reader arrives
        for (let i = 0; i < 150; i++) this.step(0.1);
        this.resetClockAndLogs(15);
        break;
      }
      case "fit-it": {
        this.applyBusy();
        this.settleQuietly(8);
        this.createDeploymentInternal(
          {
            name: "analytics",
            image: "worker:1.0",
            replicas: 1,
            requests: { cpu: 2500, memory: 2048 },
            limits: { cpu: 3000, memory: 4096 },
            readinessProbe: true,
            preStopS: 2,
          },
          true,
        );
        // Step 0.6s so scheduler marks analytics Pending with FailedScheduling
        for (let i = 0; i < 6; i++) {
          this.step(0.1);
        }
        this.resetClockAndLogs(0.6);
        break;
      }
      case "spike": {
        this.addNodeInternal("small", true);
        this.addNodeInternal("small", true);
        this.createDeploymentInternal(
          {
            name: "worker",
            image: "worker:1.0",
            replicas: 3,
            requests: { cpu: 1000, memory: 1024 },
            limits: { cpu: 2000, memory: 2048 },
            readinessProbe: true,
            preStopS: 2,
          },
          true,
        );
        this.createDeploymentInternal(
          {
            name: "web",
            image: "web:1.0",
            replicas: 3,
            requests: { cpu: 250, memory: 256 },
            limits: { cpu: 400, memory: 512 },
            readinessProbe: true,
            preStopS: 2,
          },
          true,
        );
        this.createServiceInternal(
          { name: "web", selector: "web", type: "LoadBalancer", port: 80, rps: 60 },
          true,
        );
        this.autoscaler = { enabled: false, maxNodes: 5, nodeSize: "small" };
        this.settleQuietly(8);
        break;
      }
      case "drain-safely": {
        this.addNodeInternal("medium", true);
        this.addNodeInternal("medium", true);
        this.addNodeInternal("medium", true);
        this.createDeploymentInternal(
          {
            name: "web",
            image: "web:1.0",
            replicas: 2,
            requests: { cpu: 250, memory: 256 },
            limits: { cpu: 500, memory: 512 },
            readinessProbe: true,
            preStopS: 2,
          },
          true,
        );
        this.createServiceInternal(
          { name: "web", selector: "web", type: "LoadBalancer", port: 80, rps: 60 },
          true,
        );
        this.settleQuietly(8);
        break;
      }
    }
  }

  private applyChallengeEvents(): void {
    if (!this.challenge || this.challenge.id !== "spike") return;
    const svc = this.service("web");
    if (!svc) return;

    if (!this.tracker.spikeStarted && this.t >= 5 - EPS) {
      this.tracker.spikeStarted = true;
      svc.rps = 240;
      this.emit("Service", "web", "TrafficSpike", "Traffic spike! web traffic jumped 4x to 240 req/s for 40 s.", "warn");
    } else if (!this.tracker.spikeEnded && this.t > 45 + EPS) {
      this.tracker.spikeEnded = true;
      svc.rps = 60;
      this.emit("Service", "web", "TrafficNormalized", "Traffic spike ended; web traffic returned to 60 req/s.", "info");
    }
  }

  private evalChallenge(id: string): boolean {
    switch (id) {
      case "zero-downtime": {
        const d = this.deployment("web");
        const s = this.service("web");
        if (!d || !s) return false;
        const rate = this.serviceSuccessRate(s);
        if (this.tracker.rolloutStarted) {
          this.tracker.minSuccessDuringRollout = Math.min(this.tracker.minSuccessDuringRollout, rate);
        }
        const view = this.toDeploymentView(d);
        return (
          this.tracker.rolloutStarted &&
          d.template.image === "web:1.1" &&
          d.replicas >= 1 &&
          view.rolloutComplete &&
          this.tracker.minSuccessDuringRollout >= 0.995
        );
      }
      case "node-failure": {
        if (!this.tracker.killedWebNode || this.tracker.hadOutage) return false;
        const s = this.service("web");
        if (!s) return false;
        const aliveReady = this.pods.some(p => {
          if (p.deployment !== "web" || !p.ready || p.terminating || p.node === null) return false;
          const n = this.node(p.node);
          return n !== undefined && n.alive && n.status === "Ready";
        });
        return aliveReady && this.serviceSuccessRate(s) >= 0.99;
      }
      case "bad-deploy": {
        if (this.t > 30 + EPS) return false;
        const d = this.deployment("web");
        if (!d || d.replicas < 3) return false;
        const img = IMAGES[d.template.image];
        if (!img || !img.healthy || img.missing) return false;
        return this.toDeploymentView(d).rolloutComplete;
      }
      case "fit-it": {
        const totalCost = this.nodes.reduce((a, n) => a + n.cost, 0);
        if (totalCost > 160 || this.nodes.length === 0) return false;
        const required: Array<[string, number]> = [
          ["web", 4],
          ["api", 3],
          ["worker", 2],
          ["analytics", 1],
        ];
        for (const [name, minRep] of required) {
          const d = this.deployment(name);
          if (!d || d.replicas < minRep) return false;
        }
        return (
          this.pods.length >= 10 &&
          this.pods.every(p => p.node !== null && p.phase === "Running" && p.ready && !p.terminating)
        );
      }
      case "spike": {
        if (!this.tracker.spikeStarted || this.tracker.spikeEnded) return false;
        const s = this.service("web");
        const hasHpa = this.hpas.some(h => h.deployment === "web");
        if (!s || !hasHpa || this.nodes.length > 5) return false;
        return s.rps >= 240 && this.serviceSuccessRate(s) >= 0.99;
      }
      case "drain-safely": {
        const d = this.deployment("web");
        if (!d) return false;
        const readyWeb = this.pods.filter(p => p.deployment === "web" && !p.terminating && p.ready).length;
        if (this.tracker.drainStarted) {
          this.tracker.minReadyWebDuringDrain = Math.min(this.tracker.minReadyWebDuringDrain, readyWeb);
        }
        const hasPdb = this.pdbs.some(p => p.deployment === "web" && p.minAvailable >= 2);
        return (
          hasPdb &&
          d.replicas >= 3 &&
          this.tracker.drainStarted &&
          this.tracker.drainedCompleted &&
          this.tracker.minReadyWebDuringDrain >= 2
        );
      }
      case "graceful-shutdown": {
        const d = this.deployment("web");
        const s = this.service("web");
        if (!d || !s || s.rps < 90) return false;
        if (!this.tracker.shutdownBase && (d.replicas < 6 || d.template.image !== "web:1.0")) {
          this.tracker.shutdownBase = { served: s.served, failed: s.failed };
        }
        const base = this.tracker.shutdownBase;
        if (base && this.shutdownFailRatio() >= 0.005) this.tracker.shutdownFailed = true;
        if (!base || this.tracker.shutdownFailed || d.replicas !== 3 || d.template.image !== "web:1.1") return false;
        if (!this.toDeploymentView(d).rolloutComplete) return false;
        if (this.pods.some(p => p.deployment === "web" && p.terminating)) return false;
        return this.shutdownFailRatio() < 0.005;
      }
      case "slow-start": {
        const d = this.deployment("orders");
        const s = this.service("orders");
        if (!d || !s || d.replicas < 3 || !d.template.livenessProbe) return false;
        if (!this.toDeploymentView(d).rolloutComplete) return false;
        const pods = this.pods.filter(p => p.deployment === "orders" && !p.terminating);
        if (pods.length < 3 || !pods.every(p => p.ready && p.status === "Running")) return false;
        return this.serviceSuccessRate(s) >= 0.99;
      }
      case "no-endpoints": {
        const d = this.deployment("web");
        const s = this.service("web");
        if (!d || !s || d.revision !== this.tracker.startRevision) return false;
        return s.selector === "web" && this.serviceSuccessRate(s) >= 0.99;
      }
      case "oom-kills": {
        const want: Array<[string, number]> = [
          ["web", 3],
          ["api", 2],
        ];
        for (const [name, minRep] of want) {
          const d = this.deployment(name);
          if (!d || d.replicas < minRep || d.template.limits === null) return false;
          if (!this.toDeploymentView(d).rolloutComplete) return false;
          const pods = this.pods.filter(p => p.deployment === name && !p.terminating);
          if (pods.length < minRep || !pods.every(p => p.ready && p.status === "Running")) return false;
        }
        const web = this.deployment("web");
        const api = this.deployment("api");
        if (!web || !api || api.template.image !== "api:2.0") return false;
        return (IMAGES[web.template.image]?.leakMiPerS ?? 0) === 0;
      }
      default:
        return false;
    }
  }

  private challengeFail(id: string): string | null {
    switch (id) {
      case "zero-downtime":
        if (this.tracker.rolloutStarted && this.tracker.minSuccessDuringRollout < 0.995) {
          return "Service success dropped below 99.5% during rollout because pods took traffic before warming up. Press Restart, enable the readiness probe first, then roll out web:1.1.";
        }
        return null;
      case "node-failure":
        if (this.tracker.hadOutage) {
          return "All web pods went down when the node failed! Press Restart, scale web to at least 2 replicas across nodes, then kill a node.";
        }
        return null;
      case "bad-deploy":
        if (!this.deployment("web")) {
          return "Deployment web was deleted! Press Restart and roll back without deleting it.";
        }
        if (this.t > 30 + EPS) {
          return "Time's up (30 s)! Press Restart and roll back web to a working version within 30 s.";
        }
        return null;
      case "spike":
        if (this.tracker.spikeEnded) {
          return "The 40 s spike ended before holding >= 99% success for 10 s. Press Restart, add an HPA and enable autoscaling (or node headroom) before the spike.";
        }
        return null;
      case "drain-safely":
        if (this.tracker.drainStarted && this.tracker.minReadyWebDuringDrain < 2) {
          return "Ready web pods dropped below 2 during the drain! Press Restart, scale web to >= 3 and add a PDB (minAvailable: 2) before draining.";
        }
        return null;
      case "graceful-shutdown": {
        const d = this.deployment("web");
        const s = this.service("web");
        if (!d || !s) return "Something was deleted! Press Restart and keep web and its Service.";
        if (s.rps < 90) return "Keep traffic at 90 req/s: the point is to change pods while users are calling.";
        const ratio = this.shutdownFailRatio();
        if (this.tracker.shutdownFailed || (this.tracker.shutdownBase && ratio >= 0.005)) {
          return `${(ratio * 100).toFixed(1)}% of requests failed since your first change: every pod that stopped took some with it. Press Restart, and look at what an old pod does in its last seconds before you scale or roll out.`;
        }
        return null;
      }
      case "slow-start": {
        const d = this.deployment("orders");
        if (!d) return "Deployment orders was deleted! Press Restart and fix it in place.";
        if (!d.template.livenessProbe) {
          return "Keep the liveness probe. Without it, an app that hangs (a deadlock, an exhausted thread pool) stays Running forever and is never restarted. Fix when it starts checking instead.";
        }
        return null;
      }
      case "no-endpoints": {
        const d = this.deployment("web");
        if (!d) return "Deployment web was deleted! Press Restart: the pods were fine, the problem is in front of them.";
        if (d.revision !== this.tracker.startRevision) {
          return "The web deployment was changed, but its pods were never the problem. Press Restart and look at the Service instead.";
        }
        if (this.deployments.some(x => x.name === "web-app")) {
          return "A deployment called web-app makes the selector match, but it isn’t your app. Point the Service at the pods you already have.";
        }
        return null;
      }
      case "oom-kills": {
        const web = this.deployment("web");
        const api = this.deployment("api");
        if (!web || !api) return "A deployment was deleted! Press Restart and fix both without deleting them.";
        if (api.template.image !== "api:2.0") {
          return "api must stay on api:2.0. It isn’t broken, it just needs more memory than its limit allows.";
        }
        if (web.template.limits === null || api.template.limits === null) {
          return "Keep memory limits on. Without one, a leaking pod grows until its node runs short of memory and the kubelet starts evicting pods.";
        }
        const webImg = IMAGES[web.template.image];
        if (webImg && webImg.leakMiPerS > 0 && web.template.limits.memory > 512) {
          return `web’s memory still climbs ~${webImg.leakMiPerS} Mi/s, so a ${web.template.limits.memory} Mi limit only delays the next OOMKill. A leak needs the previous image (rollout undo), not more memory.`;
        }
        return null;
      }
      default:
        return null;
    }
  }

  /** graceful-shutdown: the share of web requests that failed since the first tracked change. */
  private shutdownFailRatio(): number {
    const s = this.service("web");
    const base = this.tracker.shutdownBase;
    if (!s || !base) return 0;
    const failed = s.failed - base.failed;
    const total = failed + (s.served - base.served);
    return total > 0 ? failed / total : 0;
  }

  private checkChallenge(dt: number): void {
    const c = this.challenge;
    if (!c || this.won) return;
    const ok = this.evalChallenge(c.id);
    this.hold = ok ? this.hold + dt : 0;
    if (ok && (c.instant || this.hold >= c.holdSeconds - EPS)) {
      this.won = true;
      this.done.add(c.id);
      this.emit("Cluster", c.id, "ChallengeComplete", `Challenge complete: ${c.title}`, "ok");
    }
  }

  private freshTracker(): ChallengeTracker {
    return {
      rolloutStarted: false,
      minSuccessDuringRollout: 1,
      killedWebNode: false,
      hadOutage: false,
      spikeStarted: false,
      spikeEnded: false,
      drainStarted: false,
      drainedNodeNames: new Set(),
      drainedCompleted: false,
      minReadyWebDuringDrain: Infinity,
      startRevision: 0,
      shutdownBase: null,
      shutdownFailed: false,
    };
  }

  // ------------------------------------------------------------------ Internal helpers

  private node(name: string): NodeRecord | undefined {
    return this.nodes.find(n => n.name === name);
  }

  private deployment(name: string): DeploymentRecord | undefined {
    return this.deployments.find(d => d.name === name);
  }

  private service(name: string): ServiceRecord | undefined {
    return this.services.find(s => s.name === name);
  }

  private addNodeInternal(size: NodeSize, quiet: boolean): NodeRecord {
    const spec = NODE_SIZES[size];
    const idNum = this.nextNodeNum++;
    const name = `node-${idNum}`;
    const node: NodeRecord = {
      idNum,
      name,
      size,
      cost: spec.cost,
      allocatable: { cpu: spec.cpu, memory: spec.memory },
      status: "Ready",
      alive: true,
      cordoned: false,
      draining: false,
      removeAfterDrain: false,
      cachedImages: [],
      createdAt: this.t,
      killedAt: null,
      notReadyAt: null,
      evictedThisOutage: false,
      lastPdbWarnAt: -10,
      nextPodIpSeq: 2,
    };
    this.nodes.push(node);
    if (!quiet) {
      this.emit(
        "Node",
        name,
        "RegisteredNode",
        `Added ${size} node ${name} (${spec.cpu}m CPU, ${spec.memory}Mi memory, $${spec.cost}/mo).`,
        "ok",
      );
    }
    return node;
  }

  private createDeploymentInternal(spec: CreateDeploymentSpec, quiet: boolean): string | null {
    const name = sanitizeDnsName(spec.name);
    if (!DNS_LABEL_RE.test(name)) {
      return "Give the deployment a valid lowercase Kubernetes name (letters, digits, hyphens).";
    }
    if (this.deployment(name)) {
      return `Deployment ${name} already exists.`;
    }
    const image = (spec.image || "").trim();
    if (!image) return "Choose a container image.";
    if (!Number.isInteger(spec.replicas) || spec.replicas < 0 || spec.replicas > MAX_REPLICAS) {
      return `Replicas must be an integer between 0 and ${MAX_REPLICAS}.`;
    }

    const requests: ResourceSpec = spec.requests
      ? cloneResources(spec.requests)
      : { cpu: 250, memory: 256 };
    const limits: ResourceSpec | null =
      spec.limits === undefined ? { cpu: 500, memory: 512 } : spec.limits ? cloneResources(spec.limits) : null;

    const resErr = this.validateResources(requests, limits);
    if (resErr) return resErr;

    const defStrat = defaultStrategyFor(spec.replicas);
    const strategy: RolloutStrategy = {
      maxSurge: spec.strategy?.maxSurge ?? defStrat.maxSurge,
      maxUnavailable: spec.strategy?.maxUnavailable ?? defStrat.maxUnavailable,
    };
    const stratErr = this.validateStrategy(strategy, spec.replicas);
    if (stratErr) return stratErr;

    const deploy: DeploymentRecord = {
      name,
      replicas: spec.replicas,
      template: {
        image,
        requests,
        limits,
        readinessProbe: spec.readinessProbe ?? true,
        livenessProbe: spec.livenessProbe ?? false,
        startupProbe: spec.startupProbe ?? false,
        preStopS: spec.preStopS ?? 0,
      },
      strategy,
      revision: 1,
      history: [],
      createdAt: this.t,
    };
    this.deployments.push(deploy);
    this.reconcileDeployments();
    this.reconcileReplicaSets();

    if (!quiet) {
      this.emit(
        "Deployment",
        name,
        "Created",
        `Created deployment ${name} (${spec.replicas} replicas, image ${image}).`,
        "ok",
      );
    }
    return null;
  }

  private createServiceInternal(spec: CreateServiceSpec, quiet: boolean): string | null {
    const name = sanitizeDnsName(spec.name);
    if (!DNS_LABEL_RE.test(name)) {
      return "Give the service a valid lowercase Kubernetes name.";
    }
    if (this.service(name)) {
      return `Service ${name} already exists.`;
    }
    const selector = sanitizeDnsName(spec.selector);
    if (!selector) return "Specify a selector (deployment name) for the service.";
    const type: ServiceType = spec.type ?? "ClusterIP";
    if (type !== "ClusterIP" && type !== "NodePort" && type !== "LoadBalancer") {
      return `Invalid service type "${String(type)}".`;
    }
    const port = spec.port ?? 80;
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return "Service port must be an integer between 1 and 65535.";
    }
    const rps = spec.rps ?? 0;
    if (!Number.isFinite(rps) || rps < 0) {
      return "Traffic rate (rps) must be 0 or greater.";
    }

    const clusterIp = `10.96.0.${this.nextSvcIpSeq++}`;
    const externalIp = type === "LoadBalancer" ? `203.0.113.${this.nextLbIpSeq++}` : null;

    this.services.push({
      name,
      selector,
      type,
      port,
      rps,
      clusterIp,
      externalIp,
      createdAt: this.t,
      served: 0,
      failed: 0,
      p50Ms: 0,
      flowAcc: 0,
      history: [],
    });

    if (!quiet) {
      this.emit(
        "Service",
        name,
        "Created",
        `Created ${type} service ${name} targeting app=${selector} on port ${port}.`,
        "ok",
      );
    }
    return null;
  }

  private validateResources(requests: ResourceSpec, limits: ResourceSpec | null): string | null {
    if (!Number.isFinite(requests.cpu) || requests.cpu <= 0 || !Number.isFinite(requests.memory) || requests.memory <= 0) {
      return "Resource requests (cpu and memory) must be positive numbers.";
    }
    if (limits !== null) {
      if (!Number.isFinite(limits.cpu) || limits.cpu < requests.cpu) {
        return "CPU limit cannot be lower than CPU request.";
      }
      if (!Number.isFinite(limits.memory) || limits.memory < requests.memory) {
        return "Memory limit cannot be lower than memory request.";
      }
    }
    return null;
  }

  private validateStrategy(s: RolloutStrategy, replicas: number): string | null {
    if (!Number.isInteger(s.maxSurge) || s.maxSurge < 0 || !Number.isInteger(s.maxUnavailable) || s.maxUnavailable < 0) {
      return "maxSurge and maxUnavailable must be non-negative integers.";
    }
    if (replicas > 0 && s.maxSurge === 0 && s.maxUnavailable === 0) {
      return "maxSurge and maxUnavailable cannot both be 0.";
    }
    return null;
  }

  private pushRevision(d: DeploymentRecord, nextTemplate: PodTemplateSpec): void {
    d.history.push({ revision: d.revision, template: cloneTemplate(d.template) });
    if (d.history.length > 10) d.history.shift();
    d.revision += 1;
    d.template = nextTemplate;
  }

  private randomSuffix(len: number): string {
    let s = "";
    for (let i = 0; i < len; i++) {
      s += K8S_ALPHABET[Math.floor(this.random() * K8S_ALPHABET.length)];
    }
    return s;
  }

  private spawnPod(rs: ReplicaSetRecord): PodRecord {
    let name = `${rs.name}-${this.randomSuffix(5)}`;
    while (this.pods.some(p => p.name === name)) {
      name = `${rs.name}-${this.randomSuffix(5)}`;
    }
    const pod: PodRecord = {
      name,
      deployment: rs.deployment,
      replicaSet: rs.name,
      template: cloneTemplate(rs.template),
      node: null,
      phase: "Pending",
      status: "Pending",
      ready: false,
      terminating: false,
      restarts: 0,
      createdAt: this.t,
      startedAt: null,
      cpu: 0,
      memory: 0,
      reason: null,
      ip: null,
      pulling: false,
      starting: false,
      pullRemaining: 0,
      startRemaining: 0,
      termRemaining: 0,
      errorHoldRemaining: 0,
      backoffRemaining: 0,
      backoffExponent: 0,
      pullAttempt: 0,
      oomCount: 0,
      lastScheduleWarnAt: -10,
      lastScheduleMsg: null,
      unhealthyEmitted: false,
      lastState: null,
      terminatingAt: 0,
      servedBeforeTerm: false,
    };
    this.pods.push(pod);
    return pod;
  }

  private beginPodTermination(p: PodRecord, msg: string, reason = "Killing"): void {
    p.servedBeforeTerm = p.ready && p.status === "Running";
    p.terminatingAt = this.t;
    p.ready = false;
    p.terminating = true;
    const node = p.node ? this.node(p.node) : undefined;
    const needsGrace =
      p.node !== null &&
      node !== undefined &&
      node.alive &&
      node.status === "Ready" &&
      (p.status === "Running" || p.status === "ContainerCreating");

    if (!needsGrace) {
      this.emit("Pod", p.name, reason, msg, "info");
      this.removePodImmediately(p);
      return;
    }

    p.status = "Terminating";
    p.termRemaining = (p.template.preStopS ?? 0) + TIMING.terminationGraceS;
    this.emit("Pod", p.name, reason, msg, "info");
  }

  private removePodImmediately(p: PodRecord): void {
    this.pods = this.pods.filter(x => x !== p);
  }

  private endpointsFor(selector: string): PodRecord[] {
    return this.pods.filter(p => p.deployment === selector && p.ready && !p.terminating);
  }

  /** Where traffic actually goes: the endpoints, plus pods that just started terminating but that kube-proxy hasn't heard about yet. */
  private routedEndpointsFor(selector: string): PodRecord[] {
    return this.pods.filter(
      p =>
        p.deployment === selector &&
        ((p.ready && !p.terminating) || (p.terminating && p.servedBeforeTerm && this.t - p.terminatingAt < TIMING.endpointLagS - EPS)),
    );
  }

  /** A terminating pod still serves while its preStop hook runs; after that it has had SIGTERM and refuses new requests. */
  private stillServing(p: PodRecord): boolean {
    return p.terminating && p.servedBeforeTerm && this.t - p.terminatingAt < (p.template.preStopS ?? 0) - EPS;
  }

  /** Readiness passes once the probe's delay has passed and the app has finished warming up. */
  private readyAfterS(p: PodRecord): number {
    return Math.max(TIMING.readinessDelayS, IMAGES[p.template.image]?.warmupS ?? 0);
  }

  private serviceSuccessRate(s: ServiceRecord): number {
    let ok = 0;
    let fail = 0;
    for (const h of s.history) {
      ok += h.ok;
      fail += h.fail;
    }
    return ok + fail > 0 ? ok / (ok + fail) : 1;
  }

  private emit(
    kind: LogEvent["kind"],
    object: string,
    reason: string,
    msg: string,
    level: LogEvent["level"],
  ): void {
    const ev: LogEvent = { t: this.t, msg, level, kind, object, reason };
    this.events.push(ev);
    this.eventHistory.push(ev);
    if (this.eventHistory.length > MAX_EVENT_HISTORY) {
      this.eventHistory.shift();
    }
  }

  private toPodView(p: PodRecord): PodView {
    return {
      name: p.name,
      deployment: p.deployment,
      replicaSet: p.replicaSet,
      image: p.template.image,
      node: p.node,
      phase: p.phase,
      status: p.status,
      ready: p.ready,
      terminating: p.terminating,
      restarts: p.restarts,
      age: Math.max(0, this.t - p.createdAt),
      cpu: Math.round(p.cpu),
      memory: Math.round(p.memory),
      requests: cloneResources(p.template.requests),
      limits: p.template.limits ? cloneResources(p.template.limits) : null,
      readinessProbe: p.template.readinessProbe,
      livenessProbe: p.template.livenessProbe ?? false,
      startupProbe: p.template.startupProbe ?? false,
      preStopS: p.template.preStopS ?? 0,
      reason: p.reason,
      ip: p.ip,
      lastState: p.lastState,
    };
  }

  private toReplicaSetView(rs: ReplicaSetRecord): ReplicaSetView {
    const owned = this.pods.filter(p => p.replicaSet === rs.name);
    const active = owned.filter(p => !p.terminating);
    return {
      name: rs.name,
      deployment: rs.deployment,
      revision: rs.revision,
      desired: rs.desired,
      current: active.length,
      ready: active.filter(p => p.ready).length,
      image: rs.template.image,
      age: Math.max(0, this.t - rs.createdAt),
      pods: owned.map(p => p.name),
    };
  }

  private toDeploymentView(d: DeploymentRecord): DeploymentView {
    const rss = this.replicaSets.filter(rs => rs.deployment === d.name);
    const currentRsName = `${d.name}-${podTemplateHash(d.template)}`;
    const currentRS = rss.find(rs => rs.name === currentRsName);
    const activePods = this.pods.filter(p => p.deployment === d.name && !p.terminating);
    const updatedReplicas = currentRS
      ? activePods.filter(p => p.replicaSet === currentRS.name).length
      : 0;
    const readyReplicas = activePods.filter(p => p.ready).length;
    const oldPodsCount = this.pods.filter(
      p => p.deployment === d.name && p.replicaSet !== currentRsName,
    ).length;

    const rolloutComplete =
      (currentRS ? currentRS.desired === d.replicas : d.replicas === 0) &&
      updatedReplicas === d.replicas &&
      readyReplicas === d.replicas &&
      oldPodsCount === 0;

    let rolloutStatus: string;
    if (rolloutComplete) {
      rolloutStatus = `deployment "${d.name}" successfully rolled out`;
    } else if (updatedReplicas < d.replicas) {
      rolloutStatus = `Waiting for deployment "${d.name}" rollout to finish: ${updatedReplicas} out of ${d.replicas} new replicas have been updated...`;
    } else if (oldPodsCount > 0) {
      rolloutStatus = `Waiting for deployment "${d.name}" rollout to finish: ${oldPodsCount} old replicas are pending termination...`;
    } else {
      rolloutStatus = `Waiting for deployment "${d.name}" rollout to finish: ${readyReplicas} of ${d.replicas} updated replicas are available...`;
    }

    return {
      name: d.name,
      image: d.template.image,
      replicas: d.replicas,
      requests: cloneResources(d.template.requests),
      limits: d.template.limits ? cloneResources(d.template.limits) : null,
      readinessProbe: d.template.readinessProbe,
      livenessProbe: d.template.livenessProbe ?? false,
      startupProbe: d.template.startupProbe ?? false,
      preStopS: d.template.preStopS ?? 0,
      strategy: { ...d.strategy },
      revision: d.revision,
      history: d.history.map(h => ({ revision: h.revision, template: cloneTemplate(h.template) })),
      readyReplicas,
      updatedReplicas,
      availableReplicas: readyReplicas,
      rolloutComplete,
      rolloutStatus,
      age: Math.max(0, this.t - d.createdAt),
      replicaSets: rss.map(rs => this.toReplicaSetView(rs)),
    };
  }

  private toServiceView(s: ServiceRecord): ServiceView {
    return {
      name: s.name,
      selector: s.selector,
      type: s.type,
      port: s.port,
      rps: s.rps,
      clusterIp: s.clusterIp,
      externalIp: s.externalIp,
      endpoints: this.endpointsFor(s.selector).map(p => p.name),
      successRate: this.serviceSuccessRate(s),
      served: s.served,
      failed: s.failed,
      p50Ms: s.p50Ms,
      age: Math.max(0, this.t - s.createdAt),
    };
  }

  private toHpaView(h: HpaRecord): HpaView {
    const d = this.deployment(h.deployment);
    const currentReplicas = d
      ? this.pods.filter(p => p.deployment === d.name && !p.terminating).length
      : 0;
    const blocking = h.recommendations.filter(r => r.replicas > h.desiredReplicas || r.replicas > (d?.replicas ?? 0));
    const latestBlocking = blocking.length > 0 ? blocking[blocking.length - 1].t : null;
    const stabilizedUntil =
      latestBlocking !== null ? latestBlocking + TIMING.hpaScaleDownStabilizationS : null;
    return {
      name: h.name,
      deployment: h.deployment,
      min: h.min,
      max: h.max,
      targetCpu: h.targetCpu,
      currentUtil: h.currentUtil,
      currentReplicas,
      desiredReplicas: h.desiredReplicas,
      stabilizedUntil,
      age: Math.max(0, this.t - h.createdAt),
    };
  }

  private toPdbView(p: PdbRecord): PdbView {
    const currentHealthy = this.pods.filter(
      x => x.deployment === p.deployment && !x.terminating && x.ready,
    ).length;
    return {
      name: p.name,
      deployment: p.deployment,
      selector: p.deployment,
      minAvailable: p.minAvailable,
      currentHealthy,
      desiredHealthy: p.minAvailable,
      disruptionsAllowed: Math.max(0, currentHealthy - p.minAvailable),
      age: Math.max(0, this.t - p.createdAt),
    };
  }

  private buildKubectlContext(): KubectlContext {
    const snap = this.snapshot();
    const pods = this.pods.map(p => this.toPodView(p));
    const replicaSets = this.replicaSets.map(rs => this.toReplicaSetView(rs));
    return {
      t: this.t,
      nodes: snap.nodes,
      pods,
      deployments: snap.deployments,
      replicaSets,
      services: snap.services,
      hpas: snap.hpas,
      pdbs: snap.pdbs,
      events: [...this.eventHistory],
    };
  }
}
