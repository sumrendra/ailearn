/**
 * The Kubernetes Cluster Lab's diagnosis box: the most important thing wrong right now (or the next
 * step of the running challenge), in plain words, with one fix. Pure: reads a ClusterSnapshot only.
 *
 * Every fix carries `op`, the exact change that solves it. A `direct` fix is applied by its button
 * (kill, drain or add a node); any other opens the right object with the one control lit up
 * (`target` + `focus`), and that control does the same change. `applyK8sOp` is shared by the lab and
 * the tests, so following the box in a test is following it in the lab.
 */
import { IMAGES, NODE_SIZES, type K8sCluster } from "./cluster.ts";
import type { ClusterSnapshot, DeploymentView, NodeSize, PodView, ResourceSpec } from "./types.ts";

export type K8sFocus =
  | "image"
  | "rollback"
  | "replicas"
  | "memory"
  | "readiness"
  | "startup"
  | "prestop"
  | "maxUnavailable"
  | "hpa"
  | "pdb"
  | "selector"
  | "autoscaler";

export type K8sTarget = { kind: "deploy"; name: string } | { kind: "svc"; name: string } | { kind: "overview" };

export type K8sOp =
  | { kind: "readiness"; deploy: string }
  | { kind: "startup"; deploy: string }
  | { kind: "prestop"; deploy: string }
  | { kind: "image"; deploy: string; image: string }
  | { kind: "rollback"; deploy: string }
  | { kind: "scale"; deploy: string; replicas: number }
  | { kind: "resources"; deploy: string; requests: ResourceSpec; limits: ResourceSpec | null }
  | { kind: "no-unavailable"; deploy: string }
  | { kind: "hpa"; deploy: string; min: number; max: number }
  | { kind: "pdb"; deploy: string; minAvailable: number }
  | { kind: "selector"; svc: string; selector: string }
  | { kind: "autoscaler" }
  | { kind: "kill-node"; node: string }
  | { kind: "restart-node"; node: string }
  | { kind: "drain"; node: string }
  | { kind: "add-node"; size: NodeSize }
  | { kind: "remove-node"; node: string }
  | { kind: "restart-challenge" };

export interface K8sFix {
  /** Button text for a direct fix; otherwise what to change, shown after "Try:". */
  label: string;
  direct: boolean;
  target?: K8sTarget;
  focus?: K8sFocus;
  op: K8sOp;
}

export interface K8sDiagnosis {
  level: "ok" | "warn" | "bad";
  title: string;
  why: string;
  fix: K8sFix | null;
}

/** What the inspector's "Add HPA" button creates: the same numbers the diagnosis follows. */
export const defaultHpa = (replicas: number) => ({ min: Math.max(1, replicas), max: Math.max(12, replicas * 2), targetCpu: 70 });
/** What the inspector's "Add PDB" button creates. */
export const defaultPdb = (replicas: number) => ({ minAvailable: Math.max(1, replicas - 1) });

export function applyK8sOp(c: K8sCluster, op: K8sOp): string | null {
  const d = "deploy" in op ? c.snapshot().deployments.find((x) => x.name === op.deploy) : undefined;
  switch (op.kind) {
    case "readiness":
      return c.setProbe(op.deploy, true);
    case "startup":
      return c.setStartupProbe(op.deploy, true);
    case "prestop":
      return c.setPreStop(op.deploy, 2);
    case "image":
      return c.setImage(op.deploy, op.image);
    case "rollback":
      return c.rollback(op.deploy);
    case "scale":
      return c.scale(op.deploy, op.replicas);
    case "resources":
      return c.setResources(op.deploy, op.requests, op.limits);
    case "no-unavailable":
      return d ? c.setStrategy(op.deploy, { maxSurge: Math.max(1, d.strategy.maxSurge), maxUnavailable: 0 }) : "no such deployment";
    case "hpa":
      return c.createHpa({ deployment: op.deploy, min: op.min, max: op.max, targetCpu: 70 });
    case "pdb":
      return c.createPdb({ deployment: op.deploy, minAvailable: op.minAvailable });
    case "selector":
      return c.setSelector(op.svc, op.selector);
    case "autoscaler":
      return c.setAutoscaler({ enabled: true });
    case "kill-node":
      return c.killNode(op.node);
    case "restart-node":
      return c.restartNode(op.node);
    case "drain":
      return c.drain(op.node);
    case "add-node":
      return c.addNode(op.size);
    case "remove-node":
      return c.removeNode(op.node);
    case "restart-challenge":
      c.restartChallenge();
      return null;
  }
}

const ok = (title: string, why: string): K8sDiagnosis => ({ level: "ok", title, why, fix: null });
const deployFix = (d: DeploymentView, focus: K8sFocus, label: string, op: K8sOp): K8sFix => ({ label, direct: false, target: { kind: "deploy", name: d.name }, focus, op });
const podsOf = (s: ClusterSnapshot, name: string): PodView[] => s.nodes.flatMap((n) => n.pods).filter((p) => p.deployment === name && !p.terminating);
const nodeRunning = (s: ClusterSnapshot, name: string) => s.nodes.find((n) => n.status === "Ready" && n.reachable && !n.cordoned && n.pods.some((p) => p.deployment === name && !p.terminating));
const settled = (d: DeploymentView) => d.rolloutComplete && d.readyReplicas >= d.replicas;
const MEM_STEPS = [128, 256, 512, 1024];

/** The next step of a running challenge, or null when the general rules say it best. */
function challengeStep(s: ClusterSnapshot): K8sDiagnosis | null {
  const c = s.challenge;
  if (!c) return null;
  if (c.won) return ok("Challenge complete", c.win);
  if (c.failMsg) {
    return { level: "bad", title: "Not this time", why: c.failMsg, fix: { label: "Restart the challenge", direct: true, op: { kind: "restart-challenge" } } };
  }
  const dep = (name: string) => s.deployments.find((d) => d.name === name);
  switch (c.id) {
    case "zero-downtime": {
      const d = dep("web");
      if (!d) return null;
      if (!d.readinessProbe) {
        return {
          level: "warn",
          title: "New pods would get traffic too early",
          why: "Without a readiness probe a pod joins the Service the moment it starts, but web needs 3 s to warm up. Every request it gets in that time fails.",
          fix: deployFix(d, "readiness", "Turn on the readiness probe", { kind: "readiness", deploy: d.name }),
        };
      }
      if (d.strategy.maxUnavailable > 0) {
        return {
          level: "warn",
          title: "The rollout may stop old pods first",
          why: `maxUnavailable is ${d.strategy.maxUnavailable}, so an old pod can stop before its replacement is Ready, and 2 pods carry all the traffic.`,
          fix: deployFix(d, "maxUnavailable", "Set maxUnavailable to 0", { kind: "no-unavailable", deploy: d.name }),
        };
      }
      if (d.image !== "web:1.1") {
        return { level: "ok", title: "Ready to roll out", why: "New pods only get traffic once Ready, and no old pod stops early.", fix: deployFix(d, "image", "Set the image to web:1.1", { kind: "image", deploy: d.name, image: "web:1.1" }) };
      }
      return ok("Rolling out", "Each new pod gets traffic once its readiness probe passes; then one old pod stops.");
    }
    case "node-failure": {
      const d = dep("web");
      if (!d) return null;
      const down = s.nodes.find((n) => n.status !== "Ready" || !n.reachable);
      if (down) return ok("Holding", `${down.name} is down and the other replica keeps serving. Kubernetes replaces the lost pod on another node.`);
      if (d.replicas < 2) {
        return {
          level: "warn",
          title: "One replica means one node away from an outage",
          why: "If the node running web dies, nothing serves until Kubernetes notices (about 5 s here) and starts a new pod elsewhere.",
          fix: deployFix(d, "replicas", "Scale web to 2 replicas", { kind: "scale", deploy: d.name, replicas: 2 }),
        };
      }
      if (!settled(d)) return ok("Wait for the new pod", "It must be Ready before it can take over. Watch it on the board.");
      const node = nodeRunning(s, "web");
      return {
        level: "ok",
        title: "Ready for the test",
        why: "web runs on two nodes. Kill one of them: the other replica keeps serving.",
        fix: node ? { label: `Kill ${node.name}`, direct: true, op: { kind: "kill-node", node: node.name } } : null,
      };
    }
    case "bad-deploy": {
      const d = dep("web");
      if (!d) return null;
      if (!IMAGES[d.image]?.healthy) {
        return {
          level: "bad",
          title: `${d.image} crashes on start`,
          why: "The rollout stalled: new pods never became Ready, so the old ones kept running. The deployment still remembers the previous revision.",
          fix: deployFix(d, "rollback", "Roll back (rollout undo)", { kind: "rollback", deploy: d.name }),
        };
      }
      return ok("Rolling back", "The previous template is coming back pod by pod.");
    }
    case "fit-it": {
      const large = s.nodes.find((n) => n.size === "large");
      const big = s.unscheduledPods.find((p) => p.requests.cpu > Math.max(...s.nodes.map((n) => n.allocatable.cpu)));
      if (big && !large) {
        return {
          level: "bad",
          title: `${big.deployment} fits on no node`,
          why: `It requests ${big.requests.cpu / 1000} CPU and a small node has 2 in total. A pod must fit on one node, so three small nodes can't hold it, however much room they have together.`,
          fix: { label: "Add a large node", direct: true, op: { kind: "add-node", size: "large" } },
        };
      }
      if (s.totalCost > 160 && large) {
        const small = s.nodes.find((n) => n.size !== "large");
        return {
          level: "warn",
          title: `$${s.totalCost} a month is over budget`,
          why: "The large node holds 8 CPU, as much as the small ones together. Remove them one at a time: their pods move to the large node.",
          fix: small ? { label: `Remove ${small.name}`, direct: true, op: { kind: "remove-node", node: small.name } } : null,
        };
      }
      return null;
    }
    case "spike": {
      const d = dep("web");
      if (!d) return null;
      if (!s.hpas.some((h) => h.deployment === "web")) {
        const h = defaultHpa(d.replicas);
        return {
          level: "warn",
          title: "Nothing will add pods when traffic rises",
          why: "Three web pods handle today's traffic. At 4× they run out of CPU and requests fail. A HorizontalPodAutoscaler adds pods as CPU use rises.",
          fix: deployFix(d, "hpa", `Add an HPA (${h.min}–${h.max} pods)`, { kind: "hpa", deploy: d.name, min: h.min, max: h.max }),
        };
      }
      if (!s.autoscaler.enabled) {
        return {
          level: "warn",
          title: "New pods will have nowhere to run",
          why: "The nodes fit about one more web pod. The extra pods the HPA asks for will stay Pending unless something adds nodes.",
          fix: { label: "Turn on the cluster autoscaler", direct: false, target: { kind: "overview" }, focus: "autoscaler", op: { kind: "autoscaler" } },
        };
      }
      return null;
    }
    case "drain-safely": {
      const d = dep("web");
      if (!d) return null;
      if (s.nodes.some((n) => n.cordoned)) return null;
      if (d.replicas < 3) {
        return {
          level: "warn",
          title: "A drain would take web below 2 pods",
          why: "web has 2 pods. Draining a node evicts one, leaving 1 until it's replaced. A spare replica lets one move while 2 keep serving.",
          fix: deployFix(d, "replicas", "Scale web to 3 replicas", { kind: "scale", deploy: d.name, replicas: 3 }),
        };
      }
      if (!s.pdbs.some((p) => p.deployment === "web" && p.minAvailable >= 2)) {
        return {
          level: "warn",
          title: "Nothing stops a drain evicting too many",
          why: "A drain evicts every pod on the node at once. A PodDisruptionBudget makes each eviction wait while fewer than 2 web pods are Ready.",
          fix: deployFix(d, "pdb", "Add a PDB (min 2 available)", { kind: "pdb", deploy: d.name, minAvailable: Math.max(2, defaultPdb(d.replicas).minAvailable) }),
        };
      }
      if (!settled(d)) return ok("Wait for the new pod", "The budget counts Ready pods, so let the third one get Ready first.");
      const node = nodeRunning(s, "web");
      return {
        level: "ok",
        title: "Ready for maintenance",
        why: "3 replicas and a budget of 2: the drain can move one pod at a time.",
        fix: node ? { label: `Drain ${node.name}`, direct: true, op: { kind: "drain", node: node.name } } : null,
      };
    }
    case "graceful-shutdown": {
      const d = dep("web");
      if (!d) return null;
      if (d.preStopS === 0) {
        return {
          level: "warn",
          title: "A stopping pod gets requests it won't answer",
          why: "When a pod starts terminating it leaves the endpoints, but kube-proxy hears about it about 1.5 s later. If the pod stops at once, requests sent in that gap fail.",
          fix: deployFix(d, "prestop", "Add a preStop sleep", { kind: "prestop", deploy: d.name }),
        };
      }
      if (!settled(d)) return ok("Wait for the rollout", "Adding the hook changed the pod template, so every pod is replaced. Scale down once it finishes.");
      if (d.replicas > 3) return { level: "ok", title: "Now scale down", why: "Every pod now keeps serving for 2 s after it starts terminating.", fix: deployFix(d, "replicas", "Scale web to 3 replicas", { kind: "scale", deploy: d.name, replicas: 3 }) };
      if (d.image !== "web:1.1") return { level: "ok", title: "Now roll out web:1.1", why: "Old pods will drain cleanly as new ones take over.", fix: deployFix(d, "image", "Set the image to web:1.1", { kind: "image", deploy: d.name, image: "web:1.1" }) };
      return ok("Rolling out", "Old pods keep serving through their preStop sleep while the endpoint change spreads.");
    }
    case "slow-start":
      if (dep("orders")?.startupProbe) return ok("Starting up", "Liveness waits until the startup probe has passed once, so orders can take its 9 s.");
      return null;
    default:
      return null;
  }
}

/** Pods that crash, are killed or can't start, by deployment. */
function crashProblem(s: ClusterSnapshot): K8sDiagnosis | null {
  for (const d of s.deployments) {
    const img = IMAGES[d.image];
    if (!img) continue;
    const pods = podsOf(s, d.name);
    const oom = pods.some((p) => p.status === "OOMKilled" || p.lastState?.reason === "OOMKilled");
    if (img.leakMiPerS > 0 && d.history.length > 0) {
      return {
        level: "bad",
        title: `${d.image} leaks memory`,
        why: `Its memory grows about ${img.leakMiPerS} Mi/s until it hits the limit and is OOMKilled (exit 137). A bigger limit only delays the next kill: go back to the image before it.`,
        fix: deployFix(d, "rollback", "Roll back (rollout undo)", { kind: "rollback", deploy: d.name }),
      };
    }
    if (img.memoryMi && d.limits && d.limits.memory < img.memoryMi) {
      const next = MEM_STEPS.find((m) => m >= img.memoryMi!) ?? 1024;
      return {
        level: "bad",
        title: `${d.name} needs more memory than its limit`,
        why: `${d.image} uses about ${img.memoryMi} Mi from the start, but the limit is ${d.limits.memory} Mi, so it's OOMKilled (exit 137) every time it warms up. This isn't a leak: give it the memory.`,
        fix: deployFix(d, "memory", `Set its memory request to ${next} Mi`, {
          kind: "resources",
          deploy: d.name,
          requests: { ...d.requests, memory: next },
          limits: { cpu: d.limits.cpu, memory: Math.max(d.limits.memory, next) },
        }),
      };
    }
    if (d.livenessProbe && !d.startupProbe && img.warmupS > 4 && pods.some((p) => p.restarts > 0)) {
      return {
        level: "bad",
        title: `${d.name} is killed before it finishes starting`,
        why: `It needs about ${img.warmupS} s to start, but the liveness probe starts checking after 4 s, fails, and restarts it. Removing liveness would hide a hung app: hold it off until the app has started instead.`,
        fix: deployFix(d, "startup", "Turn on the startup probe", { kind: "startup", deploy: d.name }),
      };
    }
    if ((!img.healthy || img.missing) && !oom) {
      const why = img.missing
        ? `There's no image called ${d.image}, so the kubelet can't pull it (ErrImagePull, then ImagePullBackOff).`
        : `${d.image} crashes soon after it starts (CrashLoopBackOff). Its pods never get Ready.`;
      return d.history.length > 0
        ? { level: "bad", title: `${d.name}'s new pods can't run`, why, fix: deployFix(d, "rollback", "Roll back (rollout undo)", { kind: "rollback", deploy: d.name }) }
        : { level: "bad", title: `${d.name}'s pods can't run`, why, fix: deployFix(d, "image", "Pick a working image", { kind: "image", deploy: d.name, image: "web:1.0" }) };
    }
  }
  return null;
}

function pendingProblem(s: ClusterSnapshot): K8sDiagnosis | null {
  // a new pod waits a moment for the scheduler: only call it a problem once it has waited
  const p = s.unscheduledPods.find((x) => x.age > 2);
  if (!p) return null;
  const maxCpu = Math.max(0, ...s.nodes.map((n) => n.allocatable.cpu));
  const maxMem = Math.max(0, ...s.nodes.map((n) => n.allocatable.memory));
  if (p.requests.cpu > maxCpu || p.requests.memory > maxMem) {
    const size = (Object.keys(NODE_SIZES) as NodeSize[]).find((k) => NODE_SIZES[k].cpu >= p.requests.cpu && NODE_SIZES[k].memory >= p.requests.memory) ?? "large";
    return {
      level: "bad",
      title: `${p.deployment} fits on no node`,
      why: `Each pod asks for ${p.requests.cpu}m CPU and ${p.requests.memory} Mi, more than any node has. A pod must fit on one node.`,
      fix: { label: `Add a ${size} node`, direct: true, op: { kind: "add-node", size } },
    };
  }
  if (s.autoscaler.provisioning) return ok("Adding a node", `${s.unscheduledPods.length} pod(s) wait for room; the cluster autoscaler is bringing up a node.`);
  if (!s.autoscaler.enabled) {
    return {
      level: "bad",
      title: `${s.unscheduledPods.length} pod${s.unscheduledPods.length === 1 ? " is" : "s are"} Pending`,
      why: "No node has enough unrequested CPU or memory left. The scheduler places pods by what they request, not by what they use.",
      fix: { label: "Add a node", direct: true, op: { kind: "add-node", size: "medium" } },
    };
  }
  return null;
}

function serviceProblem(s: ClusterSnapshot): K8sDiagnosis | null {
  for (const svc of s.services) {
    if (svc.endpoints.length > 0) continue;
    const exists = s.deployments.some((d) => d.name === svc.selector);
    if (exists) continue;
    const guess = s.deployments.find((d) => svc.selector.startsWith(d.name) || d.name.startsWith(svc.selector)) ?? s.deployments[0];
    return {
      level: "bad",
      title: `Service ${svc.name} has no endpoints`,
      why: `It sends traffic to pods labelled app=${svc.selector}, and no pod has that label. The pods are healthy; the Service just can't see them.`,
      fix: guess ? { label: `Set its selector to app=${guess.name}`, direct: false, target: { kind: "svc", name: svc.name }, focus: "selector", op: { kind: "selector", svc: svc.name, selector: guess.name } } : null,
    };
  }
  return null;
}

function nodeProblem(s: ClusterSnapshot): K8sDiagnosis | null {
  const down = s.nodes.find((n) => n.status !== "Ready");
  if (down) {
    return {
      level: "warn",
      title: `${down.name} is NotReady`,
      why: "Its pods were evicted and recreated on other nodes, which now carry more. Bring it back to restore the spare capacity.",
      fix: { label: `Restart ${down.name}`, direct: true, op: { kind: "restart-node", node: down.name } },
    };
  }
  return null;
}

function weakSpot(s: ClusterSnapshot): K8sDiagnosis | null {
  for (const d of s.deployments) {
    const served = s.services.some((x) => x.selector === d.name);
    if (!served) continue;
    if (!d.readinessProbe) {
      return {
        level: "warn",
        title: `${d.name} has no readiness probe`,
        why: "Its pods get traffic the moment they start, before they can serve. Every restart or rollout drops requests.",
        fix: deployFix(d, "readiness", "Turn on the readiness probe", { kind: "readiness", deploy: d.name }),
      };
    }
    if (d.replicas === 1) {
      return {
        level: "warn",
        title: `${d.name} runs a single replica`,
        why: "If its node fails, nothing serves until a new pod starts elsewhere.",
        fix: deployFix(d, "replicas", "Scale to 2 replicas", { kind: "scale", deploy: d.name, replicas: 2 }),
      };
    }
  }
  return null;
}

export function diagnoseK8s(s: ClusterSnapshot): K8sDiagnosis {
  const step = challengeStep(s);
  if (step) return step;
  const problem = crashProblem(s) ?? pendingProblem(s) ?? serviceProblem(s) ?? nodeProblem(s);
  if (problem) return problem;
  const failing = s.services.find((x) => x.successRate < 0.99 && x.rps > 0);
  if (failing) {
    const rolling = s.deployments.find((d) => !settled(d));
    if (rolling) return ok(`${rolling.name} is settling`, rolling.rolloutStatus);
    const behind = s.deployments.find((d) => d.name === failing.selector);
    if (behind && podsOf(s, behind.name).every((p) => p.ready && p.restarts === 0)) {
      return ok(`${failing.name} is recovering`, `Its pods are all Ready now. The success rate is measured over the last few seconds, so it climbs back to 100% shortly.`);
    }
    return { level: "warn", title: `${failing.name} is failing ${(100 - failing.successRate * 100).toFixed(1)}% of requests`, why: "Its pods can't keep up or are restarting. Look at the pods behind it and at the event log.", fix: null };
  }
  const rolling = s.deployments.find((d) => !settled(d));
  if (rolling) return ok(`${rolling.name} is settling`, rolling.rolloutStatus);
  const weak = weakSpot(s);
  if (weak) return weak;
  if (!s.deployments.length) return ok("An empty cluster", "Add a deployment and a Service from the + Add menu.");
  return ok("Healthy", "Every pod is Running and Ready, and every Service has endpoints. Try breaking something: kill a node, roll out a bad image.");
}
