import type { Engine, EngineOptions, Theme } from "../types.ts";
import { K8sCluster, TIMING } from "./cluster.ts";
import { renderK8s } from "./scene-render.ts";
import type {
  AutoscalerConfig,
  ClusterSnapshot,
  CreateDeploymentSpec,
  CreateHpaSpec,
  CreatePdbSpec,
  CreateServiceSpec,
  LogEvent,
  NodeSize,
  ResourceSpec,
  ScenarioId,
} from "./types.ts";

export type SceneOp =
  | { op: "scale"; deployment: string; replicas: number }
  | { op: "deletePod"; deployment: string; index: number }
  | { op: "setImage"; deployment: string; image: string }
  | { op: "rollback"; deployment: string }
  | { op: "setProbe"; deployment: string; on: boolean }
  | { op: "setLiveness"; deployment: string; on: boolean }
  | { op: "setStartupProbe"; deployment: string; on: boolean }
  | { op: "setPreStop"; deployment: string; seconds: number }
  | { op: "setStrategy"; deployment: string; maxSurge: number; maxUnavailable: number }
  | { op: "setResources"; deployment: string; requests: ResourceSpec; limits: ResourceSpec | null }
  | { op: "createDeployment"; spec: CreateDeploymentSpec }
  | { op: "createService"; spec: CreateServiceSpec }
  | { op: "setTraffic"; service: string; rps: number }
  | { op: "createHpa"; spec: CreateHpaSpec }
  | { op: "createPdb"; spec: CreatePdbSpec }
  | { op: "addNode"; size: NodeSize }
  | { op: "killNode"; node: string }
  | { op: "drain"; node: string }
  | { op: "cordon"; node: string }
  | { op: "setAutoscaler"; cfg: Partial<AutoscalerConfig> };

export type FocusZone = "control" | "service" | "nodes" | "pending" | null;

export interface K8sSceneState {
  /** Starting cluster. */
  scenario: ScenarioId;
  /** Applied once, then the cluster runs `settle` seconds silently so it starts in a steady state. */
  setup: SceneOp[];
  settle: number;
  /** Timed actions after the visible start (t = 0 is when the reader arrives at the step). */
  script: Array<{ at: number; op: SceneOp }>;
  /** Replay the step every `loop` seconds (re-run setState from scratch), or null to run on. */
  loop: number | null;
  /** Draw attention to one part; others dim to ~0.35 opacity. */
  focus: FocusZone;
}

export interface K8sDotView {
  service: string;
  pod: string | null;
  ok: boolean;
  /** Travel progress from 0 (at service pill) to 1 (at target pod or drop point). */
  progress: number;
  /** Deterministic horizontal offset factor in [-1, 1] for visual spread. */
  spread: number;
}

export interface K8sTickerEvent {
  t: number;
  reason: string;
  object: string;
  msg: string;
  level: LogEvent["level"];
}

export interface K8sSceneMetrics {
  t: number;
  desired: number;
  ready: number;
  updated: number;
  pending: number;
  restarts: number;
  successRate: number;
  rps: number;
  nodesReady: number;
  nodesTotal: number;
}

export interface K8sSceneView {
  t: number;
  snapshot: ClusterSnapshot;
  dots: K8sDotView[];
  ticker: K8sTickerEvent[];
  banner: string | null;
  focus: FocusZone;
}

interface HpaScaleBanner {
  deployment: string;
  from: number;
  to: number;
  untilVisibleT: number;
}

interface VisibleServiceTracker {
  baselineServed: number;
  baselineFailed: number;
  lastServed: number;
  lastFailed: number;
  history: Array<{ t: number; ok: number; fail: number }>;
}

const CLUSTER_SEED = 0x51a7e123;
const DOT_SEED = 0x9e3779b9;
const SETTLE_DT = 0.05;
const MAX_TICKER_EVENTS = 4;
const MAX_DOTS = 40;
const DOT_TRAVEL_S = 0.5;
const HPA_BANNER_HOLD_S = 4.5;
const EPS = 1e-9;

const DEFAULTS: K8sSceneState = {
  scenario: "starter",
  setup: [],
  settle: 8,
  script: [],
  loop: null,
  focus: null,
};

function makePrng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cloneOp(op: SceneOp): SceneOp {
  switch (op.op) {
    case "setResources":
      return {
        op: "setResources",
        deployment: op.deployment,
        requests: { ...op.requests },
        limits: op.limits ? { ...op.limits } : null,
      };
    case "createDeployment":
      return {
        op: "createDeployment",
        spec: {
          ...op.spec,
          requests: op.spec.requests ? { ...op.spec.requests } : undefined,
          limits: op.spec.limits ? { ...op.spec.limits } : op.spec.limits,
          strategy: op.spec.strategy ? { ...op.spec.strategy } : undefined,
        },
      };
    case "createService":
      return { op: "createService", spec: { ...op.spec } };
    case "createHpa":
      return { op: "createHpa", spec: { ...op.spec } };
    case "createPdb":
      return { op: "createPdb", spec: { ...op.spec } };
    case "setAutoscaler":
      return { op: "setAutoscaler", cfg: { ...op.cfg } };
    default:
      return { ...op };
  }
}

function normalizeState(raw: Partial<K8sSceneState>): K8sSceneState {
  const settle = typeof raw.settle === "number" && Number.isFinite(raw.settle) && raw.settle >= 0
    ? raw.settle
    : DEFAULTS.settle;
  const loop = raw.loop !== undefined && raw.loop !== null && Number.isFinite(raw.loop) && raw.loop > 0
    ? raw.loop
    : null;
  return {
    scenario: raw.scenario ?? DEFAULTS.scenario,
    setup: (raw.setup ?? DEFAULTS.setup).map(cloneOp),
    settle,
    script: (raw.script ?? DEFAULTS.script).map(item => ({ at: item.at, op: cloneOp(item.op) })),
    loop,
    focus: raw.focus ?? DEFAULTS.focus,
  };
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Scene engine wrapping `K8sCluster` for animated Explain walkthrough steps.
 * Resets deterministically on `setState`, settles silently before `t = 0`,
 * drives scripted operations, traffic dots, event ticker, and loops.
 */
export class K8sScene implements Engine<K8sSceneState> {
  readonly viewBox = "0 0 720 420";

  private readonly reduced: boolean;
  private state: K8sSceneState = { ...DEFAULTS };
  private clusterInst!: K8sCluster;
  private dotRng: () => number = makePrng(DOT_SEED);

  private visibleT = 0;
  private clusterTimeOffset = 0;
  private firedIndices = new Set<number>();
  private recentEvents: K8sTickerEvent[] = [];
  private dots: K8sDotView[] = [];
  private notReadySince = new Map<string, number>();
  private prevDeployReplicas = new Map<string, number>();
  private serviceTrackers = new Map<string, VisibleServiceTracker>();
  private hpaBanner: HpaScaleBanner | null = null;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
    this.setState({});
  }

  setState(state: Partial<K8sSceneState>): void {
    this.state = normalizeState(state);
    this.clusterInst = new K8sCluster({ random: makePrng(CLUSTER_SEED) });
    this.clusterInst.load(this.state.scenario);
    this.dotRng = makePrng(DOT_SEED);

    this.visibleT = 0;
    this.clusterTimeOffset = 0;
    this.firedIndices.clear();
    this.recentEvents = [];
    this.dots = [];
    this.notReadySince.clear();
    this.prevDeployReplicas.clear();
    this.serviceTrackers.clear();
    this.hpaBanner = null;

    for (const op of this.state.setup) {
      this.applyOp(op);
    }
    this.syncDeployReplicas();

    // Run settle phase silently in fixed 0.05 s ticks
    if (this.state.settle > 0) {
      const steps = Math.round(this.state.settle / SETTLE_DT);
      for (let i = 0; i < steps; i++) {
        this.clusterInst.update(SETTLE_DT);
        this.trackClusterMetadata(this.clusterInst.drainEvents(), false);
        this.clusterInst.drainFlows();
        this.syncDeployReplicas();
      }
    }

    // Discard any leftover events/flows from setup + settle and zero visible clock
    this.clusterInst.drainEvents();
    this.clusterInst.drainFlows();
    this.recentEvents = [];
    this.dots = [];
    this.hpaBanner = null;
    this.clusterTimeOffset = this.clusterInst.snapshot().t;
    this.resetServiceTrackers();

    // Fire any script actions scheduled at t <= 0 so frame 0 already reflects them
    this.fireDueScripts();
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt < 0) return;
    if (dt === 0) {
      this.fireDueScripts();
      return;
    }

    let rem = dt;
    const maxIters = Math.max(1000, Math.ceil(dt / SETTLE_DT) + 200);
    let iter = 0;

    while (rem > EPS && iter++ < maxIters) {
      const loopPeriod = this.state.loop;
      let maxStep = rem;

      if (loopPeriod !== null) {
        const toLoop = loopPeriod - this.visibleT;
        if (toLoop <= EPS) {
          this.setState(this.state);
          continue;
        }
        maxStep = Math.min(maxStep, toLoop);
      }

      const nextScriptAt = this.findNextScriptTime(maxStep);
      if (nextScriptAt !== null && nextScriptAt <= this.visibleT + EPS) {
        this.fireDueScripts();
        continue;
      }

      const slice = nextScriptAt !== null ? Math.min(maxStep, nextScriptAt - this.visibleT) : maxStep;
      const step = Math.min(slice, SETTLE_DT);
      this.advance(step);
      rem -= step;
      this.fireDueScripts();

      if (loopPeriod !== null && this.visibleT >= loopPeriod - EPS) {
        this.setState(this.state);
      }
    }
  }

  view(): K8sSceneView {
    const rawSnapshot = this.clusterInst.snapshot();
    const snapshot: ClusterSnapshot = {
      ...rawSnapshot,
      services: rawSnapshot.services.map(s => {
        const tracker = this.serviceTrackers.get(s.name);
        if (!tracker) return s;
        return {
          ...s,
          successRate: this.visibleSuccessRate(tracker),
          served: Math.max(0, s.served - tracker.baselineServed),
          failed: Math.max(0, s.failed - tracker.baselineFailed),
        };
      }),
    };
    return {
      t: this.visibleT,
      snapshot,
      dots: this.dots.map(d => ({ ...d })),
      ticker: this.recentEvents.map(e => ({ ...e })),
      banner: this.computeBanner(snapshot),
      focus: this.state.focus,
    };
  }

  render(theme: Theme): string {
    return renderK8s(this.view(), theme);
  }

  describe(): string {
    const base = this.clusterInst.describe();
    const banner = this.computeBanner(this.clusterInst.snapshot());
    return banner ? `${banner}. ${base}` : base;
  }

  metrics(): K8sSceneMetrics {
    const snap = this.clusterInst.snapshot();
    const firstSvc = snap.services[0];
    const primaryDeploy =
      (firstSvc ? snap.deployments.find(d => d.name === firstSvc.selector) : undefined) ??
      snap.deployments[0];

    let restarts = 0;
    for (const node of snap.nodes) {
      for (const pod of node.pods) restarts += pod.restarts;
    }
    for (const pod of snap.unscheduledPods) {
      restarts += pod.restarts;
    }

    const nodesReady = snap.nodes.filter(n => n.status === "Ready").length;
    const tracker = firstSvc ? this.serviceTrackers.get(firstSvc.name) : undefined;
    const successRate = firstSvc
      ? tracker
        ? this.visibleSuccessRate(tracker)
        : firstSvc.successRate
      : 1;

    return {
      t: this.visibleT,
      desired: primaryDeploy ? primaryDeploy.replicas : 0,
      ready: primaryDeploy ? primaryDeploy.readyReplicas : 0,
      updated: primaryDeploy ? primaryDeploy.updatedReplicas : 0,
      pending: snap.unscheduledPods.length,
      restarts,
      successRate,
      rps: firstSvc ? firstSvc.rps : 0,
      nodesReady,
      nodesTotal: snap.nodes.length,
    };
  }

  cluster(): K8sCluster {
    return this.clusterInst;
  }

  private findNextScriptTime(maxStep: number): number | null {
    let earliest: number | null = null;
    for (let i = 0; i < this.state.script.length; i++) {
      if (this.firedIndices.has(i)) continue;
      const at = this.state.script[i].at;
      if (at <= this.visibleT + EPS) {
        return this.visibleT;
      }
      if (at <= this.visibleT + maxStep + EPS) {
        if (earliest === null || at < earliest) {
          earliest = at;
        }
      }
    }
    return earliest;
  }

  private fireDueScripts(): void {
    let firedAny = false;
    for (let i = 0; i < this.state.script.length; i++) {
      if (this.firedIndices.has(i)) continue;
      if (this.state.script[i].at <= this.visibleT + EPS) {
        this.firedIndices.add(i);
        this.applyOp(this.state.script[i].op);
        firedAny = true;
      }
    }
    if (firedAny) {
      this.trackClusterMetadata(this.clusterInst.drainEvents(), true);
      this.syncDeployReplicas();
    }
  }

  private advance(stepDt: number): void {
    this.visibleT += stepDt;
    this.clusterInst.update(stepDt);

    // Advance existing dots
    const dotRate = this.reduced ? 6 : 1 / DOT_TRAVEL_S;
    const nextDots: K8sDotView[] = [];
    for (const d of this.dots) {
      const nextProgress = d.progress + stepDt * dotRate;
      if (nextProgress < 1) {
        nextDots.push({ ...d, progress: nextProgress });
      }
    }

    // Drain events and flows from cluster
    this.trackClusterMetadata(this.clusterInst.drainEvents(), true);
    const flows = this.clusterInst.drainFlows();
    for (const flow of flows) {
      nextDots.push({
        service: flow.service,
        pod: flow.pod,
        ok: flow.ok,
        progress: 0,
        spread: this.dotRng() * 2 - 1,
      });
    }
    this.dots = nextDots.length > MAX_DOTS ? nextDots.slice(-MAX_DOTS) : nextDots;

    if (this.hpaBanner && this.visibleT >= this.hpaBanner.untilVisibleT - EPS) {
      this.hpaBanner = null;
    }

    this.updateServiceTrackers();
    this.syncDeployReplicas();
  }

  private resetServiceTrackers(): void {
    this.serviceTrackers.clear();
    const snap = this.clusterInst.snapshot();
    for (const s of snap.services) {
      this.serviceTrackers.set(s.name, {
        baselineServed: s.served,
        baselineFailed: s.failed,
        lastServed: s.served,
        lastFailed: s.failed,
        history: [],
      });
    }
  }

  private updateServiceTrackers(): void {
    const snap = this.clusterInst.snapshot();
    const activeNames = new Set<string>();
    for (const s of snap.services) {
      activeNames.add(s.name);
      let tr = this.serviceTrackers.get(s.name);
      if (!tr) {
        tr = {
          baselineServed: 0,
          baselineFailed: 0,
          lastServed: 0,
          lastFailed: 0,
          history: [],
        };
        this.serviceTrackers.set(s.name, tr);
      }
      const ok = Math.max(0, s.served - tr.lastServed);
      const fail = Math.max(0, s.failed - tr.lastFailed);
      tr.lastServed = s.served;
      tr.lastFailed = s.failed;
      tr.history.push({ t: this.visibleT, ok, fail });
      while (tr.history.length > 0 && this.visibleT - tr.history[0].t > TIMING.trafficWindowS + EPS) {
        tr.history.shift();
      }
    }
    for (const key of this.serviceTrackers.keys()) {
      if (!activeNames.has(key)) {
        this.serviceTrackers.delete(key);
      }
    }
  }

  private visibleSuccessRate(tr: VisibleServiceTracker): number {
    let ok = 0;
    let fail = 0;
    for (const entry of tr.history) {
      ok += entry.ok;
      fail += entry.fail;
    }
    return ok + fail > 0 ? ok / (ok + fail) : 1;
  }

  private trackClusterMetadata(events: LogEvent[], recordTicker: boolean): void {
    const snap = this.clusterInst.snapshot();

    for (const ev of events) {
      if (ev.kind === "Node" && ev.reason === "NodeNotReady") {
        this.notReadySince.set(ev.object, ev.t);
      } else if (ev.kind === "Node" && ev.reason === "NodeReady") {
        this.notReadySince.delete(ev.object);
      } else if (ev.kind === "HorizontalPodAutoscaler" && ev.reason === "SuccessfulRescale") {
        const hpa = snap.hpas.find(h => h.name === ev.object);
        const match = /New size:\s*(\d+)/.exec(ev.msg);
        const to = match ? Number(match[1]) : hpa?.desiredReplicas;
        if (hpa && to !== undefined) {
          const from = this.prevDeployReplicas.get(hpa.deployment) ?? hpa.currentReplicas;
          this.hpaBanner = {
            deployment: hpa.deployment,
            from,
            to,
            untilVisibleT: this.visibleT + HPA_BANNER_HOLD_S,
          };
        }
      }

      if (recordTicker) {
        this.recentEvents.push({
          t: Math.max(0, ev.t - this.clusterTimeOffset),
          reason: ev.reason,
          object: ev.object,
          msg: ev.msg,
          level: ev.level,
        });
      }
    }

    if (recordTicker && this.recentEvents.length > MAX_TICKER_EVENTS) {
      this.recentEvents = this.recentEvents.slice(-MAX_TICKER_EVENTS);
    }

    // Fallback tracking for any NotReady nodes missing an explicit event timestamp
    for (const n of snap.nodes) {
      if (n.status === "NotReady" && !this.notReadySince.has(n.name)) {
        this.notReadySince.set(n.name, snap.t);
      } else if (n.status === "Ready" && this.notReadySince.has(n.name)) {
        this.notReadySince.delete(n.name);
      }
    }
  }

  private syncDeployReplicas(): void {
    const snap = this.clusterInst.snapshot();
    for (const d of snap.deployments) {
      this.prevDeployReplicas.set(d.name, d.replicas);
    }
  }

  private applyOp(op: SceneOp): void {
    switch (op.op) {
      case "scale":
        this.clusterInst.scale(op.deployment, op.replicas);
        break;
      case "deletePod": {
        const snap = this.clusterInst.snapshot();
        const pods = [...snap.nodes.flatMap(n => n.pods), ...snap.unscheduledPods]
          .filter(p => p.deployment === op.deployment && !p.terminating)
          .sort((a, b) => compareAscii(a.name, b.name));
        const target = pods[op.index];
        if (target) {
          this.clusterInst.deletePod(target.name);
        }
        break;
      }
      case "setImage":
        this.clusterInst.setImage(op.deployment, op.image);
        break;
      case "rollback":
        this.clusterInst.rollback(op.deployment);
        break;
      case "setProbe":
        this.clusterInst.setProbe(op.deployment, op.on);
        break;
      case "setLiveness":
        this.clusterInst.setLiveness(op.deployment, op.on);
        break;
      case "setStartupProbe":
        this.clusterInst.setStartupProbe(op.deployment, op.on);
        break;
      case "setPreStop":
        this.clusterInst.setPreStop(op.deployment, op.seconds);
        break;
      case "setStrategy":
        this.clusterInst.setStrategy(op.deployment, {
          maxSurge: op.maxSurge,
          maxUnavailable: op.maxUnavailable,
        });
        break;
      case "setResources":
        this.clusterInst.setResources(op.deployment, op.requests, op.limits);
        break;
      case "createDeployment":
        this.clusterInst.createDeployment(op.spec);
        break;
      case "createService":
        this.clusterInst.createService(op.spec);
        break;
      case "setTraffic":
        this.clusterInst.setTraffic(op.service, op.rps);
        break;
      case "createHpa":
        this.clusterInst.createHpa(op.spec);
        break;
      case "createPdb":
        this.clusterInst.createPdb(op.spec);
        break;
      case "addNode":
        this.clusterInst.addNode(op.size);
        break;
      case "killNode":
        this.clusterInst.killNode(op.node);
        break;
      case "drain":
        this.clusterInst.drain(op.node);
        break;
      case "cordon":
        this.clusterInst.cordon(op.node);
        break;
      case "setAutoscaler":
        this.clusterInst.setAutoscaler(op.cfg);
        break;
    }
  }

  private computeBanner(snap: ClusterSnapshot): string | null {
    // 1. NotReady node (highest priority)
    const notReadyNode = snap.nodes.find(n => n.status === "NotReady");
    if (notReadyNode) {
      if (notReadyNode.pods.length > 0) {
        const since = this.notReadySince.get(notReadyNode.name) ?? snap.t;
        const remaining = Math.max(1, Math.ceil(TIMING.podEvictionTimeoutS - (snap.t - since) - EPS));
        return `${notReadyNode.name} is NotReady · pods will be evicted in ${remaining} s`;
      }
      return `${notReadyNode.name} is NotReady · pods evicted`;
    }

    // 2. Rollout stuck / crashing pods
    const allPods = [...snap.nodes.flatMap(n => n.pods), ...snap.unscheduledPods];
    const brokenStatuses = new Set([
      "CrashLoopBackOff",
      "Error",
      "OOMKilled",
      "ImagePullBackOff",
      "ErrImagePull",
    ]);
    for (const d of snap.deployments) {
      const brokenPod = allPods.find(
        p =>
          p.deployment === d.name &&
          !p.terminating &&
          (brokenStatuses.has(p.status) || (!p.ready && p.restarts > 0)),
      );
      if (brokenPod) {
        if (!d.rolloutComplete || d.history.length > 0) {
          return "Rollout stuck: new pods never become Ready";
        }
        return `${d.name} failing · ${brokenPod.status}`;
      }
    }

    // 3. Draining node
    const drainingNode = snap.nodes.find(n => n.draining);
    if (drainingNode) {
      return `Draining ${drainingNode.name}`;
    }

    // 4. HPA scaling event
    if (this.hpaBanner && this.visibleT < this.hpaBanner.untilVisibleT - EPS) {
      return `HPA scaling ${this.hpaBanner.deployment} ${this.hpaBanner.from} → ${this.hpaBanner.to}`;
    }

    // 5. Active rollout (new ReplicaSet scaling in or old ReplicaSet still draining)
    const rolling = snap.deployments.find(
      d =>
        !d.rolloutComplete &&
        (d.updatedReplicas < d.replicas ||
          d.replicaSets.some(rs => rs.revision !== d.revision && (rs.desired > 0 || rs.pods.length > 0))),
    );
    if (rolling) {
      return `Rolling out ${rolling.image} · ${rolling.updatedReplicas} of ${rolling.replicas} updated`;
    }

    // 6. Cluster autoscaler provisioning
    if (snap.autoscaler.provisioning) {
      const eta = Math.max(1, Math.ceil(snap.autoscaler.etaS ?? 0));
      return `Cluster autoscaler adding ${snap.autoscaler.nodeSize} node (${eta} s)`;
    }

    return null;
  }
}
