/** The Kubernetes Lab challenges as questions with a few moves. Each one plays about a minute on the real cluster engine. */
import { brief, pct, playTopic, strip, type CaseSpec, type CaseTopic, type Move, type Played, type Strip } from "../cases/cases.ts";
import { CHALLENGES, K8sCluster, type LogEvent } from "./cluster.ts";

interface Settings {
  probe: boolean;
  careful: true;
  scale: number;
  hpa: true;
  nodes: "auto" | "small" | "large";
  pdb: true;
  cordon: true;
  undo: true;
  selector: true;
  restart: true;
  webMemory: number;
  apiMemory: number;
  apiUndo: true;
  sleep: true;
  startup: true;
  noLiveness: true;
  cpu: number;
  smaller: true;
}

const MOVES: Record<string, Move<Settings>> = {
  probe: { label: "Add a readiness probe: no traffic until the pod answers", patch: { probe: true }, on: "pods", chip: "readiness probe" },
  careful: { label: "Stop an old pod only when its replacement is ready", patch: { careful: true }, on: "deploy", chip: "maxUnavailable: 0" },
  six: { label: "Run 6 pods instead of 3", patch: { scale: 6 }, on: "pods", chip: "6 pods" },
  three: { label: "Run 3 pods instead of 1", patch: { scale: 3 }, on: "pods", chip: "3 pods" },
  third: { label: "Run a third pod", patch: { scale: 3 }, on: "pods", chip: "3 pods" },
  four: { label: "Run one more pod from the start", patch: { scale: 4 }, on: "pods", chip: "4 pods" },
  pdb: { label: "Set a disruption budget: at least 2 pods ready", patch: { pdb: true }, on: "pods", chip: "budget: min 2" },
  pdb1: { label: "Set a disruption budget for the pod", patch: { pdb: true }, on: "pods", chip: "disruption budget" },
  autoscaler: { label: "Let the cluster add nodes when pods don’t fit", patch: { nodes: "auto" }, on: "nodes", chip: "node autoscaler" },
  hpa: { label: "Add pods when the CPU gets busy (HPA)", patch: { hpa: true }, on: "deploy", chip: "HPA" },
  undo: { label: "Go back to the previous version", patch: { undo: true }, on: "deploy", chip: "rollout undo" },
  delete: { label: "Delete the crashing pod", patch: { restart: true }, on: "pods", chip: "pod deleted" },
  bigNode: { label: "Swap the three small nodes for one large node", patch: { nodes: "large" }, on: "nodes", chip: "1 large node" },
  smallNode: { label: "Add a fourth small node", patch: { nodes: "small" }, on: "nodes", chip: "4 small nodes" },
  smaller: { label: "Let analytics ask for 1 CPU instead of 2.5", patch: { smaller: true }, on: "pods", chip: "asks for 1 CPU" },
  cordon: { label: "Cordon the node first, so nothing new lands on it", patch: { cordon: true }, on: "nodes", chip: "cordoned" },
  selector: { label: "Point the Service at the label the pods have", patch: { selector: true }, on: "service", chip: "app=web" },
  restart: { label: "Restart the pods", patch: { restart: true }, on: "pods", chip: "restarted" },
  webMemory: { label: "Give web four times the memory", patch: { webMemory: 2048 }, on: "web", chip: "limit 2 GB" },
  webUndo: { label: "Roll web back to the version before", patch: { undo: true }, on: "web", chip: "rolled back" },
  apiMemory: { label: "Give api 1 GB instead of 512 MB", patch: { apiMemory: 1024 }, on: "api", chip: "limit 1 GB" },
  sleep: { label: "Let a stopping pod serve 2 more seconds (preStop)", patch: { sleep: true }, on: "pods", chip: "preStop: 2 s" },
  startup: { label: "Add a startup probe: liveness waits until the app is up", patch: { startup: true }, on: "pods", chip: "startup probe" },
  noLiveness: { label: "Remove the liveness probe", patch: { noLiveness: true }, on: "pods", chip: "no liveness probe" },
  cpu: { label: "Give each pod twice the CPU", patch: { cpu: 2 }, on: "pods", chip: "2× CPU" },
};

const SPECS: Record<string, CaseSpec> = {
  "zero-downtime": {
    map: "users > service > pods, deploy",
    hurt: { service: "sends traffic too early", pods: "3 s to warm up", deploy: "stops one old pod first" },
    moves: ["probe", ["six", "The new pods still get traffic before they can answer. There are just more of them."], ["careful", "The old pods stay longer. But without a probe, a new pod counts as ready at once and still gets traffic too early."]],
    without: {
      probe: "A new pod gets traffic the moment it starts, and it needs 3 seconds before it can answer.",
    },
  },
  "node-failure": {
    map: "users > service > pods > nodes",
    hurt: { pods: "only one", nodes: "one dies at 10 s" },
    moves: [
      ["pdb1", "A budget covers planned work, such as a drain. A crash doesn’t ask."],
      ["autoscaler", "A new node doesn’t help the pod that just died: the only one."],
      "three",
    ],
    without: { three: "The only pod was on the node that died. It takes a while until Kubernetes gives up on the node and starts a new pod." },
    left: "The red dots are requests sent to the dead pod, in the seconds before Kubernetes noticed.",
  },
  "bad-deploy": {
    map: "deploy > pods",
    hurt: { deploy: "stuck on 2.0-bad", pods: "1 of 3 crashes" },
    moves: [
      ["delete", "Its replacement runs the same broken version."],
      ["six", "Now more pods run the broken version."],
      "undo",
    ],
    without: { undo: "The new version crashes at every start, so the rollout waits forever." },
  },
  "fit-it": {
    map: "deploy > nodes",
    hurt: { deploy: "analytics: 2.5 CPU", nodes: "3 small, 2 CPU each" },
    moves: [["smallNode", "A pod must fit on one node. Another node with 2 CPUs doesn’t help a pod that asks for 2.5."], "bigNode"],
    without: { bigNode: "No node is big enough for the analytics pod, even when it’s empty." },
  },
  spike: {
    map: "users > deploy > pods > nodes",
    hurt: { users: "4× the traffic from 5 s", pods: "3, all busy", nodes: "almost full" },
    moves: ["hpa", ["four", "It helps, but four pods are still too few for four times the traffic."], "autoscaler"],
    without: {
      hpa: "Three pods get four times the traffic, and nobody adds more.",
      autoscaler: "More pods were asked for, but they don’t fit on the two nodes. They wait.",
    },
    left: "The red dots are from the start of the peak: new pods and a new node need a few seconds.",
  },
  "drain-safely": {
    map: "service > pods > nodes",
    hurt: { pods: "only 2", nodes: "one is drained at 10 s" },
    moves: ["pdb", ["cordon", "A drain does that by itself. The pod on the node is still evicted at once."], "third"],
    without: {
      pdb: "The drain evicts pods without asking. With luck enough are left, but nothing guarantees it.",
      third: "With two pods and a budget of two, no pod may ever leave. The drain waits forever.",
    },
  },
  "no-endpoints": {
    map: "users > service > pods",
    hurt: { service: "looks for app=web-app", pods: "labelled app=web" },
    moves: [
      ["restart", "New pods with the same label. The Service still can’t find them."],
      ["six", "Six pods that the Service can’t find."],
      "selector",
    ],
    without: { selector: "The pods are fine. The Service looks for a label that no pod has, so it has nowhere to send traffic." },
  },
  "oom-kills": {
    map: "service > web, api",
    hurt: { web: "memory climbs and climbs", api: "needs 640 MB, may use 512" },
    moves: [["webMemory", "It lasts longer, then it’s killed again. A leak fills any limit."], "apiMemory", "webUndo"],
    without: {
      apiMemory: "api 2.0 needs about 640 MB from the start. Its limit is 512.",
      webUndo: "web’s memory grows by 40 MB a second until the kernel kills it.",
    },
  },
  "graceful-shutdown": {
    map: "users > service > pods",
    hurt: { service: "hears about it a moment later", pods: "stop at once" },
    moves: [
      ["careful", "It keeps enough pods. But each pod that stops still drops the requests on their way to it."],
      ["cpu", "Speed isn’t the problem. The pods stop while requests are still coming."],
      "sleep",
    ],
    without: { sleep: "A stopped pod still gets requests for a moment, until every load balancer knows that it’s gone." },
  },
  "slow-start": {
    map: "service > pods",
    hurt: { pods: "needs 9 s, killed sooner" },
    moves: [
      ["noLiveness", "They start now. But a pod that hangs later would never be restarted."],
      ["six", "Six pods that are killed before they’re ready."],
      "startup",
    ],
    without: { startup: "The liveness probe checks an app that is still starting, gets no answer, and restarts it. Every time." },
    left: "The first requests still fail, because the app needs its 9 seconds.",
  },
};

/** On this screen the rollout, the failure or the drain happens by itself. */
const TEXT: Record<string, { pattern: string; goal: string; hint?: string }> = {
  "zero-downtime": { pattern: "Rolling update", goal: "Every release costs some users an error page. A new version of web goes out after 3 seconds. Make sure nobody notices." },
  "node-failure": { pattern: "Replicas", goal: "web runs as a single pod. After 10 seconds, its node dies. Keep the site up.", hint: "How many pods must be running before the node dies, so that one can be missed?" },
  "bad-deploy": { pattern: "Rollback", goal: "The rollout to 2.0-bad is stuck: the new pod crashes again and again. Get all 3 pods running within 30 seconds.", hint: "A Deployment remembers its earlier versions." },
  "fit-it": { pattern: "Scheduling", goal: "The analytics pod has been waiting for a node since it was created. Get every pod running, for at most $160 a month.", hint: "analytics asks for 2.5 CPUs. How many does one small node have?" },
  spike: { pattern: "Autoscaling", goal: "After 5 seconds the traffic quadruples, for 40 seconds. Keep 99% of requests working, with at most 5 nodes.", hint: "Something has to add pods, and those pods have to fit somewhere." },
  "drain-safely": { pattern: "Disruption budget", goal: "A node is drained for maintenance after 10 seconds. Keep at least 2 pods ready the whole time.", hint: "What makes an eviction wait? And can it ever go ahead with only 2 pods?" },
  "no-endpoints": { pattern: "Service and labels", goal: "All 3 pods are running and ready, yet every request fails. Find out why.", hint: "A Service finds its pods by label. Compare the two." },
  "oom-kills": { pattern: "OOMKilled", goal: "Since today’s releases, web and api keep getting killed for using too much memory. Stop it. api has to stay on 2.0.", hint: "One needs more than its limit from the start. The other grows until it reaches any limit. Is that the same fix?" },
  "graceful-shutdown": { pattern: "Graceful shutdown", goal: "web goes from 6 pods to 3 and gets a new version. Each pod that stops takes some requests with it. Lose fewer than 0.5%.", hint: "A pod that stops leaves the list at once, but the load balancers hear about it a moment later. What should the pod do until then?" },
  "slow-start": { pattern: "Startup probe", goal: "orders is a Spring Boot app that needs 9 seconds to start. Its pods restart over and over and are never ready. Fix it, and keep the liveness probe.", hint: "Something kills the app while it’s starting. What could tell it to wait?" },
};

const SCENE: Record<string, { seconds: number; from?: number; service?: string; act?: (k: K8sCluster, t: number) => void }> = {
  "zero-downtime": { seconds: 40, service: "web", act: (k, t) => void (t === 3 && k.setImage("web", "web:1.1")) },
  "node-failure": { seconds: 45, service: "web", act: (k, t) => void (t === 10 && k.killNode(nodeOf(k, "web"))) },
  "bad-deploy": { seconds: 30 },
  "fit-it": { seconds: 30 },
  spike: { seconds: 45, service: "web" },
  "drain-safely": { seconds: 40, service: "web", act: (k, t) => void (t === 10 && k.drain(nodeOf(k, "web"))) },
  "no-endpoints": { seconds: 30, service: "web" },
  "oom-kills": { seconds: 60 },
  "graceful-shutdown": {
    seconds: 70,
    // the rollout that adds a setting still stops old pods without it
    from: 29,
    service: "web",
    act: (k, t) => {
      if (t === 30) k.scale("web", 3);
      if (t === 40) k.setImage("web", "web:1.1");
    },
  },
  "slow-start": { seconds: 45, service: "orders" },
};

/** Quiet events that matter to the story. */
const TELL = new Set(["ScalingReplicaSet", "Killing", "TriggeredScaleUp", "Evicting", "Draining"]);

const allPods = (k: K8sCluster) => {
  const s = k.snapshot();
  return [...s.nodes.flatMap((n) => n.pods), ...s.unscheduledPods];
};
function nodeOf(k: K8sCluster, deployment: string): string {
  return k.snapshot().nodes.find((n) => n.pods.some((p) => p.deployment === deployment))?.name ?? "node-1";
}

function prepare(k: K8sCluster, id: string, o: Partial<Settings>): void {
  const app = id === "slow-start" ? "orders" : "web";
  const must = (err: string | null) => {
    if (err) throw new Error(`${id}: ${err}`);
  };
  if (o.probe) must(k.setProbe(app, true));
  if (o.careful) must(k.setStrategy(app, { maxSurge: 1, maxUnavailable: 0 }));
  if (o.sleep) must(k.setPreStop(app, 2));
  if (o.startup) must(k.setStartupProbe(app, true));
  if (o.noLiveness) must(k.setLiveness(app, false));
  if (o.undo) must(k.rollback(app));
  if (o.scale) must(k.scale(app, o.scale));
  if (o.hpa) must(k.createHpa({ deployment: app, min: 3, max: 12, targetCpu: 70 }));
  if (o.pdb) must(k.createPdb({ selector: app, minAvailable: id === "node-failure" ? 1 : 2 }));
  if (o.selector) must(k.setSelector(app, `app=${app}`));
  if (o.webMemory) must(k.setResources("web", { cpu: 250, memory: 256 }, { cpu: 500, memory: o.webMemory }));
  if (o.apiMemory) must(k.setResources("api", { cpu: 250, memory: o.apiMemory }, { cpu: 500, memory: o.apiMemory }));
  if (o.cpu) must(k.setResources(app, { cpu: 500, memory: 256 }, { cpu: 1000, memory: 512 }));
  if (o.cordon) must(k.cordon(nodeOf(k, app)));
  if (o.restart) for (const p of allPods(k)) if (p.deployment === app && (id !== "bad-deploy" || !p.ready)) must(k.deletePod(p.name));
  if (o.nodes === "auto") must(k.setAutoscaler({ enabled: true, maxNodes: 5, nodeSize: "small" }));
  if (o.nodes === "small") must(k.addNode("small"));
  if (o.nodes === "large") {
    must(k.addNode("large"));
    for (const n of ["node-1", "node-2", "node-3"]) must(k.removeNode(n));
  }
}

function play(id: string, o: Partial<Settings>): Played {
  const k = new K8sCluster();
  k.startChallenge(id);
  k.drainEvents();
  const scene = SCENE[id];
  prepare(k, id, o);

  const log: LogEvent[] = [];
  const bad: number[] = [];
  let total = 0;
  let seen: { ok: number; fail: number } | null = scene.from ? null : { ok: 0, fail: 0 };
  let failing = 0;
  const poor: number[] = [];
  let minReady = Infinity;
  let minRate = 1;
  const kills = new Map<string, number>();
  for (let i = 0; i < scene.seconds * 10; i++) {
    if (i % 10 === 0) scene.act?.(k, i / 10);
    k.update(0.1);
    log.push(...k.drainEvents());
    const s = k.snapshot();
    const svc = s.services.find((x) => x.name === scene.service);
    if (svc && i >= (scene.from ?? 0) * 10) {
      if (seen === null) seen = { ok: Math.round(svc.served), fail: Math.round(svc.failed) };
      const ok = Math.round(svc.served) - seen.ok;
      const fail = Math.round(svc.failed) - seen.fail;
      seen = { ok: Math.round(svc.served), fail: Math.round(svc.failed) };
      for (let n = 0; n < fail; n++) bad.push(total + ok + n);
      total += ok + fail;
      // say when requests start to fail, and when they work again
      if (fail > 0 && !failing) log.push({ t: s.t, msg: "Requests start to fail", level: "bad", kind: "Service", object: svc.name, reason: `fail${s.t}` });
      if (fail > 0) failing = 20;
      else if (failing && --failing === 0) log.push({ t: s.t - 2, msg: "Requests work again", level: "ok", kind: "Service", object: svc.name, reason: `ok${s.t}` });
      minRate = Math.min(minRate, svc.successRate);
    }
    const pods = allPods(k);
    if (i >= 100) minReady = Math.min(minReady, pods.filter((p) => p.deployment === "web" && p.ready && !p.terminating).length);
    if (id === "drain-safely" && i % 5 === 0 && pods.filter((p) => p.deployment === "web" && p.ready && !p.terminating).length < 2) poor.push(i / 5);
    // restarts in the last 20 seconds
    if (i === (scene.seconds - 20) * 10) for (const p of pods) kills.set(p.name, p.restarts);
  }

  const s = k.snapshot();
  const won = s.challenge?.won ?? false;
  const pods = allPods(k).filter((p) => !p.terminating);
  const strips: Strip[] = [];
  if (id === "drain-safely") strips.push({ ...strip("Time with 2 pods ready or more", scene.seconds * 2, poor, 240, ["0 s", `${scene.seconds} s`]), pick: false });
  else if (scene.service) strips.push({ ...strip("Requests that worked", total, bad, 240, ["0 s", `${scene.seconds - (scene.from ?? 0)} s`]), pick: false });
  else {
    const again = (p: (typeof pods)[number]) => p.restarts > (kills.get(p.name) ?? 0);
    const rows = pods.map((p, i) => ({ id: i, ok: p.ready && !again(p), text: `${p.deployment} (${p.image.split(":")[1]})`, note: p.node === null ? "waiting: fits on no node" : again(p) ? "killed again and again" : p.ready ? "running" : p.status === "CrashLoopBackOff" ? "crashes at every start" : "not ready" })).sort((a, b) => Number(a.ok) - Number(b.ok) || a.text.localeCompare(b.text));
    strips.push({ label: "Pods that run well", good: rows.filter((r) => r.ok).length, total: rows.length, cells: [], pick: false, rows });
  }

  const served = total ? (total - bad.length) / total : 1;
  const failed = total ? `${((bad.length / total) * 100).toFixed(1)}% failed` : "";
  const ready = `${pods.filter((p) => p.ready).length} of ${pods.length}`;
  const web = s.deployments.find((d) => d.name === "web");
  const checks: Record<string, () => Played["checks"]> = {
    "zero-downtime": () => [
      { label: "Requests keep working during the release", ok: minRate >= 0.995, now: failed },
      { label: "Every pod runs 1.1", ok: Boolean(web?.rolloutComplete && web.image === "web:1.1") },
    ],
    "node-failure": () => [{ label: "The site stays up when the node dies", ok: won, now: `${pct(served)} of requests worked` }],
    "bad-deploy": () => [{ label: "3 pods ready on a working version", ok: won, now: ready }],
    "fit-it": () => [
      { label: "Every pod is running", ok: pods.every((p) => p.ready), now: ready },
      { label: "At most $160 a month", ok: s.totalCost <= 160, now: `$${s.totalCost}` },
    ],
    spike: () => [
      { label: "99% of requests work during the peak", ok: won, now: `${pct(served)} overall` },
      { label: "At most 5 nodes", ok: s.nodes.length <= 5, now: `${s.nodes.length}` },
    ],
    "drain-safely": () => [
      { label: "At least 2 pods ready the whole time", ok: minReady >= 2, now: `${minReady} at worst` },
      { label: "The node is empty", ok: s.nodes.some((n) => n.cordoned && !n.pods.some((p) => p.deployment === "web")) },
      { label: "The drain has to ask before it takes a pod", ok: Boolean(o.pdb) },
    ],
    "no-endpoints": () => [{ label: "Requests reach the pods", ok: won, now: pct(served) }],
    "oom-kills": () => [
      { label: "web is no longer killed", ok: pods.filter((p) => p.deployment === "web").every((p) => p.ready && p.restarts <= (kills.get(p.name) ?? 0)) && web?.image !== "web:1.2-leak" },
      { label: "api is no longer killed, and still 2.0", ok: pods.filter((p) => p.deployment === "api").every((p) => p.ready && p.image === "api:2.0") },
    ],
    "graceful-shutdown": () => [{ label: "Fewer than 0.5% of requests fail during the change", ok: won, now: failed }],
    "slow-start": () => [
      { label: "All 3 pods are ready", ok: pods.length >= 3 && pods.every((p) => p.ready), now: ready },
      { label: "The liveness probe is still there", ok: !o.noLiveness },
    ],
  };
  return {
    won,
    checks: checks[id](),
    strips,
    log: brief(
      log
        .sort((a, b) => a.t - b.t)
        .filter((e) => e.t >= (scene.from ?? 0))
        .filter((e) => (!["info", ""].includes(e.level) || TELL.has(e.reason)) && e.reason !== "ChallengeComplete")
        .map((e) => ({ who: `${e.kind === "HorizontalPodAutoscaler" ? "HPA" : e.kind} ${e.kind === "Pod" ? e.object.split("-")[0] : e.object}`, what: e.msg, tone: e.level === "ok" ? ("" as const) : ("bad" as const), when: `${Math.round(e.t - (scene.from ?? 0))} s`, kind: `${e.kind} ${e.kind === "Pod" ? e.object.split("-")[0] : e.object} ${e.reason}` })),
    ),
  };
}

export const k8sCases: CaseTopic = playTopic<Settings>({
  noun: "request",
  plural: "requests",
  board: "Do it by hand on the cluster, with kubectl",
  nodes: { users: "Users", service: "Service", pods: "Pods", deploy: "Deployment", nodes: "Nodes", web: "web pods", api: "api pods" },
  challenges: CHALLENGES.map((c) => ({ ...c, ...TEXT[c.id] })),
  specs: SPECS,
  moves: MOVES,
  play,
});
