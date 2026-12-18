import type {
  DeploymentView,
  HpaView,
  PdbView,
  PodView,
  ResourceSpec,
  ServiceView,
} from "./types.ts";

export interface YamlLookup {
  deployments: DeploymentView[];
  services: ServiceView[];
  hpas: HpaView[];
  pdbs: PdbView[];
  pods: PodView[];
}

function renderResources(indent: string, requests: ResourceSpec, limits: ResourceSpec | null): string[] {
  const lines = [
    `${indent}resources:`,
    `${indent}  requests:`,
    `${indent}    cpu: ${requests.cpu}m`,
    `${indent}    memory: ${requests.memory}Mi`,
  ];
  if (limits) {
    lines.push(
      `${indent}  limits:`,
      `${indent}    cpu: ${limits.cpu}m`,
      `${indent}    memory: ${limits.memory}Mi`,
    );
  }
  return lines;
}

function deploymentYaml(d: DeploymentView): string {
  const lines = [
    `apiVersion: apps/v1`,
    `kind: Deployment`,
    `metadata:`,
    `  name: ${d.name}`,
    `  labels:`,
    `    app: ${d.name}`,
    `spec:`,
    `  replicas: ${d.replicas}`,
    `  strategy:`,
    `    type: RollingUpdate`,
    `    rollingUpdate:`,
    `      maxSurge: ${d.strategy.maxSurge}`,
    `      maxUnavailable: ${d.strategy.maxUnavailable}`,
    `  selector:`,
    `    matchLabels:`,
    `      app: ${d.name}`,
    `  template:`,
    `    metadata:`,
    `      labels:`,
    `        app: ${d.name}`,
    `    spec:`,
    `      containers:`,
    `        - name: ${d.name}`,
    `          image: ${d.image}`,
    `          ports:`,
    `            - containerPort: 80`,
    ...renderResources("          ", d.requests, d.limits),
  ];
  lines.push(...renderProbes("          ", d));
  return lines.join("\n");
}

function serviceYaml(s: ServiceView): string {
  return [
    `apiVersion: v1`,
    `kind: Service`,
    `metadata:`,
    `  name: ${s.name}`,
    `spec:`,
    `  type: ${s.type}`,
    `  selector:`,
    `    app: ${s.selector}`,
    `  ports:`,
    `    - port: ${s.port}`,
    `      targetPort: 80`,
    `      protocol: TCP`,
  ].join("\n");
}

function hpaYaml(h: HpaView): string {
  return [
    `apiVersion: autoscaling/v2`,
    `kind: HorizontalPodAutoscaler`,
    `metadata:`,
    `  name: ${h.name}`,
    `spec:`,
    `  scaleTargetRef:`,
    `    apiVersion: apps/v1`,
    `    kind: Deployment`,
    `    name: ${h.deployment}`,
    `  minReplicas: ${h.min}`,
    `  maxReplicas: ${h.max}`,
    `  metrics:`,
    `    - type: Resource`,
    `      resource:`,
    `        name: cpu`,
    `        target:`,
    `          type: Utilization`,
    `          averageUtilization: ${h.targetCpu}`,
  ].join("\n");
}

function pdbYaml(p: PdbView): string {
  return [
    `apiVersion: policy/v1`,
    `kind: PodDisruptionBudget`,
    `metadata:`,
    `  name: ${p.name}`,
    `spec:`,
    `  minAvailable: ${p.minAvailable}`,
    `  selector:`,
    `    matchLabels:`,
    `      app: ${p.deployment}`,
  ].join("\n");
}

function podYaml(p: PodView): string {
  const lines = [
    `apiVersion: v1`,
    `kind: Pod`,
    `metadata:`,
    `  name: ${p.name}`,
    `  labels:`,
    `    app: ${p.deployment}`,
    `spec:`,
  ];
  if (p.node !== null) {
    lines.push(`  nodeName: ${p.node}`);
  }
  lines.push(
    `  containers:`,
    `    - name: ${p.deployment}`,
    `      image: ${p.image}`,
    `      ports:`,
    `        - containerPort: 80`,
    ...renderResources("      ", p.requests, p.limits),
  );
  lines.push(...renderProbes("      ", p));
  lines.push(`status:`, `  phase: ${p.phase}`);
  if (p.ip !== null) {
    lines.push(`  podIP: ${p.ip}`);
  }
  if (p.reason !== null) {
    lines.push(`  reason: ${p.reason}`);
  }
  return lines.join("\n");
}

export function formatYaml(lookup: YamlLookup, kind: string, name: string): string {
  const norm = kind.trim().toLowerCase();
  switch (norm) {
    case "deployment":
    case "deployments":
    case "deploy": {
      const d = lookup.deployments.find(x => x.name === name);
      return d ? deploymentYaml(d) : `# Error: Deployment "${name}" not found`;
    }
    case "service":
    case "services":
    case "svc": {
      const s = lookup.services.find(x => x.name === name);
      return s ? serviceYaml(s) : `# Error: Service "${name}" not found`;
    }
    case "horizontalpodautoscaler":
    case "horizontalpodautoscalers":
    case "hpa": {
      const h = lookup.hpas.find(x => x.name === name || x.deployment === name);
      return h ? hpaYaml(h) : `# Error: HorizontalPodAutoscaler "${name}" not found`;
    }
    case "poddisruptionbudget":
    case "poddisruptionbudgets":
    case "pdb": {
      const p = lookup.pdbs.find(x => x.name === name || x.deployment === name);
      return p ? pdbYaml(p) : `# Error: PodDisruptionBudget "${name}" not found`;
    }
    case "pod":
    case "pods":
    case "po": {
      const p = lookup.pods.find(x => x.name === name);
      return p ? podYaml(p) : `# Error: Pod "${name}" not found`;
    }
    default:
      return `# Error: unsupported kind "${kind}". Supported: Deployment, Service, HorizontalPodAutoscaler, PodDisruptionBudget, Pod.`;
  }
}

/** Probes and the preStop hook, indented under a container. */
function renderProbes(
  ind: string,
  c: { readinessProbe: boolean; livenessProbe: boolean; startupProbe: boolean; preStopS: number },
): string[] {
  const probe = (name: string, path: string, extra: string[]) => [
    `${ind}${name}:`,
    `${ind}  httpGet:`,
    `${ind}    path: ${path}`,
    `${ind}    port: 80`,
    ...extra.map(e => `${ind}  ${e}`),
  ];
  const out: string[] = [];
  if (c.startupProbe) out.push(...probe("startupProbe", "/livez", ["periodSeconds: 5", "failureThreshold: 12"]));
  if (c.livenessProbe) out.push(...probe("livenessProbe", "/livez", ["periodSeconds: 10", "failureThreshold: 3"]));
  if (c.readinessProbe) out.push(...probe("readinessProbe", "/ready", ["periodSeconds: 5"]));
  if (c.preStopS > 0) {
    out.push(`${ind}lifecycle:`, `${ind}  preStop:`, `${ind}    exec:`, `${ind}      command: ["sleep", "${c.preStopS}"]`);
  }
  return out;
}
