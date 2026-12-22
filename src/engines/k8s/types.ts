export type NodeSize = "small" | "medium" | "large";
export type NodeStatus = "Ready" | "NotReady";
export type PodPhase = "Pending" | "Running" | "Succeeded" | "Failed";
export type PodStatus =
  | "Pending"
  | "ContainerCreating"
  | "Running"
  | "Terminating"
  | "CrashLoopBackOff"
  | "ImagePullBackOff"
  | "ErrImagePull"
  | "OOMKilled"
  | "Error"
  | "Completed";

export type ServiceType = "ClusterIP" | "NodePort" | "LoadBalancer";
export type ScenarioId = "starter" | "empty" | "busy";

export interface LabOptions {
  random?: () => number;
}

export interface LogEvent {
  t: number;
  msg: string;
  level: "" | "info" | "ok" | "warn" | "bad";
  kind:
    | "Pod"
    | "Deployment"
    | "ReplicaSet"
    | "Node"
    | "Service"
    | "HorizontalPodAutoscaler"
    | "PodDisruptionBudget"
    | "Cluster";
  object: string;
  reason: string;
}

export interface FlowEvent {
  service: string;
  pod: string | null;
  ok: boolean;
}

export interface ChallengeDef {
  id: string;
  title: string;
  goal: string;
  hint: string;
  win: string;
  instant: boolean;
  holdSeconds: number;
}

export interface ChallengeStatus extends ChallengeDef {
  won: boolean;
  hold: number;
  failMsg: string | null;
}

export interface ResourceSpec {
  /** CPU in millicores (e.g. 250 = 250m = 0.25 vCPU). */
  cpu: number;
  /** Memory in MiB (e.g. 256 = 256Mi). */
  memory: number;
}

export interface RolloutStrategy {
  maxSurge: number;
  maxUnavailable: number;
}

export interface PodTemplateSpec {
  image: string;
  requests: ResourceSpec;
  limits: ResourceSpec | null;
  readinessProbe: boolean;
  /** Liveness probe: restart the container when it stops answering (default off, as in Kubernetes). */
  livenessProbe?: boolean;
  /** Startup probe: hold off liveness until the app has started once (default off). */
  startupProbe?: boolean;
  /** preStop hook: keep serving this many seconds after termination starts, before SIGTERM (default 0). */
  preStopS?: number;
}

export interface ImageSpec {
  tag: string;
  healthy: boolean;
  warmupS: number;
  crashAfterS: number | null;
  leakMiPerS: number;
  missing: boolean;
  /** Steady memory use once running, in Mi (default 120). */
  memoryMi?: number;
  description: string;
}

export interface PodView {
  name: string;
  deployment: string;
  replicaSet: string;
  image: string;
  node: string | null;
  phase: PodPhase;
  status: PodStatus;
  ready: boolean;
  terminating: boolean;
  restarts: number;
  age: number;
  cpu: number;
  memory: number;
  requests: ResourceSpec;
  limits: ResourceSpec | null;
  readinessProbe: boolean;
  reason: string | null;
  ip: string | null;
  livenessProbe: boolean;
  startupProbe: boolean;
  preStopS: number;
  /** Why the container last terminated (describe pod's Last State), or null if it never has. */
  lastState?: LastState | null;
}

export interface NodeView {
  name: string;
  size: NodeSize;
  cost: number;
  status: NodeStatus;
  cordoned: boolean;
  draining: boolean;
  cachedImages: string[];
  /** False from the moment the node dies; status turns NotReady only once the node controller notices. */
  reachable: boolean;
  allocatable: ResourceSpec;
  requested: ResourceSpec;
  used: ResourceSpec;
  age: number;
  pods: PodView[];
}

export interface ReplicaSetView {
  name: string;
  deployment: string;
  revision: number;
  desired: number;
  current: number;
  ready: number;
  image: string;
  age: number;
  pods: string[];
}

export interface DeploymentRevisionView {
  revision: number;
  template: PodTemplateSpec;
}

/** A container's last termination, as describe pod shows it. */
export interface LastState {
  reason: "OOMKilled" | "Error";
  exitCode: number;
}

export interface DeploymentView {
  name: string;
  image: string;
  replicas: number;
  requests: ResourceSpec;
  limits: ResourceSpec | null;
  readinessProbe: boolean;
  livenessProbe: boolean;
  startupProbe: boolean;
  preStopS: number;
  strategy: RolloutStrategy;
  revision: number;
  history: DeploymentRevisionView[];
  readyReplicas: number;
  updatedReplicas: number;
  availableReplicas: number;
  rolloutComplete: boolean;
  rolloutStatus: string;
  age: number;
  replicaSets: ReplicaSetView[];
}

export interface ServiceView {
  name: string;
  selector: string;
  type: ServiceType;
  port: number;
  rps: number;
  clusterIp: string;
  externalIp: string | null;
  endpoints: string[];
  successRate: number;
  served: number;
  failed: number;
  p50Ms: number;
  age: number;
}

export interface HpaView {
  name: string;
  deployment: string;
  min: number;
  max: number;
  targetCpu: number;
  currentUtil: number | null;
  currentReplicas: number;
  desiredReplicas: number;
  stabilizedUntil: number | null;
  age: number;
}

export interface PdbView {
  name: string;
  deployment: string;
  selector: string;
  minAvailable: number;
  currentHealthy: number;
  desiredHealthy: number;
  disruptionsAllowed: number;
  age: number;
}

export interface AutoscalerConfig {
  enabled: boolean;
  maxNodes: number;
  nodeSize: NodeSize;
}

export interface AutoscalerView extends AutoscalerConfig {
  provisioning: boolean;
  etaS: number | null;
}

export interface ClusterSnapshot {
  t: number;
  nodes: NodeView[];
  unscheduledPods: PodView[];
  deployments: DeploymentView[];
  services: ServiceView[];
  hpas: HpaView[];
  pdbs: PdbView[];
  autoscaler: AutoscalerView;
  totalCost: number;
  challenge: ChallengeStatus | null;
  completed: string[];
}

export interface CreateDeploymentSpec {
  name: string;
  image: string;
  replicas: number;
  requests?: ResourceSpec;
  limits?: ResourceSpec | null;
  readinessProbe?: boolean;
  livenessProbe?: boolean;
  startupProbe?: boolean;
  preStopS?: number;
  strategy?: Partial<RolloutStrategy>;
}

export interface CreateServiceSpec {
  name: string;
  selector: string;
  type?: ServiceType;
  port?: number;
  rps?: number;
}

export interface CreateHpaSpec {
  name?: string;
  deployment: string;
  min: number;
  max: number;
  targetCpu: number;
}

export interface CreatePdbSpec {
  name?: string;
  selector?: string;
  deployment?: string;
  minAvailable: number;
}

export interface KubectlContext {
  t: number;
  nodes: NodeView[];
  pods: PodView[];
  deployments: DeploymentView[];
  replicaSets: ReplicaSetView[];
  services: ServiceView[];
  hpas: HpaView[];
  pdbs: PdbView[];
  events: LogEvent[];
}
